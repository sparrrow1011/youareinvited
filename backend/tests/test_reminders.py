"""Automatic RSVP reminders: defaults, scheduling, sending and the API."""

from datetime import datetime, time, timedelta
from zoneinfo import ZoneInfo

import pytest
from django.contrib.auth.models import User
from django.core.cache import cache
from django.core.management import call_command
from django.utils import timezone
from rest_framework.test import APIClient

from invitations import messaging
from invitations import reminders as logic
from invitations.models import Event, EventMember, Invitation, MessageLog, PlanTier, Reminder

LAGOS = ZoneInfo('Africa/Lagos')


class FakeResponse:
    def __init__(self, status_code, body):
        self.status_code = status_code
        self._body = body

    def json(self):
        return self._body


@pytest.fixture(autouse=True)
def setup(monkeypatch, settings):
    cache.clear()
    monkeypatch.setattr(Invitation, 'generate_qr_code', lambda self: None)
    monkeypatch.setattr(Invitation, 'generate_e_invite', lambda self, **kwargs: None)
    settings.FRONTEND_URL = 'https://app.example.test'
    settings.TERMII_API_KEY = 'termii_test_key'
    settings.TERMII_BASE_URL = 'https://termii.example.test'
    settings.TERMII_SENDER_ID = 'bidden'
    settings.TERMII_SMS_ROUTE = 'dnd'
    settings.TERMII_WHATSAPP_DEVICE_ID = 'device-1'
    settings.TERMII_WHATSAPP_TEMPLATE_ID = 'tmpl-invite'
    settings.TERMII_WHATSAPP_REMINDER_TEMPLATE_ID = 'tmpl-reminder'
    settings.TERMII_WHATSAPP_TEMPLATE_KEYS = 'name,event,link'
    settings.WHATSAPP_PROVIDER = 'termii'


@pytest.fixture
def termii(monkeypatch):
    class Termii:
        calls = []
        fail_paths = set()

        @classmethod
        def post(cls, url, json=None, timeout=None):
            path = url.replace('https://termii.example.test', '')
            cls.calls.append((path, json))
            if path in cls.fail_paths:
                return FakeResponse(400, {'code': 'error', 'message': 'rejected'})
            return FakeResponse(200, {'code': 'ok', 'message_id_str': f'msg-{len(cls.calls)}'})

    monkeypatch.setattr(messaging.requests, 'post', Termii.post)
    return Termii


def in_days(n):
    return timezone.localdate() + timedelta(days=n)


@pytest.fixture
def event(user):
    return Event.objects.create(owner=user, name='Ada & Tolu', date=in_days(30))


@pytest.fixture
def paid_event(event):
    event.plan_tier = PlanTier.objects.get(code='grand')
    event.save()
    return event


def guest(event, name, phone='+2348060681740', **extra):
    invitation = Invitation(event=event, name=name, phone_number=phone, **extra)
    invitation._skip_image_generation = True
    invitation.save()
    return invitation


def lagos(day, hour=10, minute=0):
    return datetime.combine(day, time(hour, minute), tzinfo=LAGOS)


# ── defaults ─────────────────────────────────────────────────────────────────

@pytest.mark.django_db
def test_paid_event_gets_one_default_reminder(paid_event):
    logic.ensure_default_reminders(paid_event)
    reminders = list(paid_event.reminders.all())
    assert [(r.days_before, r.send_time) for r in reminders] == [(3, time(10))]
    assert all(r.enabled and r.status == 'scheduled' and r.channel == 'whatsapp_sms' for r in reminders)
    assert reminders[0].send_at == lagos(in_days(27))


@pytest.mark.django_db
def test_defaults_are_created_once(paid_event):
    logic.ensure_default_reminders(paid_event)
    paid_event.reminders.first().delete()  # the host deletes one
    logic.ensure_default_reminders(Event.objects.get(pk=paid_event.pk))
    assert paid_event.reminders.count() == 0


@pytest.mark.django_db
def test_free_event_gets_no_reminders(event):
    logic.ensure_default_reminders(event)
    assert event.reminders.count() == 0
    event.refresh_from_db()
    assert event.reminders_set_up is False  # they appear once the host pays


@pytest.mark.django_db
def test_defaults_skip_times_already_past(paid_event):
    paid_event.date = in_days(2)
    paid_event.save()
    logic.ensure_default_reminders(paid_event)
    # Too late for 3 days before: the next morning still ahead is used instead.
    [reminder] = paid_event.reminders.all()
    assert reminder.days_before < 3 and reminder.send_at > timezone.now()


