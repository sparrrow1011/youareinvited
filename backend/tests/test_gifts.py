"""Digital gifts (roadmap 2.3): gift pages, wishlist, giving, payments and the thank-you list."""

import hashlib
import hmac
import json
import logging

import pytest
from django.contrib.auth.models import User
from django.core.cache import cache
from rest_framework.test import APIClient

from invitations import paystack
from invitations.models import (
    Celebration, CelebrationGuest, CelebrationMember, Event, Gift, GiftPage, Invitation, PayoutAccount, WishlistItem,
)

pytestmark = pytest.mark.django_db

SECRET = 'sk_test_unit_tests_only'


@pytest.fixture(autouse=True)
def setup(settings, monkeypatch):
    cache.clear()  # anonymous requests are throttled across tests
    settings.FRONTEND_URL = 'https://app.example.test'
    settings.HOST_PAYMENTS_FEE_PERCENT = 3.0
    settings.HOST_PAYMENTS_FEE_FLAT_KOBO = 10000
    monkeypatch.setattr(logging.getLogger('django.request'), 'disabled', True)
    yield
    cache.clear()


def make_user(email):
    return User.objects.create_user(username=email, email=email, password='testpassword123')


def client_for(user=None):
    client = APIClient()
    if user:
        client.force_authenticate(user=user)
    return client


@pytest.fixture
def host(user):
    return client_for(user)


@pytest.fixture
def celebration(user):
    return Celebration.objects.create(owner=user, name='Ada & Tolu')


@pytest.fixture
def page(celebration, user):
    return GiftPage.objects.create(
        celebration=celebration, created_by=user, message='Thank you for celebrating with us',
        bank_name='GTBank', account_number='0123456789', account_name='Ada Bello',
    )


@pytest.fixture
def fridge(page):
    return WishlistItem.objects.create(gift_page=page, name='Fridge', price_kobo=50000000)


@pytest.fixture
def kettle(page):
    return WishlistItem.objects.create(gift_page=page, name='Kettle', price_kobo=2000000, allow_partial=False)


def gift_body(**extra):
    return {
        'giver_name': 'Bisi Adeyemi',
        'giver_phone': '0803 123 4567',
        'message': 'Happy married life!',
        'amount_kobo': 1000000,
        'consent': True,
        **extra,
    }


def give(page, **extra):
    return client_for().post(f'/api/gift-shop/{page.id}/gifts/', gift_body(**extra), format='json')


class FakePaystack:
    def __init__(self, monkeypatch):
        self.initialized = []
        self.transactions = {}
        monkeypatch.setattr(paystack, 'initialize_transaction', self.initialize)
        monkeypatch.setattr(paystack, 'verify_transaction', lambda ref: self.transactions[ref])

    def initialize(self, **kwargs):
        self.initialized.append(kwargs)
        return {'authorization_url': f"https://checkout.paystack.test/{kwargs['reference']}"}

    def paid(self, gift, **overrides):
        data = {
            'id': 77, 'status': 'success', 'reference': gift.paystack_reference,
            'amount': gift.total_kobo, 'currency': 'NGN', 'channel': 'card',
            'paid_at': '2026-12-20T10:00:00.000Z',
            'metadata': {'kind': 'gift', 'gift_id': str(gift.id)},
            **overrides,
        }
        self.transactions[gift.paystack_reference] = data
        return data


@pytest.fixture
def online(settings, monkeypatch, user, page):
    settings.PAYSTACK_SECRET_KEY = SECRET
    settings.HOST_PAYMENTS_ONLINE = True
    fake = FakePaystack(monkeypatch)
    PayoutAccount.objects.create(
        user=user, bank_code='058', bank_name='GTBank', account_number='0123456789',
        account_name='ADA BELLO', subaccount_code='ACCT_host123',
    )
    page.online_payments = True
    page.save()
    return fake


def signed_webhook(payload):
    body = json.dumps(payload).encode()
    signature = hmac.new(SECRET.encode(), body, hashlib.sha512).hexdigest()
    return client_for().post(
        '/api/payments/paystack/webhook/', data=body, content_type='application/json',
        HTTP_X_PAYSTACK_SIGNATURE=signature,
    )


