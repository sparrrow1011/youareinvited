"""Phone numbers in international format, Termii WhatsApp/SMS, and delivery reports."""

import hashlib
import hmac
import io
import json
from pathlib import Path

import pytest
from django.apps import apps as django_apps
from django.core.cache import cache
from django_tasks.backends.database.models import DBTaskResult
from rest_framework.test import APIClient

from invitations import messaging
from invitations import tasks as jobs
from invitations.models import Event, Invitation, MessageLog, PlanTier
from invitations.phones import InvalidPhoneNumber, digits_only, normalize_phone

from .conftest import DATABASE_TASKS

# Hosts confirm guest-data consent once per event (NDPA); these tests are about other things.
CONSENTED = '2026-01-01T00:00:00Z'

WEBHOOK_SECRET = 'termii_webhook_secret_for_tests'


# ── phone numbers ────────────────────────────────────────────────────────────

@pytest.mark.parametrize('raw, expected', [
    ('08060681740', '+2348060681740'),
    ('8060681740', '+2348060681740'),
    ('0806 068 1740', '+2348060681740'),
    ('0806-068-1740', '+2348060681740'),
    ('+234 806 068 1740', '+2348060681740'),
    ('2348060681740', '+2348060681740'),
    ('002348060681740', '+2348060681740'),
    ('+44 7911 123456', '+447911123456'),
    ('', ''),
    (None, ''),
])
def test_normalize_phone(raw, expected):
    assert normalize_phone(raw) == expected


@pytest.mark.parametrize('raw', ['12345', 'call me', '0806', '+234 123'])
def test_normalize_phone_rejects_bad_numbers(raw):
    with pytest.raises(InvalidPhoneNumber):
        normalize_phone(raw)


def test_digits_only_for_links():
    assert digits_only('08060681740') == '2348060681740'
    assert digits_only('+2348060681740') == '2348060681740'
    assert digits_only('not-a-number 12') == '12'  # old rows pass through


# ── API and CSV ──────────────────────────────────────────────────────────────

@pytest.fixture(autouse=True)
def setup(monkeypatch, settings):
    cache.clear()
    monkeypatch.setattr(Invitation, 'generate_qr_code', lambda self: None)
    monkeypatch.setattr(Invitation, 'generate_e_invite', lambda self, **kwargs: None)
    settings.FRONTEND_URL = 'https://app.example.test'
    settings.TERMII_API_KEY = 'termii_test_key'
    settings.TERMII_BASE_URL = 'https://termii.example.test'
    settings.TERMII_SENDER_ID = 'bidden'
    settings.TERMII_SMS_ROUTE = 'dnd'
    settings.TERMII_WHATSAPP_DEVICE_ID = 'device-1'
    settings.TERMII_WHATSAPP_TEMPLATE_ID = 'tmpl-invite'
    settings.TERMII_WHATSAPP_TEMPLATE_KEYS = 'name,event,link'
    settings.TERMII_WEBHOOK_SECRET = WEBHOOK_SECRET
    settings.WHATSAPP_PROVIDER = 'termii'


@pytest.fixture
def event(user):
    return Event.objects.create(guest_consent_at=CONSENTED, owner=user, name='Ada & Tolu', date='2026-12-01')


@pytest.fixture
def paid_event(event):
    event.plan_tier = PlanTier.objects.get(code='grand')
    event.save()
    return event


def guest(event, name, phone):
    invitation = Invitation(event=event, name=name, phone_number=phone)
    invitation._skip_image_generation = True
    invitation.save()
    return invitation


@pytest.mark.django_db
def test_adding_a_guest_stores_international_format(auth_client, event):
    response = auth_client.post(
        '/api/invitations/', {'name': 'Ada', 'event': str(event.id), 'phone_number': '0806 068 1740'}, format='json',
    )
    assert response.status_code == 201
    assert response.data['phone_number'] == '+2348060681740'
    assert response.data['whatsapp_share_url'].startswith('https://wa.me/2348060681740?')


@pytest.mark.django_db
def test_adding_a_guest_with_a_bad_number_is_rejected(auth_client, event):
    response = auth_client.post(
        '/api/invitations/', {'name': 'Ada', 'event': str(event.id), 'phone_number': '12345'}, format='json',
    )
    assert response.status_code == 400
    assert 'phone_number' in response.data


