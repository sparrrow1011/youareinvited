"""Event team: invite links, members and roles.

The owner creates an invite link for a role and shares it (usually on WhatsApp).
Whoever opens it signs in and accepts; the link then stops working. Only the
owner manages the team; co-hosts and planners can see it; anyone can leave.
"""

from __future__ import annotations

from django.conf import settings
from django.db import IntegrityError, transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers, status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response

from . import access
from .models import MEMBER_ROLE_CHOICES, Event, EventInvite, EventMember, EventRole

MAX_PENDING_INVITES = 20


def _display_name(user) -> str:
    if user is None:
        return ''
    full_name = user.get_full_name().strip()
    return full_name or user.email or user.username


def public_host_name(user) -> str:
    """The host's name as guests see it: their full name or brand name, never
    their email address (guest pages are public). '' when neither is set."""
    if user is None:
        return ''
    full_name = user.get_full_name().strip()
    if full_name:
        return full_name
    profile = getattr(user, 'profile', None)
    return (getattr(profile, 'brand_name', '') or '').strip()


def invite_url(invite: EventInvite) -> str:
    return f"{settings.FRONTEND_URL.rstrip('/')}/join/{invite.token}"


class MemberSerializer(serializers.ModelSerializer):
    name = serializers.SerializerMethodField()
    email = serializers.EmailField(source='user.email', read_only=True)
    user_id = serializers.IntegerField(source='user.id', read_only=True)

    class Meta:
        model = EventMember
        fields = ['id', 'user_id', 'name', 'email', 'role', 'created_at']

    def get_name(self, obj):
        return _display_name(obj.user)


class InviteSerializer(serializers.ModelSerializer):
    url = serializers.SerializerMethodField()
    status = serializers.CharField(read_only=True)

    class Meta:
        model = EventInvite
        fields = ['id', 'role', 'label', 'url', 'status', 'created_at', 'expires_at']

    def get_url(self, obj):
        return invite_url(obj)


class CreateInviteSerializer(serializers.Serializer):
    role = serializers.ChoiceField(choices=MEMBER_ROLE_CHOICES)
    label = serializers.CharField(max_length=100, required=False, allow_blank=True, default='')


class ChangeRoleSerializer(serializers.Serializer):
    role = serializers.ChoiceField(choices=MEMBER_ROLE_CHOICES)


def _gone(invite: EventInvite) -> Response:
    messages = {
        'accepted': 'This invite link has already been used.',
        'revoked': 'This invite link was cancelled by the host.',
        'expired': 'This invite link has expired. Ask the host for a new one.',
    }
    return Response(
        {'detail': messages[invite.status], 'code': f'invite_{invite.status}'},
        status=status.HTTP_410_GONE,
    )


def _forbidden(detail: str) -> Response:
    return Response({'detail': detail}, status=status.HTTP_403_FORBIDDEN)


def team(request, event: Event) -> Response:
    """GET /api/events/{id}/members/ — the owner, members and (for the owner) open invite links."""
    if not access.can_manage(event, request.user):
        return _forbidden('Only hosts can see the team.')
    members = event.members.select_related('user').all()
    payload = {
        'owner': {
            'user_id': event.owner_id,
            'name': _display_name(event.owner),
            'email': event.owner.email,
            'role': EventRole.OWNER.value,
        },
        'members': MemberSerializer(members, many=True).data,
        'can_manage_team': access.is_owner(event, request.user),
        'invites': [],
    }
    if access.is_owner(event, request.user):
        pending = event.member_invites.filter(
            accepted_at__isnull=True, revoked_at__isnull=True, expires_at__gt=timezone.now(),
        )
        payload['invites'] = InviteSerializer(pending, many=True).data
    return Response(payload)


def create_invite(request, event: Event) -> Response:
    """POST /api/events/{id}/invites/ {role, label} — owner only."""
    if not access.is_owner(event, request.user):
        return _forbidden('Only the event owner can invite people.')
    serializer = CreateInviteSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    pending = event.member_invites.filter(
        accepted_at__isnull=True, revoked_at__isnull=True, expires_at__gt=timezone.now(),
    ).count()
    if pending >= MAX_PENDING_INVITES:
        return Response(
            {'detail': f'This event already has {MAX_PENDING_INVITES} unused invite links. Cancel some first.'},
            status=status.HTTP_400_BAD_REQUEST,
        )
    invite = EventInvite.objects.create(
        event=event,
        role=serializer.validated_data['role'],
        label=serializer.validated_data['label'].strip(),
        created_by=request.user,
    )
    return Response(InviteSerializer(invite).data, status=status.HTTP_201_CREATED)


