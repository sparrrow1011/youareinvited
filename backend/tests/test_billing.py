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
from invitations.plans import SOURCE_ACCOUNT_PRO, SOURCE_FREE, SOURCE_PAID, event_plan

from .conftest import DATABASE_TASKS

# Hosts confirm guest-data consent once per event (NDPA); these tests are about other things.
CONSENTED = '2026-01-01T00:00:00Z'

SECRET = 'sk_test_unit_tests_only'


@pytest.fixture
def paystack_on(settings):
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
def celebration():
    return PlanTier.objects.get(code='celebration')  # ₦15,000, 200 guests (seeded)


@pytest.fixture
def grand():
    return PlanTier.objects.get(code='grand')  # ₦35,000, 500 guests


@pytest.fixture
def owambe():
    return PlanTier.objects.get(code='owambe')  # ₦60,000, unlimited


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
def test_seeded_tiers_match_launch_pricing():
    tiers = {t.code: (t.price_kobo, t.guest_limit, t.extra_pack_price_kobo) for t in PlanTier.objects.all()}
    assert tiers == {
        'celebration': (15_000_00, 200, None),
        'grand': (35_000_00, 500, None),
        # Owambe includes 1,500 guests, then 100 more for ₦4,000 (migration 0057).
        'owambe': (60_000_00, 1500, 4_000_00),
    }


@pytest.mark.django_db
def test_free_event_plan(event):
    plan = event_plan(event)
    assert plan.source == SOURCE_FREE
    assert plan.guest_limit == FREE_GUEST_LIMIT == 50
    assert plan.watermark and not plan.auto_send and not plan.gallery


@pytest.mark.django_db
def test_paid_event_plan_follows_its_tier(event, grand):
    event.plan_tier = grand
    plan = event_plan(event)
    assert plan.source == SOURCE_PAID
    assert plan.guest_limit == 500
    assert not plan.watermark and plan.auto_send and plan.gallery


@pytest.mark.django_db
def test_account_pro_unlocks_every_event(user, event):
    user.profile.plan = 'pro'
    user.profile.save()
    plan = event_plan(event)
    assert plan.source == SOURCE_ACCOUNT_PRO
    assert plan.guest_limit is None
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
        'guest_limit': 50, 'guest_count': 3, 'watermark': True, 'auto_send': False, 'gallery': False,
        'multiple_gates': False, 'extra_guests': 0, 'pack_size': 100, 'pack_price_kobo': None,
    }


@pytest.mark.django_db
def test_organizers_cannot_switch_on_paid_features_themselves(auth_client, event):
    response = auth_client.patch(f'/api/events/{event.id}/', {'features': {'gallery': True}}, format='json')
    event.refresh_from_db()
    assert response.status_code == 200
    assert event.features == {}
    assert response.data['features']['gallery'] is False


@pytest.mark.django_db
def test_organizers_cannot_set_their_own_plan(auth_client, event, owambe):
    auth_client.patch(f'/api/events/{event.id}/', {'plan_tier': owambe.id}, format='json')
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
def test_paid_event_allows_guests_up_to_its_tier(auth_client, event, celebration, monkeypatch):
    monkeypatch.setattr(Invitation, 'generate_qr_code', lambda self: None)
    monkeypatch.setattr(Invitation, 'generate_e_invite', lambda self, **kwargs: None)
    event.plan_tier = celebration
    event.save()
    add_guests(event, 150)
    response = auth_client.post('/api/invitations/', {'event': str(event.id), 'name': 'Guest 151'}, format='json')
    assert response.status_code == 201


# ── Plans endpoint ────────────────────────────────────────────


@pytest.mark.django_db
def test_plans_endpoint_prices_the_upgrade_for_an_event(auth_client, event, celebration, paystack_on):
    event.plan_tier = celebration
    event.save()
    response = auth_client.get(f'/api/plans/?event={event.id}')
    prices = {t['code']: t['upgrade_price_kobo'] for t in response.data['tiers']}
    assert prices == {'celebration': 0, 'grand': 20_000_00, 'owambe': 45_000_00}
    assert response.data['free_guest_limit'] == 50
    assert response.data['payments_enabled'] is True
    assert response.data['event_plan']['tier'] == 'celebration'


@pytest.mark.django_db
def test_plans_endpoint_hides_inactive_tiers(auth_client, owambe):
    owambe.is_active = False
    owambe.save()
    response = auth_client.get('/api/plans/')
    assert [t['code'] for t in response.data['tiers']] == ['celebration', 'grand']


# ── Checkout ──────────────────────────────────────────────────


@pytest.mark.django_db
def test_checkout_creates_pending_payment_and_returns_paystack_url(auth_client, user, event, fake_paystack):
    response = checkout(auth_client, event, 'grand')

    assert response.status_code == 201
    payment = Payment.objects.get(reference=response.data['reference'])
    assert payment.status == Payment.Status.PENDING
    assert payment.amount_kobo == 35_000_00
    assert payment.user == user and payment.event == event
    assert response.data['authorization_url'].endswith(payment.reference)
    call = fake_paystack.initialized[0]
    assert call['email'] == user.email
    assert call['amount_kobo'] == 35_000_00
    assert call['callback_url'] == f'https://app.example.test/events/{event.id}'
    assert call['metadata']['event_id'] == str(event.id)


@pytest.mark.django_db
def test_upgrading_charges_only_the_difference(auth_client, event, celebration, fake_paystack):
    event.plan_tier = celebration
    event.save()
    response = checkout(auth_client, event, 'owambe')
    assert response.data['amount_kobo'] == 45_000_00
    assert Payment.objects.get(reference=response.data['reference']).previous_tier == celebration


