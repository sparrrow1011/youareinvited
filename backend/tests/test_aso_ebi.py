"""Aso-ebi (roadmap 2.2): options, orders, payments and the collection list."""

import hashlib
import hmac
import json
import logging
from datetime import timedelta

import pytest
from django.contrib.auth.models import User
from django.core.cache import cache
from django.utils import timezone
from rest_framework.test import APIClient

from invitations import asoebi, paystack
from invitations.models import (
    AsoEbi, AsoEbiOption, AsoEbiOrder, Celebration, CelebrationMember, Event, Invitation, PayoutAccount,
)

pytestmark = pytest.mark.django_db

SECRET = 'sk_test_unit_tests_only'


@pytest.fixture(autouse=True)
def setup(settings, monkeypatch):
    cache.clear()  # anonymous requests are throttled across tests
    settings.FRONTEND_URL = 'https://app.example.test'
    settings.HOST_PAYMENTS_FEE_PERCENT = 3.0
    settings.HOST_PAYMENTS_FEE_FLAT_KOBO = 10000
    # Django 5.0 on Python 3.14 crashes logging 5xx responses locally.
    monkeypatch.setattr(logging.getLogger('django.request'), 'disabled', True)
    yield
    cache.clear()  # don't leave rate-limit counts for the next test file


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
def aso(celebration, user):
    aso = AsoEbi.objects.create(
        celebration=celebration, title="Bride's family", created_by=user,
        bank_name='GTBank', account_number='0123456789', account_name='Ada Bello',
    )
    return aso


@pytest.fixture
def fabric(aso):
    return AsoEbiOption.objects.create(aso_ebi=aso, name='Fabric, 6 yards', colour='Wine', price_kobo=2500000)


@pytest.fixture
def gele(aso):
    return AsoEbiOption.objects.create(aso_ebi=aso, name='Gele', price_kobo=800000, quantity_available=2)


def order_body(*items, **extra):
    return {
        'buyer_name': 'Bisi Adeyemi',
        'buyer_phone': '0803 123 4567',
        'consent': True,
        'items': [{'option': str(option.id), 'quantity': quantity} for option, quantity in items],
        **extra,
    }


def place(aso, *items, **extra):
    return client_for().post(f'/api/aso-ebi-shop/{aso.id}/orders/', order_body(*items, **extra), format='json')


class FakePaystack:
    def __init__(self, monkeypatch):
        self.initialized = []
        self.transactions = {}
        monkeypatch.setattr(paystack, 'initialize_transaction', self.initialize)
        monkeypatch.setattr(paystack, 'verify_transaction', lambda ref: self.transactions[ref])
        monkeypatch.setattr(paystack, 'list_banks', lambda: [{'name': 'GTBank', 'code': '058'}])
        monkeypatch.setattr(paystack, 'resolve_account', lambda number, code: 'ADA BELLO')
        monkeypatch.setattr(paystack, 'create_subaccount', lambda **kw: 'ACCT_host123')
        monkeypatch.setattr(paystack, 'update_subaccount', lambda code, **kw: code)

    def initialize(self, **kwargs):
        self.initialized.append(kwargs)
        return {'authorization_url': f"https://checkout.paystack.test/{kwargs['reference']}"}

    def paid(self, order, **overrides):
        data = {
            'id': 99, 'status': 'success', 'reference': order.paystack_reference,
            'amount': order.total_kobo, 'currency': 'NGN', 'channel': 'card',
            'paid_at': '2026-12-20T10:00:00.000Z',
            'metadata': {'kind': 'aso_ebi', 'aso_ebi_order_id': str(order.id)},
            **overrides,
        }
        self.transactions[order.paystack_reference] = data
        return data


@pytest.fixture
def online(settings, monkeypatch, user, aso):
    settings.PAYSTACK_SECRET_KEY = SECRET
    settings.HOST_PAYMENTS_ONLINE = True
    fake = FakePaystack(monkeypatch)
    PayoutAccount.objects.create(
        user=user, bank_code='058', bank_name='GTBank', account_number='0123456789',
        account_name='ADA BELLO', subaccount_code='ACCT_host123',
    )
    aso.online_payments = True
    aso.save()
    return fake


