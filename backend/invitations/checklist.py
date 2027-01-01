"""The event home checklist: the steps from a new event to a ready one.

Each step ticks itself from the event's real data, so it can't drift from what
the host has actually done. Optional steps can be skipped by the host.

Counts come from subqueries on the events queryset (see `with_counts`), so the
dashboard gets every event's progress in one query, not one per event.
"""
from dataclasses import dataclass
from datetime import timedelta

from django.db.models import Count, IntegerField, OuterRef, Q, Subquery, Value
from django.db.models.functions import Coalesce
from django.utils import timezone

from .models import EventInvite, EventMember, Gate, Invitation, MessageLog, Reminder
from .plans import cover_hint, event_plan

# How far back a failed message still needs the host's attention.
FAILED_MESSAGE_WINDOW = timedelta(days=14)
MAX_ATTENTION_ITEMS = 6


@dataclass(frozen=True)
class Step:
    key: str
    title: str
    optional: bool
    # Where the host does it: an event page tab, or 'upgrade' for checkout.
    tab: str


STEPS = [
    Step('details', 'Add the venue and start time', False, 'guest_app'),
    Step('design', 'Design the invitation card', False, 'design'),
    Step('guests', 'Add your guests', False, 'guests'),
    Step('send', 'Send the invitations', False, 'guests'),
    Step('reminders', 'Turn on RSVP reminders', True, 'reminders'),
    Step('team', 'Add co-hosts, a planner or ushers', True, 'team'),
    Step('gate', 'Get the gate ready', True, 'sharing'),
    Step('plan', 'Choose a plan', True, 'upgrade'),
]
STEP_KEYS = {step.key for step in STEPS}
OPTIONAL_KEYS = {step.key for step in STEPS if step.optional}


def _count(queryset):
    """Number of rows in `queryset` (already filtered on event=OuterRef('pk'))."""
    counted = queryset.order_by().values('event').annotate(n=Count('pk')).values('n')[:1]
    return Coalesce(Subquery(counted, output_field=IntegerField()), Value(0))


def with_counts(events):
    """Add the counts the checklist needs to an Event queryset."""
    outer = OuterRef('pk')
    sent = Q(whatsapp_sent_at__isnull=False) | Q(sms_sent_at__isnull=False)
    now = timezone.now()
    return events.annotate(
        may_be_covered=cover_hint(),
        cl_guests=_count(Invitation.objects.filter(event=outer)),
        cl_sent=_count(Invitation.objects.filter(sent, event=outer)),
        cl_replied=_count(Invitation.objects.filter(event=outer, rsvp_responded_at__isnull=False)),
        cl_reminders=_count(Reminder.objects.filter(
            event=outer, enabled=True, status=Reminder.Status.SCHEDULED,
        )),
        cl_members=_count(EventMember.objects.filter(event=outer)),
        cl_open_invites=_count(EventInvite.objects.filter(
            event=outer, accepted_at__isnull=True, revoked_at__isnull=True, expires_at__gt=now,
        )),
        cl_gates=_count(Gate.objects.filter(event=outer)),
        cl_failed=_count(MessageLog.objects.filter(
            event=outer, status=MessageLog.Status.FAILED, fallback_sent=False,
            created_at__gte=now - FAILED_MESSAGE_WINDOW,
        )),
    )


def _counts(event):
    """The annotated counts, computing them if `event` didn't come from with_counts()."""
    if not hasattr(event, 'cl_guests'):
        event = with_counts(type(event).objects.filter(pk=event.pk)).get()
    return event


def _step_state(step, event, plan):
    """(done, detail) for one step."""
    guests, sent = event.cl_guests, event.cl_sent
    if step.key == 'details':
        has_venue = bool(event.venue_name or event.venue_address)
        missing = [label for label, ok in (('venue', has_venue), ('start time', bool(event.start_time))) if not ok]
        return not missing, ('Add the ' + ' and '.join(missing) + ' guests will see.') if missing else ''
    if step.key == 'design':
        done = bool(event.background_image or event.theme)
        return done, '' if done else 'Upload your card design or pick a theme.'
    if step.key == 'guests':
        return guests > 0, f'{guests} guest{"" if guests == 1 else "s"} added.' if guests else 'Import a CSV or add guests one by one.'
    if step.key == 'send':
        if not guests:
            return False, 'Add guests first.'
        return sent >= guests, f'{sent} of {guests} sent.'
    if step.key == 'reminders':
        if not plan.auto_reminders:
            return False, 'Comes with a paid plan.'
        return event.cl_reminders > 0, 'One reminder goes to each guest who hasn\'t replied.'
    if step.key == 'team':
        people = event.cl_members
        if people:
            return True, f'{people} {"person" if people == 1 else "people"} on your team.'
        return event.cl_open_invites > 0, 'Invite link sent.' if event.cl_open_invites else 'Share the work with family or a planner.'
    if step.key == 'gate':
        done = bool(event.cl_gates or event.security_pin)
        return done, '' if done else 'Set a gate PIN or name your gates so ushers can check guests in.'
    if step.key == 'plan':
        if plan.is_paid:
            return True, 'Paid plan.'
        return False, f'Free covers up to {plan.guest_limit} guests, with a watermark.'
    raise ValueError(step.key)


