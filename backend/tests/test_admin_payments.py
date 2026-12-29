"""Admin app: payments, refunds and payouts (roadmap 2.7)."""

from datetime import timedelta

import pytest
from django.contrib.auth.models import User
from django.utils import timezone
from rest_framework.test import APIClient

from invitations import paystack
from invitations.billing import fulfill_payment
from invitations.models import (
    AsoEbi, AsoEbiOrder, Event, Gift, GiftPage, Payment, PayoutAccount, PlannerPlan, PlanTier, Refund, UserProfile,
)
from invitations.refunds import apply_refund_webhook

pytestmark = pytest.mark.django_db


@pytest.fixture
def staff(db):
    return User.objects.create_user(username='staff@example.com', email='staff@example.com', password='x', is_staff=True)


@pytest.fixture
def boss(db):
    return User.objects.create_superuser(username='boss@example.com', email='boss@example.com', password='x')


@pytest.fixture
def host(db):
    return User.objects.create_user(username='host@example.com', email='host@example.com', password='x')


def as_user(user):
    api = APIClient()
    api.force_authenticate(user=user)
    return api


@pytest.fixture
def refunds(monkeypatch):
    calls = []

    def create_refund(**kwargs):
        calls.append(kwargs)
        return {'id': 5000 + len(calls), 'status': 'pending'}

    monkeypatch.setattr(paystack, 'create_refund', create_refund)
    return calls


@pytest.fixture
def upgrade(host):
    """A paid upgrade: the event went from free to the Celebration tier."""
    event = Event.objects.create(owner=host, name='Ada & Tolu', date=timezone.localdate() + timedelta(days=30))
    tier = PlanTier.objects.get(code='celebration')
    payment = Payment.objects.create(
        user=host, event=event, event_name=event.name, tier=tier, amount_kobo=tier.price_kobo, reference='bid_up',
    )
    fulfill_payment(payment.reference, {'status': 'success', 'amount': tier.price_kobo, 'currency': 'NGN', 'id': 1})
    payment.refresh_from_db()
    return payment


# ── access ────────────────────────────────────────────────────────────────


def test_money_pages_are_staff_only(host):
    for url in ('/api/superadmin/payments/', '/api/superadmin/guest-payments/', '/api/superadmin/payouts/'):
        assert as_user(host).get(url).status_code == 403
        assert APIClient().get(url).status_code == 401


def test_only_superusers_refund(staff, upgrade, refunds):
    response = as_user(staff).post(f'/api/superadmin/payments/{upgrade.id}/refund/', {'reason': 'x'}, format='json')
    assert response.status_code == 403
    assert refunds == []
    assert as_user(staff).get('/api/superadmin/payments/').data['can_refund'] is False


# ── payments list ─────────────────────────────────────────────────────────


def test_payments_list_with_totals_and_filters(staff, upgrade, host):
    Payment.objects.create(
        user=host, kind=Payment.Kind.PLANNER_PASS, planner_plan=PlannerPlan.objects.get(code='planner-monthly'),
        amount_kobo=25_000_00, reference='bid_pass',
    )
    data = as_user(staff).get('/api/superadmin/payments/').data
    assert data['count'] == 2
    assert data['totals']['gross_kobo'] == upgrade.amount_kobo
    labels = {row['reference']: row['label'] for row in data['results']}
    assert labels == {'bid_up': 'Celebration', 'bid_pass': 'Planner monthly'}

    only_passes = as_user(staff).get('/api/superadmin/payments/?kind=planner_pass').data
    assert [r['reference'] for r in only_passes['results']] == ['bid_pass']
    searched = as_user(staff).get('/api/superadmin/payments/?q=ada').data
    assert [r['reference'] for r in searched['results']] == ['bid_up']


# ── refunds ───────────────────────────────────────────────────────────────


