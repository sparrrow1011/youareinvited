"""Gate check-in: party counts, several gates, usher names, and offline sync.

Ushers' phones download a snapshot of the guest list (`snapshot`), check
guests in locally while the venue network is down, and send their check-ins
in batches when it comes back (`record_check_ins`). Each check-in carries a
client_id made on the phone, so sending the same batch twice is harmless.

Two gates can admit the same party while both are offline. Those arrivals
are kept, since the people are already inside, and the invitation is
flagged as over its party size.
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import timedelta

from django.contrib.auth.models import User
from django.core import signing
from django.db import transaction
from django.db.models import Count, F, Q, Sum
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework import status
from rest_framework.response import Response

from . import access
from .models import MAX_GATES_PER_EVENT, MAX_PARTY_SIZE, CheckIn, Event, Gate, Invitation
from .plans import event_plan

SECURITY_TOKEN_SALT = 'security-checkin'
SECURITY_TOKEN_MAX_AGE = 60 * 60 * 24  # 24 hours: a whole event day
MAX_BATCH = 200
# Phones with a wrong clock: anything further ahead than this is treated as now.
CLOCK_SKEW = timedelta(minutes=5)


@dataclass(frozen=True)
class GateActor:
    """Who is checking guests in: a signed-in team member, or someone on the PIN link."""

    event: Event
    user: User | None

    def usher_name(self, typed: str = '') -> str:
        if self.user is not None:
            full = self.user.get_full_name().strip()
            return (full or self.user.email or self.user.username)[:80]
        return (typed or '').strip()[:80]


def make_gate_token(event: Event, user: User | None = None) -> str:
    payload = {'event_id': str(event.id), 'organizer_id': event.owner_id}
    if user is not None:
        payload['user_id'] = user.id
    return signing.dumps(payload, salt=SECURITY_TOKEN_SALT)


def authenticate_gate(request, event_id) -> GateActor | Response:
    """The X-Security-Token header (PIN link or a team member's gate token),
    or a signed-in user with any role on the event. Returns an error Response
    when neither is valid."""
    token = request.headers.get('X-Security-Token')
    if token:
        try:
            payload = signing.loads(token, salt=SECURITY_TOKEN_SALT, max_age=SECURITY_TOKEN_MAX_AGE)
        except signing.SignatureExpired:
            return Response({'detail': 'Security session expired. Please re-enter PIN.'}, status=status.HTTP_401_UNAUTHORIZED)
        except signing.BadSignature:
            return Response({'detail': 'Invalid security token.'}, status=status.HTTP_401_UNAUTHORIZED)
        if str(payload.get('event_id')) != str(event_id):
            return Response({'detail': 'Token scoped to wrong event.'}, status=status.HTTP_403_FORBIDDEN)
        event = get_object_or_404(Event.objects.select_related('owner__profile', 'plan_tier'), pk=event_id)
        user = None
        if payload.get('user_id'):
            user = User.objects.filter(pk=payload['user_id']).first()
            # Someone removed from the team loses their gate token too.
            if user is not None and not access.can_check_in(event, user):
                return Response({'detail': 'You are no longer on this event\'s team.'}, status=status.HTTP_403_FORBIDDEN)
        return GateActor(event, user)

    if request.user and request.user.is_authenticated:
        event = get_object_or_404(Event.objects.select_related('owner__profile', 'plan_tier'), pk=event_id)
        if not access.can_check_in(event, request.user):
            return Response({'detail': 'Not your event.'}, status=status.HTTP_403_FORBIDDEN)
        return GateActor(event, request.user)

    return Response({'detail': 'Authentication required.'}, status=status.HTTP_401_UNAUTHORIZED)


# ── Reading ──────────────────────────────────────────────────────────────────

def _rsvp(invitation: Invitation) -> str | None:
    if invitation.rsvp_responded_at is None:
        return None
    return 'yes' if invitation.rsvp_attending else 'no'


def guest_state(invitation: Invitation) -> dict:
    return {
        'id': str(invitation.id),
        # A celebration guest's QR holds this id; every gate in the celebration accepts it.
        'celebration_guest_id': str(invitation.celebration_guest_id) if invitation.celebration_guest_id else None,
        'name': invitation.name,
        'seat_number': invitation.seat_number,
        'table_number': invitation.table_number,
        'tag': invitation.tag,
        'group_label': invitation.group_label,
        'party_size': invitation.party_size,
        'arrived_count': invitation.arrived_count,
        'over_by': max(invitation.arrived_count - invitation.party_size, 0),
        'rsvp': _rsvp(invitation),
        'rsvp_guest_count': invitation.rsvp_guest_count,
    }


def gates_for(event: Event) -> list[dict]:
    return [{'id': gate.id, 'name': gate.name} for gate in event.gates.all()]


def totals(event: Event) -> dict:
    invitations = Invitation.objects.filter(event=event)
    summary = invitations.aggregate(
        invitations=Count('id'),
        expected_people=Sum('party_size'),
        arrived_people=Sum('arrived_count'),
        parties_arrived=Count('id', filter=Q(arrived_count__gt=0)),
        parties_over=Count('id', filter=Q(arrived_count__gt=F('party_size'))),
    )
    by_gate = (
        CheckIn.objects.filter(event=event)
        .values('gate_id', 'gate_name')
        .annotate(people=Sum('count'))
        .order_by('-people')
    )
    by_table = (
        invitations.exclude(table_number='')
        .values('table_number')
        .annotate(expected=Sum('party_size'), arrived=Sum('arrived_count'))
        .order_by('table_number')
    )
    return {
        'invitations': summary['invitations'] or 0,
        'expected_people': summary['expected_people'] or 0,
        'arrived_people': summary['arrived_people'] or 0,
        'parties_arrived': summary['parties_arrived'] or 0,
        'parties_over': summary['parties_over'] or 0,
        'by_gate': [
            {'gate_id': row['gate_id'], 'name': row['gate_name'] or 'Unnamed gate', 'people': row['people'] or 0}
            for row in by_gate
        ],
        'by_table': [
            {'table': row['table_number'], 'expected': row['expected'] or 0, 'arrived': row['arrived'] or 0}
            for row in by_table
        ],
    }


def snapshot(event: Event) -> dict:
    """Everything a gate phone needs to keep working with no network."""
    guests = Invitation.objects.filter(event=event).order_by('name')
    return {
        'event': {'id': str(event.id), 'name': event.name, 'date': str(event.date)},
        'gates': gates_for(event),
        'multiple_gates': event_plan(event).multiple_gates,
        'guests': [guest_state(invitation) for invitation in guests.iterator()],
        'totals': totals(event),
        'server_time': timezone.now().isoformat(),
    }


# ── Writing ──────────────────────────────────────────────────────────────────

class CheckInError(ValueError):
    pass


def _parse_item(item, event: Event) -> dict:
    if not isinstance(item, dict):
        raise CheckInError('Each check-in must be an object.')
    try:
        client_id = uuid.UUID(str(item.get('client_id')))
    except (TypeError, ValueError):
        raise CheckInError('client_id must be a UUID.')
    try:
        invitation_id = uuid.UUID(str(item.get('invitation_id')))
    except (TypeError, ValueError):
        raise CheckInError('invitation_id must be a UUID.')
    try:
        count = int(item.get('count', 1))
    except (TypeError, ValueError):
        raise CheckInError('count must be a number.')
    if not 1 <= count <= MAX_PARTY_SIZE:
        raise CheckInError(f'count must be between 1 and {MAX_PARTY_SIZE}.')

    now = timezone.now()
    scanned_at = parse_datetime(str(item.get('scanned_at') or '')) or now
    if timezone.is_naive(scanned_at):
        scanned_at = timezone.make_aware(scanned_at)
    if scanned_at > now + CLOCK_SKEW:
        scanned_at = now

    gate = None
    if item.get('gate_id') not in (None, ''):
        # A gate deleted while the phone was offline: keep the arrival, gate unknown.
        gate = Gate.objects.filter(event=event, pk=item.get('gate_id')).first()

    return {
        'client_id': client_id,
        'invitation_id': invitation_id,
        'count': count,
        'scanned_at': scanned_at,
        'gate': gate,
        'usher_name': str(item.get('usher_name') or ''),
    }


def _apply(event: Event, actor: GateActor, parsed: dict) -> dict:
    existing = CheckIn.objects.filter(client_id=parsed['client_id']).select_related('invitation').first()
    if existing is not None:
        if existing.event_id != event.id:
            raise CheckInError('That check-in belongs to another event.')
        return {'status': 'duplicate', 'guest': guest_state(existing.invitation)}

    with transaction.atomic():
        invitation = (
            Invitation.objects.select_for_update()
            .filter(pk=parsed['invitation_id'], event=event)
            .first()
        )
        if invitation is None:
            return {'status': 'not_found'}
        CheckIn.objects.create(
            event=event,
            invitation=invitation,
            gate=parsed['gate'],
            gate_name=parsed['gate'].name if parsed['gate'] else '',
            count=parsed['count'],
            user=actor.user,
            usher_name=actor.usher_name(parsed['usher_name']),
            client_id=parsed['client_id'],
            scanned_at=parsed['scanned_at'],
        )
        invitation.arrived_count += parsed['count']
        invitation.checked_in = True
        if invitation.checked_in_at is None or parsed['scanned_at'] < invitation.checked_in_at:
            invitation.checked_in_at = parsed['scanned_at']
        invitation.save(update_fields=['arrived_count', 'checked_in', 'checked_in_at', 'updated_at'])
    return {'status': 'ok', 'guest': guest_state(invitation)}


def record_check_ins(event: Event, actor: GateActor, items) -> list[dict]:
    """Record a batch of check-ins from a gate phone. Each result says ok,
    duplicate (already recorded: a resend), not_found (guest deleted) or error."""
    if not isinstance(items, list):
        raise CheckInError('check_ins must be a list.')
    if len(items) > MAX_BATCH:
        raise CheckInError(f'Send at most {MAX_BATCH} check-ins at a time.')
    results = []
    for item in items:
        client_id = item.get('client_id') if isinstance(item, dict) else None
        try:
            parsed = _parse_item(item, event)
            result = _apply(event, actor, parsed)
        except CheckInError as error:
            result = {'status': 'error', 'detail': str(error)}
        results.append({'client_id': client_id, **result})
    return results


def undo_check_in(event: Event, client_id) -> Invitation | None:
    """Take back one check-in (an usher's mis-tap). Returns the invitation, or None if not found."""
    try:
        client_id = uuid.UUID(str(client_id))
    except (TypeError, ValueError):
        return None
    with transaction.atomic():
        check_in = CheckIn.objects.select_for_update().filter(event=event, client_id=client_id).first()
        if check_in is None:
            return None
        invitation = Invitation.objects.select_for_update().get(pk=check_in.invitation_id)
        check_in.delete()
        _recount(invitation)
    return invitation


def reset_arrivals(invitation: Invitation) -> None:
    """Clear every check-in for an invitation (staff undo)."""
    with transaction.atomic():
        CheckIn.objects.filter(invitation=invitation).delete()
        _recount(invitation)


def _recount(invitation: Invitation) -> None:
    remaining = CheckIn.objects.filter(invitation=invitation)
    invitation.arrived_count = remaining.aggregate(total=Sum('count'))['total'] or 0
    first = remaining.order_by('scanned_at').values_list('scanned_at', flat=True).first()
    invitation.checked_in = invitation.arrived_count > 0
    invitation.checked_in_at = first
    invitation.save(update_fields=['arrived_count', 'checked_in', 'checked_in_at', 'updated_at'])


# ── Gates (host side) ────────────────────────────────────────────────────────

class GateError(ValueError):
    def __init__(self, message: str, code: str = 'invalid', http_status: int = 400):
        super().__init__(message)
        self.code = code
        self.http_status = http_status


def _clean_name(name) -> str:
    name = ' '.join(str(name or '').split())[:60]
    if not name:
        raise GateError('Give the gate a name, like "Main gate" or "VIP".')
    return name


def create_gate(event: Event, name) -> Gate:
    name = _clean_name(name)
    existing = event.gates.count()
    # The first named gate is free (it just names the one gate); more need a paid plan.
    if existing >= 1 and not event_plan(event).multiple_gates:
        raise GateError('Several gates come with a paid plan.', code='upgrade_required', http_status=402)
    if existing >= MAX_GATES_PER_EVENT:
        raise GateError(f'An event can have up to {MAX_GATES_PER_EVENT} gates.')
    if event.gates.filter(name__iexact=name).exists():
        raise GateError('There is already a gate with that name.')
    return Gate.objects.create(event=event, name=name)


def rename_gate(gate: Gate, name) -> Gate:
    name = _clean_name(name)
    if gate.event.gates.filter(name__iexact=name).exclude(pk=gate.pk).exists():
        raise GateError('There is already a gate with that name.')
    gate.name = name
    gate.save(update_fields=['name'])
    CheckIn.objects.filter(gate=gate).update(gate_name=name)
    return gate


def gates_payload(event: Event) -> dict:
    return {
        'gates': gates_for(event),
        'multiple_gates': event_plan(event).multiple_gates,
        'max_gates': MAX_GATES_PER_EVENT,
        'totals': totals(event),
    }
