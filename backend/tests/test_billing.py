"""Per-event plans, guest limits and Paystack checkout."""

import hashlib
import hmac
import io
import json
import logging

import pytest
from django_tasks.backends.database.models import DBTaskResult

from invitations import paystack
from invitations import tasks as jobs
from invitations.models import FREE_GUEST_LIMIT, Event, Invitation, Payment, PlanTier
from invitations.plans import SOURCE_FREE, SOURCE_PAID, event_plan

from .conftest import DATABASE_TASKS

# Hosts confirm guest-data consent once per event (NDPA); these tests are about other things.
CONSENTED = '2026-01-01T00:00:00Z'

SECRET = 'sk_test_unit_tests_only'


@pytest.fixture
def whatsapp_on(settings):
    settings.BACKEND_URL = 'https://api.example.test'
    settings.WHATSAPP_PROVIDER = 'twilio'
    settings.TWILIO_ACCOUNT_SID = settings.TWILIO_AUTH_TOKEN = settings.TWILIO_WHATSAPP_NUMBER = 'test'
    settings.TWILIO_WHATSAPP_TEMPLATE_SID = 'HXinvite'


@pytest.fixture
def paystack_on(settings, whatsapp_on):
    settings.PAYSTACK_SECRET_KEY = SECRET
    settings.FRONTEND_URL = 'https://app.example.test'


@pytest.fixture
def quiet_5xx_logs(monkeypatch):
    """
    Django logs every 5xx response; on Python 3.14 Django 5.0's log formatting
    crashes copying the template context (fixed in later Django releases).
    Production runs Python 3.11, so this only affects local runs.
    """
    monkeypatch.setattr(logging.getLogger('django.request'), 'disabled', True)


@pytest.fixture
def event(user):
    return Event.objects.create(guest_consent_at=CONSENTED, owner=user, name='Ada & Tolu', date='2026-12-01')


@pytest.fixture
def self_200():
    return PlanTier.objects.get(code='self-200')  # ₦9,000, 200 guests (seeded)


@pytest.fixture
def send_500():
    return PlanTier.objects.get(code='send-500')  # ₦55,000, 500 guests


@pytest.fixture
def send_1000():
    return PlanTier.objects.get(code='send-1000')  # ₦109,000, 1,000 guests


def add_guests(event, count):
    Invitation.objects.bulk_create([Invitation(event=event, name=f'Guest {i}') for i in range(count)])


class FakePaystack:
    """Records initialize calls and returns canned verify results."""

    def __init__(self, monkeypatch):
        self.initialized = []
        self.transactions = {}
        self.fail_initialize = None
        monkeypatch.setattr(paystack, 'initialize_transaction', self.initialize)
        monkeypatch.setattr(paystack, 'verify_transaction', self.verify)

    def initialize(self, **kwargs):
        if self.fail_initialize:
            raise paystack.PaystackError(self.fail_initialize)
        self.initialized.append(kwargs)
        return {'authorization_url': f"https://checkout.paystack.test/{kwargs['reference']}"}

    def verify(self, reference):
        return self.transactions[reference]

    def paid(self, payment, **overrides):
        data = {
            'id': 4242,
            'status': 'success',
            'reference': payment.reference,
            'amount': payment.amount_kobo,
            'currency': 'NGN',
            'channel': 'bank_transfer',
            'paid_at': '2026-12-20T10:00:00.000Z',
            **overrides,
        }
        self.transactions[payment.reference] = data
        return data


@pytest.fixture
def fake_paystack(monkeypatch, paystack_on):
    return FakePaystack(monkeypatch)


def checkout(client, event, tier_code):
    return client.post(f'/api/events/{event.id}/checkout/', {'tier': tier_code}, format='json')


def signed_webhook(client, payload):
    body = json.dumps(payload).encode()
    signature = hmac.new(SECRET.encode(), body, hashlib.sha512).hexdigest()
    return client.post(
        '/api/payments/paystack/webhook/', data=body, content_type='application/json',
        HTTP_X_PAYSTACK_SIGNATURE=signature,
    )


# ── Plan rules ────────────────────────────────────────────────


