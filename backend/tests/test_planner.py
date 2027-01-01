"""Planner workspace and planner plan (roadmap 2.6)."""

from datetime import timedelta

import pytest
from django.contrib.auth.models import User
from django.core import mail
from django.utils import timezone
from rest_framework.test import APIClient

from invitations import paystack
from invitations.billing import fulfill_payment
from invitations.models import (
    AsoEbi, AsoEbiOrder, Event, EventInvite, EventMember, Gift, GiftPage, Invitation, Payment,
    PlannerClient, PlannerEvent, PlannerPlan, PlanTier, UserProfile,
)
from invitations.planner import send_expiry_reminders
from invitations.plans import SOURCE_FREE, SOURCE_PLANNER, event_plan

pytestmark = pytest.mark.django_db

CONSENTED = '2026-01-01T00:00:00Z'


def soon(days=30):
    return (timezone.localdate() + timedelta(days=days)).isoformat()


def make_event(owner, name='Wedding', days=30, **extra):
    return Event.objects.create(owner=owner, name=name, date=soon(days), guest_consent_at=CONSENTED, **extra)


def client_for(user):
    api = APIClient()
    api.force_authenticate(user=user)
    return api


def give_pass(user, plan_code='planner-monthly', days=30):
    profile = UserProfile.objects.get(user=user)
    profile.planner_plan = PlannerPlan.objects.get(code=plan_code)
    profile.planner_until = timezone.now() + timedelta(days=days)
    profile.save()
    return profile


@pytest.fixture
def planner(db):
    return User.objects.create_user(username='planner@example.com', email='planner@example.com', password='x')


@pytest.fixture
def host(db):
    return User.objects.create_user(username='host@example.com', email='host@example.com', password='x')


@pytest.fixture
def api(planner):
    return client_for(planner)


@pytest.fixture
def paystack_on(settings, monkeypatch):
    monkeypatch.setattr('invitations.messaging.whatsapp_configured', lambda: True)
    settings.PAYSTACK_SECRET_KEY = 'sk_test_unit_tests_only'
    settings.FRONTEND_URL = 'https://app.example.test'
    calls = []

    def initialize(**kwargs):
        calls.append(kwargs)
        return {'authorization_url': f"https://checkout.paystack.test/{kwargs['reference']}"}

    monkeypatch.setattr(paystack, 'initialize_transaction', initialize)
    return calls


def paid(payment, **extra):
    return {'status': 'success', 'amount': payment.amount_kobo, 'currency': 'NGN', 'id': 991, 'channel': 'card', **extra}


# ── buying a pass ─────────────────────────────────────────────────────────


def test_starting_plans_are_seeded():
    plans = {p.code: p for p in PlannerPlan.objects.all()}
    assert plans['planner-monthly'].days == 30
    assert plans['planner-yearly'].days == 365


def test_checkout_then_payment_starts_the_pass_and_covers_events(
    api, planner, paystack_on, django_capture_on_commit_callbacks,
):
    first, second = make_event(planner, 'First', 10), make_event(planner, 'Second', 20)
    make_event(planner, 'Last year', -100)

    response = api.post('/api/planner/checkout/', {'plan': 'planner-monthly'}, format='json')
    assert response.status_code == 201
    assert paystack_on[0]['callback_url'] == 'https://app.example.test/planner'
    payment = Payment.objects.get(reference=response.data['reference'])
    assert payment.kind == Payment.Kind.PLANNER_PASS
    assert payment.amount_kobo == 25_000_00

    with django_capture_on_commit_callbacks(execute=True):
        fulfill_payment(payment.reference, paid(payment))
    summary = api.get('/api/planner/').data
    assert summary['active'] is True
    assert summary['plan']['code'] == 'planner-monthly'
    assert summary['covered_count'] == 2
    assert event_plan(Event.objects.get(pk=first.pk)).source == SOURCE_PLANNER
    plan = event_plan(Event.objects.get(pk=second.pk))
    assert plan.guest_limit is None and plan.watermark is False
    assert plan.auto_reminders is True and plan.reminder_limit == 100
    assert plan.auto_send is False  # invitations sent by the app are bought per event


def test_a_second_pass_adds_its_days_after_the_first(planner):
    profile = give_pass(planner, days=10)
    ends = profile.planner_until
    payment = Payment.objects.create(
        user=planner, kind=Payment.Kind.PLANNER_PASS, planner_plan=PlannerPlan.objects.get(code='planner-yearly'),
        amount_kobo=250_000_00, reference='bid_second',
    )
    fulfill_payment(payment.reference, paid(payment))
    profile.refresh_from_db()
    assert profile.planner_until == ends + timedelta(days=365)
    assert profile.planner_plan.code == 'planner-yearly'


def test_verify_returns_the_pass(api, planner, paystack_on, monkeypatch):
    payment = Payment.objects.create(
        user=planner, kind=Payment.Kind.PLANNER_PASS, planner_plan=PlannerPlan.objects.get(code='planner-monthly'),
        amount_kobo=25_000_00, reference='bid_verify',
    )
    monkeypatch.setattr(paystack, 'verify_transaction', lambda reference: paid(payment))
    response = api.post('/api/payments/verify/', {'reference': 'bid_verify'}, format='json')
    assert response.status_code == 200
    assert response.data['payment']['tier_name'] == 'Planner monthly'
    assert response.data['planner']['active'] is True


