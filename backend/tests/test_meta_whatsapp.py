"""WhatsApp through Meta's Cloud API, with SMS staying on Termii."""

import hashlib
import hmac
import json
import time

import pytest
import requests
from django.core.cache import cache
from rest_framework.test import APIClient

from invitations import messaging
from invitations.models import Event, Invitation, MessageLog, PlanTier, Reminder

WEBHOOK = '/api/messaging/meta/webhook/'
APP_SECRET = 'meta_app_secret_for_tests'
VERIFY_TOKEN = 'meta_verify_token_for_tests'
META_URL = 'https://graph.facebook.com/v27.0/phone-1/messages'
SMS_URL = 'https://termii.example.test/api/sms/send'


@pytest.fixture(autouse=True)
def setup(monkeypatch, settings):
    cache.clear()
    monkeypatch.setattr(Invitation, 'generate_qr_code', lambda self: None)
    monkeypatch.setattr(Invitation, 'generate_e_invite', lambda self, **kwargs: None)
    settings.FRONTEND_URL = 'https://app.example.test'
    settings.WHATSAPP_PROVIDER = 'meta'
    settings.META_WHATSAPP_ACCESS_TOKEN = 'meta_test_token'
    settings.META_WHATSAPP_PHONE_NUMBER_ID = 'phone-1'
    settings.META_WHATSAPP_TEMPLATE_NAME = 'guest_invite'
    settings.META_WHATSAPP_REMINDER_TEMPLATE_NAME = 'guest_reminder'
    settings.META_WHATSAPP_TEMPLATE_LANGUAGE = 'en'
    settings.META_WHATSAPP_TEMPLATE_KEYS = 'name,event,link'
    settings.META_APP_SECRET = APP_SECRET
    settings.META_WEBHOOK_VERIFY_TOKEN = VERIFY_TOKEN
    settings.META_GRAPH_API_VERSION = 'v27.0'
    settings.TERMII_API_KEY = 'termii_test_key'
    settings.TERMII_BASE_URL = 'https://termii.example.test'
    settings.TERMII_SENDER_ID = 'bidden'
    settings.TERMII_WHATSAPP_DEVICE_ID = ''
    settings.TERMII_WHATSAPP_TEMPLATE_ID = ''


class FakeResponse:
    def __init__(self, status_code, body):
        self.status_code = status_code
        self._body = body

    def json(self):
        if self._body is None:
            raise ValueError('not JSON')
        return self._body


@pytest.fixture
def http(monkeypatch):
    """Records outgoing requests. `meta_reply` replaces Meta's answer."""

    class Http:
        calls = []
        meta_reply = None

        @classmethod
        def post(cls, url, json=None, headers=None, timeout=None):
            cls.calls.append((url, json, headers))
            if url == SMS_URL:
                return FakeResponse(200, {'code': 'ok', 'message_id_str': f'sms-{len(cls.calls)}'})
            assert url == META_URL
            if isinstance(cls.meta_reply, Exception):
                raise cls.meta_reply
            return cls.meta_reply or FakeResponse(200, {
                'messaging_product': 'whatsapp',
                'messages': [{'id': 'wamid.' + 'A' * 100, 'message_status': 'accepted'}],
            })

    monkeypatch.setattr(messaging.requests, 'post', Http.post)
    return Http


@pytest.fixture
def event(user):
    return Event.objects.create(
        guest_consent_at='2026-01-01T00:00:00Z', owner=user, name='Ada & Tolu', date='2027-12-01',
    )


@pytest.fixture
def ada(event):
    return guest(event, 'Ada')


def guest(event, name):
    invitation = Invitation(event=event, name=name, phone_number='08060681740')
    invitation._skip_image_generation = True
    invitation.save()
    return invitation


# ── sending ──────────────────────────────────────────────────────────────────

@pytest.mark.django_db
def test_sends_the_approved_template(http, ada):
    [log] = messaging.send_invitation(ada, messaging.CHANNEL_WHATSAPP, 'ignored on WhatsApp')

    [(url, body, headers)] = http.calls
    assert headers == {'Authorization': 'Bearer meta_test_token'}
    assert body == {
        'messaging_product': 'whatsapp',
        'recipient_type': 'individual',
        'to': '2348060681740',
        'type': 'template',
        'template': {
            'name': 'guest_invite',
            'language': {'code': 'en'},
            'components': [{'type': 'body', 'parameters': [
                {'type': 'text', 'parameter_name': 'name', 'text': 'Ada'},
                {'type': 'text', 'parameter_name': 'event', 'text': 'Ada & Tolu'},
                {'type': 'text', 'parameter_name': 'link', 'text': ada.get_invitation_url()},
            ]}],
        },
    }
    log.full_clean()  # a long wamid must fit the column
    assert (log.provider, log.channel, log.status) == ('meta', 'whatsapp', 'sent')
    assert log.provider_message_id == 'wamid.' + 'A' * 100
    ada.refresh_from_db()
    assert ada.whatsapp_sent_at is not None