def signed_webhook(payload):
    body = json.dumps(payload).encode()
    signature = hmac.new(SECRET.encode(), body, hashlib.sha512).hexdigest()
    return client_for().post(
        '/api/payments/paystack/webhook/', data=body, content_type='application/json',
        HTTP_X_PAYSTACK_SIGNATURE=signature,
    )


# ── host setup ────────────────────────────────────────────────────────────


def test_host_creates_aso_ebi_for_celebration_and_event(host, user, celebration):
    response = host.post('/api/aso-ebi/', {'celebration': str(celebration.id), 'title': "Groom's family"}, format='json')
    assert response.status_code == 201
    assert response.data['target'] == {
        'type': 'celebration', 'id': str(celebration.id), 'name': 'Ada & Tolu', 'date': None, 'occasion': '', 'look': '', 'colourway': '',
    }
    assert response.data['options'] == []
    assert response.data['online']['active'] is False

    event = Event.objects.create(owner=user, name='Birthday', date='2026-12-01')
    response = host.post('/api/aso-ebi/', {'event': str(event.id)}, format='json')
    assert response.status_code == 201
    assert response.data['title'] == 'Aso-ebi'

    listed = host.get(f'/api/aso-ebi/?celebration={celebration.id}')
    assert [a['title'] for a in listed.data] == ["Groom's family"]


def test_target_is_required_and_must_be_managed(host, celebration):
    assert host.post('/api/aso-ebi/', {}, format='json').data['code'] == 'target_required'
    stranger = client_for(make_user('stranger@example.com'))
    response = stranger.post('/api/aso-ebi/', {'celebration': str(celebration.id)}, format='json')
    assert response.status_code == 404


def test_team_can_manage_but_usher_and_strangers_cannot(aso, celebration):
    co_host, usher = make_user('co@example.com'), make_user('usher@example.com')
    CelebrationMember.objects.create(celebration=celebration, user=co_host, role='co_host')
    CelebrationMember.objects.create(celebration=celebration, user=usher, role='usher')
    assert client_for(co_host).get(f'/api/aso-ebi/{aso.id}/').status_code == 200
    assert client_for(usher).get(f'/api/aso-ebi/{aso.id}/').status_code == 404
    assert client_for(make_user('x@example.com')).get(f'/api/aso-ebi/{aso.id}/').status_code == 404


def test_bank_account_number_must_be_ten_digits(host, aso):
    response = host.patch(f'/api/aso-ebi/{aso.id}/', {'account_number': '12345'}, format='json')
    assert response.status_code == 400


def test_options_add_edit_and_delete(host, aso):
    response = host.post(f'/api/aso-ebi/{aso.id}/options/', {'name': 'Cap', 'price_kobo': 500000}, format='json')
    assert response.status_code == 201
    option_id = response.data['id']
    assert host.post(f'/api/aso-ebi/{aso.id}/options/', {'name': 'Free', 'price_kobo': 0}, format='json').status_code == 400

    response = host.patch(f'/api/aso-ebi/{aso.id}/options/{option_id}/', {'price_kobo': 600000}, format='json')
    assert response.data['price_kobo'] == 600000
    assert host.delete(f'/api/aso-ebi/{aso.id}/options/{option_id}/').status_code == 204
    assert not AsoEbiOption.objects.filter(pk=option_id).exists()


def test_deleting_an_ordered_option_hides_it(host, aso, fabric):
    place(aso, (fabric, 1))
    response = host.delete(f'/api/aso-ebi/{aso.id}/options/{fabric.id}/')
    assert response.status_code == 200
    fabric.refresh_from_db()
    assert fabric.is_active is False
    assert client_for().get(f'/api/aso-ebi-shop/{aso.id}/').data['options'] == []


# ── buyers ────────────────────────────────────────────────────────────────


def test_public_page_shows_active_options_without_bank_details(aso, fabric, gele):
    data = client_for().get(f'/api/aso-ebi-shop/{aso.id}/').data
    assert data['title'] == "Bride's family"
    assert data['accepting_orders'] is True
    assert [o['name'] for o in data['options']] == ['Fabric, 6 yards', 'Gele']
    assert data['options'][1]['remaining'] == 2
    assert 'account_number' not in json.dumps(data)