@pytest.mark.django_db
def test_editing_a_guest_normalizes_and_clears(auth_client, event):
    ada = guest(event, 'Ada', '')
    edited = auth_client.patch(f'/api/invitations/{ada.id}/', {'phone_number': '08060681740'}, format='json')
    assert edited.data['phone_number'] == '+2348060681740'
    cleared = auth_client.patch(f'/api/invitations/{ada.id}/', {'phone_number': ''}, format='json')
    assert cleared.status_code == 200
    assert cleared.data['phone_number'] is None


@pytest.mark.django_db
def test_csv_import_keeps_guests_with_bad_numbers(auth_client, event):
    csv = 'name,seat_number,tag,phone_number\nAda,,,08060681740\nTolu,,,not a number\n'
    upload = io.BytesIO(csv.encode())
    upload.name = 'guests.csv'
    response = auth_client.post(
        '/api/invitations/bulk_import/', {'event': str(event.id), 'file': upload}, format='multipart',
    )
    assert response.status_code == 201
    assert response.data['created'] == 2
    assert response.data['errors'] == []
    assert len(response.data['warnings']) == 1
    assert 'Tolu' in response.data['warnings'][0]
    assert Invitation.objects.get(name='Ada').phone_number == '+2348060681740'
    assert Invitation.objects.get(name='Tolu').phone_number == ''


@pytest.mark.django_db
def test_the_sample_csv_imports_cleanly(auth_client, event):
    # The file hosts download from the website and the guest list page.
    template = Path(__file__).resolve().parents[2] / 'web' / 'public' / 'guest-import-template.csv'
    upload = io.BytesIO(template.read_bytes())
    upload.name = 'guest-import-template.csv'
    response = auth_client.post(
        '/api/invitations/bulk_import/', {'event': str(event.id), 'file': upload}, format='multipart',
    )
    assert response.status_code == 201
    assert response.data['created'] == 4
    assert response.data['errors'] == []
    assert response.data['warnings'] == []


@pytest.mark.django_db
def test_migration_converts_stored_numbers(event):
    import importlib

    migration = importlib.import_module('invitations.migrations.0031_phone_numbers_e164')
    local = guest(event, 'Ada', '8060681740')
    bad = guest(event, 'Tolu', 'ask aunty')
    done = guest(event, 'Kemi', '+447911123456')

    migration.to_e164(django_apps, None)

    for invitation in (local, bad, done):
        invitation.refresh_from_db()
    assert local.phone_number == '+2348060681740'
    assert bad.phone_number == 'ask aunty'
    assert done.phone_number == '+447911123456'


# ── Termii ───────────────────────────────────────────────────────────────────

class FakeResponse:
    def __init__(self, status_code, body):
        self.status_code = status_code
        self._body = body

    def json(self):
        return self._body


@pytest.fixture
def termii(monkeypatch):
    """Records requests to Termii; set `fail_paths` to make an endpoint reject."""

    class Termii:
        calls = []
        fail_paths = set()

        @classmethod
        def post(cls, url, json=None, timeout=None):
            path = url.replace('https://termii.example.test', '')
            cls.calls.append((path, json))
            if path in cls.fail_paths:
                return FakeResponse(400, {'code': 'error', 'message': 'Number not on WhatsApp'})
            return FakeResponse(200, {'code': 'ok', 'message_id_str': f'msg-{len(cls.calls)}', 'balance': 100})

    monkeypatch.setattr(messaging.requests, 'post', Termii.post)
    return Termii


@pytest.mark.django_db
def test_sms_request(termii, event):
    ada = guest(event, 'Ada', '+2348060681740')
    [log] = messaging.send_invitation(ada, messaging.CHANNEL_SMS, 'Hi {name}, {event}: {link}')

    path, body = termii.calls[0]
    assert path == '/api/sms/send'
    assert body == {
        'api_key': 'termii_test_key',
        'to': '2348060681740',
        'from': 'bidden',
        'sms': f'Hi Ada, Ada & Tolu: {ada.get_invitation_url()}',
        'type': 'plain',
        'channel': 'dnd',
    }
    assert log.channel == 'sms'
    assert log.status == 'sent'
    assert log.provider_message_id == 'msg-1'
    ada.refresh_from_db()
    assert ada.sms_sent_at is not None
    assert ada.whatsapp_sent_at is None