# ── host setup ────────────────────────────────────────────────────────────


def test_host_creates_one_gift_page_per_celebration(host, celebration):
    response = host.post('/api/gift-pages/', {'celebration': str(celebration.id), 'title': 'Our gifts'}, format='json')
    assert response.status_code == 201
    assert response.data['target'] == {'type': 'celebration', 'id': str(celebration.id), 'name': 'Ada & Tolu', 'date': None, 'occasion': '', 'look': '', 'colourway': ''}
    again = host.post('/api/gift-pages/', {'celebration': str(celebration.id)}, format='json')
    assert again.status_code == 409
    assert again.data['id'] == response.data['id']


def test_gift_page_for_an_event(host, user):
    event = Event.objects.create(owner=user, name='Birthday', date='2026-12-01')
    response = host.post('/api/gift-pages/', {'event': str(event.id)}, format='json')
    assert response.status_code == 201
    assert host.get(f'/api/gift-pages/?event={event.id}').data[0]['id'] == response.data['id']


def test_outsiders_cannot_see_or_create_gift_pages(page, celebration):
    stranger = client_for(make_user('stranger@example.com'))
    assert stranger.get(f'/api/gift-pages/{page.id}/').status_code == 404
    assert stranger.post('/api/gift-pages/', {'celebration': str(celebration.id)}, format='json').status_code == 404
    assert client_for().get(f'/api/gift-pages/{page.id}/').status_code == 401


def test_planner_manages_gifts_but_usher_does_not(page, celebration):
    planner, usher = make_user('planner@example.com'), make_user('usher@example.com')
    CelebrationMember.objects.create(celebration=celebration, user=planner, role='planner')
    CelebrationMember.objects.create(celebration=celebration, user=usher, role='usher')
    assert client_for(planner).get(f'/api/gift-pages/{page.id}/gifts/').status_code == 200
    assert client_for(usher).get(f'/api/gift-pages/{page.id}/gifts/').status_code == 404


def test_account_number_must_be_ten_digits(host, page):
    response = host.patch(f'/api/gift-pages/{page.id}/', {'account_number': '12345'}, format='json')
    assert response.status_code == 400


def test_wishlist_items_add_edit_and_remove(host, page):
    response = host.post(f'/api/gift-pages/{page.id}/items/', {'name': 'Blender', 'price_kobo': 4500000}, format='json')
    assert response.status_code == 201
    item_id = response.data['id']
    assert host.patch(f'/api/gift-pages/{page.id}/items/{item_id}/', {'price_kobo': 5000000}, format='json').data['price_kobo'] == 5000000
    assert host.post(f'/api/gift-pages/{page.id}/items/', {'name': 'Cheap', 'price_kobo': 500}, format='json').status_code == 400
    assert host.delete(f'/api/gift-pages/{page.id}/items/{item_id}/').status_code == 204
    assert not WishlistItem.objects.filter(pk=item_id).exists()


def test_removing_an_item_with_gifts_hides_it(host, page, fridge):
    give(page, item=str(fridge.id))
    response = host.delete(f'/api/gift-pages/{page.id}/items/{fridge.id}/')
    assert response.status_code == 200
    fridge.refresh_from_db()
    assert fridge.is_active is False
    assert client_for().get(f'/api/gift-shop/{page.id}/').data['items'] == []


# ── giving ────────────────────────────────────────────────────────────────


def test_public_page_shows_what_guests_need_and_no_gifts(page, fridge):
    give(page, item=str(fridge.id), amount_kobo=10000000)
    data = client_for().get(f'/api/gift-shop/{page.id}/').data
    assert data['host_name'] == ''  # no name set: never the host's email
    assert data['accepts_cash'] is True
    assert data['can_pay_online'] is False
    item = data['items'][0]
    assert item['percent'] == 20
    assert item['remaining_kobo'] == 40000000
    assert 'given_kobo' not in item
    assert 'gifts' not in data
    assert 'account_number' not in data  # bank details only after a guest records a gift