def test_buyer_places_order_and_sees_bank_details(aso, fabric, gele):
    response = place(aso, (fabric, 2), (gele, 1), note='Size 14')
    assert response.status_code == 201
    assert response.data['subtotal_kobo'] == 2 * 2500000 + 800000
    assert response.data['fee_kobo'] == 0
    assert response.data['status'] == 'pending'
    assert response.data['bank']['account_number'] == '0123456789'
    assert response.data['authorization_url'] is None

    order = AsoEbiOrder.objects.get()
    assert order.buyer_phone == '+2348031234567'
    assert order.consent_at is not None
    assert [(i.option_name, i.quantity, i.unit_price_kobo) for i in order.items.all()] == [
        ('Fabric, 6 yards', 2, 2500000), ('Gele', 1, 800000),
    ]


def test_order_needs_consent_phone_and_items(aso, fabric):
    assert place(aso, (fabric, 1), consent=False).status_code == 400
    assert place(aso, (fabric, 1), buyer_phone='').status_code == 400
    assert place(aso).status_code == 400


def test_stock_limit_and_cancelled_orders_free_stock(host, aso, gele):
    assert place(aso, (gele, 2)).status_code == 201
    response = place(aso, (gele, 1))
    assert response.status_code == 400
    assert response.data['code'] == 'sold_out'

    order = AsoEbiOrder.objects.get()
    host.patch(f'/api/aso-ebi/{aso.id}/orders/{order.id}/', {'status': 'cancelled'}, format='json')
    assert place(aso, (gele, 1)).status_code == 201

    # Bringing the cancelled order back would oversell.
    response = host.patch(f'/api/aso-ebi/{aso.id}/orders/{order.id}/', {'status': 'pending'}, format='json')
    assert response.data['code'] == 'sold_out'


def test_closed_or_past_deadline_takes_no_orders(aso, fabric):
    aso.is_open = False
    aso.save()
    assert place(aso, (fabric, 1)).data['code'] == 'closed'
    aso.is_open = True
    aso.order_deadline = '2020-01-01'
    aso.save()
    assert place(aso, (fabric, 1)).data['code'] == 'closed'


def test_options_from_another_aso_ebi_are_rejected(aso, fabric, celebration, user):
    other = AsoEbi.objects.create(celebration=celebration, title='Other')
    foreign = AsoEbiOption.objects.create(aso_ebi=other, name='X', price_kobo=100000)
    assert place(aso, (foreign, 1)).data['code'] == 'unknown_option'


# ── manual payments and collection ────────────────────────────────────────


def test_transfer_claim_then_host_marks_paid_and_collected(host, aso, fabric):
    order_id = place(aso, (fabric, 1)).data['id']
    client_for().post(f'/api/aso-ebi-orders/{order_id}/transfer-sent/')
    summary = host.get(f'/api/aso-ebi/{aso.id}/').data['summary']
    assert summary['transfers_to_confirm'] == 1
    assert summary['pending_kobo'] == 2500000

    response = host.patch(f'/api/aso-ebi/{aso.id}/orders/{order_id}/', {'collected': True}, format='json')
    assert response.data['code'] == 'not_paid'

    response = host.patch(f'/api/aso-ebi/{aso.id}/orders/{order_id}/', {'status': 'paid'}, format='json')
    assert response.data['status'] == 'paid'
    assert response.data['payment_method'] == 'transfer'
    response = host.patch(f'/api/aso-ebi/{aso.id}/orders/{order_id}/', {'collected': True}, format='json')
    assert response.data['collected_at'] is not None

    summary = host.get(f'/api/aso-ebi/{aso.id}/').data['summary']
    assert summary == {
        'orders': 1, 'paid_orders': 1, 'pending_orders': 0, 'transfers_to_confirm': 0,
        'collected': 1, 'paid_kobo': 2500000, 'pending_kobo': 0, 'refunds_needed': 0,
    }
    public = client_for().get(f'/api/aso-ebi-orders/{order_id}/').data
    assert public['status'] == 'paid'
    assert 'bank' not in public


def test_host_adds_cash_order(host, aso, fabric):
    response = host.post(f'/api/aso-ebi/{aso.id}/orders/', {
        'buyer_name': 'Aunty Bisi', 'items': [{'option': str(fabric.id), 'quantity': 1}], 'payment_method': 'cash',
    }, format='json')
    assert response.status_code == 201
    assert response.data['status'] == 'paid'
    assert response.data['added_by_host'] is True