def revoke_invite(request, event: Event, invite_id) -> Response:
    """DELETE /api/events/{id}/invites/{invite_id}/ — owner only."""
    if not access.is_owner(event, request.user):
        return _forbidden('Only the event owner can cancel invite links.')
    invite = get_object_or_404(EventInvite, pk=invite_id, event=event)
    if invite.accepted_at is None and invite.revoked_at is None:
        invite.revoked_at = timezone.now()
        invite.save(update_fields=['revoked_at'])
    return Response(status=status.HTTP_204_NO_CONTENT)


def change_member(request, event: Event, member_id) -> Response:
    """PATCH changes a member's role (owner only); DELETE removes them (owner, or the member leaving)."""
    member = get_object_or_404(EventMember.objects.select_related('user'), pk=member_id, event=event)
    owner = access.is_owner(event, request.user)

    if request.method == 'DELETE':
        if not owner and member.user_id != request.user.id:
            return _forbidden('Only the event owner can remove people.')
        member.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    if not owner:
        return _forbidden('Only the event owner can change roles.')
    serializer = ChangeRoleSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    member.role = serializer.validated_data['role']
    member.save(update_fields=['role'])
    return Response(MemberSerializer(member).data)


def _invite_preview(invite: EventInvite) -> dict:
    if invite.celebration_id:
        celebration = invite.celebration
        events = celebration.events.order_by('date', 'start_time')
        return {
            'celebration': {
                'id': str(celebration.id),
                'name': celebration.name,
                'events': [{'id': str(e.id), 'name': e.name, 'date': e.date} for e in events],
            },
            'role': invite.role,
            'invited_by': _display_name(invite.created_by),
            'status': invite.status,
        }
    event = invite.event
    return {
        'event': {'id': str(event.id), 'name': event.name, 'date': event.date},
        'role': invite.role,
        'invited_by': _display_name(invite.created_by),
        'status': invite.status,
    }


@api_view(['GET'])
@permission_classes([AllowAny])
def invite_detail(request, token):
    """GET /api/member-invites/{token}/ — what the link is for, shown before signing in."""
    invite = get_object_or_404(
        EventInvite.objects.select_related('event', 'celebration', 'created_by'), token=token,
    )
    payload = _invite_preview(invite)
    if request.user.is_authenticated:
        payload['your_role'] = (
            access.celebration_role(invite.celebration, request.user) if invite.celebration_id
            else access.role_for(invite.event, request.user)
        )
    return Response(payload)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def accept_invite(request, token):
    """POST /api/member-invites/{token}/accept/ — join the event with the link's role."""
    with transaction.atomic():
        invite = get_object_or_404(
            # Lock only the invite row: PostgreSQL can't lock the nullable side of the
            # outer joins that select_related adds for event/celebration.
            EventInvite.objects.select_for_update(of=('self',)).select_related('event', 'celebration', 'created_by'),
            token=token,
        )
        if invite.celebration_id:
            if invite.status != 'pending' and access.celebration_role(invite.celebration, request.user) is None:
                return _gone(invite)
            from .celebrations import join_celebration  # avoids a circular import

            return join_celebration(invite, request.user)
        event = invite.event
        existing_role = access.role_for(event, request.user)
        if existing_role is not None:
            # Already on the team (or the owner): don't use up the link.
            return Response(
                {'detail': 'You are already part of this event.', 'code': 'already_member',
                 'event_id': str(event.id), 'role': existing_role},
                status=status.HTTP_200_OK,
            )
        if invite.status != 'pending':
            return _gone(invite)
        try:
            with transaction.atomic():
                EventMember.objects.create(
                    event=event, user=request.user, role=invite.role, added_by=invite.created_by,
                )
        except IntegrityError:
            # Joined through another link at the same moment.
            return Response(
                {'detail': 'You are already part of this event.', 'code': 'already_member',
                 'event_id': str(event.id)},
                status=status.HTTP_200_OK,
            )
        invite.accepted_by = request.user
        invite.accepted_at = timezone.now()
        invite.save(update_fields=['accepted_by', 'accepted_at'])
        if invite.role == EventRole.PLANNER:
            from .planner import on_event_joined  # avoids a circular import
            on_event_joined(event, request.user)

    return Response(
        {'detail': 'You joined the event.', 'code': 'joined', 'event_id': str(event.id), 'role': invite.role},
        status=status.HTTP_201_CREATED,
    )