@pytest.mark.django_db
def test_numbered_templates_send_no_parameter_names(http, ada, settings):
    settings.META_WHATSAPP_TEMPLATE_KEYS = '1,2,3'
    messaging.send_invitation(ada, messaging.CHANNEL_WHATSAPP, '')
    parameters = http.calls[0][1]['template']['components'][0]['parameters']
    assert [p['text'] for p in parameters] == ['Ada', 'Ada & Tolu', ada.get_invitation_url()]
    assert all('parameter_name' not in p for p in parameters)


@pytest.mark.django_db
def test_line_breaks_and_extra_spaces_are_collapsed(http, event):
    messaging.send_invitation(guest(event, 'Ada\n\tObi     Eze'), messaging.CHANNEL_WHATSAPP, '')
    assert http.calls[0][1]['template']['components'][0]['parameters'][0]['text'] == 'Ada Obi Eze'


@pytest.mark.django_db
@pytest.mark.parametrize('reply, error', [
    (FakeResponse(400, {'error': {'message': 'Template not found', 'code': 132001}}),
     'Template not found (Meta 132001)'),
    (FakeResponse(400, {'error': {'message': 'x', 'code': 131009, 'error_data': {'details': 'Bad parameter'}}}),
     'Bad parameter (Meta 131009)'),
    (FakeResponse(502, None), 'Unexpected response from Meta (HTTP 502).'),
    (requests.ConnectionError('down'), 'Could not reach Meta.'),
])
def test_rejected_send_falls_back_to_termii_sms(http, ada, reply, error):
    http.meta_reply = reply
    whatsapp, sms = messaging.send_invitation(ada, messaging.CHANNEL_WHATSAPP_THEN_SMS, 'Hi {name}')
    assert (whatsapp.status, whatsapp.error, whatsapp.fallback_text) == ('failed', error, '')
    assert (sms.provider, sms.channel, sms.status) == ('termii', 'sms', 'sent')
    assert [url for url, _, _ in http.calls] == [META_URL, SMS_URL]


@pytest.mark.django_db
def test_reminders_use_the_reminder_template(http, ada):
    reminder = Reminder.objects.create(event=ada.event, days_before=7, send_time='10:00')
    [log] = messaging.send_reminder(ada, reminder, messaging.CHANNEL_WHATSAPP)
    assert http.calls[0][1]['template']['name'] == 'guest_reminder'
    assert log.reminder == reminder
    ada.refresh_from_db()
    assert ada.whatsapp_sent_at is None


def test_channels(settings):
    ready = {'whatsapp': True, 'sms': True, 'whatsapp_sms': True, 'whatsapp_provider': 'meta'}
    assert messaging.available_channels() == ready
    assert messaging.reminder_channels() == ready
    settings.META_WHATSAPP_REMINDER_TEMPLATE_NAME = ''
    assert messaging.reminder_channels()['whatsapp'] is False
    settings.META_WHATSAPP_ACCESS_TOKEN = ''
    assert messaging.available_channels()['whatsapp'] is False
    assert messaging.available_channels()['sms'] is True


@pytest.mark.django_db
def test_paid_send_reports_meta(http, auth_client, ada):
    ada.event.plan_tier = PlanTier.objects.get(code='grand')
    ada.event.save()
    response = auth_client.post('/api/invitations/bulk_send_whatsapp/', {
        'event': str(ada.event_id), 'invitation_ids': [str(ada.id)],
    }, format='json')
    assert response.status_code == 202
    assert response.data['sent_via'] == 'meta'
    assert [url for url, _, _ in http.calls] == [META_URL]


# ── webhook ──────────────────────────────────────────────────────────────────

@pytest.fixture
def sent(http, ada):
    [log] = messaging.send_invitation(ada, messaging.CHANNEL_WHATSAPP_THEN_SMS, 'Hi {name}')
    http.calls.clear()
    return log


def post_status(log, status, secret=APP_SECRET, **extra):
    return post_raw(json.dumps({'object': 'whatsapp_business_account', 'entry': [{'id': 'waba', 'changes': [{
        'field': 'messages',
        'value': {'statuses': [{'id': log.provider_message_id, 'status': status, **extra}]},
    }]}]}).encode(), secret)


def post_raw(raw, secret=APP_SECRET):
    signature = 'sha256=' + hmac.new(secret.encode(), raw, hashlib.sha256).hexdigest()
    return APIClient().post(WEBHOOK, raw, content_type='application/json', HTTP_X_HUB_SIGNATURE_256=signature)


FAILED = {'errors': [{'code': 131026, 'title': 'Message undeliverable'}]}


def test_url_check_echoes_the_challenge():
    params = {'hub.mode': 'subscribe', 'hub.verify_token': VERIFY_TOKEN, 'hub.challenge': '12345'}
    response = APIClient().get(WEBHOOK, params)
    assert response.status_code == 200
    assert response.content == b'12345'
    assert response['Content-Type'].startswith('text/plain')


