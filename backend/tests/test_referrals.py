"""Hosts bring hosts, and planners' own brand on client events (workplan C3)."""

from datetime import timedelta

import pytest
from django.contrib.auth.models import User
from django.core import mail
from django.core.cache import cache
from django.utils import timezone
from rest_framework.test import APIClient

from invitations import paystack, referrals, refunds, tasks
from invitations.accounts import delete_account
from invitations.billing import fulfill_payment
from invitations.models import (
    Event, EventMember, Invitation, Payment, PlannerEvent, PlannerPlan, PlanTier, ReferralCredit,
)

from .conftest import DATABASE_TASKS

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def setup(db, settings, monkeypatch):
    cache.clear()
    # Plans where the host sends the messages, at prices that suit these sums.
    PlanTier.objects.filter(code__in=['celebration', 'grand', 'owambe']).update(is_active=True, auto_send=False)
    settings.PAYSTACK_SECRET_KEY = 'sk_test_unit_tests_only'
    settings.REFERRAL_CREDIT_PERCENT = 20
    settings.REFERRAL_CREDIT_MAX_KOBO = 500000
    settings.EMAIL_BACKEND = 'django.core.mail.backends.locmem.EmailBackend'
    monkeypatch.setattr(paystack, 'initialize_transaction', lambda **kw: {'authorization_url': 'https://pay.test/x'})
    monkeypatch.setattr(paystack, 'create_refund', lambda **kw: {'id': 1, 'status': 'processed'})
    yield
    cache.clear()


def client_for(user):
    api = APIClient()
    api.force_authenticate(user=user)
    return api


def join(user, email='friend@example.com', code=None):
    code = code or referrals.code_for(user)
    response = APIClient().post('/api/auth/register/', {
        'email': email, 'password': 'a-Strong-pass-123', 'referral': code}, format='json')
    assert response.status_code == 201
    return User.objects.get(email=email)


def buy(user, tier='grand', event=None):
    """Checkout an event plan and return its payment, still unpaid."""
    event = event or Event.objects.create(owner=user, name='Party', date=timezone.localdate() + timedelta(days=30))
    response = client_for(user).post(f'/api/events/{event.id}/checkout/', {'tier': tier}, format='json')
    assert response.status_code == 201, response.data
    return Payment.objects.get(reference=response.data['reference'])


def pay(payment):
    return fulfill_payment(payment.reference, {
        'status': 'success', 'amount': payment.amount_kobo, 'currency': 'NGN', 'id': 7, 'channel': 'card'})


def summary(user):
    return client_for(user).get('/api/referrals/').data


# Earning ----------------------------------------------------------------------


def test_the_link_is_stable_and_records_who_brought_them(user):
    first = summary(user)
    assert first['link'].endswith(f"/signup?ref={first['code']}")
    assert summary(user)['code'] == first['code']
    friend = join(user, code=first['code'].upper())  # typed from a flyer
    assert friend.profile.referred_by == user
    assert (summary(user)['joined'], summary(user)['paid'], summary(user)['balance_kobo']) == (1, 0, 0)


def test_unknown_codes_never_block_signup(user):
    assert join(user, code='nosuchcode').profile.referred_by is None


def test_google_signup_through_a_link(user, settings, monkeypatch):
    settings.GOOGLE_CLIENT_ID = 'x'
    monkeypatch.setattr('invitations.auth_views.id_token.verify_oauth2_token', lambda *a: {'email': 'g@example.com', 'name': 'G'})
    APIClient().post('/api/auth/google/', {'id_token': 'x', 'referral': referrals.code_for(user)}, format='json')
    assert User.objects.get(email='g@example.com').profile.referred_by == user


@pytest.mark.parametrize('tier, credit', [('celebration', 300000), ('grand', 500000), ('owambe', 500000)])
def test_first_plan_payment_earns_a_share_up_to_the_cap(user, tier, credit):
    pay(buy(join(user), tier))
    assert summary(user)['balance_kobo'] == credit


def test_only_the_first_payment_earns_and_only_once(user):
    friend = join(user)
    first = buy(friend)
    pay(first)
    pay(first)  # webhook and return page both confirm
    pay(buy(friend))
    assert ReferralCredit.objects.filter(kind='earned').count() == 1


def test_a_planner_pass_earns_too(user):
    friend = join(user)
    response = client_for(friend).post('/api/planner/checkout/', {'plan': 'planner-monthly'}, format='json')
    pay(Payment.objects.get(reference=response.data['reference']))
    assert summary(user)['balance_kobo'] == 500000


