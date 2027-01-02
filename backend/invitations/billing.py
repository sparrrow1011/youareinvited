"""
Event upgrades paid through Paystack.

Flow:
  1. POST /api/events/{id}/checkout/ {tier}  → creates a pending Payment and
     returns Paystack's checkout URL. The amount is the difference between
     the chosen tier and the event's current tier.
  2. The organizer pays on Paystack and is sent back to the event page with
     ?reference=…; the page calls POST /api/payments/verify/ {reference}.
  3. Paystack also calls POST /api/payments/paystack/webhook/ (signed).

Steps 2 and 3 both end in `fulfill_payment`, which is idempotent: whichever
arrives first upgrades the event, the other is a no-op.
"""

import json
import logging
import uuid

from django.conf import settings
from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework import serializers, status
from rest_framework.decorators import api_view, authentication_classes, permission_classes, throttle_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response

from . import access
from . import asoebi, gifts, messaging, paystack, referrals
from . import tasks as jobs
from .models import Event, Payment, PlanTier, FREE_GUEST_LIMIT
from .plans import event_tiers, plan_summary, set_tiers, upgrade_price_kobo, upgrade_problem

logger = logging.getLogger(__name__)


# ── Serializers ───────────────────────────────────────────────


class PlanTierSerializer(serializers.ModelSerializer):
    class Meta:
        model = PlanTier
        fields = ['code', 'name', 'price_kobo', 'guest_limit', 'extra_pack_price_kobo', 'removes_watermark', 'auto_send', 'auto_reminders', 'gallery']


class PaymentSerializer(serializers.ModelSerializer):
    event = serializers.UUIDField(source='event_id', read_only=True)
    tier = serializers.CharField(source='tier.code', read_only=True, default=None)
    # What was bought: the tier's name, or the planner plan's.
    tier_name = serializers.CharField(source='label', read_only=True)
    refunded_kobo = serializers.SerializerMethodField()

    class Meta:
        model = Payment
        fields = [
            'id', 'reference', 'kind', 'event', 'event_name', 'tier', 'tier_name', 'guests',
            'amount_kobo', 'credit_kobo', 'refunded_kobo', 'currency', 'status', 'channel', 'paid_at', 'created_at',
        ]

    def get_refunded_kobo(self, payment) -> int:
        from .refunds import refunded_kobo
        return refunded_kobo(payment)


# ── Fulfilment ────────────────────────────────────────────────


def fulfill_payment(reference: str, transaction_data: dict) -> Payment | None:
    """
    Apply a Paystack transaction to its Payment and upgrade the event.

    Safe to call any number of times for the same reference. Returns None if
    the reference isn't one of ours.
    """
    with transaction.atomic():
        payment = (
            # Lock only the payment row: PostgreSQL can't lock the nullable side of
            # the outer join select_related adds for tier.
            Payment.objects.select_for_update(of=('self',))
            .select_related('tier')
            .filter(reference=reference)
            .first()
        )
        if payment is None:
            return None
        if payment.status == Payment.Status.SUCCESS:
            return payment

        paystack_status = transaction_data.get('status')
        if paystack_status != 'success':
            if paystack_status == 'failed':
                payment.status = Payment.Status.FAILED
                payment.failure_reason = (transaction_data.get('gateway_response') or 'Payment failed')[:255]
                payment.save(update_fields=['status', 'failure_reason', 'updated_at'])
            # abandoned / ongoing / pending: leave pending; the customer may still pay.
            return payment

        amount = transaction_data.get('amount')
        currency = (transaction_data.get('currency') or '').upper()
        if amount != payment.amount_kobo or currency != payment.currency:
            logger.error(
                'Paystack amount mismatch for %s: expected %s %s, got %s %s.',
                reference, payment.amount_kobo, payment.currency, amount, currency,
            )
            payment.status = Payment.Status.FAILED
            payment.failure_reason = 'Amount or currency did not match the checkout.'
            payment.save(update_fields=['status', 'failure_reason', 'updated_at'])
            return payment

        paid_at = parse_datetime(transaction_data.get('paid_at') or '') or timezone.now()
        payment.status = Payment.Status.SUCCESS
        payment.paid_at = paid_at
        payment.channel = (transaction_data.get('channel') or '')[:32]
        payment.paystack_transaction_id = str(transaction_data.get('id') or '')[:32]
        payment.failure_reason = ''
        payment.save()

        if payment.kind == Payment.Kind.GUEST_PACK:
            from .guest_packs import fulfill
            fulfill(payment)  # packs neither use nor earn referral credit
        else:
            referrals.on_paid(payment)
            if payment.kind == Payment.Kind.PLANNER_PASS:
                from .planner import activate_pass
                activate_pass(payment)
            elif payment.event_id:
                event = Event.objects.select_for_update(of=('self',)).select_related('plan_tier').get(pk=payment.event_id)
                # Never downgrade: if another payment already moved the event higher, keep it.
                set_tiers(event, [*event_tiers(event), payment.tier])
                # Paid events get their default RSVP reminders straight away.
                from .reminders import ensure_default_reminders
                ensure_default_reminders(event)
                event_id = str(event.id)
                transaction.on_commit(lambda: jobs.refresh_event_cards.enqueue(event_id=event_id))

    logger.info('Payment %s fulfilled: %s (%s).', reference, payment.label, payment.event_id or payment.user_id)
    return payment


