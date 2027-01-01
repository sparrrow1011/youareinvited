"""
Planner workspace and planner plan (roadmap 2.6).

A planner buys a pass (monthly or yearly, paid once on Paystack, nothing is
charged automatically). While it lasts it covers up to `event_limit` upcoming
events they own or run as planner: no watermark, and a reminder to guests who
haven't answered. Guests added to those events share the plan's monthly
allowance (`monthly_guest_limit`, topped up with packs, see guest_packs.py).
Invitations sent by the app are bought per event (see plans.py). Each pass adds
its days to `UserProfile.planner_until`.

The workspace itself is free: every event the person runs, with the numbers
that matter, and their own client records.
"""

from __future__ import annotations

import logging
import uuid
from datetime import timedelta

from django.conf import settings
from django.core.mail import send_mail
from django.db import transaction
from django.db.models import IntegerField, OuterRef, Q, Subquery, Sum, Value
from django.db.models.functions import Coalesce
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers, status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from . import access, paystack, referrals
from . import tasks as jobs
from .checklist import checklist, with_counts
from .models import (
    AsoEbiOrder, Event, Gift, Invitation, Payment, PlannerClient, PlannerEvent, PlannerPlan, UserProfile,
)
from .guest_packs import planner_month
from .plans import plan_summary

logger = logging.getLogger(__name__)

REMIND_BEFORE = timedelta(days=3)  # email the planner this long before their pass ends


# ── Pass ──────────────────────────────────────────────────────


class PlannerPlanSerializer(serializers.ModelSerializer):
    class Meta:
        model = PlannerPlan
        fields = ['code', 'name', 'days', 'price_kobo', 'event_limit', 'monthly_guest_limit', 'extra_pack_price_kobo']


def _profile(user) -> UserProfile:
    return UserProfile.objects.get_or_create(user=user)[0]


def _upcoming():
    return Q(event__date__gte=timezone.localdate())


def event_limit(profile: UserProfile) -> int:
    if profile.planner_plan_id:
        return profile.planner_plan.event_limit
    first = PlannerPlan.objects.first()
    return first.event_limit if first else 0


def covered_count(user) -> int:
    """Upcoming events this planner's pass covers. Past events free their place,
    and so do events they no longer run (removed from the team)."""
    return PlannerEvent.objects.filter(
        _upcoming(), planner=user, covered=True,
        event__in=access.events_for(user, access.PLANNER_COVER_ROLES),
    ).count()


def pass_summary(user) -> dict:
    profile = _profile(user)
    active = profile.planner_active()
    on_sale = PlannerPlan.objects.filter(is_active=True)
    plans = PlannerPlanSerializer(on_sale, many=True).data
    for data, plan in zip(plans, on_sale):
        data['credit_kobo'] = referrals.usable_kobo(user, plan.price_kobo, planner_plan=plan)
    days_left = None
    if active:
        # Round up: a pass bought just now has its full 30 days left, not 29.
        left = profile.planner_until - timezone.now()
        days_left = max(left.days + (1 if left.seconds or left.microseconds else 0), 0)
    return {
        'active': active,
        'plan': PlannerPlanSerializer(profile.planner_plan).data if profile.planner_plan_id else None,
        'until': profile.planner_until,
        'days_left': days_left,
        'event_limit': event_limit(profile),
        'covered_count': covered_count(user),
        'guests': planner_month(user),
        'plans': plans,
        'has_brand': profile.has_brand_identity(),
        'payments_enabled': paystack.is_configured(),
    }


def _refresh_cards(event_ids) -> None:
    """Covered events lose the watermark, so their cards are redrawn."""
    for event_id in event_ids:
        transaction.on_commit(lambda event_id=str(event_id): jobs.refresh_event_cards.enqueue(event_id=event_id))


def auto_cover(user, events=None) -> list:
    """Cover this planner's upcoming events, soonest first, while there is room.
    Returns the ids of events newly covered."""
    profile = _profile(user)
    if not profile.planner_active():
        return []
    room = event_limit(profile) - covered_count(user)
    if room <= 0:
        return []
    candidates = access.events_for(user, access.PLANNER_COVER_ROLES).filter(date__gte=timezone.localdate())
    if events is not None:
        candidates = candidates.filter(pk__in=[e.pk for e in events])
    already = PlannerEvent.objects.filter(planner=user, covered=True).values('event_id')
    newly = []
    for event in candidates.exclude(pk__in=already).order_by('date', 'created_at')[:room]:
        link, _ = PlannerEvent.objects.get_or_create(planner=user, event=event)
        link.covered = True
        link.save(update_fields=['covered', 'updated_at'])
        newly.append(event.pk)
    _refresh_cards(newly)
    return newly