def test_zero_percent_turns_earning_off(user, settings):
    settings.REFERRAL_CREDIT_PERCENT = 0
    pay(buy(join(user)))
    assert summary(user)['balance_kobo'] == 0
    assert summary(user)['on'] is False


def test_the_app_knows_whether_to_show_the_way_to_the_link(user, settings):
    for path in ('/api/auth/me/', '/api/auth/settings/'):
        settings.REFERRAL_CREDIT_PERCENT = 20
        assert client_for(user).get(path).data['referral_max_kobo'] == 500000
        settings.REFERRAL_CREDIT_PERCENT = 0
        assert client_for(user).get(path).data['referral_max_kobo'] == 0


def test_the_summary_never_names_the_friend(user):
    friend = join(user)
    pay(buy(friend))
    assert friend.email not in str(summary(user))


# Telling the host -------------------------------------------------------------


@pytest.fixture
def pay_for_real(django_capture_on_commit_callbacks):
    """Pay, and run what waits for the payment to be saved."""
    def run(payment):
        mail.outbox.clear()
        with django_capture_on_commit_callbacks(execute=True):
            pay(payment)
        return [m for m in mail.outbox if 'credit' in m.subject]
    return run


def test_earning_credit_emails_the_host_once(user, pay_for_real, settings):
    settings.FRONTEND_URL = 'https://bidden.test'
    friend = join(user)
    first = buy(friend)
    [email] = pay_for_real(first)
    assert email.to == [user.email]
    assert email.subject == "You've earned ₦5,000 of bidden credit"
    assert 'You now have ₦5,000 of credit to use.' in email.body and 'https://bidden.test/settings#refer' in email.body
    assert friend.email not in email.body and friend.email not in email.subject
    assert pay_for_real(first) == []  # confirmed twice
    assert pay_for_real(buy(friend)) == []  # only their first plan earns


def test_no_email_when_nothing_is_earned(user, other_user, pay_for_real, settings):
    assert pay_for_real(buy(other_user)) == []  # nobody brought them
    settings.REFERRAL_CREDIT_PERCENT = 0
    assert pay_for_real(buy(join(user))) == []


def test_no_email_to_an_unconfirmed_address_or_for_credit_taken_back(user, pay_for_real):
    friend = join(user)
    user.profile.refresh_from_db()
    user.profile.email_verified = False
    user.profile.save()
    assert pay_for_real(buy(friend)) == []
    user.profile.email_verified = True
    user.profile.save()
    credit = ReferralCredit.objects.get(kind='earned')
    credit.void_at = timezone.now()
    credit.save()
    assert referrals.email_credit(credit.pk) is False


def test_the_email_counts_only_credit_that_is_free(with_credit, pay_for_real):
    buy(with_credit)  # holds the ₦5,000
    [email] = pay_for_real(buy(join(with_credit, email='second@example.com'), 'celebration'))
    assert 'earned ₦3,000' in email.subject and 'You now have ₦3,000' in email.body


def test_the_email_never_promises_credit_that_is_not_there(with_credit, pay_for_real):
    pay(buy(with_credit))  # uses the ₦5,000
    earned = ReferralCredit.objects.get(kind='earned')
    earned.void_at = timezone.now()  # then the friend's money goes back
    earned.save()
    [email] = pay_for_real(buy(join(with_credit, email='second@example.com'), 'celebration'))
    assert summary(with_credit)['balance_kobo'] == 0
    assert 'earned ₦3,000' in email.subject and 'no credit free to use right now' in email.body
    assert 'You now have' not in email.body and 'next plan' not in email.body


def test_a_mail_outage_keeps_the_credit_and_tries_again(user, pay_for_real, settings, monkeypatch):
    from django_tasks.backends.database.models import DBTaskResult

    def down(*args, **kwargs):
        raise OSError('mail server down')

    monkeypatch.setattr(referrals, 'send_mail', down)
    payment = buy(join(user))
    settings.TASKS = DATABASE_TASKS
    pay_for_real(payment)
    assert summary(user)['balance_kobo'] == 500000
    credit = ReferralCredit.objects.get(kind='earned')
    jobs = DBTaskResult.objects.filter(task_path=tasks.send_credit_email.module_path)
    assert jobs.count() == 1
    for attempt in range(len(tasks.EMAIL_RETRY_MINUTES) + 1):
        tasks.send_credit_email.call(credit_id=credit.pk, attempt=attempt)
    assert jobs.count() == 1 + len(tasks.EMAIL_RETRY_MINUTES)  # the last attempt gives up