@pytest.mark.django_db
def test_send_time_follows_the_event_date(paid_event):
    logic.ensure_default_reminders(paid_event)
    paid_event.date = in_days(40)
    paid_event.save()
    reminder = Reminder.objects.get(event=paid_event, days_before=3)
    assert reminder.send_at == lagos(in_days(37))


# ── scheduler ────────────────────────────────────────────────────────────────

def reminder_at(event, days_before=7, at='10:00', **extra):
    return Reminder.objects.create(event=event, days_before=days_before, send_time=time.fromisoformat(at), **extra)


@pytest.mark.django_db
def test_dispatch_queues_only_due_reminders(paid_event, termii, django_capture_on_commit_callbacks):
    due = reminder_at(paid_event, 7)
    later = reminder_at(paid_event, 2)
    off = reminder_at(paid_event, 3, enabled=False)
    guest(paid_event, 'Ada')

    with django_capture_on_commit_callbacks(execute=True):
        result = logic.dispatch_due_reminders(now=due.send_at + timedelta(minutes=3))

    assert result == {'queued': 1, 'missed': 0}
    for r in (due, later, off):
        r.refresh_from_db()
    assert due.status == 'sent'
    assert later.status == 'scheduled'
    assert off.status == 'scheduled'


@pytest.mark.django_db
def test_dispatch_claims_a_reminder_once(paid_event, monkeypatch, django_capture_on_commit_callbacks):
    from invitations import tasks

    queued = []

    class Recorder:
        @staticmethod
        def enqueue(**kwargs):
            queued.append(kwargs)

    monkeypatch.setattr(tasks, 'send_reminder', Recorder)
    due = reminder_at(paid_event, 7)
    now = due.send_at + timedelta(minutes=1)
    with django_capture_on_commit_callbacks(execute=True):
        logic.dispatch_due_reminders(now=now)
        logic.dispatch_due_reminders(now=now)
    assert queued == [{'reminder_id': due.pk}]
    due.refresh_from_db()
    assert due.status == 'sending'


@pytest.mark.django_db
def test_dispatch_skips_reminders_missed_by_hours(paid_event):
    due = reminder_at(paid_event, 7)
    result = logic.dispatch_due_reminders(now=due.send_at + timedelta(hours=7))
    assert result == {'queued': 0, 'missed': 1}
    due.refresh_from_db()
    assert due.status == 'skipped'
    assert 'Missed' in due.skip_reason


@pytest.mark.django_db
def test_a_reminder_that_stopped_part_way_frees_its_place(paid_event):
    stuck = reminder_at(paid_event, 7)
    late = stuck.send_at + timedelta(hours=5)  # the scheduler had been down
    logic.dispatch_due_reminders(now=late)
    logic.dispatch_due_reminders(now=late + timedelta(hours=5))
    stuck.refresh_from_db()
    assert stuck.status == 'sending'  # may still be running
    logic.dispatch_due_reminders(now=late + timedelta(hours=7))
    stuck.refresh_from_db()
    assert stuck.status == 'skipped'
    assert logic.waiting(paid_event).count() == 0


@pytest.mark.django_db
def test_management_command_runs(paid_event):
    call_command('send_due_reminders')  # nothing due: no error, no output needed


# ── sending ──────────────────────────────────────────────────────────────────

@pytest.mark.django_db
def test_reminder_goes_to_guests_without_rsvp(paid_event, termii):
    reminder = reminder_at(paid_event, 7, status='sending')
    unopened = guest(paid_event, 'Ada', '+2348060681740')
    opened = guest(paid_event, 'Tolu', '+2348060681741', first_viewed_at=timezone.now())
    guest(paid_event, 'Kemi', '+2348060681742', rsvp_attending=True, rsvp_responded_at=timezone.now())
    guest(paid_event, 'Bayo', '')

    result = logic.run_reminder(reminder.pk)

    assert result['sent'] == 2
    sent_to = {body['phone_number'] for _, body in termii.calls}
    assert sent_to == {'2348060681740', '2348060681741'}
    assert all(path == '/api/send/template' for path, _ in termii.calls)
    assert all(body['template_id'] == 'tmpl-reminder' for _, body in termii.calls)
    reminder.refresh_from_db()
    assert (reminder.status, reminder.recipient_count, reminder.sent_count) == ('sent', 2, 2)
    assert reminder.sent_at is not None
    assert MessageLog.objects.filter(reminder=reminder).count() == 2
    # Reminders don't count as the invitation being sent.
    unopened.refresh_from_db()
    assert unopened.whatsapp_sent_at is None

    texts = {log.invitation_id: log.fallback_text for log in MessageLog.objects.filter(reminder=reminder)}
    assert 'Open your invitation' in texts[unopened.pk]
    assert 'Please RSVP' in texts[opened.pk]