def test_checkout_rejects_unknown_plans(api, paystack_on):
    assert api.post('/api/planner/checkout/', {'plan': 'nope'}, format='json').status_code == 400


# ── coverage rules ────────────────────────────────────────────────────────


def test_cap_limits_covered_upcoming_events(api, planner):
    give_pass(planner)
    PlannerPlan.objects.filter(code='planner-monthly').update(event_limit=2)
    events = [make_event(planner, f'E{i}', 10 + i) for i in range(3)]
    for event in events[:2]:
        assert api.patch(f'/api/planner/events/{event.id}/', {'covered': True}, format='json').status_code == 200
    response = api.patch(f'/api/planner/events/{events[2].id}/', {'covered': True}, format='json')
    assert response.status_code == 400
    assert response.data['code'] == 'limit_reached'

    # Freeing a place lets the next one in.
    api.patch(f'/api/planner/events/{events[0].id}/', {'covered': False}, format='json')
    assert api.patch(f'/api/planner/events/{events[2].id}/', {'covered': True}, format='json').status_code == 200


def test_past_events_do_not_use_a_place(api, planner):
    give_pass(planner)
    PlannerPlan.objects.filter(code='planner-monthly').update(event_limit=1)
    past = make_event(planner, 'Done', -5)
    PlannerEvent.objects.create(planner=planner, event=past, covered=True)
    upcoming = make_event(planner, 'Next', 5)
    assert api.patch(f'/api/planner/events/{upcoming.id}/', {'covered': True}, format='json').status_code == 200


def test_covering_needs_an_active_pass(api, planner):
    event = make_event(planner)
    response = api.patch(f'/api/planner/events/{event.id}/', {'covered': True}, format='json')
    assert response.status_code == 400
    assert response.data['code'] == 'no_pass'


def test_planner_covers_a_clients_event_they_run(api, planner, host):
    give_pass(planner)
    event = make_event(host, "Client's wedding")
    EventMember.objects.create(event=event, user=planner, role='planner')
    assert api.patch(f'/api/planner/events/{event.id}/', {'covered': True}, format='json').status_code == 200
    assert event_plan(Event.objects.get(pk=event.pk)).source == SOURCE_PLANNER


def test_a_co_host_cannot_use_their_pass_on_the_event(api, planner, host):
    give_pass(planner)
    event = make_event(host)
    EventMember.objects.create(event=event, user=planner, role='co_host')
    response = api.patch(f'/api/planner/events/{event.id}/', {'covered': True}, format='json')
    assert response.status_code == 400
    assert response.data['code'] == 'not_planner'


def test_cover_ends_when_the_planner_leaves_or_the_pass_ends(planner, host):
    profile = give_pass(planner)
    event = make_event(host)
    member = EventMember.objects.create(event=event, user=planner, role='planner')
    PlannerEvent.objects.create(planner=planner, event=event, covered=True)
    assert event_plan(Event.objects.get(pk=event.pk)).source == SOURCE_PLANNER

    member.delete()
    assert event_plan(Event.objects.get(pk=event.pk)).source == SOURCE_FREE

    EventMember.objects.create(event=event, user=planner, role='planner')
    profile.planner_until = timezone.now() - timedelta(minutes=1)
    profile.save()
    assert event_plan(Event.objects.get(pk=event.pk)).source == SOURCE_FREE


def test_new_events_and_planner_invites_are_covered_automatically(api, planner, host):
    give_pass(planner)
    response = api.post('/api/events/', {'name': 'Fresh', 'date': soon(40), 'guest_consent_at': CONSENTED}, format='json')
    assert response.status_code == 201
    assert PlannerEvent.objects.get(event_id=response.data['id']).covered is True

    event = make_event(host, 'Invited')
    invite = EventInvite.objects.create(event=event, role='planner', created_by=host)
    assert api.post(f'/api/member-invites/{invite.token}/accept/').status_code == 201
    assert PlannerEvent.objects.get(event=event, planner=planner).covered is True


def test_a_covered_event_can_only_buy_automatic_sending(planner, host, settings):
    settings.PAYSTACK_SECRET_KEY = 'sk_test_unit_tests_only'
    give_pass(planner)
    event = make_event(planner)
    PlannerEvent.objects.create(planner=planner, event=event, covered=True)
    response = client_for(planner).post(f'/api/events/{event.id}/checkout/', {'tier': 'self-200'}, format='json')
    assert response.status_code == 400
    assert response.data['code'] == 'already_unlocked'

    event.plan_tier = PlanTier.objects.get(code='send-200')
    event.save()
    plan = event_plan(Event.objects.get(pk=event.pk))
    assert plan.source == SOURCE_PLANNER and plan.guest_limit is None
    assert plan.auto_send is True and plan.invite_limit == 200 and plan.reminder_limit == 200