# Using ------------------------------------------------------------------------


@pytest.fixture
def with_credit(user):
    pay(buy(join(user)))  # ₦5,000
    return user


def test_credit_comes_off_the_next_plan(with_credit):
    payment = buy(with_credit, 'celebration')
    assert (payment.amount_kobo, payment.credit_kobo) == (1000000, 500000)
    assert summary(with_credit)['balance_kobo'] == 500000  # used only when paid
    paid = pay(payment)
    assert paid.status == 'success'
    assert paid.event.__class__.objects.get(pk=paid.event_id).plan_tier.code == 'celebration'
    assert summary(with_credit)['balance_kobo'] == 0


def test_credit_pays_at_most_half(with_credit):
    PlanTier.objects.filter(code='celebration').update(price_kobo=600000)
    payment = buy(with_credit, 'celebration')
    assert (payment.amount_kobo, payment.credit_kobo) == (300000, 300000)


def test_prices_show_the_credit_first(with_credit):
    event = Event.objects.create(owner=with_credit, name='P', date=timezone.localdate() + timedelta(days=9))
    tiers = client_for(with_credit).get(f'/api/plans/?event={event.id}').data['tiers']
    credit = {t['code']: t['credit_kobo'] for t in tiers}
    assert credit['grand'] == 500000
    assert credit['self-200'] == 450000  # half the price at most
    assert credit['send-500'] == 0
    plans = client_for(with_credit).get('/api/planner/').data['plans']
    assert {p['credit_kobo'] for p in plans} == {500000}


def test_two_open_checkouts_cannot_use_the_same_credit(with_credit):
    first = buy(with_credit)
    assert first.credit_kobo == 500000
    assert buy(with_credit).credit_kobo == 0  # another event
    assert buy(with_credit, event=first.event).credit_kobo == 500000  # trying the same one again
    Payment.objects.filter(status='pending').update(created_at=timezone.now() - timedelta(hours=25))
    assert buy(with_credit).credit_kobo == 500000


def planner_checkout(user, plan='planner-monthly'):
    response = client_for(user).post('/api/planner/checkout/', {'plan': plan}, format='json')
    assert response.status_code == 201, response.data
    return Payment.objects.get(reference=response.data['reference'])


def test_trying_again_reopens_the_same_payment(with_credit):
    first = planner_checkout(with_credit)
    assert first.credit_kobo == 500000
    assert planner_checkout(with_credit) == first
    event_plan = buy(User.objects.create_user('plain@example.com', 'plain@example.com', 'x'))
    assert buy(event_plan.user, event=event_plan.event) != event_plan  # no credit: as before


def test_open_checkouts_never_promise_credit_twice(with_credit):
    plans = list(PlannerPlan.objects.filter(is_active=True).values_list('code', flat=True))
    assert len(plans) > 1
    for _ in range(2):
        for plan in plans:
            planner_checkout(with_credit, plan)
    event = Event.objects.create(owner=with_credit, name='P', date=timezone.localdate() + timedelta(days=9))
    for tier in ('celebration', 'grand', 'celebration'):
        buy(with_credit, tier, event)
    for payment in Payment.objects.filter(user=with_credit, status='pending'):
        pay(payment)
    assert sum(c.amount_kobo for c in ReferralCredit.objects.filter(user=with_credit, kind='spent')) == 500000


def test_credit_held_by_an_open_checkout_is_explained(with_credit):
    assert summary(with_credit)['held_kobo'] == 0
    payment = planner_checkout(with_credit)
    assert summary(with_credit)['held_kobo'] == 500000
    shown = {p['code']: p['credit_kobo'] for p in client_for(with_credit).get('/api/planner/').data['plans']}
    assert shown.pop('planner-monthly') == 500000  # the one they started still shows its price
    assert set(shown.values()) == {0}
    pay(payment)
    assert summary(with_credit)['held_kobo'] == 0


def test_an_old_link_paid_late_is_made_up_from_later_credit(with_credit):
    old = planner_checkout(with_credit)
    Payment.objects.filter(pk=old.pk).update(created_at=timezone.now() - timedelta(hours=25))
    pay(planner_checkout(with_credit))
    pay(old)
    pay(buy(join(with_credit, 'second@example.com')))
    assert summary(with_credit)['balance_kobo'] == 0
    assert buy(with_credit).credit_kobo == 0


