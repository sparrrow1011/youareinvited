"""NDPA consent, guests removing their details, and the email verification rule."""
import pytest
from django.contrib.auth.models import User
from django.core.cache import cache
from rest_framework.test import APIClient

from invitations import reminders as reminder_logic
from invitations.models import Event, EventMember, Invitation, MessageLog, PlanTier, Reminder


@pytest.fixture(autouse=True)
def no_images(monkeypatch):
    cache.clear()  # rate limits
    monkeypatch.setattr(Invitation, 'generate_qr_code', lambda self: None)
    monkeypatch.setattr(Invitation, 'generate_e_invite', lambda self, **kwargs: None)


@pytest.fixture
def event(user):
    return Event.objects.create(owner=user, name='Ada & Tolu', date='2027-02-14')


@pytest.fixture
def unverified(user):
    user.profile.email_verified = False
    user.profile.save(update_fields=['email_verified'])
    return user


def add_guest(client, event, **extra):
    return client.post('/api/invitations/', {'event': str(event.id), 'name': 'Bisi', **extra}, format='json')


# ── Guest-data consent ─────────────────────────────────────

@pytest.mark.django_db
def test_adding_guests_needs_consent_first(auth_client, user, event):
    response = add_guest(auth_client, event)
    assert response.status_code == 400
    assert response.data['code'] == 'guest_consent_required'
    assert 'permission' in response.data['consent_text']

    response = auth_client.post(f'/api/events/{event.id}/guest-consent/')
    assert response.status_code == 200
    event.refresh_from_db()
    assert event.guest_consent_at is not None
    assert event.guest_consent_by == user
    assert add_guest(auth_client, event).status_code == 201


@pytest.mark.django_db
def test_csv_import_needs_consent(auth_client, event):
    from django.core.files.uploadedfile import SimpleUploadedFile

    csv_file = SimpleUploadedFile('guests.csv', b'name,seat_number,tag\nBisi,,\n', content_type='text/csv')
    response = auth_client.post('/api/invitations/bulk_import/', {'event': str(event.id), 'file': csv_file})
    assert response.status_code == 400
    assert response.data['code'] == 'guest_consent_required'
    assert not event.invitations.exists()


@pytest.mark.django_db
def test_consent_is_kept_from_the_first_time(auth_client, user, other_user, event):
    auth_client.post(f'/api/events/{event.id}/guest-consent/')
    first = Event.objects.get(pk=event.pk).guest_consent_at
    EventMember.objects.create(event=event, user=other_user, role='co_host', added_by=user)
    client = APIClient()
    client.force_authenticate(other_user)
    client.post(f'/api/events/{event.id}/guest-consent/')
    event.refresh_from_db()
    assert event.guest_consent_at == first
    assert event.guest_consent_by == user


@pytest.mark.django_db
def test_ushers_cannot_give_consent(user, other_user, event):
    EventMember.objects.create(event=event, user=other_user, role='usher', added_by=user)
    client = APIClient()
    client.force_authenticate(other_user)
    assert client.post(f'/api/events/{event.id}/guest-consent/').status_code == 403


@pytest.mark.django_db
def test_event_shows_consent(auth_client, event):
    assert auth_client.get(f'/api/events/{event.id}/').data['guest_consent_at'] is None
    auth_client.post(f'/api/events/{event.id}/guest-consent/')
    assert auth_client.get(f'/api/events/{event.id}/').data['guest_consent_at'] is not None
    # Not settable through the event form.
    auth_client.patch(f'/api/events/{event.id}/', {'guest_consent_at': None}, format='json')
    assert Event.objects.get(pk=event.pk).guest_consent_at is not None


# ── Guests removing their details ──────────────────────────

@pytest.fixture
def guest(event):
    invitation = Invitation.objects.create(
        event=event, name='Bisi', phone_number='+2348060681740',
        meal_preference='Jollof', allergies='Peanuts', rsvp_note='See you!',
        needs_parking=True,
    )
    MessageLog.objects.create(
        event=event, invitation=invitation, channel='sms', provider='termii',
        to='+2348060681740', fallback_text='Hi Bisi',
    )
    return invitation