def test_a_covered_event_can_check_out_automatic_sending(planner, paystack_on):
    give_pass(planner)
    event = make_event(planner)
    PlannerEvent.objects.create(planner=planner, event=event, covered=True)
    response = client_for(planner).post(f'/api/events/{event.id}/checkout/', {'tier': 'send-200'}, format='json')
    assert response.status_code == 201
    assert response.data['amount_kobo'] == 24_000_00


# ── the board ─────────────────────────────────────────────────────────────


def test_board_lists_events_run_with_numbers(api, planner, host):
    mine = make_event(planner, 'Mine', 5)
    theirs = make_event(host, 'Theirs', 15)
    EventMember.objects.create(event=theirs, user=planner, role='planner')
    usher_only = make_event(host, 'Gate only', 20)
    EventMember.objects.create(event=usher_only, user=planner, role='usher')
    make_event(planner, 'Old', -3)

    Invitation.objects.create(event=mine, name='A', rsvp_attending=True, rsvp_responded_at=timezone.now(), rsvp_guest_count=2)
    Invitation.objects.create(event=mine, name='B')
    aso = AsoEbi.objects.create(event=mine, title='Family')
    AsoEbiOrder.objects.create(aso_ebi=aso, buyer_name='Kemi', subtotal_kobo=30_000_00, status='paid')
    AsoEbiOrder.objects.create(aso_ebi=aso, buyer_name='Tolu', subtotal_kobo=10_000_00)
    page = GiftPage.objects.create(event=mine)
    Gift.objects.create(gift_page=page, giver_name='Bisi', amount_kobo=5_000_00, status='received')

    data = api.get('/api/planner/events/').data
    assert [e['name'] for e in data['upcoming']] == ['Mine', 'Theirs']
    assert [e['name'] for e in data['past']] == ['Old']
    first = data['upcoming'][0]
    assert first['guests'] == 2
    assert first['attending'] == 2
    assert first['collected_kobo'] == 35_000_00
    assert first['role'] == 'owner'
    assert data['upcoming'][1]['role'] == 'planner'
    assert data['totals']['upcoming'] == 2


def test_board_needs_sign_in():
    assert APIClient().get('/api/planner/events/').status_code == 401


# ── clients ───────────────────────────────────────────────────────────────


def test_clients_are_private_and_label_events(api, planner, host):
    response = api.post('/api/planner/clients/', {'name': 'Mrs Adeyemi', 'phone': '08030000000'}, format='json')
    assert response.status_code == 201
    client_id = response.data['id']
    event = make_event(planner)
    linked = api.patch(f'/api/planner/events/{event.id}/', {'client': client_id}, format='json')
    assert linked.data['client']['name'] == 'Mrs Adeyemi'
    assert api.get(f'/api/planner/clients/{client_id}/').data['events'][0]['name'] == 'Wedding'

    stranger = client_for(host)
    assert stranger.get(f'/api/planner/clients/{client_id}/').status_code == 404
    assert stranger.get('/api/planner/clients/').data == []
    theirs = PlannerClient.objects.create(planner=host, name='Not yours')
    assert api.patch(f'/api/planner/events/{event.id}/', {'client': str(theirs.id)}, format='json').status_code == 400


def test_deleting_a_client_keeps_the_event(api, planner):
    client_id = api.post('/api/planner/clients/', {'name': 'Chief'}, format='json').data['id']
    event = make_event(planner)
    api.patch(f'/api/planner/events/{event.id}/', {'client': client_id}, format='json')
    assert api.delete(f'/api/planner/clients/{client_id}/').status_code == 204
    assert Event.objects.filter(pk=event.pk).exists()
    assert PlannerEvent.objects.get(event=event).client is None


def test_client_needs_a_name(api):
    assert api.post('/api/planner/clients/', {'name': '  '}, format='json').status_code == 400


def test_cannot_label_someone_elses_event(api, host):
    event = make_event(host)
    assert api.patch(f'/api/planner/events/{event.id}/', {'covered': True}, format='json').status_code == 404


# ── reminders ─────────────────────────────────────────────────────────────


def test_expiry_reminder_goes_once(planner):
    give_pass(planner, days=2)
    assert send_expiry_reminders() == 1
    assert 'ends soon' in mail.outbox[0].subject
    assert send_expiry_reminders() == 0


def test_no_reminder_far_from_expiry(planner):
    give_pass(planner, days=20)
    assert send_expiry_reminders() == 0


def test_an_event_the_planner_was_removed_from_frees_its_place(api, planner, host):
    give_pass(planner)
    PlannerPlan.objects.filter(code='planner-monthly').update(event_limit=1)
    theirs = make_event(host, 'Removed me', 10)
    member = EventMember.objects.create(event=theirs, user=planner, role='planner')
    PlannerEvent.objects.create(planner=planner, event=theirs, covered=True)
    mine = make_event(planner, 'Mine', 20)
    assert api.patch(f'/api/planner/events/{mine.id}/', {'covered': True}, format='json').status_code == 400

    member.delete()
    assert api.get('/api/planner/').data['covered_count'] == 0
    assert api.patch(f'/api/planner/events/{mine.id}/', {'covered': True}, format='json').status_code == 200