# Refunds ----------------------------------------------------------------------


def test_refunding_the_friend_takes_the_credit_back(user):
    friend = join(user)
    payment = pay(buy(friend))
    refunds.start_refund(payment, amount_kobo=None, reason='Cancelled', by=user)
    assert summary(user)['balance_kobo'] == 0
    pay(buy(friend))  # they come back and pay again
    assert summary(user)['balance_kobo'] == 500000


def test_a_part_refund_keeps_the_credit(user):
    payment = pay(buy(join(user)))
    refunds.start_refund(payment, amount_kobo=100000, reason='Goodwill', by=user)
    assert summary(user)['balance_kobo'] == 500000


def test_refunds_that_add_up_to_everything_undo_both_sides(with_credit):
    friend_payment = Payment.objects.get(status='success')
    own = pay(buy(with_credit))
    refunds.start_refund(own, amount_kobo=100000, reason='Part', by=with_credit)
    assert summary(with_credit)['balance_kobo'] == 0
    refunds.start_refund(own, amount_kobo=None, reason='Rest', by=with_credit)
    assert summary(with_credit)['balance_kobo'] == 500000
    refunds.start_refund(friend_payment, amount_kobo=100000, reason='Part', by=with_credit)
    refunds.start_refund(friend_payment, amount_kobo=None, reason='Rest', by=with_credit)
    assert summary(with_credit)['balance_kobo'] == 0


def test_a_refund_that_fails_puts_the_credit_back(with_credit, monkeypatch):
    friend_payment = Payment.objects.get(status='success')
    own = pay(buy(with_credit))
    for number, payment, before, during in ((11, own, 0, 500000), (12, friend_payment, 0, 0)):
        monkeypatch.setattr(paystack, 'create_refund', lambda **kw: {'id': number, 'status': 'pending'})
        assert summary(with_credit)['balance_kobo'] == before
        refunds.start_refund(payment, amount_kobo=None, reason='Cancelled', by=with_credit)
        assert summary(with_credit)['balance_kobo'] == during
        for _ in range(2):  # webhooks can repeat
            refunds.apply_refund_webhook('refund.failed', {'id': number, 'status': 'failed'})
        assert summary(with_credit)['balance_kobo'] == before
        assert not ReferralCredit.objects.filter(void_at__isnull=False).exists()
    refunds.apply_refund_webhook('refund.processed', {'id': 11, 'status': 'processed'})
    assert summary(with_credit)['balance_kobo'] == 500000


def test_a_failed_refund_never_pays_twice_for_one_friend(user, monkeypatch):
    friend = join(user)
    first = pay(buy(friend))
    monkeypatch.setattr(paystack, 'create_refund', lambda **kw: {'id': 21, 'status': 'pending'})
    refunds.start_refund(first, amount_kobo=None, reason='Cancelled', by=user)
    pay(buy(friend))
    refunds.apply_refund_webhook('refund.failed', {'id': 21, 'status': 'failed'})
    assert summary(user)['balance_kobo'] == 500000


def test_refunding_a_plan_returns_the_credit_it_used(with_credit):
    payment = pay(buy(with_credit))
    assert summary(with_credit)['balance_kobo'] == 0
    refund = refunds.start_refund(payment, amount_kobo=None, reason='Cancelled', by=with_credit)
    assert refund.amount_kobo == payment.amount_kobo  # only the money that was paid
    assert summary(with_credit)['balance_kobo'] == 500000


def test_balance_never_shows_below_zero(with_credit):
    friend_payment = Payment.objects.get(status='success')
    pay(buy(with_credit))
    refunds.start_refund(friend_payment, amount_kobo=None, reason='Cancelled', by=with_credit)
    assert summary(with_credit)['balance_kobo'] == 0
    assert buy(with_credit).credit_kobo == 0


def test_accounts_with_credit_can_be_deleted(with_credit):
    friend = User.objects.get(email='friend@example.com')
    pay(buy(with_credit))
    delete_account(friend)
    assert summary(with_credit)['earned_kobo'] == 500000
    delete_account(with_credit)
    assert not ReferralCredit.objects.exists()


# Planner brand ----------------------------------------------------------------


@pytest.fixture
def planner(other_user):
    profile = other_user.profile
    profile.brand_name = 'Bisi Plans'
    profile.planner_plan = PlannerPlan.objects.get(code='planner-monthly')
    profile.planner_until = timezone.now() + timedelta(days=20)
    profile.save()
    return other_user