@pytest.mark.django_db
def test_whatsapp_uses_the_approved_template(termii, event):
    ada = guest(event, 'Ada', '08060681740')
    [log] = messaging.send_invitation(ada, messaging.CHANNEL_WHATSAPP, 'ignored on WhatsApp')

    path, body = termii.calls[0]
    assert path == '/api/send/template'
    assert body['phone_number'] == '2348060681740'
    assert body['device_id'] == 'device-1'
    assert body['template_id'] == 'tmpl-invite'
    assert body['data'] == {'name': 'Ada', 'event': 'Ada & Tolu', 'link': ada.get_invitation_url()}
    assert log.channel == 'whatsapp'
    assert log.fallback_text == ''
    ada.refresh_from_db()
    assert ada.whatsapp_sent_at is not None


@pytest.mark.django_db
def test_template_keys_follow_the_setting(termii, event, settings):
    settings.TERMII_WHATSAPP_TEMPLATE_KEYS = '1, 2, 3'
    messaging.send_invitation(guest(event, 'Ada', '08060681740'), messaging.CHANNEL_WHATSAPP, '')
    assert list(termii.calls[0][1]['data']) == ['1', '2', '3']


@pytest.mark.django_db
def test_whatsapp_then_sms_keeps_the_sms_for_later(termii, event):
    ada = guest(event, 'Ada', '08060681740')
    [log] = messaging.send_invitation(ada, messaging.CHANNEL_WHATSAPP_THEN_SMS, 'Hi {name}')
    assert len(termii.calls) == 1
    assert log.fallback_text == 'Hi Ada'


@pytest.mark.django_db
def test_rejected_whatsapp_sends_sms_straight_away(termii, event):
    termii.fail_paths = {'/api/send/template'}
    ada = guest(event, 'Ada', '08060681740')
    whatsapp, sms = messaging.send_invitation(ada, messaging.CHANNEL_WHATSAPP_THEN_SMS, 'Hi {name}')

    assert whatsapp.status == 'failed'
    assert whatsapp.error == 'Number not on WhatsApp'
    assert whatsapp.fallback_text == ''  # nothing left for a delivery report to send
    assert sms.channel == 'sms' and sms.status == 'sent'
    assert [path for path, _ in termii.calls] == ['/api/send/template', '/api/sms/send']


@pytest.mark.django_db
def test_rejected_whatsapp_without_fallback_sends_nothing_else(termii, event):
    termii.fail_paths = {'/api/send/template'}
    logs = messaging.send_invitation(guest(event, 'Ada', '08060681740'), messaging.CHANNEL_WHATSAPP, '')
    assert [log.status for log in logs] == ['failed']
    assert len(termii.calls) == 1


@pytest.mark.django_db
def test_guest_without_a_valid_number_is_skipped(termii, event):
    assert messaging.send_invitation(guest(event, 'Ada', 'ask aunty'), messaging.CHANNEL_SMS, '') == []
    assert termii.calls == []


@pytest.mark.django_db
def test_unconfigured_termii_fails_without_calling_it(termii, event, settings):
    settings.TERMII_SENDER_ID = ''
    [log] = messaging.send_invitation(guest(event, 'Ada', '08060681740'), messaging.CHANNEL_SMS, '')
    assert log.status == 'failed'
    assert 'not configured' in log.error
    assert termii.calls == []


def test_available_channels(settings):
    assert messaging.available_channels() == {
        'whatsapp': True, 'sms': True, 'whatsapp_sms': True, 'whatsapp_provider': 'termii',
    }
    settings.TERMII_WHATSAPP_TEMPLATE_ID = ''
    assert messaging.available_channels()['whatsapp_sms'] is False
    assert messaging.available_channels()['sms'] is True


# ── sending from the API ─────────────────────────────────────────────────────

def bulk_send(client, event, invitations, **extra):
    return client.post(
        '/api/invitations/bulk_send_whatsapp/',
        {'event': str(event.id), 'invitation_ids': [str(i.id) for i in invitations], **extra},
        format='json',
    )


