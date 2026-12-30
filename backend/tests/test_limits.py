"""Request limits (limits.py) and guest references on shop links (guest_refs.py)."""

from datetime import timedelta

import pytest
from django.contrib.admin.forms import AdminAuthenticationForm
from django.contrib.auth.hashers import make_password
from django.core.cache import cache
from django.utils import timezone
from rest_framework.test import APIClient

from invitations import guest_refs
from invitations.models import (
    AsoEbi, AsoEbiOption, AsoEbiOrder, Celebration, CelebrationGuest, Event, Gift, GiftPage, Invitation, WrongGuess,
)

pytestmark = pytest.mark.django_db

HOME, VENUE = '203.0.113.9', '198.51.100.7'


@pytest.fixture(autouse=True)
def fresh(monkeypatch):
    cache.clear()
    monkeypatch.setattr(Invitation, 'generate_qr_code', lambda self: None)
    monkeypatch.setattr(Invitation, 'generate_e_invite', lambda self, **kwargs: None)
    yield
    cache.clear()


@pytest.fixture
def party(user):
    return Event.objects.create(owner=user, name='Party', date='2027-01-01', security_pin=make_password('4821'))


def try_pin(event, pin, forwarded):
    return APIClient().post(
        f'/api/events/{event.id}/verify_security_pin/', {'pin': pin}, format='json', HTTP_X_FORWARDED_FOR=forwarded,
    ).status_code


def try_login(password, forwarded, client=None, email='testuser@example.com'):
    cache.clear()  # leave only the wrong-guess limit
    return (client or APIClient()).post(
        '/api/auth/login/', {'email': email, 'password': password}, format='json', HTTP_X_FORWARDED_FOR=forwarded,
    ).status_code


# ── Wrong PINs and passwords ───────────────────────────────


def test_made_up_addresses_do_not_reset_the_pin_limit(party):
    answers = [try_pin(party, '0000', f'10.0.0.{i}, {HOME}') for i in range(12)]
    assert answers == [401] * 10 + [429] * 2
    assert try_pin(party, '4821', HOME) == 429  # even the right one, until the wait is over
    assert try_pin(party, '4821', VENUE) == 200  # the real ushers are not locked out


def test_pin_limit_is_per_event_and_ends(party, user):
    other = Event.objects.create(owner=user, name='Other', date='2027-01-01', security_pin=make_password('4821'))
    for _ in range(10):
        try_pin(party, '0000', HOME)
    assert try_pin(other, '4821', HOME) == 200
    WrongGuess.objects.update(created_at=timezone.now() - timedelta(minutes=11))
    assert try_pin(party, '4821', HOME) == 200


def test_pin_daily_limit(party):
    earlier = timezone.now() - timedelta(hours=2)
    for _ in range(3):
        for _ in range(10):
            assert try_pin(party, '0000', HOME) == 401
        WrongGuess.objects.update(created_at=earlier)
    assert try_pin(party, '4821', HOME) == 429
    WrongGuess.objects.update(created_at=timezone.now() - timedelta(hours=25))
    assert try_pin(party, '4821', HOME) == 200


def test_right_pins_are_never_counted(party):
    assert [try_pin(party, '4821', VENUE) for _ in range(30)] == [200] * 30
    assert not WrongGuess.objects.exists()


def test_password_guesses_are_limited(user):
    assert [try_login('nope', f'10.0.0.{i}, {HOME}') for i in range(12)] == [401] * 10 + [429] * 2
    assert try_login('testpassword123', HOME) == 429
    assert try_login('testpassword123', VENUE) == 200


def test_signing_in_does_not_lift_the_password_limit(user, other_user):
    signed_in = APIClient()
    signed_in.force_authenticate(user=other_user)
    assert [try_login('nope', HOME, signed_in) for _ in range(12)].count(429) == 2


def test_django_admin_sign_in_is_limited(rf, user):
    user.is_staff = user.is_superuser = True
    user.save()

    def signs_in(password, forwarded):
        request = rf.post('/admin/login/', HTTP_X_FORWARDED_FOR=forwarded)
        return AdminAuthenticationForm(request, {'username': user.username, 'password': password}).is_valid()

    assert not any(signs_in('nope', f'10.0.0.{i}, {HOME}') for i in range(10))
    assert not signs_in('testpassword123', HOME)
    assert signs_in('testpassword123', VENUE)