@pytest.mark.django_db
def test_reminder_uses_sms_without_a_reminder_template(paid_event, termii, settings):
    settings.TERMII_WHATSAPP_REMINDER_TEMPLATE_ID = ''
    reminder = reminder_at(paid_event, 7, status='sending')
    guest(paid_event, 'Ada')

    result = logic.run_reminder(reminder.pk)

    assert result['channel'] == 'sms'
    [(path, body)] = termii.calls
    assert path == '/api/sms/send'
    assert body['sms'].startswith("Hi Ada, a reminder that you're invited to Ada & Tolu on ")


@pytest.mark.django_db
def test_rejected_whatsapp_falls_back_to_sms(paid_event, termii):
    termii.fail_paths = {'/api/send/template'}
    reminder = reminder_at(paid_event, 7, status='sending')
    guest(paid_event, 'Ada')

    logic.run_reminder(reminder.pk)

    assert [path for path, _ in termii.calls] == ['/api/send/template', '/api/sms/send']
    reminder.refresh_from_db()
    assert reminder.sent_count == 1


@pytest.mark.django_db
def test_retrying_a_reminder_does_not_message_twice(paid_event, termii):
    reminder = reminder_at(paid_event, 7, status='sending')
    guest(paid_event, 'Ada')
    logic.run_reminder(reminder.pk)
    Reminder.objects.filter(pk=reminder.pk).update(status='sending')  # the job is retried

    logic.run_reminder(reminder.pk)

    assert len(termii.calls) == 1
    reminder.refresh_from_db()
    assert reminder.sent_count == 1


@pytest.mark.django_db
def test_reminder_skipped_when_event_is_no_longer_paid(event, termii):
    reminder = reminder_at(event, 7, status='sending')
    guest(event, 'Ada')
    logic.run_reminder(reminder.pk)
    assert termii.calls == []
    reminder.refresh_from_db()
    assert reminder.status == 'skipped'


@pytest.mark.django_db
def test_reminder_skipped_when_nothing_is_set_up(paid_event, termii, settings):
    settings.TERMII_API_KEY = ''
    reminder = reminder_at(paid_event, 7, status='sending')
    guest(paid_event, 'Ada')
    logic.run_reminder(reminder.pk)
    reminder.refresh_from_db()
    assert reminder.status == 'skipped'
    assert 'not set up' in reminder.skip_reason


@pytest.mark.django_db
def test_rsvp_since_counts_guests_who_answered_after(paid_event, termii):
    reminder = reminder_at(paid_event, 7, status='sending')
    ada = guest(paid_event, 'Ada', '+2348060681740')
    guest(paid_event, 'Tolu', '+2348060681741')
    logic.run_reminder(reminder.pk)
    Invitation.objects.filter(pk=ada.pk).update(rsvp_attending=True, rsvp_responded_at=timezone.now())

    reminder.refresh_from_db()
    data = logic.ReminderSerializer(reminder, context={'event': paid_event}).data
    assert data['sent_count'] == 2
    assert data['rsvp_since'] == 1


# ── API ──────────────────────────────────────────────────────────────────────

def url(event, reminder=None):
    base = f'/api/events/{event.id}/reminders/'
    return f'{base}{reminder.id}/' if reminder else base


@pytest.mark.django_db
def test_list_creates_defaults_and_counts_audience(auth_client, paid_event):
    guest(paid_event, 'Ada')
    guest(paid_event, 'Tolu', '+2348060681741', rsvp_attending=False, rsvp_responded_at=timezone.now())
    response = auth_client.get(url(paid_event))
    assert response.status_code == 200
    assert response.data['available'] is True
    assert response.data['audience_count'] == 1
    assert response.data['max_reminders'] == 1
    assert response.data['reminders_left'] == 500
    assert [r['days_before'] for r in response.data['reminders']] == [3]
    assert response.data['reminders'][0]['send_time'] == '10:00'