def activate_pass(payment: Payment) -> None:
    """A paid pass: add its days (after any time left) and cover upcoming events.
    Called inside fulfill_payment's transaction."""
    profile = UserProfile.objects.select_for_update().get(user_id=payment.user_id)
    now = timezone.now()
    start = profile.planner_until if profile.planner_until and profile.planner_until > now else now
    profile.planner_until = start + timedelta(days=payment.planner_plan.days)
    profile.planner_plan = payment.planner_plan
    profile.planner_reminded_at = None
    profile.save(update_fields=['planner_until', 'planner_plan', 'planner_reminded_at'])
    user = payment.user
    transaction.on_commit(lambda: auto_cover(user))


def take_back_pass(payment: Payment) -> timedelta:
    """A fully refunded pass: remove the days it added. Returns the time removed,
    which is less than the whole pass once some of it has been used."""
    profile = UserProfile.objects.select_for_update().get(user_id=payment.user_id)
    now = timezone.now()
    if not profile.planner_until or profile.planner_until <= now:
        return timedelta()
    before = profile.planner_until
    profile.planner_until = max(before - timedelta(days=payment.planner_plan.days), now)
    profile.save(update_fields=['planner_until'])
    return before - profile.planner_until


def give_back_pass(payment: Payment, time_taken: timedelta) -> None:
    """The refund failed: return the time `take_back_pass` removed, counted from now
    if the pass has ended, so the wait for Paystack costs the planner nothing."""
    profile = UserProfile.objects.select_for_update().get(user_id=payment.user_id)
    now = timezone.now()
    active = profile.planner_active()
    profile.planner_until = (profile.planner_until if active else now) + time_taken
    # Keep a pass bought meanwhile, unless this one covers more events.
    if not active or payment.planner_plan.event_limit > event_limit(profile):
        profile.planner_plan = payment.planner_plan
    profile.planner_reminded_at = None
    profile.save(update_fields=['planner_until', 'planner_plan', 'planner_reminded_at'])
    user = payment.user
    _refresh_cards(PlannerEvent.objects.filter(_upcoming(), planner=user, covered=True).values_list('event_id', flat=True))
    transaction.on_commit(lambda: auto_cover(user))


