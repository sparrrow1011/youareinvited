"""Celebrations (roadmap 2.1): several events that belong together.

A celebration has one guest list and one team for all its events:

- Each CelebrationGuest is ticked for the events they're invited to. A ticked
  event gets an ordinary Invitation (linked back to the guest), so check-in,
  reminders, sending and plan limits keep working per event.
- The guest gets one link (/c/<guest id>) listing all their events, and one QR
  code that every gate in the celebration accepts.
- A CelebrationMember has their role on every event in the celebration.
- Each event still pays for its own plan.
"""

from __future__ import annotations

from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction
from django.db.models import Count, IntegerField, OuterRef, Q, Subquery, Sum, Value
from django.db.models.functions import Coalesce
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers, status, viewsets
from rest_framework.decorators import action, api_view, permission_classes, throttle_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle

from . import access, privacy
from . import tasks as jobs
from .members import InviteSerializer, MAX_PENDING_INVITES, _display_name
from .models import (
    MAX_PARTY_SIZE, MEMBER_ROLE_CHOICES, AsoEbiOrder, Celebration, Gift, GiftPage, CelebrationGuest, CelebrationMember,
    Event, EventInvite, EventRole, Invitation,
)
from .phones import InvalidPhoneNumber, digits_only, normalize_phone
from .plans import check_guest_limit


def _error(detail: str, code: str, http_status=status.HTTP_400_BAD_REQUEST, **extra) -> Response:
    return Response({'detail': detail, 'code': code, **extra}, status=http_status)


def _forbidden(detail: str) -> Response:
    return _error(detail, 'forbidden', status.HTTP_403_FORBIDDEN)


# Serializers ---------------------------------------------------------------


def _count(queryset, field='pk'):
    return Coalesce(Subquery(
        queryset.values('event').annotate(total=Count(field)).values('total')[:1],
        output_field=IntegerField(),
    ), Value(0))


def events_with_counts(celebration: Celebration):
    """The celebration's events, each with its guest, RSVP and arrival numbers."""
    outer = OuterRef('pk')
    invitations = Invitation.objects.filter(event=outer)
    return celebration.events.annotate(
        invited=_count(invitations),
        rsvp_yes=_count(invitations.filter(rsvp_responded_at__isnull=False, rsvp_attending=True)),
        rsvp_no=_count(invitations.filter(rsvp_responded_at__isnull=False, rsvp_attending=False)),
        arrived=Coalesce(Subquery(
            invitations.values('event').annotate(total=Sum('arrived_count')).values('total')[:1],
            output_field=IntegerField(),
        ), Value(0)),
    ).order_by('date', 'start_time', 'created_at')


def _event_summary(event: Event) -> dict:
    return {
        'id': str(event.id),
        'name': event.name,
        'date': event.date,
        'start_time': event.start_time,
        'venue_name': event.venue_name,
        'theme': event.theme,
        'invited': getattr(event, 'invited', 0),
        'rsvp_yes': getattr(event, 'rsvp_yes', 0),
        'rsvp_no': getattr(event, 'rsvp_no', 0),
        'arrived': getattr(event, 'arrived', 0),
    }