def test_guest_gives_cash_and_sees_bank_details(page):
    response = give(page)
    assert response.status_code == 201
    assert response.data['status'] == 'pending'
    assert response.data['bank']['account_number'] == '0123456789'
    gift = Gift.objects.get(pk=response.data['id'])
    assert gift.giver_phone == '+2348031234567'
    assert gift.consent_at is not None
    assert gift.fee_kobo == 0


def test_consent_is_required(page):
    assert give(page, consent=False).status_code == 400


def test_closed_page_refuses_gifts(page):
    page.is_open = False
    page.save()
    assert give(page).data['code'] == 'closed'


def test_cash_off_requires_a_wishlist_item(page, fridge):
    page.accepts_cash = False
    page.save()
    assert give(page).data['code'] == 'item_required'
    assert give(page, item=str(fridge.id)).status_code == 201


def test_cannot_give_more_than_what_is_left(page, fridge):
    assert give(page, item=str(fridge.id), amount_kobo=45000000).status_code == 201
    response = give(page, item=str(fridge.id), amount_kobo=10000000)
    assert response.data['code'] == 'more_than_remaining'
    assert give(page, item=str(fridge.id), amount_kobo=5000000).status_code == 201
    assert give(page, item=str(fridge.id), amount_kobo=10000).data['code'] == 'fully_given'


def test_whole_items_must_be_given_in_full(page, kettle):
    assert give(page, item=str(kettle.id), amount_kobo=1000000).data['code'] == 'whole_item_only'
    assert give(page, item=str(kettle.id), amount_kobo=2000000).status_code == 201


def test_cancelled_gifts_free_up_the_item(host, page, kettle):
    gift_id = give(page, item=str(kettle.id), amount_kobo=2000000).data['id']
    assert give(page, item=str(kettle.id), amount_kobo=2000000).data['code'] == 'fully_given'
    host.patch(f'/api/gift-pages/{page.id}/gifts/{gift_id}/', {'status': 'cancelled'}, format='json')
    second = give(page, item=str(kettle.id), amount_kobo=2000000)
    assert second.status_code == 201
    # Bringing the first one back would give it twice.
    response = host.patch(f'/api/gift-pages/{page.id}/gifts/{gift_id}/', {'status': 'pending'}, format='json')
    assert response.data['code'] == 'fully_given'


def test_item_from_another_page_is_refused(page, user):
    other = GiftPage.objects.create(event=Event.objects.create(owner=user, name='Other', date='2026-12-01'))
    item = WishlistItem.objects.create(gift_page=other, name='Car', price_kobo=900000000)
    assert give(page, item=str(item.id)).data['code'] == 'unknown_item'


def test_gift_links_to_the_guest_only_when_they_belong(page, celebration, user):
    guest = CelebrationGuest.objects.create(celebration=celebration, name='Bisi')
    other_guest = CelebrationGuest.objects.create(
        celebration=Celebration.objects.create(owner=user, name='Other'), name='Kunle',
    )
    mine = Gift.objects.get(pk=give(page, guest=str(guest.id)).data['id'])
    assert mine.celebration_guest_id == guest.id
    theirs = Gift.objects.get(pk=give(page, guest=str(other_guest.id)).data['id'])
    assert theirs.celebration_guest_id is None


def test_giver_sees_only_their_own_gift(page):
    gift_id = give(page).data['id']
    give(page, giver_name='Someone else')
    data = client_for().get(f'/api/gifts/{gift_id}/').data
    assert data['giver_name'] == 'Bisi Adeyemi'
    assert 'thanked_at' not in data
    assert data['gift_page']['title'] == 'Gifts'


def test_transfer_sent_is_recorded_once(page):
    gift_id = give(page).data['id']
    first = client_for().post(f'/api/gifts/{gift_id}/transfer-sent/').data['transfer_claimed_at']
    second = client_for().post(f'/api/gifts/{gift_id}/transfer-sent/').data['transfer_claimed_at']
    assert first and first == second


# ── thank-you list ────────────────────────────────────────────────────────


