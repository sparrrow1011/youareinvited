"""Admin app: payments, refunds and payouts (roadmap 2.7)."""

from datetime import timedelta

import pytest
from django.contrib.auth.models import User
from django.utils import timezone
from rest_framework.test import APIClient

from invitations import paystack
from invitations.billing import fulfill_payment
from invitations.guest_packs import month_start, planner_extra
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


def refund_all(boss, payment):
    response = as_user(boss).post(f'/api/superadmin/payments/{payment.id}/refund/', {'reason': 'x'}, format='json')
    assert response.status_code == 201
    return Refund.objects.filter(payment=payment).order_by('-created_at').first()


def webhook(refund, status):
    apply_refund_webhook(f'refund.{status}', {'id': int(refund.paystack_refund_id), 'status': status})
    refund.refresh_from_db()


def buy_pass(host, code, reference):
    plan = PlannerPlan.objects.get(code=code)
    payment = Payment.objects.create(
        user=host, kind=Payment.Kind.PLANNER_PASS, planner_plan=plan, amount_kobo=plan.price_kobo, reference=reference,
    )
    fulfill_payment(reference, {'status': 'success', 'amount': plan.price_kobo, 'currency': 'NGN', 'id': reference})
    return payment


def close_to(a, b):
    return abs(a - b) < timedelta(minutes=1)


def test_failed_refund_gives_the_upgrade_back(boss, upgrade, refunds):
    event = Event.objects.filter(pk=upgrade.event_id)
    refund = refund_all(boss, upgrade)
    assert event.get().plan_tier is None
    for _ in range(2):  # webhooks can repeat
        webhook(refund, 'failed')
        assert event.get().plan_tier_id == upgrade.tier_id
        assert refund.undid_purchase is False

    # Trying again takes it back again, and a late repeat of the first failure changes nothing.
    second = refund_all(boss, upgrade)
    webhook(refund, 'failed')
    assert event.get().plan_tier is None
    webhook(second, 'processed')
    assert event.get().plan_tier is None


def test_failed_refund_never_lowers_a_better_plan(boss, upgrade, refunds):
    refund = refund_all(boss, upgrade)
    grand = PlanTier.objects.get(code='grand')
    Event.objects.filter(pk=upgrade.event_id).update(plan_tier=grand)
    webhook(refund, 'failed')
    assert Event.objects.get(pk=upgrade.event_id).plan_tier_id == grand.id


def test_failed_refund_of_the_earlier_upgrade_gives_it_back(boss, upgrade, refunds):
    """Both upgrades refunded, then the first refund fails: that tier is still paid for."""
    event = Event.objects.get(pk=upgrade.event_id)
    grand = PlanTier.objects.get(code='grand')
    second = Payment.objects.create(
        user=upgrade.user, event=event, event_name=event.name, tier=grand, previous_tier=upgrade.tier,
        amount_kobo=grand.price_kobo - upgrade.tier.price_kobo, reference='bid_up2',
    )
    fulfill_payment(second.reference, {'status': 'success', 'amount': second.amount_kobo, 'currency': 'NGN', 'id': 3})
    first_refund = refund_all(boss, upgrade)
    refund_all(boss, second)
    assert Event.objects.get(pk=event.pk).plan_tier is None
    webhook(first_refund, 'failed')
    assert Event.objects.get(pk=event.pk).plan_tier_id == upgrade.tier_id


def test_refund_that_goes_through_after_failing_takes_the_upgrade_back(boss, upgrade, refunds):
    refund = refund_all(boss, upgrade)
    webhook(refund, 'failed')
    webhook(refund, 'processed')
    assert refund.undid_purchase is True
    assert Event.objects.get(pk=upgrade.event_id).plan_tier is None


def test_refund_that_fails_at_once_leaves_the_upgrade(boss, upgrade, monkeypatch):
    monkeypatch.setattr(paystack, 'create_refund', lambda **kw: {'id': 9, 'status': 'failed'})
    assert refund_all(boss, upgrade).undid_purchase is False
    assert Event.objects.get(pk=upgrade.event_id).plan_tier_id == upgrade.tier_id


def test_failed_refund_gives_back_only_the_pass_time_that_was_left(boss, host, refunds):
    profile = UserProfile.objects.get(user=host)
    payment = buy_pass(host, 'planner-monthly', 'bid_pass')
    left = timedelta(days=12)
    UserProfile.objects.filter(pk=profile.pk).update(planner_until=timezone.now() + left)
    refund = refund_all(boss, payment)
    profile.refresh_from_db()
    assert not profile.planner_active()

    # Paystack took two days to say no: they are not lost.
    UserProfile.objects.filter(pk=profile.pk).update(planner_until=timezone.now() - timedelta(days=2))
    for _ in range(2):
        webhook(refund, 'failed')
        profile.refresh_from_db()
        assert close_to(profile.planner_until, timezone.now() + left)


