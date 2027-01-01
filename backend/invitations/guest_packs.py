"""Extra guests, sold in packs of 100.

Two places a guest limit can run out:
- An event on a paid tier that sells packs (`PlanTier.extra_pack_price_kobo`,
  the top tier): each pack raises that event's limit for good.
- A planner plan with a monthly guest allowance (`PlannerPlan.monthly_guest_limit`):
  guests added this month across the events the pass covers count against it.
  A pack adds 100 for the month it was paid in; a new month starts from the
  plan's allowance again.

Packs take no referral credit and earn none. A full refund takes the guests back
(a planner's only while it is still the month they were for). Guests already on
the list are never removed; the limit only stops new ones.
"""

from __future__ import annotations

import uuid
from datetime import date, datetime
from zoneinfo import ZoneInfo

from django.conf import settings
from django.db import transaction
from django.db.models import F
from django.utils import timezone
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from . import paystack
from .models import Event, Invitation, Payment, PlannerEvent, UserProfile

PACK_SIZE = 100
MAX_PACKS = 50  # 5,000 guests in one payment
LAGOS = ZoneInfo('Africa/Lagos')  # months turn over at midnight for our hosts


def month_start(when: datetime | None = None) -> date:
    local = (when or timezone.now()).astimezone(LAGOS)
    return local.date().replace(day=1)


def _month_start_at() -> datetime:
    first = month_start()
    return datetime(first.year, first.month, 1, tzinfo=LAGOS)


# ── Limits ────────────────────────────────────────────────────


def event_pack_price(event) -> int | None:
    """What 100 more guests cost on this event's tier, or None if it doesn't sell them."""
    from .plans import event_tiers

    tiers = event_tiers(event)
    if not tiers or any(tier.guest_limit is None for tier in tiers):
        return None
    largest = max(tier.guest_limit for tier in tiers)
    prices = [t.extra_pack_price_kobo for t in tiers if t.guest_limit == largest and t.extra_pack_price_kobo]
    return min(prices, default=None)


def planner_extra(profile: UserProfile) -> int:
    """Guests the planner bought for this month."""
    if profile.planner_extra_month != month_start():
        return 0
    return profile.planner_extra_guests


def planner_used(user) -> int:
    """Guests added this month to events this planner's pass covers."""
    return Invitation.objects.filter(
        created_at__gte=_month_start_at(),
        event__in=PlannerEvent.objects.filter(planner=user, covered=True).values('event'),
    ).count()


def planner_month(user) -> dict:
    """The planner's guests this month, as the API returns it."""
    profile = UserProfile.objects.select_related('planner_plan').get_or_create(user=user)[0]
    plan = profile.planner_plan
    monthly = plan.monthly_guest_limit if plan else None
    extra = planner_extra(profile)
    return {
        'monthly_limit': monthly,
        'extra': extra,
        'limit': None if monthly is None else monthly + extra,
        'used': planner_used(user),
        'pack_size': PACK_SIZE,
        'pack_price_kobo': plan.extra_pack_price_kobo if plan and monthly is not None else None,
    }


# ── Checkout ──────────────────────────────────────────────────


def _packs(request) -> int | None:
    try:
        packs = int(request.data.get('packs', 1))
    except (TypeError, ValueError):
        return None
    return packs if 1 <= packs <= MAX_PACKS else None


def _start(request, *, price_kobo: int, packs: int, event: Event | None, back_to: str) -> Response:
    if not request.user.email:
        return Response({'detail': 'Add an email address to your account before paying.'}, status=status.HTTP_400_BAD_REQUEST)
    guests = packs * PACK_SIZE
    payment = Payment.objects.create(
        user=request.user,
        kind=Payment.Kind.GUEST_PACK,
        event=event,
        event_name=event.name if event else '',
        guests=guests,
        amount_kobo=packs * price_kobo,
        reference=f'bid_{uuid.uuid4().hex}',
    )
    try:
        data = paystack.initialize_transaction(
            email=request.user.email,
            amount_kobo=payment.amount_kobo,
            reference=payment.reference,
            callback_url=f'{settings.FRONTEND_URL}{back_to}',
            metadata={
                'payment_id': str(payment.id),
                'guests': guests,
                'cancel_action': f'{settings.FRONTEND_URL}{back_to}?payment=cancelled',
            },
        )
    except paystack.PaystackError as exc:
        payment.status = Payment.Status.FAILED
        payment.failure_reason = str(exc)[:255]
        payment.save(update_fields=['status', 'failure_reason', 'updated_at'])
        return Response({'detail': f'Could not start checkout: {exc}'}, status=status.HTTP_502_BAD_GATEWAY)

    payment.authorization_url = data.get('authorization_url') or ''
    payment.save(update_fields=['authorization_url', 'updated_at'])
    return Response({
        'authorization_url': payment.authorization_url,
        'reference': payment.reference,
        'amount_kobo': payment.amount_kobo,
        'guests': guests,
    }, status=status.HTTP_201_CREATED)