def test_export_is_csv_with_formula_guard(host, aso, fabric):
    place(aso, (fabric, 1), buyer_name='=HYPERLINK("x")')
    response = host.get(f'/api/aso-ebi/{aso.id}/orders/export/')
    assert response['Content-Type'] == 'text/csv'
    body = response.content.decode()
    assert "'=HYPERLINK" in body
    assert '1 × Fabric, 6 yards' in body


def test_aso_ebi_with_orders_blocks_deletes(host, user, aso, fabric, celebration):
    place(aso, (fabric, 1))
    assert host.delete(f'/api/aso-ebi/{aso.id}/').data['code'] == 'has_orders'
    assert host.delete(f'/api/celebrations/{celebration.id}/').data['code'] == 'has_aso_ebi_orders'

    event = Event.objects.create(owner=user, name='Party', date='2026-12-01')
    event_aso = AsoEbi.objects.create(event=event)
    option = AsoEbiOption.objects.create(aso_ebi=event_aso, name='Cap', price_kobo=100000)
    place(event_aso, (option, 1))
    assert host.delete(f'/api/events/{event.id}/').data['code'] == 'has_aso_ebi_orders'


# ── paying in the app ─────────────────────────────────────────────────────


def test_fee_is_percent_plus_flat():
    assert asoebi.fee_for(2500000) == 75000 + 10000
    assert asoebi.fee_for(0) == 0


def test_online_payment_splits_to_host_subaccount(online, aso, fabric):
    response = place(aso, (fabric, 1), pay_online=True, buyer_email='bisi@example.com')
    assert response.status_code == 201
    assert response.data['authorization_url'].startswith('https://checkout.paystack.test/aso_')
    call = online.initialized[0]
    assert call['subaccount'] == 'ACCT_host123'
    assert call['transaction_charge_kobo'] == 85000
    assert call['amount_kobo'] == 2500000 + 85000

    order = AsoEbiOrder.objects.get()
    signed_webhook({'event': 'charge.success', 'data': online.paid(order)})
    order.refresh_from_db()
    assert order.status == 'paid'
    assert order.payment_method == 'online'
    assert order.fee_kobo == 85000


def test_online_needs_email_and_short_payment_is_not_accepted(online, aso, fabric):
    assert place(aso, (fabric, 1), pay_online=True).data['code'] == 'email_required'
    order_id = place(aso, (fabric, 1), pay_online=True, buyer_email='b@example.com').data['id']
    order = AsoEbiOrder.objects.get(pk=order_id)
    online.paid(order, amount=100)
    response = client_for().post(f'/api/aso-ebi-orders/{order_id}/verify/')
    assert response.data['status'] == 'pending'


def test_retried_checkout_still_credits_the_first_payment(online, aso, fabric):
    order_id = place(aso, (fabric, 1), pay_online=True, buyer_email='b@example.com').data['id']
    order = AsoEbiOrder.objects.get(pk=order_id)
    first = online.paid(order)
    client_for().post(f'/api/aso-ebi-orders/{order_id}/pay/', {}, format='json')  # new reference
    order.refresh_from_db()
    assert order.paystack_reference != first['reference']

    signed_webhook({'event': 'charge.success', 'data': first})
    order.refresh_from_db()
    assert order.status == 'paid'
    assert order.paystack_reference == first['reference']


def test_online_paid_order_cannot_be_cancelled_by_host(online, host, aso, fabric):
    order_id = place(aso, (fabric, 1), pay_online=True, buyer_email='b@example.com').data['id']
    order = AsoEbiOrder.objects.get(pk=order_id)
    signed_webhook({'event': 'charge.success', 'data': online.paid(order)})
    response = host.patch(f'/api/aso-ebi/{aso.id}/orders/{order_id}/', {'status': 'cancelled'}, format='json')
    assert response.data['code'] == 'paid_online'


def test_online_unavailable_when_switched_off(settings, aso, fabric):
    settings.HOST_PAYMENTS_ONLINE = False
    aso.online_payments = True
    aso.save()
    assert place(aso, (fabric, 1), pay_online=True, buyer_email='b@example.com').data['code'] == 'online_unavailable'
    assert client_for().get(f'/api/aso-ebi-shop/{aso.id}/').data['can_pay_online'] is False


