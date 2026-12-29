"""Who can do what on an event. Every event permission check goes through here.

Roles:
  owner    Event.owner. Everything, including deleting the event and managing the team.
  co_host  Runs the event: details, guests, sending, analytics, upgrades.
  planner  Same as co_host, plus their planner plan (roadmap 2.6) can cover the event.
  usher    Gate only: sees the guest list and checks guests in.

A member of a celebration (CelebrationMember) has their role on every event in
it. If someone is on both the celebration and one of its events, the stronger
role wins.
"""

from __future__ import annotations

from django.db.models import IntegerField, OuterRef, Q, QuerySet, Subquery, Value

from .models import Celebration, CelebrationMember, Event, EventMember, EventRole

MANAGER_ROLES = frozenset({EventRole.OWNER.value, EventRole.CO_HOST.value, EventRole.PLANNER.value})
ALL_ROLES = frozenset(role.value for role in EventRole)
# Whose planner pass can cover an event: someone running it as owner or planner.
PLANNER_COVER_ROLES = frozenset({EventRole.OWNER.value, EventRole.PLANNER.value})

_RANK = {EventRole.USHER.value: 1, EventRole.CO_HOST.value: 2, EventRole.PLANNER.value: 2, EventRole.OWNER.value: 3}


def stronger(*roles: str | None) -> str | None:
    """The role that can do the most, ignoring None."""
    present = [role for role in roles if role]
    return max(present, key=lambda role: _RANK[role]) if present else None


def role_for(event: Event, user) -> str | None:
    """The user's role on this event, or None if they have no access."""
    if not user or not user.is_authenticated:
        return None
    if event.owner_id == user.id:
        return EventRole.OWNER.value
    # with_roles() precomputes this for lists, so each event needs no extra query.
    annotated_for = getattr(event, 'member_role_user_id', None)
    if annotated_for == user.id:
        return stronger(event.my_member_role, getattr(event, 'my_celebration_role', None))
    cache = getattr(event, '_role_cache', None)
    if cache is None:
        cache = event._role_cache = {}
    if user.id not in cache:
        event_role = EventMember.objects.filter(event=event, user=user).values_list('role', flat=True).first()
        celebration_role = None
        if event.celebration_id:
            celebration_role = (
                CelebrationMember.objects.filter(celebration_id=event.celebration_id, user=user)
                .values_list('role', flat=True).first()
            )
        cache[user.id] = stronger(event_role, celebration_role)
    return cache[user.id]


def events_for(user, roles=ALL_ROLES) -> QuerySet[Event]:
    """Events where the user has one of these roles."""
    if not user or not user.is_authenticated:
        return Event.objects.none()
    member_roles = [role for role in roles if role != EventRole.OWNER.value]
    condition = Q(pk__in=[])
    if member_roles:
        condition = Q(members__user=user, members__role__in=member_roles) | Q(
            celebration__members__user=user, celebration__members__role__in=member_roles,
        )
    if EventRole.OWNER.value in roles:
        condition |= Q(owner=user)
    # A subquery keeps the result free of duplicate rows from the members join.
    return Event.objects.filter(pk__in=Event.objects.filter(condition).values('pk'))


def with_roles(queryset: QuerySet[Event], user) -> QuerySet[Event]:
    """Adds each event's member role for this user, read by role_for()."""
    return queryset.annotate(
        member_role_user_id=Value(user.id, output_field=IntegerField()),
        my_member_role=Subquery(
            EventMember.objects.filter(event=OuterRef('pk'), user=user).values('role')[:1]
        ),
        my_celebration_role=Subquery(
            CelebrationMember.objects.filter(celebration=OuterRef('celebration'), user=user).values('role')[:1]
        ),
    )


def managed_events(user) -> QuerySet[Event]:
    """Events the user can run (owner, co-host or planner)."""
    return events_for(user, MANAGER_ROLES)


def can_view(event: Event, user) -> bool:
    return role_for(event, user) is not None


def can_manage(event: Event, user) -> bool:
    return role_for(event, user) in MANAGER_ROLES


def can_check_in(event: Event, user) -> bool:
    return role_for(event, user) in ALL_ROLES


def is_owner(event: Event, user) -> bool:
    return bool(user and user.is_authenticated and event.owner_id == user.id)


# Celebrations ------------------------------------------------------------


def celebration_role(celebration: Celebration, user) -> str | None:
    if not user or not user.is_authenticated:
        return None
    if celebration.owner_id == user.id:
        return EventRole.OWNER.value
    return (
        CelebrationMember.objects.filter(celebration=celebration, user=user)
        .values_list('role', flat=True).first()
    )


def celebrations_for(user) -> QuerySet[Celebration]:
    """Celebrations the user owns or is on the team of (any role)."""
    if not user or not user.is_authenticated:
        return Celebration.objects.none()
    ids = Celebration.objects.filter(Q(owner=user) | Q(members__user=user)).values('pk')
    return Celebration.objects.filter(pk__in=ids)


def can_manage_celebration(celebration: Celebration, user) -> bool:
    return celebration_role(celebration, user) in MANAGER_ROLES


def is_celebration_owner(celebration: Celebration, user) -> bool:
    return bool(user and user.is_authenticated and celebration.owner_id == user.id)