@pytest.mark.django_db
def test_paid_send_defaults_to_whatsapp_then_sms(auth_client, paid_event, settings):
    settings.TASKS = DATABASE_TASKS
    ada = guest(paid_event, 'Ada', '+2348060681740')
    response = bulk_send(auth_client, paid_event, [ada])

    assert response.status_code == 202
    assert response.data['channel'] == 'whatsapp_sms'
    assert response.data['sent_via'] == 'termii'
    job = DBTaskResult.objects.get(pk=response.data['job_id'])
    assert job.args_kwargs['kwargs']['channel'] == 'whatsapp_sms'


@pytest.mark.django_db
def test_paid_send_by_sms(auth_client, paid_event, termii):
    ada = guest(paid_event, 'Ada', '+2348060681740')
    response = bulk_send(auth_client, paid_event, [ada], channel='sms')

    assert response.status_code == 202
    assert response.data['sent_via'] == 'sms'
    assert [path for path, _ in termii.calls] == ['/api/sms/send']  # jobs run inline in tests


@pytest.mark.django_db
def test_paid_send_skips_bad_numbers(auth_client, paid_event, termii):
    good = guest(paid_event, 'Ada', '+2348060681740')
    bad = guest(paid_event, 'Tolu', 'ask aunty')
    response = bulk_send(auth_client, paid_event, [good, bad], channel='sms')
    assert response.data['invitation_count'] == 1
    assert response.data['failed_count'] == 1


@pytest.mark.django_db
def test_paid_send_rejects_unknown_or_unavailable_channels(auth_client, paid_event, settings):
    ada = guest(paid_event, 'Ada', '+2348060681740')
    assert bulk_send(auth_client, paid_event, [ada], channel='pigeon').status_code == 400
    settings.TERMII_SENDER_ID = ''
    response = bulk_send(auth_client, paid_event, [ada], channel='sms')
    assert response.status_code == 400
    assert response.data['code'] == 'channel_unavailable'


@pytest.mark.django_db
def test_channels_endpoint(auth_client):
    response = auth_client.get('/api/messaging/channels/')
    assert response.status_code == 200
    assert response.data['whatsapp_sms'] is True
    assert APIClient().get('/api/messaging/channels/').status_code == 401


@pytest.mark.django_db
def test_send_job_does_not_repeat_a_batch(termii, paid_event):
    event = paid_event
    ada = guest(event, 'Ada', '+2348060681740')
    kwargs = dict(
        event_id=str(event.id), invitation_ids=[str(ada.id)], channel='sms',
        message_template='', batch_started_at='2026-01-01T00:00:00+00:00',
    )
    assert jobs.send_invitations.call(**kwargs)['sent'] == 1
    assert jobs.send_invitations.call(**kwargs) == {'sent': 0, 'failed': 0, 'skipped': 1, 'sms_fallbacks': 0, 'over_limit': 0}
    assert len(termii.calls) == 1


@pytest.mark.django_db
def test_send_job_counts_fallbacks(termii, paid_event):
    event = paid_event
    termii.fail_paths = {'/api/send/template'}
    ada = guest(event, 'Ada', '+2348060681740')
    result = jobs.send_invitations.call(
        event_id=str(event.id), invitation_ids=[str(ada.id)], channel='whatsapp_sms',
        message_template='', batch_started_at='2026-01-01T00:00:00+00:00',
    )
    assert result == {'sent': 1, 'failed': 0, 'skipped': 0, 'sms_fallbacks': 1, 'over_limit': 0}


# ── delivery reports ─────────────────────────────────────────────────────────

def post_report(payload, secret=WEBHOOK_SECRET):
    raw = json.dumps(payload).encode()
    signature = hmac.new(secret.encode(), raw, hashlib.sha512).hexdigest()
    return APIClient().post(
        '/api/messaging/termii/webhook/', raw, content_type='application/json', HTTP_X_TERMII_SIGNATURE=signature,
    )


@pytest.fixture
def sent_whatsapp(termii, event):
    ada = guest(event, 'Ada', '+2348060681740')
    [log] = messaging.send_invitation(ada, messaging.CHANNEL_WHATSAPP_THEN_SMS, 'Hi {name}')
    termii.calls.clear()
    return log