def test_host_marks_received_and_thanked(host, page):
    gift_id = give(page).data['id']
    assert host.patch(f'/api/gift-pages/{page.id}/gifts/{gift_id}/', {'thanked': True}, format='json').data['code'] == 'not_received'
    response = host.patch(f'/api/gift-pages/{page.id}/gifts/{gift_id}/', {'status': 'received'}, format='json')
    assert response.data['status'] == 'received'
    assert response.data['payment_method'] == 'transfer'
    response = host.patch(f'/api/gift-pages/{page.id}/gifts/{gift_id}/', {'thanked': True}, format='json')
    assert response.data['thanked_at'] is not None
    summary = host.get(f'/api/gift-pages/{page.id}/').data['summary']
    assert summary['received'] == 1 and summary['received_kobo'] == 1000000 and summary['to_thank'] == 0
    # Received gifts no longer show bank details to the giver.
    assert 'bank' not in client_for().get(f'/api/gifts/{gift_id}/').data


def test_host_records_a_cash_gift(host, page):
    response = host.post(f'/api/gift-pages/{page.id}/gifts/', {
        'giver_name': 'Uncle Femi', 'amount_kobo': 5000000, 'payment_method': 'cash',
    }, format='json')
    assert response.status_code == 201
    assert response.data['status'] == 'received'
    assert response.data['added_by_host'] is True


def test_export_is_csv_and_safe(host, page):
    give(page, giver_name='=HYPERLINK("x")')
    response = host.get(f'/api/gift-pages/{page.id}/gifts/export/')
    assert response['Content-Type'] == 'text/csv'
    body = response.content.decode()
    assert "'=HYPERLINK" in body
    assert 'Happy married life!' in body


def test_gift_page_with_gifts_cannot_be_deleted(host, page):
    give(page)
    assert host.delete(f'/api/gift-pages/{page.id}/').data['code'] == 'has_gifts'


def test_event_and_celebration_with_gifts_cannot_be_deleted(host, page, celebration, user):
    give(page)
    assert host.delete(f'/api/celebrations/{celebration.id}/').data['code'] == 'has_gifts'
    event = Event.objects.create(owner=user, name='Birthday', date='2026-12-01')
    event_page = GiftPage.objects.create(event=event)
    give(event_page)
    assert host.delete(f'/api/events/{event.id}/').data['code'] == 'has_gifts'


# ── guest links ───────────────────────────────────────────────────────────


def test_invitation_and_guest_page_show_the_gift_page(page, celebration, user):
    event = Event.objects.create(owner=user, name='Wedding', date='2026-12-01', celebration=celebration)
    guest = CelebrationGuest.objects.create(celebration=celebration, name='Bisi')
    invitation = Invitation.objects.create(event=event, name='Bisi', celebration_guest=guest)
    assert client_for().get(f'/api/invitations/{invitation.id}/').data['gift_page']['id'] == str(page.id)
    assert client_for().get(f'/api/celebration-guests/{guest.id}/').data['gift_page']['id'] == str(page.id)
    page.is_open = False
    page.save()
    assert client_for().get(f'/api/invitations/{invitation.id}/').data['gift_page'] is None


# ── giving in the app ─────────────────────────────────────────────────────


def test_online_needs_the_switch_and_a_payout_account(host, page, settings, user):
    settings.HOST_PAYMENTS_ONLINE = False
    assert host.patch(f'/api/gift-pages/{page.id}/', {'online_payments': True}, format='json').data['code'] == 'online_payments_off'
    settings.HOST_PAYMENTS_ONLINE = True
    settings.PAYSTACK_SECRET_KEY = SECRET
    response = host.patch(f'/api/gift-pages/{page.id}/', {'online_payments': True}, format='json')
    assert response.data['code'] == 'payout_account_required'


def test_online_gift_splits_to_host_and_guest_pays_fee(online, page):
    response = give(page, pay_online=True, giver_email='bisi@example.com', amount_kobo=1000000)
    assert response.status_code == 201
    assert response.data['authorization_url'].startswith('https://checkout.paystack.test/gift_')
    call = online.initialized[0]
    assert call['subaccount'] == 'ACCT_host123'
    assert call['transaction_charge_kobo'] == 40000  # 3% of ₦10,000 + ₦100
    assert call['amount_kobo'] == 1040000
    assert call['metadata']['gift_id'] == response.data['id']


