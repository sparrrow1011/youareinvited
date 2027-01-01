"""How many messages a plan lets the app send, and moving between the two kinds of plan."""

import importlib
from datetime import timedelta

import pytest
from django.apps import apps
from django.contrib.auth.models import User
from django.utils import timezone
from rest_framework.test import APIClient

from invitations import billing, messaging, paystack, referrals, refunds, reminders
from invitations import tasks as jobs
from invitations.models import (
    Event, EventMember, Invitation, MessageLog, Payment, PlannerEvent, PlannerPlan, PlanTier, ReferralCredit, Reminder,
)
from invitations.plans import best_tiers, event_plan, upgrade_price_kobo, upgrade_problem

from .conftest import DATABASE_TASKS

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def provider(settings, monkeypatch):
    """A WhatsApp and SMS provider that records messages; numbers in `bad` are refused."""
    settings.WHATSAPP_PROVIDER = 'termii'
    settings.TERMII_API_KEY = 'termii_test_key'
    settings.TERMII_SENDER_ID = 'bidden'
    settings.TERMII_WHATSAPP_DEVICE_ID = 'device-1'
    settings.TERMII_WHATSAPP_TEMPLATE_ID = 'tmpl-invite'
    settings.TERMII_WHATSAPP_REMINDER_TEMPLATE_ID = 'tmpl-reminder'
    settings.PAYSTACK_SECRET_KEY = 'sk_test_unit_tests_only'

    class Provider:
        calls = []
        bad = set()

    Provider.calls, Provider.bad = [], set()

    class Response:
        def __init__(self, ok):
            self.status_code = 200 if ok else 400
            self.ok = ok

        def json(self):
            if self.ok:
                return {'code': 'ok', 'message_id_str': f'msg-{len(Provider.calls)}'}
            return {'code': 'error', 'message': 'rejected'}

    def post(url, json=None, timeout=None):
        to = json.get('phone_number') or json.get('to')
        Provider.calls.append((url.rsplit('/', 1)[-1], to))
        return Response(to not in Provider.bad)

    monkeypatch.setattr(messaging.requests, 'post', post)
    return Provider


def tier(code):
    return PlanTier.objects.get(code=code)


@pytest.fixture
def event(user):
    return Event.objects.create(
        owner=user, name='Ada & Tolu', date=timezone.localdate() + timedelta(days=30),
        guest_consent_at=timezone.now(), plan_tier=tier('send-100'),
    )


def limit_to(code, guests):
    PlanTier.objects.filter(code=code).update(guest_limit=guests)


def guest(event, n, **extra):
    invitation = Invitation(event=event, name=f'Guest {n}', phone_number=f'+23480606817{n:02d}', **extra)
    invitation._skip_image_generation = True
    invitation.save()
    return invitation


def send(event, guests, channel='whatsapp'):
    return jobs.send_invitations.call(
        event_id=str(event.id), invitation_ids=[str(g.id) for g in guests], channel=channel,
        message_template='', batch_started_at='',
    )


def used(event):
    event.refresh_from_db()
    return event.auto_invites_used, event.auto_reminders_used


# Invitations ------------------------------------------------------------------


def test_each_guest_gets_one_invitation(event, provider):
    guests = [guest(event, 1), guest(event, 2)]
    assert send(event, guests)['sent'] == 2
    assert send(event, guests)['skipped'] == 2
    assert len(provider.calls) == 2
    assert used(event) == (2, 0)


def test_sending_stops_at_the_plans_limit(event, provider):
    limit_to('send-100', 2)
    result = send(event, [guest(event, n) for n in range(3)])
    assert (result['sent'], result['over_limit']) == (2, 1)
    assert len(provider.calls) == 2


def test_swapping_guests_does_not_give_more_messages(event, provider):
    limit_to('send-100', 2)
    guests = [guest(event, 1), guest(event, 2)]
    send(event, guests)
    for g in guests:
        g.delete()
    assert send(event, [guest(event, 3)])['over_limit'] == 1
    assert len(provider.calls) == 2


def test_a_corrected_number_can_be_sent_again(event, provider):
    ada = guest(event, 1)
    send(event, [ada])
    ada.phone_number = '+2348060681799'
    ada.save()
    assert send(event, [ada])['sent'] == 1
    assert used(event) == (2, 0)


