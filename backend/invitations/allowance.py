"""What the app may still send for an event.

Every WhatsApp or SMS message costs money, and a plan is paid for once. So a
guest gets one invitation and one reminder from the app, and an event's total
stops at its plan's limit, even when guests are deleted and others added.
Messages that fail don't count. Hosts can always message guests themselves.
"""

from __future__ import annotations

from django.db.models import F

from .models import Event, Invitation, MessageLog
from .phones import try_normalize_phone
from .plans import event_plan


def _field(is_reminder: bool) -> str:
    return 'auto_reminders_used' if is_reminder else 'auto_invites_used'


def _limit(event, is_reminder: bool) -> int | None:
    plan = event_plan(event)
    return plan.reminder_limit if is_reminder else plan.invite_limit


def remaining(event, *, is_reminder: bool = False, queued=()) -> int | None:
    """Messages left on the plan; None = no limit. `queued` are the ids of guests
    whose invitation is on its way: those not sent yet are taken off too,
    including a guest whose earlier message failed and is being tried again."""
    limit, field = _limit(event, is_reminder), _field(is_reminder)
    if limit is None:
        return None
    used = Event.objects.values_list(field, flat=True).get(pk=event.pk)
    if queued:
        waiting = list(Invitation.objects.filter(event=event, pk__in=queued))
        used += len(waiting) - len(invited(event, waiting))
    return max(limit - used, 0)


def reserve(event, *, is_reminder: bool = False) -> bool:
    """Take one message off the plan before sending it. False when none are left."""
    limit, field = _limit(event, is_reminder), _field(is_reminder)
    rows = Event.objects.filter(pk=event.pk)
    if limit is not None:
        rows = rows.filter(**{f'{field}__lt': limit})  # checked and taken in one query
    return bool(rows.update(**{field: F(field) + 1}))


def release(event_id, *, is_reminder: bool = False) -> None:
    """Give back a message that never reached the guest."""
    field = _field(is_reminder)
    Event.objects.filter(pk=event_id, **{f'{field}__gt': 0}).update(**{field: F(field) - 1})


def retake(event_id, *, is_reminder: bool = False) -> None:
    """A message reported as failed was delivered after all: count it again."""
    field = _field(is_reminder)
    Event.objects.filter(pk=event_id).update(**{field: F(field) + 1})


def invited(event, invitations) -> set:
    """Ids of the guests the app has already sent an invitation to, at the number
    they have now. Correcting a wrong number allows one more."""
    sent = set(
        MessageLog.objects.filter(event=event, is_reminder=False, invitation__in=[i.pk for i in invitations])
        .exclude(status=MessageLog.Status.FAILED).values_list('invitation_id', 'to')
    )
    return {i.pk for i in invitations if (i.pk, try_normalize_phone(i.phone_number)) in sent}


def reminded(event):
    """Ids of the guests who already had their reminder, as a subquery."""
    return (
        MessageLog.objects.filter(event=event, is_reminder=True)
        .exclude(status=MessageLog.Status.FAILED).values('invitation_id')
    )
