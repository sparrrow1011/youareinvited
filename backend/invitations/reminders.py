"""Automatic RSVP reminders.

Every paid event starts with one reminder (3 days before, 10am Lagos time, or
later if the event is sooner than that) that the host can switch off, move or delete. It goes to guests who haven't RSVP'd
and have a phone number. Each guest gets one reminder at most (allowance.py), so
a second one, set after the first went out, only reaches guests added since.

`python manage.py send_due_reminders` (run every few minutes by the scheduler
service) queues reminders that are due; the send_reminder job sends them.
"""

from __future__ import annotations

from datetime import datetime, time, timedelta

from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework import serializers

from . import allowance, messaging
from .models import (
    DEFAULT_REMINDERS,
    MAX_REMINDERS_PER_EVENT,
    Event,
    Invitation,
    MessageLog,
    Reminder,
)
from .plans import event_plan

MAX_DAYS_BEFORE = 60
# A reminder the scheduler finds more than this late (it was down) is skipped,
# not sent hours after it made sense.
MISSED_AFTER = timedelta(hours=6)


def ensure_default_reminders(event: Event) -> None:
    """Create the default reminders the first time a paid event is looked at."""
    if event.reminders_set_up or not event_plan(event).auto_reminders:
        return
    now = timezone.now()
    with transaction.atomic():
        locked = Event.objects.select_for_update().get(pk=event.pk)
        if locked.reminders_set_up:
            return
        for days_before, at in DEFAULT_REMINDERS:
            reminder = Reminder(event=locked, days_before=days_before, send_time=time.fromisoformat(at))
            if reminder.send_at > now:
                reminder.save()
                break  # one reminder: the earliest that is still ahead
        Event.objects.filter(pk=event.pk).update(reminders_set_up=True)
    event.reminders_set_up = True


def audience(event: Event):
    """Guests a reminder would go to now: no RSVP yet, a phone number, not reminded before."""
    return (
        Invitation.objects.filter(event=event, rsvp_responded_at__isnull=True)
        .exclude(Q(phone_number__isnull=True) | Q(phone_number=''))
        .exclude(pk__in=allowance.reminded(event))
    )


def waiting(event: Event):
    """Reminders that haven't gone out yet."""
    return event.reminders.filter(status__in=(Reminder.Status.SCHEDULED, Reminder.Status.SENDING))


def _skip(reminder: Reminder, reason: str) -> None:
    Reminder.objects.filter(pk=reminder.pk).update(status=Reminder.Status.SKIPPED, skip_reason=reason)


# ── Scheduler ─────────────────────────────────────────────────────────────────

def dispatch_due_reminders(now: datetime | None = None) -> dict:
    """Queue every reminder that is due. Safe to run often and in parallel."""
    from . import tasks  # tasks imports this module

    now = now or timezone.now()
    today = timezone.localdate(now)
    # Only events whose reminders could fall around now (send day = date - days_before).
    candidates = Reminder.objects.filter(
        enabled=True,
        status=Reminder.Status.SCHEDULED,
        event__date__gte=today - timedelta(days=1),
        event__date__lte=today + timedelta(days=MAX_DAYS_BEFORE + 1),
    ).select_related('event')

    # A job that stopped part-way would hold the event's one reminder slot for good.
    for reminder in Reminder.objects.filter(status=Reminder.Status.SENDING):
        if now - reminder.updated_at > MISSED_AFTER:  # set when it was queued, below
            _skip(reminder, 'Stopped part-way. Add another to reach the guests still waiting.')

    queued = missed = 0
    for reminder in candidates:
        send_at = reminder.send_at
        if send_at > now:
            continue
        if now - send_at > MISSED_AFTER:
            _skip(reminder, 'Missed: the scheduler was not running at the time.')
            missed += 1
            continue
        claimed = Reminder.objects.filter(pk=reminder.pk, status=Reminder.Status.SCHEDULED).update(
            status=Reminder.Status.SENDING, updated_at=now,
        )
        if claimed:
            transaction.on_commit(lambda pk=reminder.pk: tasks.send_reminder.enqueue(reminder_id=pk))
            queued += 1
    return {'queued': queued, 'missed': missed}