def test_messages_that_fail_are_not_counted(event, provider):
    ada = guest(event, 1)
    provider.bad = {'2348060681701'}
    assert send(event, [ada])['failed'] == 1
    assert used(event) == (0, 0)
    provider.bad = set()
    assert send(event, [ada])['sent'] == 1
    assert used(event) == (1, 0)


def test_a_later_failure_report_gives_the_message_back_once(event, provider):
    send(event, [guest(event, 1)])
    log = MessageLog.objects.get()
    messaging._apply_report(log, MessageLog.Status.FAILED, 'not on WhatsApp')
    messaging._apply_report(log, MessageLog.Status.FAILED, 'not on WhatsApp')
    assert used(event) == (0, 0)


def test_whatsapp_with_sms_backup_counts_once(event, provider, django_capture_on_commit_callbacks):
    send(event, [guest(event, 1)], channel='whatsapp_sms')
    log = MessageLog.objects.get()
    with django_capture_on_commit_callbacks(execute=True):
        messaging._apply_report(log, MessageLog.Status.FAILED, 'not on WhatsApp')
    assert [kind for kind, _ in provider.calls] == ['template', 'send']
    assert used(event) == (1, 0)


def test_backup_sms_that_fails_gives_the_message_back(event, provider, django_capture_on_commit_callbacks):
    send(event, [guest(event, 1)], channel='whatsapp_sms')
    provider.bad = {'2348060681701'}
    with django_capture_on_commit_callbacks(execute=True):
        messaging._apply_report(MessageLog.objects.get(), MessageLog.Status.FAILED, 'not on WhatsApp')
    assert used(event) == (0, 0)


def test_saving_an_event_keeps_the_count(auth_client, event, provider):
    open_page = Event.objects.get(pk=event.pk)  # loaded before the messages went out
    send(event, [guest(event, 1)])
    open_page.name = 'New name'
    open_page.save()
    assert used(event) == (1, 0)
    assert event.name == 'New name'


def test_editing_details_does_not_undo_a_payment_made_meanwhile(event):
    from invitations.serializers import EventSerializer

    Event.objects.filter(pk=event.pk).update(plan_tier=None)
    open_page = Event.objects.get(pk=event.pk)
    Event.objects.filter(pk=event.pk).update(plan_tier=tier('send-500'))
    EventSerializer().update(open_page, {'name': 'New name'})
    event.refresh_from_db()
    assert (event.name, event.plan_tier) == ('New name', tier('send-500'))


def test_long_messages_use_the_short_sms(event):
    ada = guest(event, 1)
    assert messaging.sms_text('Come along, {name}. {link}', ada).startswith('Come along, Guest 1.')
    long = messaging.sms_text('Come along {name}. ' * 60 + '{link}', ada)
    assert long.startswith("Hi Guest 1, you're invited to") and len(long) <= messaging.MAX_SMS_CHARS


def test_sms_symbols_that_take_double_space_are_counted_twice(event):
    ada = guest(event, 1)
    assert messaging.sms_length('a^€') == 5
    text = messaging.sms_text('^' * 350 + ' {link}', ada)
    assert text.startswith("Hi Guest 1, you're invited to")


def test_very_long_names_still_fit_in_three_sms_parts(event):
    event.name = '^' * 200
    ada = guest(event, 1)
    ada.name = '{' * 200
    for text in (messaging.sms_text('x' * 500, ada), messaging.reminder_sms_text(ada)):
        assert messaging.sms_length(text) <= messaging.MAX_SMS_CHARS
        assert ada.get_invitation_url() in text


# The send button ---------------------------------------------------------------


def bulk_send(client, event, guests):
    return client.post('/api/invitations/bulk_send_whatsapp/', {
        'event': str(event.id), 'invitation_ids': [str(g.id) for g in guests], 'channel': 'whatsapp'}, format='json')


def test_choosing_more_guests_than_the_plan_has_left(auth_client, event, provider):
    limit_to('send-100', 1)
    response = bulk_send(auth_client, event, [guest(event, 1), guest(event, 2)])
    assert response.status_code == 402
    assert (response.data['code'], response.data['invites_left']) == ('invite_limit_reached', 1)
    assert provider.calls == []