def test_full_refund_takes_the_upgrade_back(boss, upgrade, refunds):
    response = as_user(boss).post(
        f'/api/superadmin/payments/{upgrade.id}/refund/', {'reason': 'Event cancelled'}, format='json',
    )
    assert response.status_code == 201
    assert refunds[0] == {'transaction': 'bid_up', 'amount_kobo': upgrade.amount_kobo, 'note': 'Event cancelled'}
    assert response.data['refunded_kobo'] == upgrade.amount_kobo
    assert response.data['refundable_kobo'] == 0
    refund = response.data['refunds'][0]
    assert refund['status'] == 'pending' and refund['undid_purchase'] is True
    assert Event.objects.get(pk=upgrade.event_id).plan_tier is None

    again = as_user(boss).post(f'/api/superadmin/payments/{upgrade.id}/refund/', {'reason': 'x'}, format='json')
    assert again.status_code == 400


def test_partial_refund_keeps_the_upgrade(boss, upgrade, refunds):
    response = as_user(boss).post(
        f'/api/superadmin/payments/{upgrade.id}/refund/', {'reason': 'Goodwill', 'amount_kobo': 5_000_00}, format='json',
    )
    assert response.status_code == 201
    assert response.data['refundable_kobo'] == upgrade.amount_kobo - 5_000_00
    assert response.data['refunds'][0]['undid_purchase'] is False
    assert Event.objects.get(pk=upgrade.event_id).plan_tier_id == upgrade.tier_id

    too_much = as_user(boss).post(
        f'/api/superadmin/payments/{upgrade.id}/refund/', {'reason': 'x', 'amount_kobo': upgrade.amount_kobo},
        format='json',
    )
    assert too_much.status_code == 400


def test_refund_needs_a_reason(boss, upgrade, refunds):
    response = as_user(boss).post(f'/api/superadmin/payments/{upgrade.id}/refund/', {'reason': ' '}, format='json')
    assert response.status_code == 400
    assert refunds == []


def test_unpaid_payments_cannot_be_refunded(boss, host, refunds):
    pending = Payment.objects.create(
        user=host, event_name='x', tier=PlanTier.objects.get(code='celebration'), amount_kobo=100, reference='bid_p',
    )
    assert as_user(boss).post(f'/api/superadmin/payments/{pending.id}/refund/', {'reason': 'x'}, format='json').status_code == 400


def test_paystack_refusal_records_nothing(boss, upgrade, monkeypatch):
    def refuse(**kwargs):
        raise paystack.PaystackError('Transaction has been fully reversed')

    monkeypatch.setattr(paystack, 'create_refund', refuse)
    response = as_user(boss).post(f'/api/superadmin/payments/{upgrade.id}/refund/', {'reason': 'x'}, format='json')
    assert response.status_code == 400
    assert 'fully reversed' in response.data['detail']
    assert not Refund.objects.exists()
    assert Event.objects.get(pk=upgrade.event_id).plan_tier_id == upgrade.tier_id


def test_full_refund_of_a_pass_removes_its_days(boss, host, refunds):
    profile = UserProfile.objects.get(user=host)
    plan = PlannerPlan.objects.get(code='planner-monthly')
    payment = Payment.objects.create(
        user=host, kind=Payment.Kind.PLANNER_PASS, planner_plan=plan, amount_kobo=plan.price_kobo, reference='bid_pass',
    )
    fulfill_payment(payment.reference, {'status': 'success', 'amount': plan.price_kobo, 'currency': 'NGN', 'id': 2})
    profile.refresh_from_db()
    assert profile.planner_active()

    as_user(boss).post(f'/api/superadmin/payments/{payment.id}/refund/', {'reason': 'Changed mind'}, format='json')
    profile.refresh_from_db()
    assert not profile.planner_active()


def test_refund_webhooks_update_the_refund(boss, upgrade, refunds):
    as_user(boss).post(f'/api/superadmin/payments/{upgrade.id}/refund/', {'reason': 'x'}, format='json')
    refund = Refund.objects.get()
    apply_refund_webhook('refund.processed', {'id': int(refund.paystack_refund_id), 'status': 'processed'})
    refund.refresh_from_db()
    assert refund.status == Refund.Status.PROCESSED
    assert refund.processed_at is not None


def test_failed_refund_frees_the_amount(boss, upgrade, refunds):
    as_user(boss).post(
        f'/api/superadmin/payments/{upgrade.id}/refund/', {'reason': 'x', 'amount_kobo': 1_000_00}, format='json',
    )
    apply_refund_webhook('refund.failed', {'transaction_reference': 'bid_up', 'status': 'failed'})
    data = as_user(boss).get('/api/superadmin/payments/').data['results'][0]
    assert data['refunded_kobo'] == 0
    assert data['refunds'][0]['status'] == 'failed'