def on_event_joined(event: Event, user) -> None:
    """The user created an event or joined one as planner: cover it if their pass has room."""
    auto_cover(user, [event])


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def summary(request):
    """GET /api/planner/ — the planner's pass and the plans they can buy."""
    return Response(pass_summary(request.user))


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def checkout(request):
    """POST /api/planner/checkout/ {plan} — start paying for a pass on Paystack."""
    if not paystack.is_configured():
        return Response({'detail': 'Payments are not available right now.'}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
    plan = PlannerPlan.objects.filter(code=request.data.get('plan'), is_active=True).first()
    if plan is None:
        return Response({'detail': 'Choose a valid plan.'}, status=status.HTTP_400_BAD_REQUEST)
    if not request.user.email:
        return Response({'detail': 'Add an email address to your account before paying.'}, status=status.HTTP_400_BAD_REQUEST)

    payment, reopened = referrals.open_checkout(request.user, plan.price_kobo, planner_plan=plan, fields={
        'kind': Payment.Kind.PLANNER_PASS,
        'reference': f'bid_{uuid.uuid4().hex}',
    })
    if reopened:
        return _checkout_response(payment)
    try:
        data = paystack.initialize_transaction(
            email=request.user.email,
            amount_kobo=payment.amount_kobo,
            reference=payment.reference,
            callback_url=f'{settings.FRONTEND_URL}/planner',
            metadata={
                'payment_id': str(payment.id),
                'planner_plan': plan.code,
                'cancel_action': f'{settings.FRONTEND_URL}/planner?payment=cancelled',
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


def _checkout_response(payment: Payment) -> Response:
    return Response({
        'authorization_url': payment.authorization_url,
        'reference': payment.reference,
        'amount_kobo': payment.amount_kobo,
        'credit_kobo': payment.credit_kobo,
        'plan': payment.planner_plan.code,
    }, status=status.HTTP_201_CREATED)


# ── Events board ──────────────────────────────────────────────


def _sum(queryset, group, field):
    """Sum of `field` over `queryset` (already filtered on the outer event), grouped by `group`."""
    total = queryset.order_by().values(group).annotate(total=Sum(field)).values('total')[:1]
    return Coalesce(Subquery(total, output_field=IntegerField()), Value(0))


def _board_events(user):
    outer = OuterRef('pk')
    events = access.with_roles(access.events_for(user, access.MANAGER_ROLES), user)
    return with_counts(events).annotate(
        pl_attending=_sum(
            Invitation.objects.filter(event=outer, rsvp_attending=True, rsvp_responded_at__isnull=False),
            'event', 'rsvp_guest_count',
        ),
        pl_arrived=_sum(Invitation.objects.filter(event=outer), 'event', 'arrived_count'),
        pl_asoebi=_sum(
            AsoEbiOrder.objects.filter(aso_ebi__event=outer, status=AsoEbiOrder.Status.PAID),
            'aso_ebi__event', 'subtotal_kobo',
        ),
        pl_gifts=_sum(
            Gift.objects.filter(gift_page__event=outer, status=Gift.Status.RECEIVED),
            'gift_page__event', 'amount_kobo',
        ),
    ).select_related('owner__profile', 'plan_tier', 'celebration').order_by('date', 'created_at')


def _link_payload(link: PlannerEvent | None) -> dict:
    client = link.client if link else None
    return {
        'client': {'id': str(client.id), 'name': client.name} if client else None,
        'covered': bool(link and link.covered),
        'show_brand': bool(link and link.covered and link.show_brand),
    }


def _event_payload(event, link, user) -> dict:
    data = checklist(event)
    role = access.role_for(event, user)
    return {
        'id': str(event.id),
        'name': event.name,
        'date': event.date.isoformat(),
        'start_time': event.start_time.isoformat() if event.start_time else None,
        'venue_name': event.venue_name,
        'days_to_go': data['days_to_go'],
        'role': role,
        'celebration': {'id': str(event.celebration.id), 'name': event.celebration.name} if event.celebration_id else None,
        'can_cover': role in access.PLANNER_COVER_ROLES,
        **_link_payload(link),
        'plan': {k: v for k, v in plan_summary(event).items() if k in ('source', 'tier_name', 'is_paid')},
        'guests': data['guests'],
        'sent': data['sent'],
        'replied': data['replied'],
        'attending': event.pl_attending,
        'arrived': event.pl_arrived,
        'collected_kobo': event.pl_asoebi + event.pl_gifts,
        'failed_messages': data['failed_messages'],
        'progress': data['progress'],
        'next_step': data['next_step'] and {k: data['next_step'][k] for k in ('key', 'title', 'tab')},
    }


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def events_board(request):
    """GET /api/planner/events/ — every event the person runs, upcoming first."""
    events = list(_board_events(request.user))
    links = {link.event_id: link for link in PlannerEvent.objects.filter(
        planner=request.user, event__in=events,
    ).select_related('client')}
    today = timezone.localdate()
    rows = [_event_payload(event, links.get(event.pk), request.user) for event in events]
    upcoming = [row for row in rows if row['days_to_go'] >= 0]
    past = [row for row in rows if row['days_to_go'] < 0]
    past.reverse()  # most recent first
    return Response({
        'upcoming': upcoming,
        'past': past,
        'totals': {
            'upcoming': len(upcoming),
            'this_month': sum(1 for e in events if e.date >= today and (e.date - today).days <= 30),
            'guests': sum(row['guests'] for row in upcoming),
            'collected_kobo': sum(row['collected_kobo'] for row in rows),
        },
        'planner': pass_summary(request.user),
    })


@api_view(['PATCH'])
@permission_classes([IsAuthenticated])
def event_link(request, event_id):
    """PATCH /api/planner/events/{id}/ {client?, covered?, show_brand?} — label an event
    with a client, use one of the pass's places on it, or show guests your brand."""
    event = get_object_or_404(access.events_for(request.user, access.MANAGER_ROLES), pk=event_id)
    with transaction.atomic():
        link, _ = PlannerEvent.objects.select_for_update().get_or_create(planner=request.user, event=event)
        fields = []

        if 'client' in request.data:
            client_id = request.data.get('client')
            if client_id:
                link.client = PlannerClient.objects.filter(planner=request.user, pk=client_id).first()
                if link.client is None:
                    return Response({'client': 'Choose one of your clients.'}, status=status.HTTP_400_BAD_REQUEST)
            else:
                link.client = None
            fields.append('client')

        if 'covered' in request.data:
            want = bool(request.data.get('covered'))
            if want and not link.covered:
                error = _cover_error(request.user, event)
                if error:
                    return Response(error, status=status.HTTP_400_BAD_REQUEST)
                _refresh_cards([event.pk])
            elif link.covered and not want:
                _refresh_cards([event.pk])
            link.covered = want
            fields.append('covered')

        if 'show_brand' in request.data:
            want = bool(request.data.get('show_brand'))
            if want and not link.covered:
                return Response(
                    {'detail': 'Use your plan on this event first.', 'code': 'not_covered'}, status=status.HTTP_400_BAD_REQUEST,
                )
            if want and not _profile(request.user).has_brand_identity():
                return Response(
                    {'detail': 'Add your brand name or logo in Settings first.', 'code': 'no_brand'},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            if want != link.show_brand:
                _refresh_cards([event.pk])  # the brand is drawn on the cards too
            link.show_brand = want
            fields.append('show_brand')

        if fields:
            link.save(update_fields=[*fields, 'updated_at'])

    event = _board_events(request.user).get(pk=event.pk)
    link.refresh_from_db()
    return Response(_event_payload(event, link, request.user))


def _cover_error(user, event) -> dict | None:
    profile = _profile(user)
    if not profile.planner_active():
        return {'detail': 'Get a planner plan to cover events.', 'code': 'no_pass'}
    if access.role_for(event, user) not in access.PLANNER_COVER_ROLES:
        return {'detail': 'Only events you own or run as planner can use your plan.', 'code': 'not_planner'}
    if event.date < timezone.localdate():
        return {'detail': 'This event has already happened.', 'code': 'past_event'}
    limit = event_limit(profile)
    if covered_count(user) >= limit:
        return {
            'detail': f'Your plan covers {limit} upcoming events at a time. Remove one to add this.',
            'code': 'limit_reached',
        }
    return None


# ── Clients ───────────────────────────────────────────────────


class PlannerClientSerializer(serializers.ModelSerializer):
    events = serializers.SerializerMethodField()

    class Meta:
        model = PlannerClient
        fields = ['id', 'name', 'phone', 'email', 'notes', 'events', 'created_at']
        read_only_fields = ['id', 'events', 'created_at']

    def validate_name(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError('Add the client’s name.')
        return value

    def get_events(self, client):
        links = client.event_links.select_related('event').order_by('event__date')
        return [
            {'id': str(link.event_id), 'name': link.event.name, 'date': link.event.date.isoformat()}
            for link in links
        ]


@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticated])
def clients(request):
    """GET/POST /api/planner/clients/"""
    if request.method == 'GET':
        queryset = PlannerClient.objects.filter(planner=request.user).prefetch_related('event_links__event')
        return Response(PlannerClientSerializer(queryset, many=True).data)
    serializer = PlannerClientSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    serializer.save(planner=request.user)
    return Response(serializer.data, status=status.HTTP_201_CREATED)


@api_view(['GET', 'PATCH', 'DELETE'])
@permission_classes([IsAuthenticated])
def client_detail(request, client_id):
    """GET/PATCH/DELETE /api/planner/clients/{id}/ — deleting keeps the events."""
    client = get_object_or_404(PlannerClient, planner=request.user, pk=client_id)
    if request.method == 'DELETE':
        client.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
    if request.method == 'PATCH':
        serializer = PlannerClientSerializer(client, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)
    return Response(PlannerClientSerializer(client).data)


# ── Reminders ─────────────────────────────────────────────────


def send_expiry_reminders() -> int:
    """Email planners whose pass ends within REMIND_BEFORE, once per pass.
    The scheduler runs this with the RSVP reminders."""
    now = timezone.now()
    due = UserProfile.objects.filter(
        planner_until__gt=now, planner_until__lte=now + REMIND_BEFORE, planner_reminded_at__isnull=True,
    ).select_related('user')
    sent = 0
    for profile in due:
        if not profile.user.email:
            continue
        ends = timezone.localtime(profile.planner_until).strftime('%A %-d %B')
        try:
            send_mail(
                subject='Your bidden planner plan ends soon',
                message=(
                    f'Hi,\n\nYour planner plan ends on {ends}. After that, the events it covers go back '
                    f'to their own plan (free events get the watermark and the 50-guest limit again).\n\n'
                    f'Renew it here: {settings.FRONTEND_URL}/planner\n\n'
                    f'Nothing is charged automatically.'
                ),
                from_email=settings.DEFAULT_FROM_EMAIL,
                recipient_list=[profile.user.email],
                fail_silently=False,
            )
        except Exception:  # noqa: BLE001 - a mail outage must not stop the scheduler
            logger.exception('Could not send the planner reminder to user %s.', profile.user_id)
            continue
        profile.planner_reminded_at = now
        profile.save(update_fields=['planner_reminded_at'])
        sent += 1
    return sent