@pytest.mark.django_db
def test_plans_on_sale():
    tiers = {t.code: (t.price_kobo, t.guest_limit, t.auto_send) for t in PlanTier.objects.filter(is_active=True)}
    assert tiers == {
        'self-200': (9_000_00, 200, False),
        'self-500': (19_000_00, 500, False),
        'self-1000': (35_000_00, 1000, False),
        'send-100': (13_000_00, 100, True),
        'send-200': (24_000_00, 200, True),
        'send-500': (55_000_00, 500, True),
        'send-1000': (109_000_00, 1000, True),
    }
    assert all(t.auto_reminders and t.removes_watermark for t in PlanTier.objects.filter(is_active=True))


@pytest.mark.django_db
def test_the_old_plans_are_kept_but_not_sold():
    old = PlanTier.objects.filter(code__in=['celebration', 'grand', 'owambe'])
    assert [t.is_active for t in old] == [False, False, False]


@pytest.mark.django_db
def test_free_event_plan(event):
    plan = event_plan(event)
    assert plan.source == SOURCE_FREE
    assert plan.guest_limit == FREE_GUEST_LIMIT == 50
    assert plan.watermark and not plan.auto_send and not plan.gallery


@pytest.mark.django_db
def test_paid_event_plan_follows_its_tier(event, send_500):
    event.plan_tier = send_500
    plan = event_plan(event)
    assert plan.source == SOURCE_PAID
    assert plan.guest_limit == 500
    assert not plan.watermark and plan.auto_send and plan.gallery


@pytest.mark.django_db
def test_staff_overrides_still_apply_to_free_events(user, event):
    user.profile.watermark_override = True
    user.profile.save()
    event.features = {'gallery': True}
    plan = event_plan(event)
    assert not plan.watermark
    assert plan.gallery
    assert plan.guest_limit == 50


@pytest.mark.django_db
def test_event_api_reports_plan(auth_client, event):
    add_guests(event, 3)
    response = auth_client.get(f'/api/events/{event.id}/')
    assert response.data['plan'] == {
        'source': 'free', 'is_paid': False, 'tier': None, 'tier_name': 'Free',
        'guest_limit': 50, 'guest_count': 3, 'watermark': True, 'auto_send': False, 'auto_reminders': False,
        'invites_left': 0, 'gallery': False, 'multiple_gates': False,
        'extra_guests': 0, 'pack_size': 100, 'pack_price_kobo': None,
    }


@pytest.mark.django_db
def test_organizers_cannot_switch_on_paid_features_themselves(auth_client, event):
    response = auth_client.patch(f'/api/events/{event.id}/', {'features': {'gallery': True}}, format='json')
    event.refresh_from_db()
    assert response.status_code == 200
    assert event.features == {}
    assert response.data['features']['gallery'] is False


@pytest.mark.django_db
def test_organizers_cannot_set_their_own_plan(auth_client, event, send_1000):
    auth_client.patch(f'/api/events/{event.id}/', {'plan_tier': send_1000.id}, format='json')
    event.refresh_from_db()
    assert event.plan_tier is None


# ── Guest limits ──────────────────────────────────────────────


@pytest.mark.django_db
def test_free_event_blocks_the_51st_guest(auth_client, event):
    add_guests(event, 50)
    response = auth_client.post('/api/invitations/', {'event': str(event.id), 'name': 'One too many'}, format='json')
    assert response.status_code == 402
    assert response.data['code'] == 'guest_limit_reached'
    assert response.data['guest_limit'] == 50
    assert Invitation.objects.filter(event=event).count() == 50


@pytest.mark.django_db
def test_import_that_would_pass_the_limit_is_rejected_whole(auth_client, event):
    add_guests(event, 48)
    csv_file = io.BytesIO(b'name,seat_number,tag\nA,,\nB,,\nC,,\n')
    csv_file.name = 'guests.csv'
    response = auth_client.post(
        '/api/invitations/bulk_import/', {'event': str(event.id), 'file': csv_file}, format='multipart',
    )
    assert response.status_code == 402
    assert response.data['requested'] == 3
    assert Invitation.objects.filter(event=event).count() == 48


@pytest.mark.django_db
def test_import_counts_only_rows_with_names(auth_client, event, monkeypatch):
    monkeypatch.setattr(Invitation, 'generate_qr_code', lambda self: None)
    monkeypatch.setattr(Invitation, 'generate_e_invite', lambda self, **kwargs: None)
    add_guests(event, 49)
    csv_file = io.BytesIO(b'name,seat_number,tag\nLast One,,\n,,\n')
    csv_file.name = 'guests.csv'
    response = auth_client.post(
        '/api/invitations/bulk_import/', {'event': str(event.id), 'file': csv_file}, format='multipart',
    )
    assert response.status_code == 201
    assert response.data['created'] == 1