# ── guest payments and payouts ────────────────────────────────────────────


def test_guest_payments_and_payouts(staff, host):
    PayoutAccount.objects.create(
        user=host, bank_code='058', bank_name='GTBank', account_number='0123456789',
        account_name='ADA HOST', subaccount_code='ACCT_x',
    )
    event = Event.objects.create(owner=host, name='Party', date=timezone.localdate() + timedelta(days=9))
    aso = AsoEbi.objects.create(event=event, title='Gold lace')
    AsoEbiOrder.objects.create(
        aso_ebi=aso, buyer_name='Kemi', subtotal_kobo=30_000_00, fee_kobo=600_00, status='paid',
        paystack_reference='aso_1', paid_at=timezone.now(),
    )
    AsoEbiOrder.objects.create(aso_ebi=aso, buyer_name='Cash buyer', subtotal_kobo=9_000_00, status='paid')
    page = GiftPage.objects.create(event=event)
    Gift.objects.create(
        gift_page=page, giver_name='Bisi', amount_kobo=10_000_00, fee_kobo=200_00, status='received',
        paystack_reference='gift_1', received_at=timezone.now(),
    )

    guest = as_user(staff).get('/api/superadmin/guest-payments/').data
    assert {row['payer'] for row in guest['results']} == {'Kemi', 'Bisi'}  # in-app only
    assert guest['totals'] == {'paid_count': 2, 'to_hosts_kobo': 40_000_00, 'fees_kobo': 800_00}
    assert as_user(staff).get('/api/superadmin/guest-payments/?type=gift').data['results'][0]['host'] == 'host@example.com'

    payouts = as_user(staff).get('/api/superadmin/payouts/').data
    row = payouts['results'][0]
    assert row['account_number'].endswith('6789') and '0123' not in row['account_number']
    assert row['ready'] is True
    assert row['to_host_kobo'] == 40_000_00
    assert row['fees_kobo'] == 800_00
    assert payouts['totals']['accounts'] == 1


def test_refunding_both_upgrades_leaves_the_event_free(boss, upgrade, refunds):
    """Celebration, then upgraded to Grand: refund Celebration, then Grand."""
    event = Event.objects.get(pk=upgrade.event_id)
    grand = PlanTier.objects.get(code='grand')
    second = Payment.objects.create(
        user=upgrade.user, event=event, event_name=event.name, tier=grand, previous_tier=upgrade.tier,
        amount_kobo=grand.price_kobo - upgrade.tier.price_kobo, reference='bid_up2',
    )
    fulfill_payment(second.reference, {'status': 'success', 'amount': second.amount_kobo, 'currency': 'NGN', 'id': 3})
    assert Event.objects.get(pk=event.pk).plan_tier_id == grand.id

    as_user(boss).post(f'/api/superadmin/payments/{upgrade.id}/refund/', {'reason': 'first'}, format='json')
    assert Event.objects.get(pk=event.pk).plan_tier_id == grand.id  # Grand is still paid for

    as_user(boss).post(f'/api/superadmin/payments/{second.id}/refund/', {'reason': 'second'}, format='json')
    assert Event.objects.get(pk=event.pk).plan_tier is None


def test_refunding_the_upgrade_keeps_the_earlier_paid_tier(boss, upgrade, refunds):
    event = Event.objects.get(pk=upgrade.event_id)
    grand = PlanTier.objects.get(code='grand')
    second = Payment.objects.create(
        user=upgrade.user, event=event, event_name=event.name, tier=grand, previous_tier=upgrade.tier,
        amount_kobo=grand.price_kobo - upgrade.tier.price_kobo, reference='bid_up3',
    )
    fulfill_payment(second.reference, {'status': 'success', 'amount': second.amount_kobo, 'currency': 'NGN', 'id': 4})
    as_user(boss).post(f'/api/superadmin/payments/{second.id}/refund/', {'reason': 'downgrade'}, format='json')
    assert Event.objects.get(pk=event.pk).plan_tier_id == upgrade.tier_id