@pytest.mark.django_db
def test_report_with_bad_signature_is_rejected(sent_whatsapp):
    response = post_report({'message_id': sent_whatsapp.provider_message_id, 'status': 'DELIVERED'}, secret='wrong')
    assert response.status_code == 401
    sent_whatsapp.refresh_from_db()
    assert sent_whatsapp.status == 'sent'


@pytest.mark.django_db
def test_delivered_report(sent_whatsapp, termii):
    response = post_report({'message_id': sent_whatsapp.provider_message_id, 'status': 'DELIVERED', 'channel': 'whatsapp'})
    assert response.status_code == 200
    sent_whatsapp.refresh_from_db()
    assert sent_whatsapp.status == 'delivered'
    assert termii.calls == []


@pytest.mark.django_db
def test_failed_whatsapp_report_sends_the_sms_once(sent_whatsapp, termii, django_capture_on_commit_callbacks):
    report = {'message_id': sent_whatsapp.provider_message_id, 'status': 'Message Failed', 'channel': 'whatsapp'}
    with django_capture_on_commit_callbacks(execute=True):
        assert post_report(report).status_code == 200
    with django_capture_on_commit_callbacks(execute=True):
        assert post_report(report).status_code == 200  # Termii retries

    sent_whatsapp.refresh_from_db()
    assert sent_whatsapp.status == 'failed'
    assert sent_whatsapp.fallback_sent is True
    assert [(path, body['sms']) for path, body in termii.calls] == [('/api/sms/send', 'Hi Ada')]
    assert MessageLog.objects.filter(channel='sms').count() == 1


@pytest.mark.django_db
def test_failed_sms_report_has_no_fallback(termii, event, django_capture_on_commit_callbacks):
    [sms] = messaging.send_invitation(guest(event, 'Ada', '+2348060681740'), messaging.CHANNEL_SMS, '')
    termii.calls.clear()
    with django_capture_on_commit_callbacks(execute=True):
        post_report({'message_id': sms.provider_message_id, 'status': 'DND Active on Phone Number'})
    sms.refresh_from_db()
    assert sms.status == 'failed'
    assert termii.calls == []


@pytest.mark.django_db
def test_unknown_and_interim_reports_are_ignored(sent_whatsapp):
    assert post_report({'message_id': 'someone-else', 'status': 'DELIVERED'}).status_code == 200
    assert post_report({'message_id': sent_whatsapp.provider_message_id, 'status': 'Message Sent'}).status_code == 200
    sent_whatsapp.refresh_from_db()
    assert sent_whatsapp.status == 'sent'


@pytest.mark.django_db
def test_webhook_needs_a_configured_secret(sent_whatsapp, settings):
    settings.TERMII_WEBHOOK_SECRET = ''
    assert post_report({'message_id': sent_whatsapp.provider_message_id, 'status': 'DELIVERED'}).status_code == 401


# ── SMS text ─────────────────────────────────────────────────────────────────

@pytest.mark.parametrize('raw, expected', [
    ('Tolu invited you! 🎉\nView: https://x.test/i/1', 'Tolu invited you!\nView: https://x.test/i/1'),
    ('“Owambe” — ₦5,000…', '"Owambe" - N5,000...'),
    ('Adébáyọ̀ Ṣọlá & Ngozi Nwáńkwọ́', 'Adébayo Sola & Ngozi Nwankwo'),
    ('Plain text stays', 'Plain text stays'),
])
def test_gsm_safe(raw, expected):
    assert messaging.gsm_safe(raw) == expected


@pytest.mark.django_db
def test_sms_drops_emoji_and_keeps_yoruba_names(termii, event):
    ada = guest(event, 'Adébáyọ̀', '+2348060681740')
    messaging.send_invitation(ada, messaging.CHANNEL_SMS, '{name} invited you! 🎉')
    assert termii.calls[0][1]['sms'] == 'Adébayo invited you!'
    assert termii.calls[0][1]['type'] == 'plain'


@pytest.mark.django_db
def test_a_burst_of_termii_reports_is_not_throttled(sent_whatsapp):
    report = {'message_id': sent_whatsapp.provider_message_id, 'status': 'DELIVERED'}
    assert {post_report(report).status_code for _ in range(30)} == {200}