def test_messages_still_in_the_queue_count(auth_client, event, provider, settings):
    settings.TASKS = DATABASE_TASKS
    limit_to('send-100', 3)
    guests = [guest(event, n) for n in range(4)]
    assert bulk_send(auth_client, event, guests[:2]).status_code == 202
    response = bulk_send(auth_client, event, guests)
    assert (response.status_code, response.data['invites_left']) == (402, 1)
    assert bulk_send(auth_client, event, guests[:2]).data['code'] == 'already_sent'
    assert bulk_send(auth_client, event, guests[2:3]).data['invitation_count'] == 1


def test_a_failed_guest_being_tried_again_counts_in_the_queue(auth_client, event, provider, settings):
    limit_to('send-100', 1)
    ada, tolu = guest(event, 1), guest(event, 2)
    provider.bad = {'2348060681701'}
    send(event, [ada])
    assert used(event) == (0, 0)
    settings.TASKS = DATABASE_TASKS
    assert bulk_send(auth_client, event, [ada]).status_code == 202
    response = bulk_send(auth_client, event, [tolu])
    assert (response.status_code, response.data['invites_left']) == (402, 0)


def test_guests_already_invited_are_left_out(auth_client, event, provider):
    ada, tolu = guest(event, 1), guest(event, 2)
    send(event, [ada])
    response = bulk_send(auth_client, event, [ada, tolu])
    assert response.status_code == 202
    assert (response.data['invitation_count'], response.data['already_sent_count']) == (1, 1)
    again = bulk_send(auth_client, event, [ada])
    assert (again.status_code, again.data['code']) == (400, 'already_sent')


def test_send_it_yourself_plans_never_send_from_the_app(auth_client, event, provider):
    event.plan_tier = tier('self-200')
    event.save()
    ada = guest(event, 1)
    assert bulk_send(auth_client, event, [ada]).data['sent_via'] == 'wa_me'
    assert send(event, [ada])['over_limit'] == 1
    assert provider.calls == []


# Marking guests the host messaged ---------------------------------------------


def mark(client, event, guests):
    return client.post('/api/invitations/mark_sent/', {
        'event': str(event.id), 'invitation_ids': [str(g.id) for g in guests]}, format='json')


def test_host_marks_a_guest_as_sent_without_using_the_plan(auth_client, event, provider):
    ada, tolu = guest(event, 1), guest(event, 2)
    assert mark(auth_client, event, [ada]).data['marked'] == 1
    ada.refresh_from_db(); tolu.refresh_from_db()
    assert ada.whatsapp_sent_at is not None and tolu.whatsapp_sent_at is None
    assert used(event) == (0, 0)
    assert send(event, [ada])['sent'] == 1  # the app may still send its own


def test_marking_checks_the_event_and_the_team(auth_client, event, other_user, user):
    ada = guest(event, 1)
    elsewhere = Event.objects.create(owner=user, name='Other', date=event.date)
    assert mark(auth_client, elsewhere, [ada]).data['marked'] == 0

    client = APIClient()
    client.force_authenticate(other_user)
    assert mark(client, event, [ada]).status_code == 404
    EventMember.objects.create(event=event, user=other_user, role='usher')
    assert mark(client, event, [ada]).status_code == 404
    assert APIClient().post('/api/invitations/mark_sent/', {}, format='json').status_code in (401, 403)
    assert auth_client.post('/api/invitations/mark_sent/', {'event': 'nope'}, format='json').status_code == 404
    bad = auth_client.post('/api/invitations/mark_sent/', {'event': str(event.id), 'invitation_ids': ['x']}, format='json')
    assert bad.status_code == 404
    ada.refresh_from_db()
    assert ada.whatsapp_sent_at is None


# Reminders --------------------------------------------------------------------


def remind(event, days_before=3):
    reminder = Reminder.objects.create(event=event, days_before=days_before, send_time='10:00', status='sending')
    return reminders.run_reminder(reminder.pk)


def test_a_guest_is_reminded_once_even_with_a_second_reminder(event, provider):
    guest(event, 1)
    assert remind(event)['sent'] == 1
    Reminder.objects.all().delete()
    guest(event, 2)
    assert remind(event, 2)['sent'] == 1  # only the new guest
    assert [to for _, to in provider.calls] == ['2348060681701', '2348060681702']
    assert used(event) == (0, 2)