@pytest.mark.parametrize('configured, given', [(VERIFY_TOKEN, 'wrong'), ('', '')])
def test_url_check_rejects_a_bad_token(settings, configured, given):
    settings.META_WEBHOOK_VERIFY_TOKEN = configured
    params = {'hub.mode': 'subscribe', 'hub.verify_token': given, 'hub.challenge': '12345'}
    assert APIClient().get(WEBHOOK, params).status_code == 403


@pytest.mark.django_db
def test_bad_or_unconfigured_signature_is_rejected(sent, settings):
    assert post_status(sent, 'delivered', secret='wrong').status_code == 401
    assert APIClient().post(WEBHOOK, b'{}', content_type='application/json').status_code == 401
    settings.META_APP_SECRET = ''
    assert post_status(sent, 'delivered').status_code == 401
    sent.refresh_from_db()
    assert sent.status == 'sent'


@pytest.mark.django_db
@pytest.mark.parametrize('status, expected', [('delivered', 'delivered'), ('read', 'delivered'), ('sent', 'sent')])
def test_statuses(sent, http, status, expected):
    assert post_status(sent, status).status_code == 200
    sent.refresh_from_db()
    assert sent.status == expected
    assert http.calls == []


@pytest.mark.django_db
def test_failed_status_sends_the_sms_once(sent, http, django_capture_on_commit_callbacks):
    for _ in range(2):  # Meta can deliver the same webhook twice
        with django_capture_on_commit_callbacks(execute=True):
            assert post_status(sent, 'failed', **FAILED).status_code == 200
    sent.refresh_from_db()
    assert (sent.status, sent.error) == ('failed', 'Message undeliverable (Meta 131026)')
    assert [(url, body['sms']) for url, body, _ in http.calls] == [(SMS_URL, 'Hi Ada')]
    assert MessageLog.objects.filter(channel='sms').count() == 1


@pytest.mark.django_db
def test_late_failed_status_does_not_undo_a_delivery(sent, http, django_capture_on_commit_callbacks):
    post_status(sent, 'delivered')
    with django_capture_on_commit_callbacks(execute=True):
        post_status(sent, 'failed', **FAILED)
    sent.refresh_from_db()
    assert sent.status == 'delivered'
    assert http.calls == []


@pytest.mark.django_db
def test_replies_and_unknown_messages_are_accepted(sent):
    reply = {'entry': [{'changes': [{'field': 'messages', 'value': {'messages': [{'id': 'wamid.x'}]}}]}]}
    assert post_raw(json.dumps(reply).encode()).status_code == 200
    unknown = MessageLog(provider_message_id='wamid.someone-else')
    assert post_status(unknown, 'delivered').status_code == 200
    assert post_raw(b'not json').status_code == 400


@pytest.mark.django_db
def test_a_burst_of_reports_is_not_throttled(sent):
    assert {post_status(sent, 'delivered').status_code for _ in range(30)} == {200}


@pytest.mark.django_db
def test_failure_that_beats_the_log_is_retried(sent, http, django_capture_on_commit_callbacks):
    now = str(int(time.time()))
    message_id = sent.provider_message_id
    MessageLog.objects.update(provider_message_id='')  # the send isn't saved yet
    assert post_status(sent, 'failed', timestamp=now, **FAILED).status_code == 409

    MessageLog.objects.update(provider_message_id=message_id)
    with django_capture_on_commit_callbacks(execute=True):
        assert post_status(sent, 'failed', timestamp=now, **FAILED).status_code == 200
    assert [url for url, _, _ in http.calls] == [SMS_URL]


@pytest.mark.django_db
@pytest.mark.parametrize('status', ['delivered', 'read'])
def test_delivery_that_beats_the_log_is_retried(sent, status):
    now = str(int(time.time()))
    message_id = sent.provider_message_id
    MessageLog.objects.update(provider_message_id='')  # the send isn't saved yet
    assert post_status(sent, status, timestamp=now).status_code == 409

    MessageLog.objects.update(provider_message_id=message_id)
    assert post_status(sent, status, timestamp=now).status_code == 200
    sent.refresh_from_db()
    assert sent.status == 'delivered'


@pytest.mark.django_db
def test_old_failure_for_an_unknown_message_is_accepted():
    unknown = MessageLog(provider_message_id='wamid.someone-else')
    old = str(int(time.time()) - 120)
    assert post_status(unknown, 'failed', timestamp=old, **FAILED).status_code == 200


@pytest.mark.django_db
def test_delivery_saved_during_a_failure_report_wins(sent, http, django_capture_on_commit_callbacks):
    MessageLog.objects.filter(pk=sent.pk).update(status='delivered')
    with django_capture_on_commit_callbacks(execute=True):  # `sent` still says 'sent'
        messaging._apply_report(sent, 'failed', 'x', keep=('delivered',))
    assert sent.status == 'delivered'
    assert http.calls == []


@pytest.mark.parametrize('raw', [b'[]', b'null', b'{"entry": ["a"]}', b'{"entry": 1}'])
def test_malformed_payloads_are_rejected(raw):
    assert post_raw(raw).status_code == 400
