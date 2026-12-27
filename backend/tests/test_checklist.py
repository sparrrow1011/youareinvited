"""Event home checklist and the dashboard's "needs attention" strip."""
from datetime import timedelta

import pytest
from django.contrib.auth.models import User
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from invitations.models import (
    Event, EventMember, Gate, Invitation, MessageLog, PlanTier, Reminder,
)


@pytest.fixture(autouse=True)
def no_images(monkeypatch):
    monkeypatch.setattr(Invitation, 'generate_qr_code', lambda self: None)
    monkeypatch.setattr(Invitation, 'generate_e_invite', lambda self, **kwargs: None)


def days_from_now(days):
    return timezone.localdate() + timedelta(days=days)


@pytest.fixture
def event(user):
    return Event.objects.create(owner=user, name='Ada & Tolu', date=days_from_now(30))


def steps_by_key(data):
    return {step['key']: step for step in data['steps']}


def add_guests(event, n, sent=0, replied=0):
    now = timezone.now()
    for i in range(n):
        Invitation.objects.create(
            event=event, name=f'Guest {i}',
            whatsapp_sent_at=now if i < sent else None,
            rsvp_responded_at=now if i < replied else None,
        )


@pytest.mark.django_db
def test_new_event_starts_with_details(auth_client, event):
    data = auth_client.get(f'/api/events/{event.id}/checklist/').data
    assert data['progress'] == {'done': 0, 'total': 8}
    assert data['next_step']['key'] == 'details'
    assert data['days_to_go'] == 30
    steps = steps_by_key(data)
    assert steps['details']['detail'] == 'Add the venue and start time guests will see.'
    assert steps['send']['detail'] == 'Add guests first.'
    assert steps['plan']['tab'] == 'upgrade'


@pytest.mark.django_db
def test_steps_tick_themselves_from_data(auth_client, user, event):
    event.venue_name = 'Eko Hotel'
    event.start_time = '14:00'
    event.theme = 'wedding'
    event.security_pin = 'hashed'
    event.save()
    add_guests(event, 3, sent=3)
    helper = User.objects.create_user(username='planner', email='p@example.com', password='x-pass-123')
    EventMember.objects.create(event=event, user=helper, role='planner', added_by=user)

    data = auth_client.get(f'/api/events/{event.id}/checklist/').data
    steps = steps_by_key(data)
    for key in ('details', 'design', 'guests', 'send', 'team', 'gate'):
        assert steps[key]['done'], key
    assert steps['send']['detail'] == '3 of 3 sent.'
    assert not steps['reminders']['done']
    assert steps['reminders']['detail'] == 'Comes with a paid plan.'
    assert data['progress'] == {'done': 6, 'total': 8}
    # Only optional steps are left, so one of those is next.
    assert data['next_step']['key'] == 'reminders'


@pytest.mark.django_db
def test_required_steps_come_before_optional(auth_client, event):
    event.venue_name, event.start_time = 'Eko Hotel', '14:00'
    event.save()
    Gate.objects.create(event=event, name='Main gate')
    data = auth_client.get(f'/api/events/{event.id}/checklist/').data
    assert steps_by_key(data)['gate']['done']
    assert data['next_step']['key'] == 'design'


@pytest.mark.django_db
def test_partly_sent_is_not_done(auth_client, event):
    add_guests(event, 4, sent=1)
    send = steps_by_key(auth_client.get(f'/api/events/{event.id}/checklist/').data)['send']
    assert not send['done']
    assert send['detail'] == '1 of 4 sent.'


@pytest.mark.django_db
def test_paid_event_with_reminders(auth_client, event):
    event.plan_tier = PlanTier.objects.create(code='classic', name='Classic', price_kobo=1_500_000, guest_limit=300)
    event.save()
    Reminder.objects.create(event=event, days_before=7, send_time='10:00')
    steps = steps_by_key(auth_client.get(f'/api/events/{event.id}/checklist/').data)
    assert steps['plan']['done']
    assert steps['reminders']['done']


@pytest.mark.django_db
def test_switched_off_reminder_does_not_count(auth_client, event):
    event.plan_tier = PlanTier.objects.create(code='classic', name='Classic', price_kobo=1_500_000, guest_limit=300)
    event.save()
    Reminder.objects.create(event=event, days_before=7, send_time='10:00', enabled=False)
    assert not steps_by_key(auth_client.get(f'/api/events/{event.id}/checklist/').data)['reminders']['done']