def checklist(event):
    """Every step with its state, the progress and the next step to do."""
    event = _counts(event)
    plan = event_plan(event)
    skipped = set(event.checklist_skipped or []) & OPTIONAL_KEYS
    steps = []
    for step in STEPS:
        done, detail = _step_state(step, event, plan)
        steps.append({
            'key': step.key,
            'title': step.title,
            'detail': detail,
            'optional': step.optional,
            'tab': step.tab,
            'done': done,
            'skipped': step.key in skipped and not done,
        })

    counted = [s for s in steps if not s['skipped']]
    # Required steps come first; optional ones only once those are done.
    todo = [s for s in counted if not s['done']]
    next_step = next((s for s in todo if not s['optional']), None) or next(iter(todo), None)
    today = timezone.localdate()
    return {
        'steps': steps,
        'progress': {'done': sum(s['done'] for s in counted), 'total': len(counted)},
        'next_step': next_step,
        'days_to_go': (event.date - today).days,
        'guests': event.cl_guests,
        'sent': event.cl_sent,
        'replied': event.cl_replied,
        'failed_messages': event.cl_failed,
    }


class SkipError(ValueError):
    pass


def set_skipped(event, key, skipped=True):
    """Skip an optional step (or bring it back)."""
    if key not in STEP_KEYS:
        raise SkipError('Unknown step.')
    if key not in OPTIONAL_KEYS:
        raise SkipError('Only optional steps can be skipped.')
    keys = set(event.checklist_skipped or []) & OPTIONAL_KEYS
    keys = keys | {key} if skipped else keys - {key}
    event.checklist_skipped = sorted(keys)
    event.save(update_fields=['checklist_skipped'])


def _plural(n, one, many):
    return f'{n} {one if n == 1 else many}'


def attention(events):
    """The dashboard: every event's progress, plus what needs doing soon across
    upcoming events (soonest first)."""
    today = timezone.localdate()
    summaries, items = [], []
    for event in with_counts(events).select_related('owner__profile', 'plan_tier').order_by('date', 'created_at'):
        data = checklist(event)
        summary = {
            'id': str(event.id),
            'name': event.name,
            'date': event.date.isoformat(),
            'days_to_go': data['days_to_go'],
            'progress': data['progress'],
            'next_step': data['next_step'] and {k: data['next_step'][k] for k in ('key', 'title', 'tab')},
        }
        summaries.append(summary)
        if event.date < today:
            continue

        ref = {'event_id': summary['id'], 'event_name': event.name}
        if not any(i['kind'] == 'countdown' for i in items):
            days = data['days_to_go']
            when = 'today' if days == 0 else 'tomorrow' if days == 1 else f'in {days} days'
            items.append({**ref, 'kind': 'countdown', 'text': f'{event.name} is {when}.', 'tab': 'home', 'count': days})
        unsent = data['guests'] - data['sent']
        if unsent > 0:
            items.append({**ref, 'kind': 'unsent', 'count': unsent, 'tab': 'guests',
                          'text': f"{_plural(unsent, 'guest hasn’t', 'guests haven’t')} been sent their invitation."})
        unanswered = data['sent'] - data['replied']
        if data['sent'] and unanswered > 0:
            items.append({**ref, 'kind': 'unanswered', 'count': unanswered, 'tab': 'reminders',
                          'text': f"{_plural(unanswered, 'guest hasn’t', 'guests haven’t')} replied yet."})
        if data['failed_messages']:
            items.append({**ref, 'kind': 'failed', 'count': data['failed_messages'], 'tab': 'guests',
                          'text': f"{_plural(data['failed_messages'], 'message', 'messages')} failed to send."})

    # Problems first, then the countdown; cap so the strip stays short.
    order = {'failed': 0, 'unsent': 1, 'unanswered': 2, 'countdown': 3}
    countdown = [i for i in items if i['kind'] == 'countdown']
    rest = sorted((i for i in items if i['kind'] != 'countdown'), key=lambda i: order[i['kind']])
    return {'events': summaries, 'items': (countdown + rest)[:MAX_ATTENTION_ITEMS]}