@pytest.mark.django_db
def test_events_already_over_the_limit_keep_their_guests(auth_client, event):
    add_guests(event, 80)  # e.g. created before limits existed
    response = auth_client.get(f'/api/invitations/?event={event.id}')
    assert response.status_code == 200
    assert Invitation.objects.filter(event=event).count() == 80
    blocked = auth_client.post('/api/invitations/', {'event': str(event.id), 'name': 'New'}, format='json')
    assert blocked.status_code == 402


@pytest.mark.django_db
def test_paid_event_allows_guests_up_to_its_tier(auth_client, event, self_200, monkeypatch):
    monkeypatch.setattr(Invitation, 'generate_qr_code', lambda self: None)
    monkeypatch.setattr(Invitation, 'generate_e_invite', lambda self, **kwargs: None)
    event.plan_tier = self_200
    event.save()
    add_guests(event, 150)
    response = auth_client.post('/api/invitations/', {'event': str(event.id), 'name': 'Guest 151'}, format='json')
    assert response.status_code == 201


# ── Plans endpoint ────────────────────────────────────────────


@pytest.mark.django_db
def test_plans_endpoint_prices_the_upgrade_for_an_event(auth_client, event, self_200, paystack_on):
    event.plan_tier = self_200
    event.save()
    response = auth_client.get(f'/api/plans/?event={event.id}')
    prices = {t['code']: t['upgrade_price_kobo'] for t in response.data['tiers']}
    assert prices == {
        'self-200': 0, 'self-500': 10_000_00, 'self-1000': 26_000_00,
        'send-100': 4_000_00, 'send-200': 15_000_00, 'send-500': 46_000_00, 'send-1000': 100_000_00,
    }
    problems = {t['code']: t['problem'] and t['problem']['code'] for t in response.data['tiers']}
    assert problems['self-200'] == 'already_on_tier'
    assert problems['send-100'] == 'loses_features'  # fewer guests than the event has now
    assert problems['self-500'] is None and problems['send-200'] is None
    assert response.data['free_guest_limit'] == 50
    assert response.data['payments_enabled'] is True
    assert response.data['event_plan']['tier'] == 'self-200'


@pytest.mark.django_db
def test_plans_endpoint_hides_inactive_tiers(auth_client, send_1000):
    send_1000.is_active = False
    send_1000.save()
    response = auth_client.get('/api/plans/')
    assert [t['code'] for t in response.data['tiers']] == [
        'self-200', 'self-500', 'self-1000', 'send-100', 'send-200', 'send-500',
    ]


@pytest.mark.django_db
def test_anyone_can_see_what_is_on_sale(self_200, send_1000, monkeypatch):
    from rest_framework.test import APIClient
    from invitations import messaging
    from invitations.models import PlannerPlan

    send_1000.is_active = False
    send_1000.save()
    self_200.price_kobo = 9_500_00
    self_200.save()
    PlannerPlan.objects.filter(code='planner-yearly').update(is_active=False)
    monkeypatch.setattr(messaging, 'whatsapp_configured', lambda: False)
    monkeypatch.setattr(messaging, 'reminder_whatsapp_configured', lambda: False)
    monkeypatch.setattr(messaging, 'sms_configured', lambda: False)

    response = APIClient().get('/api/pricing/')
    assert response.status_code == 200
    prices = {t['code']: t['price_kobo'] for t in response.data['tiers']}
    assert prices['self-200'] == 9_500_00 and 'send-1000' not in prices
    assert [p['code'] for p in response.data['planner_plans']] == ['planner-monthly']
    assert response.data['free_guest_limit'] == 50
    assert response.data['sending_ready'] is False
    assert response.data['reminders_ready'] is False

    monkeypatch.setattr(messaging, 'whatsapp_configured', lambda: True)
    monkeypatch.setattr(messaging, 'reminder_whatsapp_configured', lambda: True)
    ready = APIClient().get('/api/pricing/').data
    assert ready['sending_ready'] is True and ready['reminders_ready'] is True