@pytest.mark.django_db
def test_skip_optional_step(auth_client, event):
    response = auth_client.post(f'/api/events/{event.id}/checklist/skip/', {'key': 'team'}, format='json')
    assert response.status_code == 200
    assert steps_by_key(response.data)['team']['skipped']
    assert response.data['progress']['total'] == 7

    response = auth_client.post(
        f'/api/events/{event.id}/checklist/skip/', {'key': 'team', 'skipped': False}, format='json',
    )
    assert not steps_by_key(response.data)['team']['skipped']
    assert response.data['progress']['total'] == 8
    event.refresh_from_db()
    assert event.checklist_skipped == []


@pytest.mark.django_db
@pytest.mark.parametrize('key', ['guests', 'send', 'nope', None])
def test_cannot_skip_required_or_unknown_steps(auth_client, event, key):
    response = auth_client.post(f'/api/events/{event.id}/checklist/skip/', {'key': key}, format='json')
    assert response.status_code == 400


@pytest.mark.django_db
def test_skipped_step_that_gets_done_counts_as_done(auth_client, event):
    auth_client.post(f'/api/events/{event.id}/checklist/skip/', {'key': 'gate'}, format='json')
    Gate.objects.create(event=event, name='Main gate')
    gate = steps_by_key(auth_client.get(f'/api/events/{event.id}/checklist/').data)['gate']
    assert gate['done'] and not gate['skipped']


@pytest.mark.django_db
def test_checklist_is_for_hosts_only(api_client, user, other_user, event):
    api_client.force_authenticate(other_user)
    assert api_client.get(f'/api/events/{event.id}/checklist/').status_code == 404
    EventMember.objects.create(event=event, user=other_user, role='usher', added_by=user)
    assert api_client.get(f'/api/events/{event.id}/checklist/').status_code == 403
    assert api_client.post(f'/api/events/{event.id}/checklist/skip/', {'key': 'team'}, format='json').status_code == 403


@pytest.mark.django_db
def test_attention_lists_what_needs_doing(auth_client, user, event):
    add_guests(event, 5, sent=3, replied=1)
    log_guest = event.invitations.first()
    MessageLog.objects.create(
        event=event, invitation=log_guest, channel='sms', provider='termii', to='+2348000000000', status='failed',
    )
    later = Event.objects.create(owner=user, name='Naming', date=days_from_now(60))
    Event.objects.create(owner=user, name='Last year', date=days_from_now(-200))

    data = auth_client.get('/api/events/attention/').data
    assert [e['name'] for e in data['events']] == ['Last year', 'Ada & Tolu', 'Naming']
    assert data['events'][1]['progress'] == {'done': 1, 'total': 8}
    assert data['events'][1]['next_step']['key'] == 'details'

    kinds = [(i['kind'], i['event_name'], i['count']) for i in data['items']]
    assert kinds == [
        ('countdown', 'Ada & Tolu', 30),
        ('failed', 'Ada & Tolu', 1),
        ('unsent', 'Ada & Tolu', 2),
        ('unanswered', 'Ada & Tolu', 2),
    ]
    assert data['items'][0]['text'] == 'Ada & Tolu is in 30 days.'
    assert data['items'][2]['text'] == '2 guests haven’t been sent their invitation.'
    assert str(later.id) not in {i['event_id'] for i in data['items']}


@pytest.mark.django_db
def test_attention_skips_events_user_only_ushers(api_client, user, other_user, event):
    EventMember.objects.create(event=event, user=other_user, role='usher', added_by=user)
    api_client.force_authenticate(other_user)
    assert api_client.get('/api/events/attention/').data == {'events': [], 'items': []}


@pytest.mark.django_db
def test_attention_query_count_does_not_grow_with_events(auth_client, user):
    for i in range(3):
        add_guests(Event.objects.create(owner=user, name=f'E{i}', date=days_from_now(10 + i)), 2, sent=1)
    with CaptureQueriesContext(connection) as few:
        auth_client.get('/api/events/attention/')
    for i in range(5):
        add_guests(Event.objects.create(owner=user, name=f'F{i}', date=days_from_now(20 + i)), 2)
    with CaptureQueriesContext(connection) as many:
        auth_client.get('/api/events/attention/')
    assert len(many) == len(few)
