"""Who can do what on an event. Every event permission check goes through here.

Roles:
  owner    Event.owner. Everything, including deleting the event and managing the team.
  co_host  Runs the event: details, guests, sending, analytics, upgrades.
  planner  Same as co_host for now; the planner workspace (roadmap 2.6) builds on it.
  usher    Gate only: sees the guest list and checks guests in.
"""

from __future__ import annotations

from django.db.models import IntegerField, OuterRef, Q, QuerySet, Subquery, Value

from .models import Event, EventMember, EventRole

MANAGER_ROLES = frozenset({EventRole.OWNER.value, EventRole.CO_HOST.value, EventRole.PLANNER.value})
ALL_ROLES = frozenset(role.value for role in EventRole)


def role_for(event: Event, user) -> str | None:
    """The user's role on this event, or None if they have no access."""
    if not user or not user.is_authenticated:
        return None
    if event.owner_id == user.id:
        return EventRole.OWNER.value
    # with_roles() precomputes this for lists, so each event needs no extra query.
    annotated_for = getattr(event, 'member_role_user_id', None)
    if annotated_for == user.id:
        return event.my_member_role
    cache = getattr(event, '_role_cache', None)
    if cache is None:
        cache = event._role_cache = {}
    if user.id not in cache:
        cache[user.id] = (
            EventMember.objects.filter(event=event, user=user).values_list('role', flat=True).first()
        )
    return cache[user.id]


def events_for(user, roles=ALL_ROLES) -> QuerySet[Event]:
    """Events where the user has one of these roles."""
    if not user or not user.is_authenticated:
        return Event.objects.none()
    member_roles = [role for role in roles if role != EventRole.OWNER.value]
    condition = Q(members__user=user, members__role__in=member_roles) if member_roles else Q(pk__in=[])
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
