"""Extra guests in packs of 100: on top of the top event tier, and on top of a
planner plan's monthly allowance."""

from datetime import timedelta

import pytest
from django.contrib.auth.models import User
from django.utils import timezone
from rest_framework.test import APIClient

from invitations import paystack, refunds
from invitations.billing import fulfill_payment
from invitations.guest_packs import month_start
from invitations.models import (
    Event, Invitation, Payment, PlannerEvent, PlannerPlan, PlanTier, ReferralCredit, UserProfile,
)
from invitations.plans import check_guest_limit, event_plan

pytestmark = pytest.mark.django_db

CONSENTED = '2026-01-01T00:00:00Z'


def soon(days=30):
    return (timezone.localdate() + timedelta(days=days)).isoformat()


def client_for(user):
    api = APIClient()
    api.force_authenticate(user=user)
    return api


def add_guests(event, count):
    Invitation.objects.bulk_create([Invitation(event=event, name=f'Guest {i}') for i in range(count)])


def paid(payment, **extra):
    return {
        'status': 'success', 'amount': payment.amount_kobo, 'currency': 'NGN', 'id': 77, 'channel': 'card',
        'reference': payment.reference, **extra,
    }


@pytest.fixture
def host(db):
    return User.objects.create_user(username='host@example.com', email='host@example.com', password='x')


@pytest.fixture
def owambe():
    return PlanTier.objects.get(code='owambe')


@pytest.fixture
def big_event(host, owambe):
    return Event.objects.create(
        owner=host, name='Owambe', date=soon(), guest_consent_at=CONSENTED, plan_tier=owambe,
    )


@pytest.fixture
def paystack_on(settings, monkeypatch):
    settings.PAYSTACK_SECRET_KEY = 'sk_test_unit_tests_only'
    settings.FRONTEND_URL = 'https://app.example.test'
    calls = []

    def initialize(**kwargs):
        calls.append(kwargs)
        return {'authorization_url': f"https://checkout.paystack.test/{kwargs['reference']}"}

    monkeypatch.setattr(paystack, 'initialize_transaction', initialize)
    return calls


# ── Seeded limits ─────────────────────────────────────────────


def test_owambe_and_planner_plans_have_limits_and_pack_prices():
    owambe = PlanTier.objects.get(code='owambe')
    assert (owambe.guest_limit, owambe.extra_pack_price_kobo) == (1500, 4_000_00)
    for plan in PlannerPlan.objects.all():
        assert (plan.monthly_guest_limit, plan.extra_pack_price_kobo) == (1000, 4_000_00)


# ── Event packs ───────────────────────────────────────────────


def test_top_tier_blocks_guests_past_its_limit_and_offers_a_pack(host, big_event):
    add_guests(big_event, 1500)
    response = client_for(host).post(
        '/api/invitations/', {'event': str(big_event.id), 'name': 'One more'}, format='json',
    )
    assert response.status_code == 402
    assert response.data['code'] == 'guest_limit_reached'
    assert response.data['pack_price_kobo'] == 4_000_00
    assert '100 more for ₦4,000' in response.data['detail']


def test_buying_packs_raises_the_event_limit(host, big_event, paystack_on):
    response = client_for(host).post(f'/api/events/{big_event.id}/guest_pack/', {'packs': 3}, format='json')
    assert response.status_code == 201
    assert response.data['amount_kobo'] == 12_000_00
    assert response.data['guests'] == 300
    payment = Payment.objects.get(reference=response.data['reference'])
    assert payment.kind == Payment.Kind.GUEST_PACK and payment.event_id == big_event.id
    assert paystack_on[0]['callback_url'] == f'https://app.example.test/events/{big_event.id}'

    fulfill_payment(payment.reference, paid(payment))
    fulfill_payment(payment.reference, paid(payment))  # webhook and verify both arrive: counted once
    big_event.refresh_from_db()
    assert big_event.extra_guests == 300
    assert event_plan(big_event).guest_limit == 1800
    add_guests(big_event, 1800)
    assert not check_guest_limit(big_event, 1).allowed


def test_packs_are_only_sold_on_tiers_that_offer_them(host, paystack_on):
    free = Event.objects.create(owner=host, name='Small', date=soon(), guest_consent_at=CONSENTED)
    celebration = Event.objects.create(
        owner=host, name='Mid', date=soon(), guest_consent_at=CONSENTED,
        plan_tier=PlanTier.objects.get(code='celebration'),
    )
    api = client_for(host)
    for event in (free, celebration):
        response = api.post(f'/api/events/{event.id}/guest_pack/', {'packs': 1}, format='json')
        assert response.status_code == 400
        assert response.data['code'] == 'no_guest_packs'
    assert not paystack_on