@pytest.mark.django_db
def test_checkout_rejects_same_or_lower_tier(auth_client, event, grand, fake_paystack):
    event.plan_tier = grand
    event.save()
    for code in ('grand', 'celebration'):
        response = checkout(auth_client, event, code)
        assert response.status_code == 400
        assert response.data['code'] == 'already_on_tier'
    assert Payment.objects.count() == 0


@pytest.mark.django_db
def test_checkout_rejects_unknown_or_inactive_tier(auth_client, event, owambe, fake_paystack):
    owambe.is_active = False
    owambe.save()
    assert checkout(auth_client, event, 'owambe').status_code == 400
    assert checkout(auth_client, event, 'platinum').status_code == 400


@pytest.mark.django_db
def test_account_pro_has_nothing_to_buy(auth_client, user, event, fake_paystack):
    user.profile.plan = 'pro'
    user.profile.save()
    response = checkout(auth_client, event, 'grand')
    assert response.status_code == 400
    assert response.data['code'] == 'already_unlocked'


@pytest.mark.django_db
def test_checkout_for_someone_elses_event_is_not_found(api_client, other_user, event, fake_paystack):
    api_client.force_authenticate(user=other_user)
    assert checkout(api_client, event, 'grand').status_code == 404


@pytest.mark.django_db
def test_checkout_needs_paystack_configured(auth_client, event, settings, quiet_5xx_logs):
    settings.PAYSTACK_SECRET_KEY = ''
    assert checkout(auth_client, event, 'grand').status_code == 503


@pytest.mark.django_db
def test_checkout_records_paystack_failure(auth_client, event, fake_paystack, quiet_5xx_logs):
    fake_paystack.fail_initialize = 'Invalid key'
    response = checkout(auth_client, event, 'grand')
    assert response.status_code == 502
    payment = Payment.objects.get()
    assert payment.status == Payment.Status.FAILED
    assert payment.failure_reason == 'Invalid key'


# ── Verify on return from Paystack ────────────────────────────


def start(client, event, tier='grand'):
    return Payment.objects.get(reference=checkout(client, event, tier).data['reference'])


@pytest.mark.django_db
def test_verify_upgrades_the_event(auth_client, event, grand, fake_paystack, django_capture_on_commit_callbacks):
    payment = start(auth_client, event)
    fake_paystack.paid(payment)

    with django_capture_on_commit_callbacks(execute=True):
        response = auth_client.post('/api/payments/verify/', {'reference': payment.reference}, format='json')

    assert response.status_code == 200
    assert response.data['payment']['status'] == 'success'
    assert response.data['event_plan']['tier'] == 'grand'
    payment.refresh_from_db(); event.refresh_from_db()
    assert payment.status == Payment.Status.SUCCESS
    assert payment.channel == 'bank_transfer'
    assert payment.paystack_transaction_id == '4242'
    assert event.plan_tier == grand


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
    fake_paystack.paid(payment, amount=100)  # ₦1 instead of ₦35,000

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
def test_webhook_upgrades_the_event(auth_client, api_client, event, grand, fake_paystack):
    payment = start(auth_client, event)
    data = fake_paystack.paid(payment)

    response = signed_webhook(api_client, {'event': 'charge.success', 'data': data})

    assert response.status_code == 200
    event.refresh_from_db()
    assert event.plan_tier == grand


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
def test_a_late_smaller_payment_never_downgrades(auth_client, api_client, event, owambe, fake_paystack):
    small = start(auth_client, event, 'celebration')
    big = start(auth_client, event, 'owambe')
    signed_webhook(api_client, {'event': 'charge.success', 'data': fake_paystack.paid(big)})
    signed_webhook(api_client, {'event': 'charge.success', 'data': fake_paystack.paid(small)})
    event.refresh_from_db()
    assert event.plan_tier == owambe


# ── Purchase history ──────────────────────────────────────────


@pytest.mark.django_db
def test_purchase_history_lists_only_own_payments(auth_client, api_client, other_user, event, fake_paystack):
    start(auth_client, event)
    response = auth_client.get('/api/payments/')
    assert len(response.data) == 1
    assert response.data[0]['event_name'] == 'Ada & Tolu'
    assert response.data[0]['tier_name'] == 'Grand'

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
def test_refresh_job_redraws_cards_with_the_new_watermark_setting(event, grand, monkeypatch):
    calls = []

    def fake_generate(self, show_watermark=True):
        calls.append(show_watermark)
        self.e_invite_image.name = f'invites/{self.id}.png'

    monkeypatch.setattr(Invitation, 'generate_e_invite', fake_generate)
    monkeypatch.setattr(Invitation, 'generate_qr_code', lambda self: None)
    Invitation.objects.create(event=event, name='Ada')
    assert calls == [True]  # free: watermarked

    event.plan_tier = grand
    event.save()
    result = jobs.refresh_event_cards.call(event_id=str(event.id))

    assert result == {'refreshed': 1, 'failed': 0}
    assert calls == [True, False]


@pytest.mark.django_db
def test_paid_event_sends_whatsapp_automatically(auth_client, event, grand, settings):
    settings.TASKS = DATABASE_TASKS

    settings.WHATSAPP_PROVIDER = 'twilio'
    settings.TERMII_API_KEY = ''
    settings.BACKEND_URL = 'https://api.example.test'
    settings.TWILIO_ACCOUNT_SID = settings.TWILIO_AUTH_TOKEN = settings.TWILIO_WHATSAPP_NUMBER = 'test'
    settings.TWILIO_WHATSAPP_TEMPLATE_SID = 'HXinvite'
    event.plan_tier = grand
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