@pytest.fixture
def client_event(user, planner):
    event = Event.objects.create(owner=user, name='Ada & Tolu', date=timezone.localdate() + timedelta(days=30))
    EventMember.objects.create(event=event, user=planner, role='planner')
    PlannerEvent.objects.create(planner=planner, event=event, covered=True)
    return event


def guest_sees(event):
    invitation = Invitation(event=event, name='Kemi')
    invitation._skip_image_generation = True
    invitation.save()
    page = APIClient().get(f'/api/invitations/{invitation.id}/').data
    door = APIClient().get(f'/api/events/{event.id}/public_info/').data
    assert (door['brand_name'], door['show_event_branding']) == (page['brand_name'], page['show_event_branding'])
    return page['brand_name']


def show_brand(planner, event, on=True):
    return client_for(planner).patch(f'/api/planner/events/{event.id}/', {'show_brand': on}, format='json')


def test_planner_brand_shows_only_when_switched_on(planner, client_event):
    assert guest_sees(client_event) == ''
    assert show_brand(planner, client_event).data['show_brand'] is True
    assert guest_sees(client_event) == 'Bisi Plans'
    show_brand(planner, client_event, False)
    assert guest_sees(client_event) == ''


def test_the_planner_is_never_called_the_host(planner, client_event, user):
    show_brand(planner, client_event)
    user.first_name = 'Ada'
    user.save()
    invitation = Invitation(event=client_event, name='Kemi')
    invitation._skip_image_generation = True
    invitation.save()

    def read():
        return client_for(user).get(f'/api/invitations/{invitation.id}/').data

    assert read()['brand_by'] == 'planner'
    assert 'Bisi' not in read()['whatsapp_share_url']
    Event.objects.filter(pk=client_event.pk).update(whatsapp_message_template='{{brand_name}} invited you!')
    assert 'Ada%20invited' in read()['whatsapp_share_url']


def test_planner_is_looked_up_once_for_a_whole_guest_list(planner, client_event, user):
    from django.db import connection
    from django.test.utils import CaptureQueriesContext

    show_brand(planner, client_event)
    for i in range(6):
        invitation = Invitation(event=client_event, name=f'Guest {i}')
        invitation._skip_image_generation = True
        invitation.save()
    with CaptureQueriesContext(connection) as queries:
        response = client_for(user).get(f'/api/invitations/?event={client_event.id}')
    assert len(response.data.get('results', response.data) if isinstance(response.data, dict) else response.data) == 6
    assert sum('invitations_plannerevent' in q['sql'].lower() for q in queries) == 1


def test_the_clients_own_brand_wins(planner, client_event, user):
    show_brand(planner, client_event)
    user.profile.brand_name = 'The Obis'
    user.profile.show_branding_on_event_surfaces = True
    user.profile.save()
    assert guest_sees(client_event) == 'The Obis'


@pytest.mark.parametrize('end', ['pass', 'team', 'cover'])
def test_planner_brand_ends_with_the_plan_or_the_job(planner, client_event, end):
    show_brand(planner, client_event)
    if end == 'pass':
        planner.profile.planner_until = timezone.now() - timedelta(minutes=1)
        planner.profile.save()
    elif end == 'team':
        client_event.members.all().delete()
    else:
        PlannerEvent.objects.update(covered=False)
    assert guest_sees(client_event) == ''


def test_brand_needs_the_plan_and_a_brand(planner, client_event):
    PlannerEvent.objects.update(covered=False)
    assert show_brand(planner, client_event).data['code'] == 'not_covered'
    PlannerEvent.objects.update(covered=True)
    planner.profile.brand_name = ''
    planner.profile.save()
    assert show_brand(planner, client_event).data['code'] == 'no_brand'


def test_two_clients_one_brand(planner, client_event, user):
    second = Event.objects.create(owner=user, name='Second', date=timezone.localdate() + timedelta(days=40))
    EventMember.objects.create(event=second, user=planner, role='planner')
    PlannerEvent.objects.create(planner=planner, event=second, covered=True)
    show_brand(planner, client_event)
    show_brand(planner, second)
    assert [guest_sees(client_event), guest_sees(second)] == ['Bisi Plans', 'Bisi Plans']


def test_sources_report_counts_referrals(user):
    join(user)
    user.is_staff = True
    user.save()
    assert client_for(user).get('/api/superadmin/signup-sources/').data['from_referrals'] == 1