def test_failed_refund_adds_to_a_pass_bought_meanwhile(boss, host, refunds):
    profile = UserProfile.objects.get(user=host)
    first = buy_pass(host, 'planner-monthly', 'bid_pass')
    refund = refund_all(boss, first)
    small = PlannerPlan.objects.create(code='small', name='Small', days=10, price_kobo=1_000_00, event_limit=1)
    buy_pass(host, small.code, 'bid_small')
    webhook(refund, 'failed')
    profile.refresh_from_db()
    assert close_to(profile.planner_until, timezone.now() + timedelta(days=10 + first.planner_plan.days))
    assert profile.planner_plan_id == first.planner_plan_id  # the one that covers more events


def tier(code, **extra):
    return PlanTier.objects.create(code=code, name=code, **extra)


def test_failed_refund_gives_back_one_of_two_plans(boss, host, refunds):
    """Neither plan includes the other, so the event holds both."""
    event = Event.objects.create(owner=host, name='Both', date=timezone.localdate() + timedelta(days=30))
    many = tier('many', guest_limit=900, price_kobo=900_000, auto_send=False, auto_reminders=True)
    sends = tier('sends', guest_limit=90, price_kobo=800_000, auto_send=True, auto_reminders=True)
    payments = []
    for n, plan in enumerate((many, sends)):
        payment = Payment.objects.create(
            user=host, event=event, event_name=event.name, tier=plan, amount_kobo=plan.price_kobo, reference=f'bid_b{n}',
        )
        fulfill_payment(payment.reference, {
            'status': 'success', 'amount': plan.price_kobo, 'currency': 'NGN', 'id': 50 + n})
        payments.append(payment)
    event.refresh_from_db()
    assert (event.plan_tier, event.second_tier) == (many, sends)
    for payment, left in zip(payments, (sends, many)):
        refund = refund_all(boss, payment)
        event.refresh_from_db()
        assert (event.plan_tier, event.second_tier) == (left, None)
        webhook(refund, 'failed')
        event.refresh_from_db()
        assert (event.plan_tier, event.second_tier) == (many, sends)


def buy_pack(host, reference, event=None, guests=200):
    payment = Payment.objects.create(
        user=host, kind=Payment.Kind.GUEST_PACK, event=event, event_name=event.name if event else '',
        guests=guests, amount_kobo=500_000, reference=reference,
    )
    fulfill_payment(reference, {'status': 'success', 'amount': 500_000, 'currency': 'NGN', 'id': reference})
    payment.refresh_from_db()
    return payment


def test_failed_refund_gives_an_events_extra_guests_back_once(boss, upgrade, refunds):
    event = upgrade.event
    payment = buy_pack(upgrade.user, 'bid_pack', event)
    refund = refund_all(boss, payment)
    event.refresh_from_db()
    assert event.extra_guests == 0
    for _ in range(2):
        webhook(refund, 'failed')
        event.refresh_from_db()
        assert event.extra_guests == 200
    webhook(refund, 'processed')
    event.refresh_from_db()
    assert event.extra_guests == 0


def test_partial_refund_that_fails_adds_no_guests(boss, upgrade, refunds):
    """Two part refunds never took the guests away, so there is nothing to return."""
    event = upgrade.event
    payment = buy_pack(upgrade.user, 'bid_pack', event)
    for amount in (200_000, 300_000):
        response = as_user(boss).post(
            f'/api/superadmin/payments/{payment.id}/refund/', {'reason': 'x', 'amount_kobo': amount}, format='json')
        assert response.status_code == 201, response.data
    assert sorted(Refund.objects.values_list('amount_kobo', flat=True)) == [200_000, 300_000]
    webhook(Refund.objects.get(amount_kobo=300_000), 'failed')
    event.refresh_from_db()
    assert event.extra_guests == 200


@pytest.mark.parametrize('month_ended', [False, True])
def test_failed_refund_gives_a_planners_guests_back_this_month(boss, host, refunds, month_ended):
    payment = buy_pack(host, 'bid_pack')
    refund = refund_all(boss, payment)
    profile = UserProfile.objects.get(user=host)
    assert planner_extra(profile) == 0
    if month_ended:
        last_month = (month_start() - timedelta(days=1)).replace(day=1)
        UserProfile.objects.filter(pk=profile.pk).update(planner_extra_month=last_month)
    webhook(refund, 'failed')
    profile.refresh_from_db()
    assert planner_extra(profile) == 200


def test_pack_of_a_deleted_event_never_touches_the_planners_guests(boss, upgrade, refunds):
    host = upgrade.user
    payment = buy_pack(host, 'bid_pack', upgrade.event)
    buy_pack(host, 'bid_mine', guests=100)
    Payment.objects.filter(pk=payment.pk).update(event=None)  # what deleting the event does
    refund = refund_all(boss, payment)
    assert planner_extra(UserProfile.objects.get(user=host)) == 100
    webhook(refund, 'failed')
    assert planner_extra(UserProfile.objects.get(user=host)) == 100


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