def test_turning_on_online_needs_owner_and_payout_account(settings, monkeypatch, host, user, aso, celebration):
    settings.PAYSTACK_SECRET_KEY = SECRET
    settings.HOST_PAYMENTS_ONLINE = True
    FakePaystack(monkeypatch)
    response = host.patch(f'/api/aso-ebi/{aso.id}/', {'online_payments': True}, format='json')
    assert response.data['code'] == 'payout_account_required'

    co_host = make_user('co@example.com')
    CelebrationMember.objects.create(celebration=celebration, user=co_host, role='co_host')
    response = client_for(co_host).patch(f'/api/aso-ebi/{aso.id}/', {'online_payments': True}, format='json')
    assert response.status_code == 403

    response = host.put('/api/payout-account/', {'bank_code': '058', 'account_number': '0123456789'}, format='json')
    assert response.status_code == 200
    assert response.data['account']['account_name'] == 'ADA BELLO'
    assert response.data['account']['account_number'].endswith('6789')
    assert '0123456789' not in json.dumps(response.data)

    response = host.patch(f'/api/aso-ebi/{aso.id}/', {'online_payments': True}, format='json')
    assert response.status_code == 200
    assert response.data['online']['active'] is True


def test_payout_account_refused_while_switched_off(host, settings):
    settings.HOST_PAYMENTS_ONLINE = False
    response = host.put('/api/payout-account/', {'bank_code': '058', 'account_number': '0123456789'}, format='json')
    assert response.status_code == 503


def test_celebration_guest_page_links_open_aso_ebi(aso, fabric, celebration):
    from invitations.models import CelebrationGuest
    guest = CelebrationGuest.objects.create(celebration=celebration, name='Bisi')
    data = client_for().get(f'/api/celebration-guests/{guest.id}/').data
    assert data['aso_ebis'] == [{'id': str(aso.id), 'title': "Bride's family"}]


# ── on a single event's guest page ────────────────────────────────────────


def event_shop(user, event, title='Aso-ebi', **fields):
    shop = AsoEbi.objects.create(event=event, title=title, created_by=user, **fields)
    return shop, AsoEbiOption.objects.create(aso_ebi=shop, name='Lace', price_kobo=1000000)


def guest_of(event, name='Bisi', **fields):
    return Invitation.objects.create(event=event, name=name, **fields)


def page_links(invitation):
    return [a['title'] for a in client_for().get(f'/api/invitations/{invitation.id}/').data['aso_ebis']]


@pytest.fixture
def party(user):
    return Event.objects.create(owner=user, name='Ada at 60', date=timezone.localdate() + timedelta(days=30))


def test_single_event_guest_page_links_its_aso_ebi(user, party):
    event_shop(user, party, 'Family lace')
    other = Event.objects.create(owner=user, name='Other', date=timezone.localdate() + timedelta(days=9))
    assert page_links(guest_of(party)) == ['Family lace']
    assert page_links(guest_of(other)) == []


def test_guest_page_hides_aso_ebi_that_cannot_be_ordered(user, party):
    today = timezone.localdate()
    event_shop(user, party, 'Last day', order_deadline=today)
    event_shop(user, party, 'Too late', order_deadline=today - timedelta(days=1))
    event_shop(user, party, 'Closed', is_open=False)
    AsoEbi.objects.create(event=party, title='Nothing in it yet', created_by=user)
    _, lace = event_shop(user, party, 'Items hidden')
    AsoEbiOption.objects.filter(pk=lace.pk).update(is_active=False)
    assert page_links(guest_of(party)) == ['Last day']


def test_event_in_a_celebration_links_both(user, party, aso, fabric, celebration):
    party.celebration = celebration
    party.save()
    event_shop(user, party, 'Party only')
    assert page_links(guest_of(party)) == ["Bride's family", 'Party only']