def run_reminder(reminder_id: int) -> dict:
    """Send one reminder to everyone who still hasn't RSVP'd."""
    reminder = Reminder.objects.select_related('event__owner__profile', 'event__plan_tier').filter(
        pk=reminder_id,
    ).first()
    if reminder is None or reminder.status not in (Reminder.Status.SENDING, Reminder.Status.SCHEDULED):
        return {'sent': 0, 'reason': 'not pending'}
    event = reminder.event

    if not event_plan(event).auto_reminders:
        _skip(reminder, 'The event is no longer on a paid plan.')
        return {'sent': 0, 'reason': 'not paid'}
    profile = getattr(event.owner, 'profile', None)
    if profile is not None and not profile.email_verified:
        _skip(reminder, 'The host has not verified their email address.')
        return {'sent': 0, 'reason': 'email not verified'}
    channel = messaging.usable_channel(reminder.channel, messaging.reminder_channels())
    if channel is None:
        _skip(reminder, 'WhatsApp and SMS sending are not set up.')
        return {'sent': 0, 'reason': 'no channel'}

    # If this job is run again, guests who already have it are not in the audience.
    already = (
        MessageLog.objects.filter(reminder=reminder).exclude(status=MessageLog.Status.FAILED)
        .values('invitation_id').distinct().count()
    )
    recipients = sent = failed = 0
    for invitation in audience(event).select_related('event').order_by('created_at').iterator():
        if not allowance.reserve(event, is_reminder=True):
            break  # the plan's reminders are used up
        recipients += 1
        logs = messaging.send_reminder(invitation, reminder, channel)
        if any(log.status != MessageLog.Status.FAILED for log in logs):
            sent += 1
        else:
            allowance.release(event.pk, is_reminder=True)
            failed += 1

    Reminder.objects.filter(pk=reminder.pk).update(
        status=Reminder.Status.SENT,
        sent_at=timezone.now(),
        recipient_count=already + recipients,
        sent_count=already + sent,
        failed_count=failed,
    )
    return {'sent': sent, 'failed': failed, 'channel': channel}


# ── API ───────────────────────────────────────────────────────────────────────

class ReminderSerializer(serializers.ModelSerializer):
    send_time = serializers.TimeField(format='%H:%M', input_formats=['%H:%M', '%H:%M:%S'])
    send_at = serializers.DateTimeField(read_only=True)
    channel = serializers.ChoiceField(choices=messaging.SEND_CHANNELS, required=False)
    rsvp_since = serializers.SerializerMethodField()

    class Meta:
        model = Reminder
        fields = [
            'id', 'days_before', 'send_time', 'send_at', 'enabled', 'channel', 'status', 'skip_reason',
            'sent_at', 'recipient_count', 'sent_count', 'failed_count', 'rsvp_since',
        ]
        read_only_fields = [
            'status', 'skip_reason', 'sent_at', 'recipient_count', 'sent_count', 'failed_count',
        ]

    def get_rsvp_since(self, obj):
        """Guests this reminder reached who have RSVP'd since it went out."""
        if obj.status != Reminder.Status.SENT or obj.sent_at is None:
            return None
        return (
            Invitation.objects.filter(
                messages__reminder=obj, rsvp_responded_at__gte=obj.sent_at,
            ).distinct().count()
        )

    def validate_days_before(self, value):
        if value > MAX_DAYS_BEFORE:
            raise serializers.ValidationError(f'Reminders can be at most {MAX_DAYS_BEFORE} days before the event.')
        return value

    def validate(self, attrs):
        event = self.context['event']
        instance = self.instance
        if instance is not None and instance.status != Reminder.Status.SCHEDULED:
            raise serializers.ValidationError('This reminder has already gone out and can no longer be changed.')
        days_before = attrs.get('days_before', getattr(instance, 'days_before', None))
        send_time = attrs.get('send_time', getattr(instance, 'send_time', None))
        if days_before is None or send_time is None:
            raise serializers.ValidationError('days_before and send_time are required.')
        if 'days_before' in attrs or 'send_time' in attrs or instance is None:
            probe = Reminder(event=event, days_before=days_before, send_time=send_time)
            if probe.send_at <= timezone.now():
                raise serializers.ValidationError({'send_time': 'That time has already passed. Pick a later one.'})
            clash = Reminder.objects.filter(event=event, days_before=days_before, send_time=send_time)
            if instance is not None:
                clash = clash.exclude(pk=instance.pk)
            if clash.exists():
                raise serializers.ValidationError('There is already a reminder at that time.')
        if instance is None and waiting(event).count() >= MAX_REMINDERS_PER_EVENT:
            raise serializers.ValidationError('A reminder is already scheduled. Change that one instead.')
        return attrs


def reminders_payload(event: Event) -> dict:
    ensure_default_reminders(event)
    plan = event_plan(event)
    channels = messaging.reminder_channels()
    return {
        'available': plan.auto_reminders,
        'channels': channels,
        'audience_count': audience(event).count(),
        # Reminders left on the plan; None = no limit.
        'reminders_left': allowance.remaining(event, is_reminder=True),
        'max_reminders': MAX_REMINDERS_PER_EVENT,
        'reminders': ReminderSerializer(
            event.reminders.all(), many=True, context={'event': event},
        ).data,
    }