# ── Checkout ──────────────────────────────────────────────────


@pytest.mark.django_db
def test_checkout_creates_pending_payment_and_returns_paystack_url(auth_client, user, event, fake_paystack):
    response = checkout(auth_client, event, 'send-500')

    assert response.status_code == 201
    payment = Payment.objects.get(reference=response.data['reference'])
    assert payment.status == Payment.Status.PENDING
    assert payment.amount_kobo == 55_000_00
    assert payment.user == user and payment.event == event
    assert response.data['authorization_url'].endswith(payment.reference)
    call = fake_paystack.initialized[0]
    assert call['email'] == user.email
    assert call['amount_kobo'] == 55_000_00
    assert call['callback_url'] == f'https://app.example.test/events/{event.id}'
    assert call['metadata']['event_id'] == str(event.id)


@pytest.mark.django_db
def test_upgrading_charges_only_the_difference(auth_client, event, self_200, fake_paystack):
    event.plan_tier = self_200
    event.save()
    response = checkout(auth_client, event, 'send-1000')
    assert response.data['amount_kobo'] == 100_000_00
    assert Payment.objects.get(reference=response.data['reference']).previous_tier == self_200


@pytest.mark.django_db
def test_checkout_rejects_same_or_lower_tier(auth_client, event, send_500, fake_paystack):
    event.plan_tier = send_500
    event.save()
    for code in ('send-500', 'self-200'):
        response = checkout(auth_client, event, code)
        assert response.status_code == 400
        assert response.data['code'] == 'already_on_tier'
    assert Payment.objects.count() == 0


@pytest.mark.django_db
def test_checkout_rejects_unknown_or_inactive_tier(auth_client, event, send_1000, fake_paystack):
    send_1000.is_active = False
    send_1000.save()
    assert checkout(auth_client, event, 'send-1000').status_code == 400
    assert checkout(auth_client, event, 'platinum').status_code == 400


@pytest.mark.django_db
def test_checkout_for_someone_elses_event_is_not_found(api_client, other_user, event, fake_paystack):
    api_client.force_authenticate(user=other_user)
    assert checkout(api_client, event, 'send-500').status_code == 404


@pytest.mark.django_db
def test_checkout_needs_paystack_configured(auth_client, event, settings, quiet_5xx_logs):
    settings.PAYSTACK_SECRET_KEY = ''
    assert checkout(auth_client, event, 'send-500').status_code == 503


@pytest.mark.django_db
def test_checkout_records_paystack_failure(auth_client, event, fake_paystack, quiet_5xx_logs):
    fake_paystack.fail_initialize = 'Invalid key'
    response = checkout(auth_client, event, 'send-500')
    assert response.status_code == 502
    payment = Payment.objects.get()
    assert payment.status == Payment.Status.FAILED
    assert payment.failure_reason == 'Invalid key'


@pytest.mark.django_db
def test_plans_that_send_for_you_are_not_sold_until_sending_works(auth_client, event, fake_paystack, settings):
    settings.TWILIO_WHATSAPP_TEMPLATE_SID = ''
    response = checkout(auth_client, event, 'send-100')
    assert (response.status_code, response.data['code']) == (400, 'not_ready')
    tiers = auth_client.get(f'/api/plans/?event={event.id}').data['tiers']
    problems = {t['code']: t['problem'] and t['problem']['code'] for t in tiers}
    assert problems['send-100'] == 'not_ready' and problems['self-200'] is None
    assert checkout(auth_client, event, 'self-200').status_code == 201


# ── Verify on return from Paystack ────────────────────────────


def start(client, event, tier='send-500'):
    return Payment.objects.get(reference=checkout(client, event, tier).data['reference'])


@pytest.mark.django_db
def test_verify_upgrades_the_event(auth_client, event, send_500, fake_paystack, django_capture_on_commit_callbacks):
    payment = start(auth_client, event)
    fake_paystack.paid(payment)

    with django_capture_on_commit_callbacks(execute=True):
        response = auth_client.post('/api/payments/verify/', {'reference': payment.reference}, format='json')

    assert response.status_code == 200
    assert response.data['payment']['status'] == 'success'
    assert response.data['event_plan']['tier'] == 'send-500'
    payment.refresh_from_db(); event.refresh_from_db()
    assert payment.status == Payment.Status.SUCCESS
    assert payment.channel == 'bank_transfer'
    assert payment.paystack_transaction_id == '4242'
    assert event.plan_tier == send_500