def test_order_from_a_single_event_page_is_erased_with_the_guests_details(user, party):
    from invitations import guest_refs
    shop, lace = event_shop(user, party)
    guest, other = guest_of(party), guest_of(party, 'Tayo')
    for person in (guest, other):  # a number the host never had, so only the link ties them
        assert place(shop, (lace, 1), ref=guest_refs.ref_for(person), note='Size 12').status_code == 201
    order = AsoEbiOrder.objects.get(invitation=guest)
    assert client_for().post(f'/api/invitations/{guest.id}/remove-my-details/').status_code == 200
    order.refresh_from_db()
    assert (order.buyer_phone, order.note, order.buyer_name) == ('', '', 'Bisi Adeyemi')
    assert AsoEbiOrder.objects.get(invitation=other).note == 'Size 12'


def test_order_is_not_tied_to_a_guest_of_another_event(user, party):
    from invitations import guest_refs
    shop, lace = event_shop(user, party)
    other = Event.objects.create(owner=user, name='Other', date=timezone.localdate() + timedelta(days=9))
    place(shop, (lace, 1), ref=guest_refs.ref_for(guest_of(other)))
    assert AsoEbiOrder.objects.get().invitation is None


def test_celebration_guest_ordering_for_one_event_is_linked_to_both(user, party, celebration):
    from invitations import guest_refs
    from invitations.models import CelebrationGuest
    party.celebration = celebration
    party.save()
    shop, lace = event_shop(user, party)
    guest = CelebrationGuest.objects.create(celebration=celebration, name='Bisi')
    invitation = guest_of(party, celebration_guest=guest)
    for person in (guest, invitation):
        place(shop, (lace, 1), ref=guest_refs.ref_for(person))
    assert set(AsoEbiOrder.objects.values_list('celebration_guest', 'invitation')) == {(guest.pk, invitation.pk)}


def test_guest_list_looks_up_aso_ebi_once(host, user, party):
    from django.db import connection
    from django.test.utils import CaptureQueriesContext
    event_shop(user, party)
    for n in range(4):
        guest_of(party, f'Guest {n}')
    with CaptureQueriesContext(connection) as queries:
        assert host.get(f'/api/invitations/?event={party.id}').status_code == 200
    assert sum('FROM "invitations_asoebi" ' in q['sql'] for q in queries) == 1


# ── review fixes ──────────────────────────────────────────────────────────


def test_cancel_checks_a_started_checkout_first(online, host, aso, fabric):
    order_id = place(aso, (fabric, 1), pay_online=True, buyer_email='b@example.com').data['id']
    order = AsoEbiOrder.objects.get(pk=order_id)
    online.paid(order)  # Paystack already has the money
    response = host.patch(f'/api/aso-ebi/{aso.id}/orders/{order_id}/', {'status': 'cancelled'}, format='json')
    assert response.status_code == 409
    order.refresh_from_db()
    assert order.status == 'paid'


def test_cancel_allowed_when_checkout_not_paid(online, host, aso, fabric):
    order_id = place(aso, (fabric, 1), pay_online=True, buyer_email='b@example.com').data['id']
    order = AsoEbiOrder.objects.get(pk=order_id)
    online.paid(order, status='abandoned')
    response = host.patch(f'/api/aso-ebi/{aso.id}/orders/{order_id}/', {'status': 'cancelled'}, format='json')
    assert response.data['status'] == 'cancelled'


def test_late_payment_on_cancelled_order_never_oversells(online, host, aso, gele):
    first_id = place(aso, (gele, 2), pay_online=True, buyer_email='b@example.com').data['id']
    first = AsoEbiOrder.objects.get(pk=first_id)
    online.paid(first, status='abandoned')
    host.patch(f'/api/aso-ebi/{aso.id}/orders/{first_id}/', {'status': 'cancelled'}, format='json')
    assert place(aso, (gele, 2)).status_code == 201  # the stock went to someone else

    first.refresh_from_db()
    signed_webhook({'event': 'charge.success', 'data': online.paid(first)})
    first.refresh_from_db()
    assert first.status == 'cancelled'
    assert first.payment_method == 'online'
    assert host.get(f'/api/aso-ebi/{aso.id}/').data['summary']['refunds_needed'] == 1
    response = host.patch(f'/api/aso-ebi/{aso.id}/orders/{first_id}/', {'status': 'pending'}, format='json')
    assert response.data['code'] == 'sold_out'