def test_no_address_or_email_is_stored(party, user):
    try_pin(party, '0000', HOME)
    try_login('nope', HOME)
    keys = ' '.join(WrongGuess.objects.values_list('key', flat=True))
    assert HOME not in keys and 'testuser' not in keys and str(party.id) not in keys


# ── Many guests on one address ─────────────────────────────


def test_guests_on_venue_wifi_can_all_open_and_reply(party):
    client = APIClient(HTTP_X_FORWARDED_FOR=VENUE)
    for i in range(40):
        guest = Invitation.objects.create(event=party, name=f'Guest {i}')
        assert client.get(f'/api/invitations/{guest.id}/').status_code == 200
        assert client.post(f'/api/invitations/{guest.id}/rsvp/', {'attending': True}, format='json').status_code == 200


def test_ushers_with_a_pin_can_keep_scanning(party):
    client = APIClient(HTTP_X_FORWARDED_FOR=VENUE)
    token = client.post(f'/api/events/{party.id}/verify_security_pin/', {'pin': '4821'}, format='json').data['token']
    answers = {client.get(f'/api/events/{party.id}/gate/', HTTP_X_SECURITY_TOKEN=token).status_code for _ in range(40)}
    assert answers == {200}


def test_sign_up_stays_strict():
    client = APIClient(HTTP_X_FORWARDED_FOR=HOME)
    answers = [client.post('/api/auth/register/', {}, format='json').status_code for _ in range(12)]
    assert answers.count(429) == 2


# ── References on shop links ───────────────────────────────


@pytest.fixture
def family(user):
    celebration = Celebration.objects.create(owner=user, name='Ada & Tolu')
    event = Event.objects.create(owner=user, name='Trad', date='2027-01-01', celebration=celebration)
    guest = CelebrationGuest.objects.create(celebration=celebration, name='Bisi')
    invitation = Invitation.objects.create(event=event, celebration_guest=guest, name='Bisi')
    return celebration, guest, invitation


def test_a_ref_links_the_order_and_gift_without_the_id(family):
    celebration, guest, invitation = family
    page = APIClient().get(f'/api/celebration-guests/{guest.id}/').data
    guest_ref, gift_ref = page['guest']['ref'], page['invitations'][0]['guest_ref']
    assert guest_ref != gift_ref
    for ref in (guest_ref, gift_ref):
        assert guest.id.hex not in ref and invitation.id.hex not in ref

    aso = AsoEbi.objects.create(celebration=celebration)
    lace = AsoEbiOption.objects.create(aso_ebi=aso, name='Lace', price_kobo=100000)
    order = {'buyer_name': 'Bisi', 'buyer_phone': '08030000001', 'consent': True,
             'items': [{'option': str(lace.id), 'quantity': 1}]}
    gift = {'giver_name': 'Bisi', 'amount_kobo': 50000, 'consent': True}
    shop, gifts = f'/api/aso-ebi-shop/{aso.id}/orders/', GiftPage.objects.create(celebration=celebration)
    gifts = f'/api/gift-shop/{gifts.id}/gifts/'

    assert APIClient().post(shop, {**order, 'ref': guest_ref}, format='json').status_code == 201
    assert AsoEbiOrder.objects.get().celebration_guest == guest
    assert APIClient().post(gifts, {**gift, 'ref': gift_ref}, format='json').status_code == 201
    assert Gift.objects.get().invitation == invitation

    # Pages opened before this change still send the ids; a wrong ref links nobody.
    assert APIClient().post(shop, {**order, 'guest': str(guest.id)}, format='json').status_code == 201
    assert AsoEbiOrder.objects.filter(celebration_guest=guest).count() == 2
    assert APIClient().post(gifts, {**gift, 'ref': 'f' * 32}, format='json').status_code == 201
    assert Gift.objects.filter(invitation=None, celebration_guest=None).count() == 1


def test_a_ref_only_works_for_its_own_celebration(family, user):
    _, guest, _ = family
    other = Celebration.objects.create(owner=user, name='Other')
    guests = CelebrationGuest.objects.filter(celebration=other)
    assert guest_refs.find(guest_refs.ref_for(guest), guests) is None