@pytest.mark.django_db
def test_paying_queues_a_card_refresh(auth_client, event, fake_paystack, settings, django_capture_on_commit_callbacks):
    settings.TASKS = DATABASE_TASKS
    payment = start(auth_client, event)
    fake_paystack.paid(payment)

    with django_capture_on_commit_callbacks(execute=True):
        auth_client.post('/api/payments/verify/', {'reference': payment.reference}, format='json')

    assert jobs.event_jobs(jobs.refresh_event_cards, event.id).ready().count() == 1


@pytest.mark.django_db
def test_verify_rejects_amount_mismatch(auth_client, event, fake_paystack):
    payment = start(auth_client, event)
    fake_paystack.paid(payment, amount=100)  # ₦1 instead of ₦55,000

    response = auth_client.post('/api/payments/verify/', {'reference': payment.reference}, format='json')

    assert response.data['payment']['status'] == 'failed'
    event.refresh_from_db()
    assert event.plan_tier is None


@pytest.mark.django_db
def test_verify_rejects_wrong_currency(auth_client, event, fake_paystack):
    payment = start(auth_client, event)
    fake_paystack.paid(payment, currency='USD')
    auth_client.post('/api/payments/verify/', {'reference': payment.reference}, format='json')
    event.refresh_from_db()
    assert event.plan_tier is None


@pytest.mark.django_db
def test_abandoned_checkout_stays_pending(auth_client, event, fake_paystack):
    payment = start(auth_client, event)
    fake_paystack.paid(payment, status='abandoned')
    response = auth_client.post('/api/payments/verify/', {'reference': payment.reference}, format='json')
    assert response.data['payment']['status'] == 'pending'


@pytest.mark.django_db
def test_failed_charge_is_recorded(auth_client, event, fake_paystack):
    payment = start(auth_client, event)
    fake_paystack.paid(payment, status='failed', gateway_response='Declined')
    auth_client.post('/api/payments/verify/', {'reference': payment.reference}, format='json')
    payment.refresh_from_db()
    assert payment.status == Payment.Status.FAILED
    assert payment.failure_reason == 'Declined'


@pytest.mark.django_db
def test_cannot_verify_someone_elses_payment(auth_client, api_client, other_user, event, fake_paystack):
    payment = start(auth_client, event)
    api_client.force_authenticate(user=other_user)
    response = api_client.post('/api/payments/verify/', {'reference': payment.reference}, format='json')
    assert response.status_code == 404


# ── Webhook ───────────────────────────────────────────────────


@pytest.mark.django_db
def test_webhook_rejects_bad_signature(api_client, paystack_on):
    response = api_client.post(
        '/api/payments/paystack/webhook/', data=b'{"event":"charge.success"}',
        content_type='application/json', HTTP_X_PAYSTACK_SIGNATURE='nope',
    )
    assert response.status_code == 401


@pytest.mark.django_db
def test_webhook_rejects_missing_signature(api_client, paystack_on):
    response = api_client.post('/api/payments/paystack/webhook/', data=b'{}', content_type='application/json')
    assert response.status_code == 401


@pytest.mark.django_db
def test_webhook_upgrades_the_event(auth_client, api_client, event, send_500, fake_paystack):
    payment = start(auth_client, event)
    data = fake_paystack.paid(payment)

    response = signed_webhook(api_client, {'event': 'charge.success', 'data': data})

    assert response.status_code == 200
    event.refresh_from_db()
    assert event.plan_tier == send_500


@pytest.mark.django_db
def test_webhook_and_verify_together_upgrade_once(auth_client, api_client, event, fake_paystack, settings):
    settings.TASKS = DATABASE_TASKS
    payment = start(auth_client, event)
    data = fake_paystack.paid(payment)

    signed_webhook(api_client, {'event': 'charge.success', 'data': data})
    signed_webhook(api_client, {'event': 'charge.success', 'data': data})
    response = auth_client.post('/api/payments/verify/', {'reference': payment.reference}, format='json')

    assert response.data['payment']['status'] == 'success'
    assert Payment.objects.filter(status=Payment.Status.SUCCESS).count() == 1