def test_late_payment_brings_cancelled_order_back_when_stock_allows(online, host, aso, gele):
    order_id = place(aso, (gele, 1), pay_online=True, buyer_email='b@example.com').data['id']
    order = AsoEbiOrder.objects.get(pk=order_id)
    online.paid(order, status='abandoned')
    host.patch(f'/api/aso-ebi/{aso.id}/orders/{order_id}/', {'status': 'cancelled'}, format='json')
    order.refresh_from_db()
    signed_webhook({'event': 'charge.success', 'data': online.paid(order)})
    order.refresh_from_db()
    assert order.status == 'paid'


def test_marking_a_cancelled_order_paid_checks_stock(host, aso, gele):
    order_id = place(aso, (gele, 2)).data['id']
    host.patch(f'/api/aso-ebi/{aso.id}/orders/{order_id}/', {'status': 'cancelled'}, format='json')
    place(aso, (gele, 2))
    response = host.patch(f'/api/aso-ebi/{aso.id}/orders/{order_id}/', {'status': 'paid'}, format='json')
    assert response.data['code'] == 'sold_out'


def test_restore_locks_the_option_rows(host, aso, gele, monkeypatch):
    order_id = place(aso, (gele, 1)).data['id']
    host.patch(f'/api/aso-ebi/{aso.id}/orders/{order_id}/', {'status': 'cancelled'}, format='json')
    locked = []
    original = AsoEbiOption.objects.select_for_update

    def spy(*args, **kwargs):
        locked.append(True)
        return original(*args, **kwargs)

    monkeypatch.setattr(AsoEbiOption.objects, 'select_for_update', spy)
    assert host.patch(f'/api/aso-ebi/{aso.id}/orders/{order_id}/', {'status': 'pending'}, format='json').status_code == 200
    assert locked


def test_multipart_update_can_clear_stock_limit(host, aso, gele):
    from django.core.files.uploadedfile import SimpleUploadedFile
    from io import BytesIO
    from PIL import Image
    buffer = BytesIO()
    Image.new('RGB', (4, 4), 'red').save(buffer, 'PNG')
    photo = SimpleUploadedFile('gele.png', buffer.getvalue(), content_type='image/png')
    response = host.patch(
        f'/api/aso-ebi/{aso.id}/options/{gele.id}/', {'quantity_available': '', 'image': photo}, format='multipart',
    )
    assert response.status_code == 200, response.data
    gele.refresh_from_db()
    assert gele.quantity_available is None
    gele.image.delete(save=False)


def test_shop_wears_the_celebrations_theme(user, celebration, aso):
    shop = f'/api/aso-ebi-shop/{aso.id}/'
    assert client_for().get(shop).data['target']['look'] == ''
    Event.objects.create(owner=user, name='Church', date='2027-01-06', celebration=celebration)
    Event.objects.create(owner=user, name='Trad', date='2027-01-04', celebration=celebration, theme='trad')
    reception = Event.objects.create(owner=user, name='Reception', date='2027-01-06', celebration=celebration, theme='wedding')
    assert client_for().get(shop).data['target']['look'] == 'trad'  # first event with a theme
    celebration.look_event = reception
    celebration.save(update_fields=['look_event'])
    assert client_for().get(shop).data['target']['look'] == 'wedding'  # the host's pick


def test_event_shop_wears_the_events_theme(user):
    event = Event.objects.create(owner=user, name='Owambe', date='2027-02-01', theme='owambe')
    aso = AsoEbi.objects.create(event=event, title='Fabric', created_by=user)
    assert client_for().get(f'/api/aso-ebi-shop/{aso.id}/').data['target']['look'] == 'owambe'


def test_shop_carries_the_hosts_colour_option(user, celebration, aso):
    shop = f'/api/aso-ebi-shop/{aso.id}/'
    trad = Event.objects.create(
        owner=user, name='Trad', date='2027-01-04', celebration=celebration, theme='trad',
        theme_data={'colourway': 'emerald'},
    )
    target = client_for().get(shop).data['target']
    assert (target['look'], target['colourway']) == ('trad', 'emerald')
    trad.theme_data = {'colourway': ['not', 'text']}
    trad.save(update_fields=['theme_data'])
    assert client_for().get(shop).data['target']['colourway'] == ''
