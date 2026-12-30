"""NDPA consent, guests removing their details, and the email verification rule."""
import pytest
from django.contrib.auth.models import User
from django.core.cache import cache
from rest_framework.test import APIClient

from invitations import reminders as reminder_logic
from invitations.models import (
    AsoEbi, AsoEbiOption, AsoEbiOrder, Celebration, CelebrationGuest, Event, EventMember, EventPhoto, Gift, GiftPage,
    Invitation, MessageLog, PlanTier, Reminder,
)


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


# ── Removing details everywhere ────────────────────────────

@pytest.mark.django_db
def test_removing_details_covers_gifts_orders_and_photos(
    api_client, event, guest, settings, tmp_path, django_capture_on_commit_callbacks,
):
    from django.core.files.base import ContentFile
    from django.core.files.storage import default_storage

    settings.MEDIA_ROOT = tmp_path
    page = GiftPage.objects.create(event=event)
    linked = Gift.objects.create(
        gift_page=page, invitation=guest, giver_name='Bisi', giver_email='b@example.com',
        message='Congrats', amount_kobo=500000,
    )
    same_phone = Gift.objects.create(
        gift_page=page, giver_name='Bisi A', giver_phone=guest.phone_number, amount_kobo=100000,
    )
    someone_else = Gift.objects.create(
        gift_page=page, giver_name='Kemi', giver_phone='+2348011111111', message='Love', amount_kobo=100000,
    )
    aso = AsoEbi.objects.create(event=event)
    order = AsoEbiOrder.objects.create(
        aso_ebi=aso, buyer_name='Bisi', buyer_phone=guest.phone_number, buyer_email='b@example.com',
        note='Size 12', subtotal_kobo=100000,
    )
    photo = EventPhoto.objects.create(event=event, uploaded_by=guest)
    EventPhoto.objects.filter(pk=photo.pk).update(image=default_storage.save('p.jpg', ContentFile(b'x')))
    kept_photo = EventPhoto.objects.create(event=event)

    with django_capture_on_commit_callbacks(execute=True):
        assert api_client.post(f'/api/invitations/{guest.id}/remove-my-details/').status_code == 200
    for row in (linked, same_phone, someone_else, order):
        row.refresh_from_db()
    assert (linked.giver_email, linked.message, linked.giver_name, linked.amount_kobo) == ('', '', 'Bisi', 500000)
    assert same_phone.giver_phone == ''
    assert (someone_else.giver_phone, someone_else.message) == ('+2348011111111', 'Love')
    assert (order.buyer_phone, order.buyer_email, order.note, order.buyer_name) == ('', '', '', 'Bisi')
    assert list(event.photos.all()) == [kept_photo]
    assert not default_storage.exists('p.jpg')


@pytest.mark.django_db
def test_celebration_guest_removal_covers_shared_gifts_and_orders(api_client, user, event):
    celebration = Celebration.objects.create(owner=user, name='Wedding')
    event.celebration = celebration
    event.save()
    shared = CelebrationGuest.objects.create(celebration=celebration, name='Bisi', phone_number='+2348060681740')
    Invitation.objects.create(event=event, name='Bisi', celebration_guest=shared, phone_number='+2348060681740')
    gift = Gift.objects.create(
        gift_page=GiftPage.objects.create(celebration=celebration), celebration_guest=shared,
        giver_name='Bisi', message='Congrats', amount_kobo=1000,
    )
    order = AsoEbiOrder.objects.create(
        aso_ebi=AsoEbi.objects.create(celebration=celebration), buyer_name='Bisi',
        buyer_phone='+2348060681740', subtotal_kobo=1000,
    )
    assert api_client.post(f'/api/celebration-guests/{shared.id}/remove-my-details/').status_code == 200
    gift.refresh_from_db()
    order.refresh_from_db()
    assert gift.message == '' and order.buyer_phone == ''


@pytest.mark.django_db
def test_details_added_after_removal_can_be_removed_again(api_client, guest):
    url = f'/api/invitations/{guest.id}'
    api_client.post(f'{url}/remove-my-details/')
    api_client.post(f'{url}/rsvp/', {
        'attending': True, 'allergies': 'Peanuts', 'allergies_consent': True, 'note': 'Late',
    }, format='json')
    api_client.post(f'{url}/remove-my-details/')
    guest.refresh_from_db()
    assert (guest.allergies, guest.rsvp_note, guest.allergies_consent_at) == ('', '', None)


# ── Allergies are health data ──────────────────────────────