def test_reminders_stop_at_the_plans_limit(event, provider):
    limit_to('send-100', 1)
    guest(event, 1), guest(event, 2)
    assert remind(event)['sent'] == 1
    assert len(provider.calls) == 1


def test_send_it_yourself_plans_include_reminders(event, provider):
    event.plan_tier = tier('self-200')
    event.save()
    guest(event, 1)
    assert remind(event)['sent'] == 1
    assert used(event) == (0, 1)


def test_planner_plans_remind_the_first_guests_only(event, provider, monkeypatch, other_user):
    monkeypatch.setattr('invitations.plans.PLANNER_REMINDER_LIMIT', 1)
    event.plan_tier = None
    event.save()
    EventMember.objects.create(event=event, user=other_user, role='planner')
    other_user.profile.planner_plan = PlannerPlan.objects.first()
    other_user.profile.planner_until = timezone.now() + timedelta(days=10)
    other_user.profile.save()
    PlannerEvent.objects.create(planner=other_user, event=event, covered=True)
    event = Event.objects.get(pk=event.pk)
    guests = [guest(event, 1), guest(event, 2)]
    assert remind(event)['sent'] == 1
    assert send(event, guests)['over_limit'] == 2  # sending is bought per event


# Moving between plans ---------------------------------------------------------


def problem(event, code):
    found = upgrade_problem(event, tier(code))
    return found and found[0]


def test_which_plans_an_event_can_move_to(event):
    event.plan_tier = tier('self-500')
    assert problem(event, 'self-200') == 'already_on_tier'
    assert problem(event, 'send-200') == 'loses_features'
    assert problem(event, 'send-500') is None
    event.plan_tier = tier('send-200')
    assert problem(event, 'self-1000') == 'loses_features'
    assert problem(event, 'send-500') is None


def test_a_plan_too_small_for_the_guest_list(event):
    event.plan_tier = None
    Invitation.objects.bulk_create([Invitation(event=event, name=f'G{n}') for n in range(101)])
    assert problem(event, 'send-100') == 'too_small'
    assert problem(event, 'send-200') is None


def test_plans_that_another_includes_are_dropped():
    assert best_tiers([None, tier('self-200')]) == [tier('self-200')]
    assert best_tiers([tier('self-500'), tier('send-500')]) == [tier('send-500')]
    assert best_tiers([tier('send-500'), tier('self-500'), tier('send-100')]) == [tier('send-500')]
    assert set(best_tiers([tier('self-1000'), tier('send-100')])) == {tier('self-1000'), tier('send-100')}


def paid_for(user, event, *codes):
    """Payments from checkouts that were all opened while the event was free."""
    made = [
        Payment.objects.create(user=user, event=event, tier=tier(c), amount_kobo=tier(c).price_kobo, reference=f'bid_{c}')
        for c in codes
    ]
    for payment in made:
        billing.fulfill_payment(
            payment.reference, {'status': 'success', 'amount': payment.amount_kobo, 'currency': 'NGN', 'id': payment.pk},
        )
    return made


@pytest.mark.parametrize('order', [('self-500', 'send-200'), ('send-200', 'self-500')])
def test_paying_for_both_kinds_gives_both(user, event, order, monkeypatch):
    monkeypatch.setattr(paystack, 'create_refund', lambda **kw: {'id': 1, 'status': 'processed'})
    Event.objects.filter(pk=event.pk).update(plan_tier=None)
    payments = dict(zip(order, paid_for(user, event, *order)))
    event = Event.objects.get(pk=event.pk)
    plan = event_plan(event)
    assert (plan.guest_limit, plan.invite_limit, plan.reminder_limit) == (500, 200, 500)
    assert plan.auto_send is True
    assert upgrade_price_kobo(event, tier('send-500')) == 55_000_00 - 43_000_00
    assert problem(event, 'send-500') is None
    assert problem(event, 'self-200') == 'already_on_tier'

    refunds.start_refund(payments['send-200'], amount_kobo=None, reason='asked', by=user)
    plan = event_plan(Event.objects.get(pk=event.pk))
    assert (plan.guest_limit, plan.invite_limit) == (500, 0)


def test_events_on_an_old_plan_keep_it(event):
    event.plan_tier = tier('owambe')
    event.save()
    plan = event_plan(event)
    assert plan.auto_send and plan.auto_reminders and plan.guest_limit == 1500
    assert plan.invite_limit == plan.reminder_limit == 1000
    assert problem(event, 'send-1000') is not None