@pytest.mark.django_db
def test_webhook_ignores_unknown_references_and_other_events(api_client, paystack_on):
    unknown = signed_webhook(api_client, {'event': 'charge.success', 'data': {'reference': 'not-ours', 'status': 'success'}})
    other = signed_webhook(api_client, {'event': 'transfer.success', 'data': {}})
    assert unknown.status_code == 200 and other.status_code == 200


@pytest.mark.django_db
def test_webhook_bursts_are_not_throttled(api_client, paystack_on):
    event = {'event': 'transfer.success', 'data': {}}
    assert {signed_webhook(api_client, event).status_code for _ in range(30)} == {200}


@pytest.mark.django_db
def test_a_late_smaller_payment_never_downgrades(auth_client, api_client, event, send_1000, fake_paystack):
    small = start(auth_client, event, 'self-200')
    big = start(auth_client, event, 'send-1000')
    signed_webhook(api_client, {'event': 'charge.success', 'data': fake_paystack.paid(big)})
    signed_webhook(api_client, {'event': 'charge.success', 'data': fake_paystack.paid(small)})
    event.refresh_from_db()
    assert event.plan_tier == send_1000


# ── Purchase history ──────────────────────────────────────────


@pytest.mark.django_db
def test_purchase_history_lists_only_own_payments(auth_client, api_client, other_user, event, fake_paystack):
    start(auth_client, event)
    response = auth_client.get('/api/payments/')
    assert len(response.data) == 1
    assert response.data[0]['event_name'] == 'Ada & Tolu'
    assert response.data[0]['tier_name'] == 'We send it for you, 500 guests'

    api_client.force_authenticate(user=other_user)
    assert api_client.get('/api/payments/').data == []


@pytest.mark.django_db
def test_purchase_record_survives_event_deletion(auth_client, event, fake_paystack):
    payment = start(auth_client, event)
    event.delete()
    payment.refresh_from_db()
    assert payment.event is None
    assert payment.event_name == 'Ada & Tolu'


# ── Paid features take effect ─────────────────────────────────


@pytest.mark.django_db
def test_refresh_job_redraws_cards_with_the_new_watermark_setting(event, send_500, monkeypatch):
    calls = []

    def fake_generate(self, show_watermark=True):
        calls.append(show_watermark)
        self.e_invite_image.name = f'invites/{self.id}.png'

    monkeypatch.setattr(Invitation, 'generate_e_invite', fake_generate)
    monkeypatch.setattr(Invitation, 'generate_qr_code', lambda self: None)
    Invitation.objects.create(event=event, name='Ada')
    assert calls == [True]  # free: watermarked

    event.plan_tier = send_500
    event.save()
    result = jobs.refresh_event_cards.call(event_id=str(event.id))

    assert result == {'refreshed': 1, 'failed': 0}
    assert calls == [True, False]


@pytest.mark.django_db
def test_paid_event_sends_whatsapp_automatically(auth_client, event, send_500, settings):
    settings.TASKS = DATABASE_TASKS

    settings.WHATSAPP_PROVIDER = 'twilio'
    settings.TERMII_API_KEY = ''
    settings.BACKEND_URL = 'https://api.example.test'
    settings.TWILIO_ACCOUNT_SID = settings.TWILIO_AUTH_TOKEN = settings.TWILIO_WHATSAPP_NUMBER = 'test'
    settings.TWILIO_WHATSAPP_TEMPLATE_SID = 'HXinvite'
    event.plan_tier = send_500
    event.save()
    guest = Invitation(event=event, name='Ada', phone_number='+2348060000001')
    guest._skip_image_generation = True
    guest.save()

    response = auth_client.post(
        '/api/invitations/bulk_send_whatsapp/',
        {'event': str(event.id), 'invitation_ids': [str(guest.id)]}, format='json',
    )

    assert response.status_code == 202
    assert response.data['sent_via'] == 'twilio'


@pytest.mark.django_db
def test_free_event_still_gets_manual_whatsapp_links(auth_client, event):
    guest = Invitation(event=event, name='Ada', phone_number='+2348060000001')
    guest._skip_image_generation = True
    guest.save()

    response = auth_client.post(
        '/api/invitations/bulk_send_whatsapp/',
        {'event': str(event.id), 'invitation_ids': [str(guest.id)]}, format='json',
    )

    assert response.status_code == 200
    assert response.data['sent_via'] == 'wa_me'