@pytest.mark.django_db
def test_free_event_list_is_locked(auth_client, event):
    response = auth_client.get(url(event))
    assert response.data['available'] is False
    assert response.data['reminders'] == []
    added = auth_client.post(url(event), {'days_before': 3, 'send_time': '18:00'}, format='json')
    assert added.status_code == 402


@pytest.mark.django_db
def test_host_adds_moves_switches_and_deletes(auth_client, paid_event):
    auth_client.get(url(paid_event))
    paid_event.reminders.all().delete()
    added = auth_client.post(url(paid_event), {'days_before': 1, 'send_time': '18:30'}, format='json')
    assert added.status_code == 201
    reminder = Reminder.objects.get(pk=added.data['id'])

    moved = auth_client.patch(url(paid_event, reminder), {'days_before': 3, 'channel': 'sms'}, format='json')
    assert moved.status_code == 200
    assert moved.data['days_before'] == 3
    assert moved.data['channel'] == 'sms'

    off = auth_client.patch(url(paid_event, reminder), {'enabled': False}, format='json')
    assert off.data['enabled'] is False

    deleted = auth_client.delete(url(paid_event, reminder))
    assert deleted.status_code == 204
    assert not Reminder.objects.filter(pk=reminder.pk).exists()


@pytest.mark.django_db
@pytest.mark.parametrize('payload, field', [
    ({'days_before': 40, 'send_time': '10:00'}, 'send_time'),  # in the past
    ({'days_before': 61, 'send_time': '10:00'}, 'days_before'),
    ({'days_before': 3, 'send_time': '25:00'}, 'send_time'),
])
def test_invalid_reminders_are_rejected(auth_client, paid_event, payload, field):
    Event.objects.filter(pk=paid_event.pk).update(reminders_set_up=True)
    response = auth_client.post(url(paid_event), payload, format='json')
    assert response.status_code == 400
    assert field in response.data


@pytest.mark.django_db
def test_one_scheduled_reminder_at_a_time(auth_client, paid_event):
    auth_client.get(url(paid_event))
    second = auth_client.post(url(paid_event), {'days_before': 1, 'send_time': '10:00'}, format='json')
    assert second.status_code == 400
    assert 'already scheduled' in str(second.data)


@pytest.mark.django_db
def test_sent_reminder_cannot_be_changed_but_can_be_deleted(auth_client, paid_event):
    reminder = reminder_at(paid_event, 7, status='sent', sent_at=timezone.now())
    response = auth_client.patch(url(paid_event, reminder), {'days_before': 6}, format='json')
    assert response.status_code == 400
    assert auth_client.delete(url(paid_event, reminder)).status_code == 204


@pytest.mark.django_db
def test_reminder_of_another_event_is_not_found(auth_client, paid_event, user):
    other = Event.objects.create(owner=user, name='Other', date=in_days(30))
    reminder = reminder_at(other, 7)
    assert auth_client.patch(url(paid_event, reminder), {'enabled': False}, format='json').status_code == 404


@pytest.mark.django_db
@pytest.mark.parametrize('role, can_edit', [('co_host', True), ('planner', True), ('usher', False)])
def test_team_roles(paid_event, user, role, can_edit):
    member = User.objects.create_user(username=f'{role}@example.com', email=f'{role}@example.com', password='x-pass-123')
    EventMember.objects.create(event=paid_event, user=member, role=role, added_by=user)
    client = APIClient()
    client.force_authenticate(member)
    listed = client.get(url(paid_event))
    paid_event.reminders.all().delete()
    added = client.post(url(paid_event), {'days_before': 1, 'send_time': '09:00'}, format='json')
    if can_edit:
        assert listed.status_code == 200
        assert added.status_code == 201
    else:
        assert listed.status_code == 403
        assert added.status_code == 403


@pytest.mark.django_db
def test_stranger_cannot_see_reminders(paid_event, other_user):
    client = APIClient()
    client.force_authenticate(other_user)
    assert client.get(url(paid_event)).status_code == 404


@pytest.mark.django_db
def test_paying_creates_the_default_reminders(event, user):
    from invitations.billing import fulfill_payment
    from invitations.models import Payment

    tier = PlanTier.objects.get(code='grand')
    Payment.objects.create(user=user, event=event, tier=tier, amount_kobo=tier.price_kobo, reference='ref-rem-1')
    fulfill_payment('ref-rem-1', {'status': 'success', 'amount': tier.price_kobo, 'currency': 'NGN'})
    assert event.reminders.count() == 1