@pytest.mark.parametrize('packs', [0, 51, 'lots'])
def test_pack_count_must_be_sensible(host, big_event, paystack_on, packs):
    response = client_for(host).post(f'/api/events/{big_event.id}/guest_pack/', {'packs': packs}, format='json')
    assert response.status_code == 400


def test_packs_earn_no_referral_credit(host, big_event, paystack_on):
    friend_of = User.objects.create_user(username='ref@example.com', email='ref@example.com', password='x')
    UserProfile.objects.filter(user=host).update(referred_by=friend_of)
    response = client_for(host).post(f'/api/events/{big_event.id}/guest_pack/', {'packs': 1}, format='json')
    payment = Payment.objects.get(reference=response.data['reference'])
    fulfill_payment(payment.reference, paid(payment))
    assert not ReferralCredit.objects.exists()


def test_full_refund_takes_the_event_pack_back(host, big_event, paystack_on, monkeypatch):
    response = client_for(host).post(f'/api/events/{big_event.id}/guest_pack/', {'packs': 2}, format='json')
    payment = Payment.objects.get(reference=response.data['reference'])
    fulfill_payment(payment.reference, paid(payment))
    monkeypatch.setattr(paystack, 'create_refund', lambda **kw: {'id': 5, 'status': 'pending'})
    refund = refunds.start_refund(payment, amount_kobo=None, reason='Asked for it', by=host)
    big_event.refresh_from_db()
    assert refund.undid_purchase
    assert big_event.extra_guests == 0


def test_event_plan_reports_pack_details(host, big_event):
    data = client_for(host).get(f'/api/events/{big_event.id}/').data['plan']
    assert (data['guest_limit'], data['extra_guests'], data['pack_size'], data['pack_price_kobo']) == (1500, 0, 100, 4_000_00)


# ── Planner monthly allowance ─────────────────────────────────


@pytest.fixture
def planner(db):
    user = User.objects.create_user(username='planner@example.com', email='planner@example.com', password='x')
    profile = UserProfile.objects.get(user=user)
    profile.planner_plan = PlannerPlan.objects.get(code='planner-monthly')
    profile.planner_until = timezone.now() + timedelta(days=30)
    profile.save()
    return user


def covered_event(planner, name='Client wedding'):
    event = Event.objects.create(owner=planner, name=name, date=soon(), guest_consent_at=CONSENTED)
    PlannerEvent.objects.update_or_create(planner=planner, event=event, defaults={'covered': True})
    return event


def test_planner_events_share_a_monthly_guest_allowance(planner):
    first, second = covered_event(planner), covered_event(planner, 'Client party')
    add_guests(first, 600)
    add_guests(second, 400)
    check = check_guest_limit(second, 1)
    assert not check.allowed
    data = check.error_response_data()
    assert data['code'] == 'planner_guest_limit_reached'
    assert 'includes 1,000 guests a month' in data['detail']
    assert 'Planner page' in data['detail']


def test_guests_added_in_earlier_months_do_not_count(planner):
    event = covered_event(planner)
    add_guests(event, 1000)
    Invitation.objects.filter(event=event).update(created_at=timezone.now() - timedelta(days=40))
    assert check_guest_limit(event, 1).allowed


def test_planner_pack_adds_guests_for_this_month_only(planner, paystack_on):
    event = covered_event(planner)
    add_guests(event, 1000)
    response = client_for(planner).post('/api/planner/guest_pack/', {'packs': 2}, format='json')
    assert response.status_code == 201
    assert response.data['amount_kobo'] == 8_000_00
    assert paystack_on[0]['callback_url'] == 'https://app.example.test/planner'
    payment = Payment.objects.get(reference=response.data['reference'])
    assert payment.event_id is None
    fulfill_payment(payment.reference, paid(payment, paid_at=timezone.now().isoformat()))

    assert check_guest_limit(event, 200).allowed
    assert not check_guest_limit(event, 201).allowed
    summary = client_for(planner).get('/api/planner/').data['guests']
    assert (summary['limit'], summary['used'], summary['extra']) == (1200, 1000, 200)

    # Next month the pack is gone and the allowance starts again.
    UserProfile.objects.filter(user=planner).update(planner_extra_month=month_start() - timedelta(days=1))
    summary = client_for(planner).get('/api/planner/').data['guests']
    assert (summary['limit'], summary['extra']) == (1000, 0)


def test_planner_pack_needs_an_active_pass(planner, paystack_on):
    UserProfile.objects.filter(user=planner).update(planner_until=timezone.now() - timedelta(days=1))
    response = client_for(planner).post('/api/planner/guest_pack/', {'packs': 1}, format='json')
    assert response.status_code == 400
    assert response.data['code'] == 'no_planner_plan'


def test_planner_without_a_monthly_limit_is_unlimited(planner):
    PlannerPlan.objects.update(monthly_guest_limit=None)
    event = covered_event(planner)
    add_guests(event, 1500)
    assert check_guest_limit(event, 500).allowed