def start_event_checkout(request, event: Event) -> Response:
    """POST /api/events/{id}/guest_pack/ {packs}. Called from EventViewSet.guest_pack."""
    from .plans import SOURCE_PAID, event_plan

    if not paystack.is_configured():
        return Response({'detail': 'Payments are not available right now.'}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
    price = event_pack_price(event)
    if event_plan(event).source != SOURCE_PAID or price is None:
        return Response(
            {'detail': "This event's plan doesn't sell extra guests. Choose a bigger plan instead.", 'code': 'no_guest_packs'},
            status=status.HTTP_400_BAD_REQUEST,
        )
    packs = _packs(request)
    if packs is None:
        return Response({'detail': f'Choose between 1 and {MAX_PACKS} packs.'}, status=status.HTTP_400_BAD_REQUEST)
    return _start(request, price_kobo=price, packs=packs, event=event, back_to=f'/events/{event.id}')


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def planner_checkout(request):
    """POST /api/planner/guest_pack/ {packs}: more guests for this month."""
    if not paystack.is_configured():
        return Response({'detail': 'Payments are not available right now.'}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
    profile = UserProfile.objects.select_related('planner_plan').get_or_create(user=request.user)[0]
    plan = profile.planner_plan
    if not profile.planner_active() or plan is None:
        return Response({'detail': 'Buy a planner plan first.', 'code': 'no_planner_plan'}, status=status.HTTP_400_BAD_REQUEST)
    if plan.monthly_guest_limit is None or not plan.extra_pack_price_kobo:
        return Response(
            {'detail': 'Your planner plan has no monthly guest limit.', 'code': 'no_guest_packs'},
            status=status.HTTP_400_BAD_REQUEST,
        )
    packs = _packs(request)
    if packs is None:
        return Response({'detail': f'Choose between 1 and {MAX_PACKS} packs.'}, status=status.HTTP_400_BAD_REQUEST)
    return _start(request, price_kobo=plan.extra_pack_price_kobo, packs=packs, event=None, back_to='/planner')


# ── Paid and refunded ─────────────────────────────────────────


def fulfill(payment: Payment) -> None:
    """Add the pack's guests. Called once, inside fulfill_payment's transaction."""
    if payment.event_id:
        Event.objects.filter(pk=payment.event_id).update(extra_guests=F('extra_guests') + payment.guests)
        return
    UserProfile.objects.get_or_create(user_id=payment.user_id)
    _add_to_month(payment, month_start(payment.paid_at))


def _add_to_month(payment: Payment, month: date) -> None:
    profile = UserProfile.objects.select_for_update().get(user_id=payment.user_id)
    if profile.planner_extra_month != month:
        profile.planner_extra_guests = 0
        profile.planner_extra_month = month
    profile.planner_extra_guests += payment.guests
    profile.save(update_fields=['planner_extra_guests', 'planner_extra_month'])


def _event_deleted(payment: Payment) -> bool:
    """An event's pack whose event is gone. Without this it looks like a planner's pack."""
    return not payment.event_id and bool(payment.event_name)


def take_back(payment: Payment) -> bool:
    """A full refund: remove the pack's guests. Returns whether anything changed."""
    if _event_deleted(payment):
        return False
    with transaction.atomic():
        if payment.event_id:
            event = Event.objects.select_for_update().filter(pk=payment.event_id).first()
            if event is None:
                return False
            event.extra_guests = max(event.extra_guests - payment.guests, 0)
            event.save(update_fields=['extra_guests'])
            return True
        profile = UserProfile.objects.select_for_update().filter(user_id=payment.user_id).first()
        if profile is None or not payment.paid_at or profile.planner_extra_month != month_start(payment.paid_at):
            return False  # that month is over: nothing left to take back
        profile.planner_extra_guests = max(profile.planner_extra_guests - payment.guests, 0)
        profile.save(update_fields=['planner_extra_guests'])
        return True


def give_back(payment: Payment) -> None:
    """The refund failed: return the guests `take_back` removed. A planner gets them
    this month, even if the month they were for ended while Paystack decided."""
    if _event_deleted(payment):
        return
    if payment.event_id:
        Event.objects.filter(pk=payment.event_id).update(extra_guests=F('extra_guests') + payment.guests)
        return
    _add_to_month(payment, month_start())