def test_online_requires_email(online, page):
    assert give(page, pay_online=True).data['code'] == 'email_required'


def test_webhook_marks_online_gift_received(online, page):
    gift = Gift.objects.get(pk=give(page, pay_online=True, giver_email='bisi@example.com').data['id'])
    payload = {'event': 'charge.success', 'data': online.paid(gift)}
    assert signed_webhook(payload).status_code == 200
    gift.refresh_from_db()
    assert gift.status == Gift.Status.RECEIVED
    assert gift.payment_method == Gift.Method.ONLINE
    assert gift.fee_kobo == 40000
    # Repeating it changes nothing.
    signed_webhook(payload)
    assert Gift.objects.get(pk=gift.id).received_at == gift.received_at


def test_underpaid_webhook_is_ignored(online, page):
    gift = Gift.objects.get(pk=give(page, pay_online=True, giver_email='bisi@example.com').data['id'])
    signed_webhook({'event': 'charge.success', 'data': online.paid(gift, amount=100)})
    gift.refresh_from_db()
    assert gift.status == Gift.Status.PENDING


def test_verify_after_returning_from_paystack(online, page):
    gift = Gift.objects.get(pk=give(page, pay_online=True, giver_email='bisi@example.com').data['id'])
    online.paid(gift)
    assert client_for().post(f'/api/gifts/{gift.id}/verify/').data['status'] == 'received'


def test_cancel_checks_paystack_first(host, online, page):
    gift = Gift.objects.get(pk=give(page, pay_online=True, giver_email='bisi@example.com').data['id'])
    online.paid(gift)
    response = host.patch(f'/api/gift-pages/{page.id}/gifts/{gift.id}/', {'status': 'cancelled'}, format='json')
    assert response.status_code == 409
    assert Gift.objects.get(pk=gift.id).status == Gift.Status.RECEIVED
    # Online gifts stay received.
    again = host.patch(f'/api/gift-pages/{page.id}/gifts/{gift.id}/', {'status': 'pending'}, format='json')
    assert again.data['code'] == 'given_online'


def test_late_online_payment_counts_even_after_cancel(host, online, page):
    gift = Gift.objects.get(pk=give(page, pay_online=True, giver_email='bisi@example.com').data['id'])
    online.transactions[gift.paystack_reference] = {'status': 'abandoned', 'reference': gift.paystack_reference}
    assert host.patch(f'/api/gift-pages/{page.id}/gifts/{gift.id}/', {'status': 'cancelled'}, format='json').status_code == 200
    signed_webhook({'event': 'charge.success', 'data': online.paid(gift)})
    assert Gift.objects.get(pk=gift.id).status == Gift.Status.RECEIVED


def test_gift_update_locks_only_the_gift_row(host, page, fridge, monkeypatch):
    """PostgreSQL refuses FOR UPDATE on the nullable side of the item join."""
    from django.db.models import QuerySet

    gift_id = give(page, item=str(fridge.id)).data['id']
    calls = []
    original = QuerySet.select_for_update

    def spy(self, *args, **kwargs):
        if self.model is Gift:
            calls.append(kwargs.get('of'))
        return original(self, *args, **kwargs)

    monkeypatch.setattr(QuerySet, 'select_for_update', spy)
    response = host.patch(f'/api/gift-pages/{page.id}/gifts/{gift_id}/', {'status': 'received'}, format='json')
    assert response.status_code == 200
    assert calls == [('self',)]


def test_public_pages_never_show_the_hosts_email(page, user):
    user.first_name = user.last_name = ''
    user.save()
    from invitations.gifts import public_page_payload
    assert public_page_payload(page)['host_name'] == ''
    user.profile.brand_name = 'Ada Events'
    user.profile.save()
    page.refresh_from_db()
    assert public_page_payload(page)['host_name'] == 'Ada Events'
    user.first_name, user.last_name = 'Ada', 'Bello'
    user.save()
    page.refresh_from_db()
    assert public_page_payload(page)['host_name'] == 'Ada Bello'