# ── Endpoints ─────────────────────────────────────────────────


def checkout_problem(event: Event, tier: PlanTier) -> tuple[str, str] | None:
    """Why this event can't buy `tier` now, as (code, message), or None."""
    problem = upgrade_problem(event, tier)
    if problem is None and tier.auto_send and not messaging.whatsapp_configured():
        # Never take money for messages we can't send yet.
        return 'not_ready', 'Sending for you is not available yet.'
    return problem


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def list_plans(request):
    """
    GET /api/plans/[?event=<uuid>]
    Paid tiers. With ?event, each tier includes `upgrade_price_kobo` (what
    this event would pay), `problem` (why it can't buy it, or null) and the
    response includes the event's plan.
    """
    tiers = PlanTier.objects.filter(is_active=True)
    data = {
        'free_guest_limit': FREE_GUEST_LIMIT,
        'payments_enabled': paystack.is_configured(),
        'tiers': PlanTierSerializer(tiers, many=True).data,
    }

    event_id = request.query_params.get('event')
    if event_id:
        event = get_object_or_404(
            access.managed_events(request.user).select_related('plan_tier', 'owner__profile'), pk=event_id,
        )
        data['event_plan'] = plan_summary(event)
        for tier_data, tier in zip(data['tiers'], tiers):
            price = upgrade_price_kobo(event, tier)
            tier_data['upgrade_price_kobo'] = price
            problem = checkout_problem(event, tier)
            tier_data['problem'] = {'code': problem[0], 'detail': problem[1]} if problem else None
            tier_data['credit_kobo'] = referrals.usable_kobo(request.user, price, event=event, tier=tier)
    return Response(data)


@api_view(['GET'])
@permission_classes([AllowAny])
def public_pricing(request):
    """GET /api/pricing/ — what the public pricing page shows: everything on sale now."""
    from .guest_packs import PACK_SIZE
    from .models import PlannerPlan
    from .planner import PlannerPlanSerializer
    from .plans import PLANNER_REMINDER_LIMIT

    return Response({
        'free_guest_limit': FREE_GUEST_LIMIT,
        'pack_size': PACK_SIZE,
        # False while plans where the app sends the invitations can't be bought.
        'sending_ready': messaging.whatsapp_configured(),
        'reminders_ready': messaging.usable_channel(
            messaging.CHANNEL_WHATSAPP, messaging.reminder_channels(),
        ) is not None,
        'tiers': PlanTierSerializer(PlanTier.objects.filter(is_active=True), many=True).data,
        'planner_plans': PlannerPlanSerializer(PlannerPlan.objects.filter(is_active=True), many=True).data,
        'planner_reminder_limit': PLANNER_REMINDER_LIMIT,
    })


def _checkout_response(payment: Payment) -> Response:
    return Response({
        'authorization_url': payment.authorization_url,
        'reference': payment.reference,
        'amount_kobo': payment.amount_kobo,
        'credit_kobo': payment.credit_kobo,
        'tier': payment.tier.code,
    }, status=status.HTTP_201_CREATED)