@pytest.mark.django_db
def test_guest_removes_their_details(api_client, guest):
    response = api_client.post(f'/api/invitations/{guest.id}/remove-my-details/')
    assert response.status_code == 200
    assert response.data['details_removed_at'] is not None
    guest.refresh_from_db()
    assert guest.name == 'Bisi'
    assert guest.phone_number is None
    assert (guest.meal_preference, guest.allergies, guest.rsvp_note) == ('', '', '')
    assert guest.needs_parking is False
    log = MessageLog.objects.get(invitation=guest)
    assert (log.to, log.fallback_text) == ('', '')


@pytest.mark.django_db
def test_host_cannot_add_a_removed_number_back(auth_client, api_client, guest):
    api_client.post(f'/api/invitations/{guest.id}/remove-my-details/')
    response = auth_client.patch(f'/api/invitations/{guest.id}/', {'phone_number': '08060681740'}, format='json')
    assert response.status_code == 400
    assert 'removed their details' in str(response.data['phone_number'])
    # Other edits still work.
    assert auth_client.patch(f'/api/invitations/{guest.id}/', {'table_number': '4'}, format='json').status_code == 200


@pytest.mark.django_db
def test_removing_details_for_unknown_invitation(api_client):
    response = api_client.post('/api/invitations/00000000-0000-0000-0000-000000000000/remove-my-details/')
    assert response.status_code == 404


# ── Email verification ────────────────────────────────────

@pytest.mark.django_db
def test_unverified_host_can_set_up_and_add_guests(auth_client, unverified):
    response = auth_client.post('/api/events/', {'name': 'Naming', 'date': '2027-03-01'}, format='json')
    assert response.status_code == 201
    event = Event.objects.get(pk=response.data['id'])
    assert auth_client.get(f'/api/events/{event.id}/').status_code == 200
    auth_client.post(f'/api/events/{event.id}/guest-consent/')
    assert add_guest(auth_client, event).status_code == 201


@pytest.mark.django_db
def test_unverified_host_cannot_have_the_app_send(auth_client, unverified, event):
    event.plan_tier = PlanTier.objects.get(code='grand')
    event.save()
    guest = Invitation.objects.create(event=event, name='Bisi', phone_number='+2348060681740')
    response = auth_client.post('/api/invitations/bulk_send_whatsapp/', {
        'event': str(event.id), 'invitation_ids': [str(guest.id)],
    }, format='json')
    assert response.status_code == 403
    assert response.data['code'] == 'email_unverified'
    guest.refresh_from_db()
    assert guest.whatsapp_sent_at is None and guest.sms_sent_at is None


@pytest.mark.django_db
def test_unverified_host_can_still_make_wa_me_links(auth_client, unverified, event):
    guest = Invitation.objects.create(event=event, name='Bisi', phone_number='+2348060681740')
    response = auth_client.post('/api/invitations/bulk_send_whatsapp/', {
        'event': str(event.id), 'invitation_ids': [str(guest.id)],
    }, format='json')
    assert response.status_code == 200
    assert response.data['sent_via'] == 'wa_me'


@pytest.mark.django_db
def test_reminder_skipped_while_host_is_unverified(unverified, event):
    event.plan_tier = PlanTier.objects.get(code='grand')
    event.save()
    reminder = Reminder.objects.create(event=event, days_before=7, send_time='10:00', status=Reminder.Status.SENDING)
    result = reminder_logic.run_reminder(reminder.pk)
    assert result['reason'] == 'email not verified'
    reminder.refresh_from_db()
    assert reminder.status == Reminder.Status.SKIPPED
    assert 'verified' in reminder.skip_reason


@pytest.mark.django_db
def test_signup_records_terms_acceptance(settings):
    settings.EMAIL_BACKEND = 'django.core.mail.backends.locmem.EmailBackend'
    response = APIClient().post('/api/auth/register/', {
        'email': 'new-host@example.com', 'password': 'Str0ng-pass-123',
    }, format='json')
    assert response.status_code in (200, 201)
    assert User.objects.get(email='new-host@example.com').profile.terms_accepted_at is not None