@pytest.mark.django_db
def test_allergies_need_consent(api_client, event):
    guest = Invitation.objects.create(event=event, name='Bisi')
    url = f'/api/invitations/{guest.id}/rsvp/'
    refused = api_client.post(url, {'attending': True, 'allergies': 'Peanuts'}, format='json')
    assert refused.status_code == 400
    assert 'allergies_consent' in refused.data
    guest.refresh_from_db()
    assert (guest.allergies, guest.rsvp_responded_at) == ('', None)

    # Everything else works without it.
    assert api_client.post(url, {'attending': True, 'note': 'Late'}, format='json').status_code == 200

    agreed = api_client.post(url, {'attending': True, 'allergies': 'Peanuts', 'allergies_consent': True}, format='json')
    assert agreed.status_code == 200
    first = agreed.data['allergies_consent_at']
    assert first is not None
    again = api_client.post(url, {'attending': False, 'allergies': 'Peanuts', 'allergies_consent': True}, format='json')
    assert again.data['allergies_consent_at'] == first

    # Clearing them withdraws the consent.
    cleared = api_client.post(url, {'attending': True, 'allergies': ''}, format='json')
    assert (cleared.data['allergies'], cleared.data['allergies_consent_at']) == ('', None)


@pytest.mark.django_db
def test_host_cannot_write_allergies(auth_client, event):
    guest = Invitation.objects.create(event=event, name='Bisi')
    auth_client.patch(f'/api/invitations/{guest.id}/', {'allergies': 'Peanuts'}, format='json')
    guest.refresh_from_db()
    assert guest.allergies == ''


@pytest.mark.django_db
def test_an_order_placed_after_removal_can_still_be_erased(api_client, user, event):
    """The number is gone by then, so the order is found through the guest's own page."""
    celebration = Celebration.objects.create(owner=user, name='Wedding')
    other = CelebrationGuest.objects.create(
        celebration=Celebration.objects.create(owner=user, name='Other'), name='Kemi')
    shared = CelebrationGuest.objects.create(celebration=celebration, name='Bisi', phone_number='+2348060681740')
    aso = AsoEbi.objects.create(celebration=celebration)
    option = AsoEbiOption.objects.create(aso_ebi=aso, name='Gele', price_kobo=500000)
    remove = f'/api/celebration-guests/{shared.id}/remove-my-details/'
    assert api_client.post(remove).status_code == 200

    def place(guest):
        response = api_client.post(f'/api/aso-ebi-shop/{aso.id}/orders/', {
            'buyer_name': 'Bisi', 'buyer_phone': '08060681740', 'note': 'Size 12', 'consent': True,
            'items': [{'option': str(option.id), 'quantity': 1}], 'guest': str(guest.id),
        }, format='json')
        assert response.status_code == 201, response.data
        return AsoEbiOrder.objects.get(pk=response.data['id'])

    order, not_theirs = place(shared), place(other)
    assert (order.celebration_guest, not_theirs.celebration_guest) == (shared, None)
    assert api_client.post(remove).status_code == 200
    order.refresh_from_db()
    not_theirs.refresh_from_db()
    assert (order.buyer_phone, order.note, order.buyer_name) == ('', '', 'Bisi')
    assert not_theirs.buyer_phone == '+2348060681740'


@pytest.mark.django_db
def test_buyers_and_givers_can_erase_from_their_own_page(api_client, event):
    """Covers orders and gifts made from a shared link, which name no guest."""
    aso = AsoEbi.objects.create(event=event)
    order, other_order = (AsoEbiOrder.objects.create(
        aso_ebi=aso, buyer_name='Bisi', buyer_phone='+2348060681740', buyer_email='b@example.com',
        note='Size 12', subtotal_kobo=1000,
    ) for _ in range(2))
    gift = Gift.objects.create(
        gift_page=GiftPage.objects.create(event=event), giver_name='Bisi', giver_phone='+2348060681740',
        giver_email='b@example.com', message='Congrats', amount_kobo=1000,
    )
    response = api_client.post(f'/api/aso-ebi-orders/{order.id}/remove-my-details/')
    assert (response.status_code, response.data['buyer_phone'], response.data['buyer_name']) == (200, '', 'Bisi')
    assert api_client.post(f'/api/gifts/{gift.id}/remove-my-details/').status_code == 200
    for row in (order, other_order, gift):
        row.refresh_from_db()
    assert (order.buyer_phone, order.buyer_email, order.note, order.subtotal_kobo) == ('', '', '', 1000)
    assert (gift.giver_phone, gift.giver_email, gift.message, gift.amount_kobo) == ('', '', '', 1000)
    assert other_order.buyer_phone == '+2348060681740'
    assert api_client.post(f'/api/gifts/{order.id}/remove-my-details/').status_code == 404