def start_checkout(request, event: Event) -> Response:
    """POST /api/events/{id}/checkout/ {tier}. Called from EventViewSet.checkout."""
    if not paystack.is_configured():
        return Response({'detail': 'Payments are not available right now.'}, status=status.HTTP_503_SERVICE_UNAVAILABLE)

    tier = PlanTier.objects.filter(code=request.data.get('tier'), is_active=True).first()
    if tier is None:
        return Response({'detail': 'Choose a valid plan.'}, status=status.HTTP_400_BAD_REQUEST)

    problem = checkout_problem(event, tier)
    if problem:
        return Response({'detail': problem[1], 'code': problem[0]}, status=status.HTTP_400_BAD_REQUEST)
    amount = upgrade_price_kobo(event, tier)

    if not request.user.email:
        return Response({'detail': 'Add an email address to your account before paying.'}, status=status.HTTP_400_BAD_REQUEST)

    payment, reopened = referrals.open_checkout(request.user, amount, event=event, tier=tier, fields={
        'event_name': event.name,
        'previous_tier': event.plan_tier,
        'reference': f'bid_{uuid.uuid4().hex}',
    })
    if reopened:
        return _checkout_response(payment)

    try:
        data = paystack.initialize_transaction(
            email=request.user.email,
            amount_kobo=payment.amount_kobo,
            reference=payment.reference,
            # Paystack appends ?trxref=…&reference=… when sending the customer back.
            callback_url=f'{settings.FRONTEND_URL}/events/{event.id}',
            metadata={
                'payment_id': str(payment.id),
                'event_id': str(event.id),
                'tier': tier.code,
                'cancel_action': f'{settings.FRONTEND_URL}/events/{event.id}?payment=cancelled',
            },
        )
    except paystack.PaystackError as exc:
        payment.status = Payment.Status.FAILED
        payment.failure_reason = str(exc)[:255]
        payment.save(update_fields=['status', 'failure_reason', 'updated_at'])
        return Response({'detail': f'Could not start checkout: {exc}'}, status=status.HTTP_502_BAD_GATEWAY)

    payment.authorization_url = data.get('authorization_url') or ''
    payment.save(update_fields=['authorization_url', 'updated_at'])
    return _checkout_response(payment)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def verify_payment(request):
    """
    POST /api/payments/verify/ {reference}
    Called when the organizer returns from Paystack. Confirms the payment
    with Paystack (if not already confirmed by the webhook).
    """
    reference = (request.data.get('reference') or '').strip()
    payment = get_object_or_404(
        Payment.objects.select_related('tier', 'planner_plan', 'event'), reference=reference, user=request.user,
    )

    if payment.status == Payment.Status.PENDING:
        try:
            payment = fulfill_payment(reference, paystack.verify_transaction(reference)) or payment
        except paystack.PaystackError as exc:
            return Response({'detail': f'Could not confirm payment yet: {exc}'}, status=status.HTTP_502_BAD_GATEWAY)

    response = {'payment': PaymentSerializer(payment).data}
    if payment.kind == Payment.Kind.PLANNER_PASS or (payment.kind == Payment.Kind.GUEST_PACK and not payment.event_id):
        from .planner import pass_summary
        response['planner'] = pass_summary(request.user)
    elif payment.event_id:
        event = Event.objects.select_related('plan_tier', 'owner__profile').get(pk=payment.event_id)
        response['event_plan'] = plan_summary(event)
    return Response(response)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def list_payments(request):
    """GET /api/payments/ — the organizer's purchase history."""
    payments = Payment.objects.filter(user=request.user).select_related('tier', 'planner_plan').prefetch_related('refunds')
    return Response(PaymentSerializer(payments, many=True).data)


@api_view(['POST'])
@authentication_classes([])
@permission_classes([AllowAny])
@throttle_classes([])  # payments can come in bursts; the signature is the guard
def paystack_webhook(request):
    """
    POST /api/payments/paystack/webhook/
    Paystack server-to-server notification, signed with our secret key.
    Always answers 200 for valid signatures so Paystack doesn't retry events
    we don't handle.
    """
    raw_body = request.body
    if not paystack.is_valid_webhook_signature(raw_body, request.headers.get('X-Paystack-Signature')):
        return Response({'detail': 'Invalid signature.'}, status=status.HTTP_401_UNAUTHORIZED)

    try:
        payload = json.loads(raw_body)
    except ValueError:
        return Response({'detail': 'Invalid JSON.'}, status=status.HTTP_400_BAD_REQUEST)

    event_name = payload.get('event') or ''
    if event_name.startswith('refund.'):
        from .refunds import apply_refund_webhook
        apply_refund_webhook(event_name, payload.get('data') or {})
    elif event_name == 'charge.success':
        data = payload.get('data') or {}
        reference = data.get('reference')
        if (
            reference
            and fulfill_payment(reference, data) is None
            and asoebi.fulfill_order_payment(reference, data) is None
            and gifts.fulfill_gift_payment(reference, data) is None
        ):
            logger.info('Ignoring Paystack webhook for unknown reference %s.', reference)

    return Response({'received': True})