class CelebrationSerializer(serializers.ModelSerializer):
    class Meta:
        model = Celebration
        fields = ['id', 'name', 'description', 'look_event', 'guest_consent_at', 'created_at']
        read_only_fields = ['id', 'guest_consent_at', 'created_at']

    def validate_name(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError('Give the celebration a name.')
        return value

    def validate_look_event(self, value):
        # Only one of this celebration's own events can dress its guest page.
        if value is not None and (self.instance is None or value.celebration_id != self.instance.pk):
            raise serializers.ValidationError('Pick one of the events in this celebration.')
        return value


def celebration_payload(celebration: Celebration, user, with_events: bool = True) -> dict:
    data = CelebrationSerializer(celebration).data
    data['owner_name'] = _display_name(celebration.owner)
    data['my_role'] = access.celebration_role(celebration, user)
    data['guest_count'] = celebration.guests.count()
    if with_events:
        data['events'] = [_event_summary(event) for event in events_with_counts(celebration)]
    else:
        data['events'] = [
            {'id': str(e.id), 'name': e.name, 'date': e.date}
            for e in celebration.events.order_by('date', 'start_time', 'created_at')
        ]
    return data


def _rsvp(invitation: Invitation) -> str | None:
    if invitation.rsvp_responded_at is None:
        return None
    return 'yes' if invitation.rsvp_attending else 'no'


def guest_payload(guest: CelebrationGuest) -> dict:
    return {
        'id': str(guest.id),
        'name': guest.name,
        'phone_number': guest.phone_number,
        'party_size': guest.party_size,
        'details_removed_at': guest.details_removed_at,
        # Keyed by event id: what each ticked event holds for this guest.
        'events': {
            str(inv.event_id): {
                'invitation_id': str(inv.id),
                'rsvp': _rsvp(inv),
                'arrived_count': inv.arrived_count,
            }
            for inv in guest.invitations.all()
        },
    }


class GuestInputSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=200, required=False)
    phone_number = serializers.CharField(max_length=40, required=False, allow_blank=True, allow_null=True)
    party_size = serializers.IntegerField(min_value=1, max_value=MAX_PARTY_SIZE, required=False)
    events = serializers.ListField(child=serializers.UUIDField(), required=False)

    def validate_name(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError('Name is required.')
        return value

    def validate_phone_number(self, value):
        if not value or not value.strip():
            return ''
        try:
            return normalize_phone(value)
        except InvalidPhoneNumber as exc:
            raise serializers.ValidationError(str(exc)) from exc


class CreateInviteSerializer(serializers.Serializer):
    role = serializers.ChoiceField(choices=MEMBER_ROLE_CHOICES)
    label = serializers.CharField(max_length=100, required=False, allow_blank=True, default='')


# Guest list logic ------------------------------------------------------------


class GuestSyncError(Exception):
    def __init__(self, response: Response):
        self.response = response


def _queue_images(event_ids) -> None:
    """Generate QR/e-invite images for new invitations, as the CSV import does."""
    if not jobs.uses_job_queue():
        return  # inline mode: the event page generates them when opened
    for event_id in set(event_ids):
        if not jobs.has_queued_job(jobs.generate_event_images, event_id):
            transaction.on_commit(lambda eid=str(event_id): jobs.generate_event_images.enqueue(event_id=eid))


def set_guest_events(guest: CelebrationGuest, event_ids, user) -> None:
    """Tick exactly these events for the guest: invite them to new ones and
    remove them from unticked ones. Raises GuestSyncError with the reason."""
    celebration = guest.celebration
    wanted = {str(eid) for eid in event_ids}
    events = {str(e.id): e for e in celebration.events.all()}
    unknown = wanted - events.keys()
    if unknown:
        raise GuestSyncError(_error('That event is not part of this celebration.', 'unknown_event'))

    current = {str(inv.event_id): inv for inv in guest.invitations.all()}
    to_add = [events[eid] for eid in wanted - current.keys()]
    to_remove = [current[eid] for eid in current.keys() - wanted]

    arrived = [inv for inv in to_remove if inv.arrived_count > 0]
    if arrived:
        raise GuestSyncError(_error(
            f'{guest.name} has already arrived at {arrived[0].event.name}, so they stay on that list.',
            'guest_already_arrived',
        ))
    for event in to_add:
        limit_check = check_guest_limit(event, 1)
        if not limit_check.allowed:
            data = limit_check.error_response_data()
            data['detail'] = f'{event.name}: {data["detail"]}'
            data['event_id'] = str(event.id)
            raise GuestSyncError(Response(data, status=status.HTTP_402_PAYMENT_REQUIRED))

    # Checked before unticking, in case the removal was on an invitation being dropped.
    if to_add and not guest.details_removed_at and details_removed(guest):
        privacy.remove_celebration_guest_details(guest)
    for invitation in to_remove:
        invitation.delete()
    for event in to_add:
        # The celebration's consent covers its events (checked before we get here).
        privacy.record_guest_consent(event, user)
        invitation = Invitation(
            event=event,
            celebration_guest=guest,
            name=guest.name,
            phone_number=(guest.phone_number or None) if not guest.details_removed_at else None,
            party_size=guest.party_size,
            details_removed_at=guest.details_removed_at,
        )
        invitation._skip_image_generation = True
        invitation.save()
    _queue_images(event.id for event in to_add)


def details_removed(guest: CelebrationGuest) -> bool:
    """True if the guest removed their details, on the shared page or on any one
    of their invitations."""
    return bool(guest.details_removed_at) or guest.invitations.filter(details_removed_at__isnull=False).exists()


def update_guest_details(guest: CelebrationGuest, data: dict) -> None:
    """Change the guest's name, number or party size, on the guest and every invitation."""
    fields = []
    if 'name' in data:
        guest.name = data['name']
        fields.append('name')
    if 'phone_number' in data:
        if data['phone_number'] and details_removed(guest):
            raise GuestSyncError(_error(
                'This guest removed their details. Their phone number can\'t be added back.',
                'details_removed',
            ))
        guest.phone_number = data['phone_number']
        fields.append('phone_number')
    if 'party_size' in data:
        guest.party_size = data['party_size']
        fields.append('party_size')
    if not fields:
        return
    guest.save(update_fields=fields)
    updates = {}
    if 'name' in fields:
        updates['name'] = guest.name
    if 'phone_number' in fields:
        updates['phone_number'] = guest.phone_number or None
    if 'party_size' in fields:
        updates['party_size'] = guest.party_size
    if updates:
        updates['updated_at'] = timezone.now()
        guest.invitations.update(**updates)


def import_event_guests(celebration: Celebration, event: Event) -> dict:
    """Put an event's existing guests on the celebration list. A guest whose
    phone number (or, without one, exact name) is already on the list is linked
    to that person instead of added twice."""
    guests = list(celebration.guests.prefetch_related('invitations'))
    by_phone = {digits_only(g.phone_number): g for g in guests if g.phone_number}
    by_name: dict[str, list[CelebrationGuest]] = {}
    for g in guests:
        by_name.setdefault(g.name.strip().lower(), []).append(g)
    in_event = {
        inv.celebration_guest_id for inv in event.invitations.exclude(celebration_guest=None)
    }

    linked = created = 0
    for invitation in event.invitations.filter(celebration_guest=None).order_by('created_at'):
        match = None
        phone = digits_only(invitation.phone_number)
        if phone and phone in by_phone:
            match = by_phone[phone]
        elif not phone:
            match = next(
                (g for g in by_name.get(invitation.name.strip().lower(), [])
                 if not g.phone_number and g.id not in in_event),
                None,
            )
        if match is not None and match.id in in_event:
            match = None  # already has an invitation for this event: keep them apart
        if match is None:
            match = CelebrationGuest.objects.create(
                celebration=celebration,
                name=invitation.name,
                phone_number=invitation.phone_number or '',
                party_size=invitation.party_size,
                details_removed_at=invitation.details_removed_at,
            )
            created += 1
            if phone:
                by_phone[phone] = match
            by_name.setdefault(match.name.strip().lower(), []).append(match)
        else:
            linked += 1
        invitation.celebration_guest = match
        invitation.save(update_fields=['celebration_guest'])
        if invitation.details_removed_at and not match.details_removed_at:
            # They removed their details on this event: honour it on the shared guest.
            privacy.remove_celebration_guest_details(match)
            by_phone = {k: v for k, v in by_phone.items() if v.id != match.id}
        in_event.add(match.id)
    return {'created': created, 'linked': linked}


# Views -------------------------------------------------------------------


class CelebrationViewSet(viewsets.GenericViewSet):
    permission_classes = [IsAuthenticated]
    serializer_class = CelebrationSerializer

    def get_queryset(self):
        return access.celebrations_for(self.request.user).select_related('owner')

    def _get(self, pk, manage=True, owner=False) -> Celebration | Response:
        celebration = get_object_or_404(self.get_queryset(), pk=pk)
        if owner and not access.is_celebration_owner(celebration, self.request.user):
            return _forbidden('Only the celebration owner can do that.')
        if manage and not access.can_manage_celebration(celebration, self.request.user):
            return _forbidden('Only hosts can do that.')
        return celebration

    # Celebration ------------------------------------------------------------

    def list(self, request):
        celebrations = self.get_queryset().prefetch_related('events')
        return Response([celebration_payload(c, request.user, with_events=False) for c in celebrations])

    def create(self, request):
        serializer = CelebrationSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        celebration = serializer.save(owner=request.user)
        return Response(celebration_payload(celebration, request.user), status=status.HTTP_201_CREATED)

    def retrieve(self, request, pk=None):
        celebration = self._get(pk, manage=False)
        if isinstance(celebration, Response):
            return celebration
        return Response(celebration_payload(celebration, request.user))

    def partial_update(self, request, pk=None):
        celebration = self._get(pk)
        if isinstance(celebration, Response):
            return celebration
        serializer = CelebrationSerializer(celebration, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(celebration_payload(celebration, request.user))

    def destroy(self, request, pk=None):
        """Deletes the celebration and its shared list. The events and their
        guests stay, as separate events."""
        celebration = self._get(pk, owner=True)
        if isinstance(celebration, Response):
            return celebration
        if AsoEbiOrder.objects.filter(aso_ebi__celebration=celebration).exists():
            return _error(
                'This celebration has aso-ebi orders, so it can\'t be deleted. Close the aso-ebi instead.',
                'has_aso_ebi_orders', status.HTTP_409_CONFLICT,
            )
        if Gift.objects.filter(
            Q(gift_page__celebration=celebration) | Q(gift_page__event__celebration=celebration)
        ).exists():
            return _error(
                'This celebration has gifts, so it can\'t be deleted. Close the gift page instead.',
                'has_gifts', status.HTTP_409_CONFLICT,
            )
        celebration.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    # Events -------------------------------------------------------------------

    @action(detail=True, methods=['post'])
    def events(self, request, pk=None):
        """POST {event_id} — add one of the owner's events to the celebration."""
        celebration = self._get(pk, owner=True)
        if isinstance(celebration, Response):
            return celebration
        event = Event.objects.filter(pk=request.data.get('event_id')).first()
        if event is None or event.owner_id != celebration.owner_id:
            return _error('You can only add your own events.', 'not_your_event')
        if event.celebration_id and event.celebration_id != celebration.id:
            return _error(f'{event.name} is already part of another celebration.', 'in_other_celebration')
        event.celebration = celebration
        event.save(update_fields=['celebration'])
        return Response(celebration_payload(celebration, request.user))

    @action(detail=True, methods=['delete'], url_path=r'events/(?P<event_id>[0-9a-f-]{36})')
    def remove_event(self, request, pk=None, event_id=None):
        """The event leaves the celebration and keeps its guests as its own list."""
        celebration = self._get(pk, owner=True)
        if isinstance(celebration, Response):
            return celebration
        event = get_object_or_404(celebration.events, pk=event_id)
        with transaction.atomic():
            event.invitations.update(celebration_guest=None)
            event.celebration = None
            event.save(update_fields=['celebration'])
        return Response(celebration_payload(celebration, request.user))

    # Guests -------------------------------------------------------------------

    @action(detail=True, methods=['get', 'post'])
    def guests(self, request, pk=None):
        celebration = self._get(pk)
        if isinstance(celebration, Response):
            return celebration
        if request.method == 'GET':
            guests = celebration.guests.prefetch_related('invitations')
            return Response([guest_payload(g) for g in guests])

        if celebration.guest_consent_at is None:
            return privacy.consent_required_response()
        serializer = GuestInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        if 'name' not in data:
            return Response({'name': ['Name is required.']}, status=status.HTTP_400_BAD_REQUEST)
        try:
            with transaction.atomic():
                guest = CelebrationGuest.objects.create(
                    celebration=celebration,
                    name=data['name'],
                    phone_number=data.get('phone_number') or '',
                    party_size=data.get('party_size', 1),
                )
                set_guest_events(guest, data.get('events', []), request.user)
        except GuestSyncError as exc:
            return exc.response
        guest = CelebrationGuest.objects.prefetch_related('invitations').get(pk=guest.pk)
        return Response(guest_payload(guest), status=status.HTTP_201_CREATED)

    @action(detail=True, methods=['patch', 'delete'], url_path=r'guests/(?P<guest_id>[0-9a-f-]{36})')
    def guest_detail(self, request, pk=None, guest_id=None):
        celebration = self._get(pk)
        if isinstance(celebration, Response):
            return celebration
        guest = get_object_or_404(celebration.guests, pk=guest_id)

        if request.method == 'DELETE':
            arrived = guest.invitations.filter(arrived_count__gt=0).select_related('event').first()
            if arrived:
                return _error(
                    f'{guest.name} has already arrived at {arrived.event.name}, so they can\'t be removed.',
                    'guest_already_arrived',
                )
            with transaction.atomic():
                for invitation in guest.invitations.all():
                    invitation.delete()
                guest.delete()
            return Response(status=status.HTTP_204_NO_CONTENT)

        serializer = GuestInputSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        if data.get('events') and celebration.guest_consent_at is None:
            return privacy.consent_required_response()
        try:
            with transaction.atomic():
                update_guest_details(guest, data)
                if 'events' in data:
                    set_guest_events(guest, data['events'], request.user)
        except GuestSyncError as exc:
            return exc.response
        guest = CelebrationGuest.objects.prefetch_related('invitations').get(pk=guest.pk)
        return Response(guest_payload(guest))

    @action(detail=True, methods=['post'], url_path='guests/import')
    def import_guests(self, request, pk=None):
        """POST {event_id} — put an event's existing guests on the celebration list."""
        celebration = self._get(pk)
        if isinstance(celebration, Response):
            return celebration
        event = celebration.events.filter(pk=request.data.get('event_id')).first()
        if event is None:
            return _error('That event is not part of this celebration.', 'unknown_event')
        with transaction.atomic():
            result = import_event_guests(celebration, event)
            # The host already confirmed consent for this event's guests.
            if event.guest_consent_at and celebration.guest_consent_at is None:
                celebration.guest_consent_at = event.guest_consent_at
                celebration.guest_consent_by = event.guest_consent_by
                celebration.save(update_fields=['guest_consent_at', 'guest_consent_by'])
        return Response(result)

    @action(detail=True, methods=['post'], url_path='guest-consent')
    def guest_consent(self, request, pk=None):
        celebration = self._get(pk)
        if isinstance(celebration, Response):
            return celebration
        if celebration.guest_consent_at is None:
            celebration.guest_consent_at = timezone.now()
            celebration.guest_consent_by = request.user
            celebration.save(update_fields=['guest_consent_at', 'guest_consent_by'])
        return Response({
            'guest_consent_at': celebration.guest_consent_at,
            'consent_text': privacy.GUEST_CONSENT_TEXT,
        })

    # Team ---------------------------------------------------------------------

    @action(detail=True, methods=['get'])
    def members(self, request, pk=None):
        celebration = self._get(pk)
        if isinstance(celebration, Response):
            return celebration
        is_owner = access.is_celebration_owner(celebration, request.user)
        payload = {
            'owner': {
                'user_id': celebration.owner_id,
                'name': _display_name(celebration.owner),
                'email': celebration.owner.email,
                'role': EventRole.OWNER.value,
            },
            'members': [
                {'id': m.id, 'user_id': m.user_id, 'name': _display_name(m.user), 'email': m.user.email,
                 'role': m.role, 'created_at': m.created_at}
                for m in celebration.members.select_related('user')
            ],
            'can_manage_team': is_owner,
            'invites': [],
        }
        if is_owner:
            pending = celebration.member_invites.filter(
                accepted_at__isnull=True, revoked_at__isnull=True, expires_at__gt=timezone.now(),
            )
            payload['invites'] = InviteSerializer(pending, many=True).data
        return Response(payload)

    @action(detail=True, methods=['patch', 'delete'], url_path=r'members/(?P<member_id>\d+)')
    def member_detail(self, request, pk=None, member_id=None):
        celebration = get_object_or_404(self.get_queryset(), pk=pk)
        member = get_object_or_404(celebration.members, pk=member_id)
        is_owner = access.is_celebration_owner(celebration, request.user)
        if request.method == 'DELETE':
            if not is_owner and member.user_id != request.user.id:
                return _forbidden('Only the celebration owner can remove people.')
            member.delete()
            return Response(status=status.HTTP_204_NO_CONTENT)
        if not is_owner:
            return _forbidden('Only the celebration owner can change roles.')
        role = request.data.get('role')
        if role not in dict(MEMBER_ROLE_CHOICES):
            return Response({'role': ['Choose co_host, planner or usher.']}, status=status.HTTP_400_BAD_REQUEST)
        member.role = role
        member.save(update_fields=['role'])
        return Response({'id': member.id, 'role': member.role})

    @action(detail=True, methods=['post'])
    def invites(self, request, pk=None):
        celebration = self._get(pk, owner=True)
        if isinstance(celebration, Response):
            return celebration
        serializer = CreateInviteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        pending = celebration.member_invites.filter(
            accepted_at__isnull=True, revoked_at__isnull=True, expires_at__gt=timezone.now(),
        ).count()
        if pending >= MAX_PENDING_INVITES:
            return _error(
                f'This celebration already has {MAX_PENDING_INVITES} unused invite links. Cancel some first.',
                'too_many_invites',
            )
        invite = EventInvite.objects.create(
            celebration=celebration,
            role=serializer.validated_data['role'],
            label=serializer.validated_data['label'].strip(),
            created_by=request.user,
        )
        return Response(InviteSerializer(invite).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=['delete'], url_path=r'invites/(?P<invite_id>[0-9a-f-]+)')
    def revoke_invite(self, request, pk=None, invite_id=None):
        celebration = self._get(pk, owner=True)
        if isinstance(celebration, Response):
            return celebration
        invite = get_object_or_404(EventInvite, pk=invite_id, celebration=celebration)
        if invite.accepted_at is None and invite.revoked_at is None:
            invite.revoked_at = timezone.now()
            invite.save(update_fields=['revoked_at'])
        return Response(status=status.HTTP_204_NO_CONTENT)


def join_celebration(invite: EventInvite, user) -> Response:
    """Accept a celebration invite link (called from members.accept_invite)."""
    celebration = invite.celebration
    existing = access.celebration_role(celebration, user)
    if existing is not None:
        return Response(
            {'detail': 'You are already part of this celebration.', 'code': 'already_member',
             'celebration_id': str(celebration.id), 'role': existing},
            status=status.HTTP_200_OK,
        )
    try:
        with transaction.atomic():
            CelebrationMember.objects.create(
                celebration=celebration, user=user, role=invite.role, added_by=invite.created_by,
            )
    except IntegrityError:
        return Response(
            {'detail': 'You are already part of this celebration.', 'code': 'already_member',
             'celebration_id': str(celebration.id)},
            status=status.HTTP_200_OK,
        )
    invite.accepted_by = user
    invite.accepted_at = timezone.now()
    invite.save(update_fields=['accepted_by', 'accepted_at'])
    if invite.role == EventRole.PLANNER:
        from .planner import auto_cover  # avoids a circular import
        auto_cover(user, list(celebration.events.all()))
    return Response(
        {'detail': 'You joined the celebration.', 'code': 'joined',
         'celebration_id': str(celebration.id), 'role': invite.role},
        status=status.HTTP_201_CREATED,
    )


# Public guest page -------------------------------------------------------------


def public_guest_payload(guest: CelebrationGuest, request=None) -> dict:
    from .serializers import InvitationSerializer

    celebration = guest.celebration
    invitations = {
        inv.event_id: inv
        for inv in guest.invitations.select_related('event__owner__profile').prefetch_related(
            'event__schedule_items', 'event__gift_links',
        )
    }
    events = []
    full = []
    for event in celebration.events.order_by('date', 'start_time', 'created_at'):
        invitation = invitations.get(event.id)
        if invitation is None:
            continue  # only the events this guest is invited to
        events.append({
            'event_id': str(event.id),
            'name': event.name,
            'date': event.date,
            'start_time': event.start_time,
            'venue_name': event.venue_name,
            'venue_address': event.venue_address,
            'google_maps_url': event.google_maps_url,
            'theme': event.theme,
            'invitation_id': str(invitation.id),
            'rsvp': _rsvp(invitation),
            'rsvp_guest_count': invitation.rsvp_guest_count,
            'party_size': invitation.party_size,
        })
        full.append(invitation)
    return {
        'celebration': {'name': celebration.name, 'description': celebration.description},
        'look_invitation_id': _look_invitation_id(celebration, events),
        'guest': {
            'id': str(guest.id),
            'name': guest.name,
            'party_size': guest.party_size,
            'details_removed_at': guest.details_removed_at,
        },
        'events': events,
        'aso_ebis': [
            {'id': str(aso.id), 'title': aso.title}
            for aso in celebration.aso_ebis.filter(is_open=True)
        ],
        'gift_page': _open_gift_page(celebration),
        # Each event's full guest page, so the page loads in one request (the
        # anonymous rate limit would not allow one request per event).
        'invitations': InvitationSerializer(full, many=True, context={'request': request}).data,
    }


def _look_invitation_id(celebration: Celebration, events: list[dict]) -> str | None:
    """Which of the guest's own invitations dresses their page: the host's chosen
    event if the guest is invited to it, else their first event with a theme,
    else their first event. Never an event they aren't invited to."""
    if not events:
        return None
    chosen = str(celebration.look_event_id) if celebration.look_event_id else None
    for item in events:
        if item['event_id'] == chosen:
            return item['invitation_id']
    for item in events:
        if item['theme']:
            return item['invitation_id']
    return events[0]['invitation_id']


def _open_gift_page(celebration) -> dict | None:
    page = GiftPage.objects.filter(celebration=celebration, is_open=True).first()
    if not page:
        return None
    return {
        'id': str(page.id),
        'title': page.title,
        'remembrance': celebration.events.filter(occasion='remembrance').exists(),
    }


@api_view(['GET'])
@permission_classes([AllowAny])
def public_guest(request, guest_id):
    """GET /api/celebration-guests/{id}/ — the guest's own page. The id is their key.
    ?view=<invitation id> counts a view of that event's tab."""
    guest = get_object_or_404(CelebrationGuest.objects.select_related('celebration'), pk=guest_id)
    viewed = request.query_params.get('view')
    if viewed:
        try:
            invitation = guest.invitations.filter(pk=viewed).first()
        except (ValueError, ValidationError):
            invitation = None
        if invitation:
            invitation.record_view()
    data = public_guest_payload(guest, request)
    data['open_invitation_id'] = _open_invitation_id(data['events'], request.query_params.get('e'))
    if request.query_params.get('track_view') == '1' and data['open_invitation_id'] and not viewed:
        Invitation.objects.get(pk=data['open_invitation_id']).record_view()
    return Response(data)


def _open_invitation_id(events: list[dict], wanted_event: str | None) -> str | None:
    """The tab to open first: the event the link names (?e=), else the next one
    coming up, else the last."""
    if not events:
        return None
    for item in events:
        if wanted_event and item['event_id'] == wanted_event:
            return item['invitation_id']
    today = timezone.localdate()
    for item in events:
        if item['date'] >= today:
            return item['invitation_id']
    return events[-1]['invitation_id']


@api_view(['POST'])
@permission_classes([AllowAny])
@throttle_classes([AnonRateThrottle])
def public_remove_details(request, guest_id):
    """POST /api/celebration-guests/{id}/remove-my-details/ — erase the guest's phone
    number and notes from every event in the celebration (NDPA)."""
    guest = get_object_or_404(CelebrationGuest.objects.select_related('celebration'), pk=guest_id)
    with transaction.atomic():
        privacy.remove_celebration_guest_details(guest)
    return Response(public_guest_payload(guest, request))