def test_no_plan_has_unlimited_paid_messages(event):
    PlanTier.objects.filter(code='send-100').update(guest_limit=None)
    plan = event_plan(Event.objects.get(pk=event.pk))
    assert plan.guest_limit is None and plan.invite_limit == plan.reminder_limit == 1000


def test_the_biggest_plans_sell_extra_guests():
    selling = PlanTier.objects.filter(is_active=True, extra_pack_price_kobo=4_000_00)
    assert set(selling.values_list('code', flat=True)) == {'self-1000', 'send-1000'}


def test_extra_guests_are_sold_when_the_second_plan_is_the_bigger_one(event):
    from invitations.guest_packs import event_pack_price

    event.plan_tier = tier('send-500')
    assert event_pack_price(event) is None
    event.second_tier = tier('self-1000')
    assert event_pack_price(event) == 4_000_00


def test_extra_guests_do_not_bring_more_paid_messages(event):
    event.extra_guests = 100
    event.save()
    plan = event_plan(Event.objects.get(pk=event.pk))
    assert (plan.guest_limit, plan.invite_limit, plan.reminder_limit) == (200, 100, 100)


# Referral credit --------------------------------------------------------------


def test_plans_that_send_for_you_neither_earn_nor_take_credit(user, event):
    friend = User.objects.create_user(username='f@example.com', email='f@example.com', password='x-pass-123')
    friend.profile.referred_by = user
    friend.profile.save()
    theirs = Event.objects.create(owner=friend, name='Party', date=event.date)
    payment = Payment.objects.create(
        user=friend, event=theirs, tier=tier('send-200'), amount_kobo=24_000_00, reference='bid_send',
    )
    billing.fulfill_payment('bid_send', {'status': 'success', 'amount': payment.amount_kobo, 'currency': 'NGN'})
    assert not ReferralCredit.objects.exists()

    ReferralCredit.objects.create(user=user, kind='earned', amount_kobo=3_000_00, payment=payment)
    assert referrals.usable_kobo(user, 24_000_00, event=event, tier=tier('send-200')) == 0
    assert referrals.usable_kobo(user, 9_000_00, event=event, tier=tier('self-200')) == 3_000_00


# Migration --------------------------------------------------------------------


def test_the_pricing_migration_can_be_undone_and_redone():
    migration = importlib.import_module('invitations.migrations.0059_whatsapp_pricing')
    migration.unseed(apps, None)
    assert set(PlanTier.objects.filter(is_active=True).values_list('code', flat=True)) == {'celebration', 'grand', 'owambe'}
    assert PlanTier.objects.count() == 3
    migration.seed(apps, None)
    assert PlanTier.objects.filter(is_active=True).count() == 7
    assert not tier('grand').is_active


def test_messages_sent_before_the_limits_are_counted(event, provider):
    migration = importlib.import_module('invitations.migrations.0059_whatsapp_pricing')
    reminder = Reminder.objects.create(event=event, days_before=3, send_time='10:00')

    def log(n, status, **extra):
        MessageLog.objects.create(
            event=event, invitation=people[n], channel=extra.pop('channel', 'whatsapp'), provider='termii',
            to=people[n].phone_number, status=status, **extra,
        )

    people = [guest(event, n) for n in range(4)]
    log(0, 'delivered')
    log(1, 'failed')
    log(2, 'failed', fallback_text='Hi', fallback_sent=True)
    log(2, 'sent', channel='sms')
    log(3, 'delivered', fallback_text='Hi', fallback_sent=True)  # arrived after its SMS went out
    log(3, 'sent', channel='sms')
    log(0, 'sent')  # the same guest again: still one
    log(0, 'sent', reminder=reminder)
    log(0, 'sent', reminder=reminder)
    for _ in range(2):  # running it again changes nothing
        migration.seed(apps, None)
        assert used(event) == (3, 1)


def test_undoing_and_redoing_the_migration_puts_sold_plans_back_on_sale(event):
    migration = importlib.import_module('invitations.migrations.0059_whatsapp_pricing')
    migration.unseed(apps, None)
    assert not tier('send-100').is_active  # kept, as the event is on it
    migration.seed(apps, None)
    assert PlanTier.objects.filter(is_active=True).count() == 7
