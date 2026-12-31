"""WhatsApp through Twilio's approved templates, with SMS staying on Termii."""

import base64
import hashlib
import hmac
import json
from urllib.parse import urlencode

import pytest
import requests
from django.core.cache import cache
from rest_framework.test import APIClient

from invitations import messaging
from invitations.models import Event, Invitation, MessageLog, PlanTier, Reminder

WEBHOOK = '/api/messaging/twilio/webhook/'
CALLBACK_URL = 'https://api.example.test/api/messaging/twilio/webhook/'
TWILIO_URL = 'https://api.twilio.com/2010-04-01/Accounts/ACtest/Messages.json'
SMS_URL = 'https://termii.example.test/api/sms/send'
AUTH_TOKEN = 'twilio_auth_token_for_tests'


@pytest.fixture(autouse=True)
def setup(monkeypatch, settings):
    cache.clear()
    monkeypatch.setattr(Invitation, 'generate_qr_code', lambda self: None)
    monkeypatch.setattr(Invitation, 'generate_e_invite', lambda self, **kwargs: None)
    settings.FRONTEND_URL = 'https://app.example.test'
    settings.BACKEND_URL = 'https://api.example.test/'
    settings.WHATSAPP_PROVIDER = 'twilio'
    settings.TWILIO_ACCOUNT_SID = 'ACtest'
    settings.TWILIO_AUTH_TOKEN = AUTH_TOKEN
    settings.TWILIO_WHATSAPP_NUMBER = '+18165550100'
    settings.TWILIO_WHATSAPP_TEMPLATE_SID = 'HXinvite'
    settings.TWILIO_WHATSAPP_REMINDER_TEMPLATE_SID = 'HXreminder'
    settings.TERMII_API_KEY = 'termii_test_key'
    settings.TERMII_BASE_URL = 'https://termii.example.test'
    settings.TERMII_SENDER_ID = 'bidden'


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
    """Records outgoing requests. `twilio_reply` replaces Twilio's answer."""

    class Http:
        calls = []
        twilio_reply = None

        @classmethod
        def post(cls, url, json=None, data=None, auth=None, timeout=None):
            cls.calls.append((url, json or data, auth))
            if url == SMS_URL:
                return FakeResponse(200, {'code': 'ok', 'message_id_str': f'sms-{len(cls.calls)}'})
            assert url == TWILIO_URL
            if isinstance(cls.twilio_reply, Exception):
                raise cls.twilio_reply
            return cls.twilio_reply or FakeResponse(201, {'sid': 'SM123', 'status': 'queued', 'error_code': None})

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

    [(_, body, auth)] = http.calls
    assert auth == ('ACtest', AUTH_TOKEN)
    assert json.loads(body.pop('ContentVariables')) == {
        '1': 'Ada', '2': 'Ada & Tolu', '3': ada.get_invitation_url(),
    }
    assert body == {
        'From': 'whatsapp:+18165550100',
        'To': 'whatsapp:+2348060681740',
        'ContentSid': 'HXinvite',
        'StatusCallback': f'{CALLBACK_URL}#rc=5&rp=all',
    }
    assert (log.provider, log.status, log.provider_message_id) == ('twilio', 'sent', 'SM123')
    ada.refresh_from_db()
    assert ada.whatsapp_sent_at is not None


@pytest.mark.django_db
def test_line_breaks_and_extra_spaces_are_collapsed(http, event):
    messaging.send_invitation(guest(event, 'Ada\n\tObi     Eze'), messaging.CHANNEL_WHATSAPP, '')
    assert json.loads(http.calls[0][1]['ContentVariables'])['1'] == 'Ada Obi Eze'


@pytest.mark.django_db
@pytest.mark.parametrize('reply, error', [
    (FakeResponse(400, {'code': 21211, 'message': "Invalid 'To' number", 'status': 400}),
     "Invalid 'To' number (Twilio 21211)"),
    (FakeResponse(502, None), 'Unexpected response from Twilio (HTTP 502).'),
    (FakeResponse(200, {}), 'Unexpected response from Twilio (HTTP 200).'),
    (requests.ConnectionError('down'), 'Could not reach Twilio.'),
])
def test_rejected_send_falls_back_to_termii_sms(http, ada, reply, error):
    http.twilio_reply = reply
    whatsapp, sms = messaging.send_invitation(ada, messaging.CHANNEL_WHATSAPP_THEN_SMS, 'Hi {name}')
    assert (whatsapp.status, whatsapp.error, whatsapp.fallback_text) == ('failed', error, '')
    assert (sms.provider, sms.channel, sms.status) == ('termii', 'sms', 'sent')
    ada.refresh_from_db()
    assert ada.whatsapp_sent_at is None


@pytest.mark.django_db
def test_reminders_use_the_reminder_template(http, ada):
    reminder = Reminder.objects.create(event=ada.event, days_before=7, send_time='10:00')
    [log] = messaging.send_reminder(ada, reminder, messaging.CHANNEL_WHATSAPP)
    assert http.calls[0][1]['ContentSid'] == 'HXreminder'
    assert log.reminder == reminder


def test_channels(settings):
    ready = {'whatsapp': True, 'sms': True, 'whatsapp_sms': True, 'whatsapp_provider': 'twilio'}
    assert messaging.available_channels() == ready
    assert messaging.reminder_channels() == ready
    settings.TWILIO_WHATSAPP_REMINDER_TEMPLATE_SID = ''
    assert messaging.reminder_channels()['whatsapp'] is False
    assert messaging.available_channels()['whatsapp'] is True


@pytest.mark.parametrize('missing', [
    'TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_WHATSAPP_NUMBER', 'TWILIO_WHATSAPP_TEMPLATE_SID',
    'BACKEND_URL',  # no delivery reports without it
])
def test_whatsapp_stays_off_until_everything_is_set(settings, missing):
    setattr(settings, missing, '')
    assert messaging.available_channels()['whatsapp'] is False
    result = messaging.twilio_send_whatsapp_template('+2348060681740', name='Ada', event='E', link='L')
    assert (result.ok, result.error) == (False, 'Twilio WhatsApp is not configured.')


@pytest.mark.django_db
def test_paid_send_reports_twilio(http, auth_client, ada):
    ada.event.plan_tier = PlanTier.objects.get(code='grand')
    ada.event.save()
    response = auth_client.post('/api/invitations/bulk_send_whatsapp/', {
        'event': str(ada.event_id), 'invitation_ids': [str(ada.id)],
    }, format='json')
    assert response.status_code == 202
    assert response.data['sent_via'] == 'twilio'
    assert [url for url, _, _ in http.calls] == [TWILIO_URL]


# ── webhook ──────────────────────────────────────────────────────────────────

@pytest.fixture
def sent(http, ada):
    [log] = messaging.send_invitation(ada, messaging.CHANNEL_WHATSAPP_THEN_SMS, 'Hi {name}')
    http.calls.clear()
    return log


def sign(params, token=AUTH_TOKEN):
    """Twilio's documented scheme, written out so the tests don't lean on its library."""
    text = CALLBACK_URL + ''.join(key + params[key] for key in sorted(params))
    return base64.b64encode(hmac.new(token.encode(), text.encode(), hashlib.sha1).digest()).decode()


def post_status(status, token=AUTH_TOKEN, sid='SM123', **extra):
    params = {'MessageSid': sid, 'MessageStatus': status, 'AccountSid': 'ACtest', 'To': 'whatsapp:+234', **extra}
    return post_form(params, sign(params, token))


def post_form(params, signature=None):
    headers = {'HTTP_X_TWILIO_SIGNATURE': signature} if signature else {}
    return APIClient().post(
        WEBHOOK, urlencode(params), content_type='application/x-www-form-urlencoded', **headers,
    )


FAILED = {'ErrorCode': '63016', 'ChannelStatusMessage': 'Outside the allowed window'}


@pytest.mark.django_db
def test_bad_or_unconfigured_signature_is_rejected(sent, settings):
    assert post_status('delivered', token='wrong').status_code == 401
    params = {'MessageSid': 'SM123', 'MessageStatus': 'delivered'}
    assert post_form(params).status_code == 401
    assert post_form({**params, 'MessageStatus': 'failed'}, sign(params)).status_code == 401
    settings.TWILIO_AUTH_TOKEN = ''
    assert post_status('delivered', token='').status_code == 401
    sent.refresh_from_db()
    assert sent.status == 'sent'


@pytest.mark.django_db
@pytest.mark.parametrize('status, expected', [
    ('queued', 'sent'), ('sent', 'sent'), ('delivered', 'delivered'), ('read', 'delivered'),
])
def test_statuses(sent, http, status, expected):
    assert post_status(status).status_code == 200
    sent.refresh_from_db()
    assert sent.status == expected
    assert http.calls == []


@pytest.mark.django_db
@pytest.mark.parametrize('status', ['failed', 'undelivered'])
def test_failure_sends_the_sms_once(sent, http, django_capture_on_commit_callbacks, status):
    for _ in range(2):  # a retried callback
        with django_capture_on_commit_callbacks(execute=True):
            assert post_status(status, **FAILED).status_code == 200
    sent.refresh_from_db()
    assert (sent.status, sent.error) == ('failed', 'Outside the allowed window (Twilio 63016)')
    assert [(url, body['sms']) for url, body, _ in http.calls] == [(SMS_URL, 'Hi Ada')]


@pytest.mark.django_db
def test_failure_without_details_still_says_something(sent):
    post_status('undelivered')
    sent.refresh_from_db()
    assert sent.error == 'Message undelivered'


@pytest.mark.django_db
def test_late_failure_does_not_undo_a_delivery(sent, http, django_capture_on_commit_callbacks):
    post_status('delivered')
    with django_capture_on_commit_callbacks(execute=True):
        post_status('failed', **FAILED)
    sent.refresh_from_db()
    assert sent.status == 'delivered'
    assert http.calls == []


@pytest.mark.django_db
@pytest.mark.parametrize('status, expected', [('delivered', 'delivered'), ('undelivered', 'failed')])
def test_report_that_beats_the_log_is_retried(sent, status, expected):
    MessageLog.objects.update(provider_message_id='')  # the send isn't saved yet
    assert post_status('sent').status_code == 200  # nothing to lose
    assert post_status(status).status_code == 409
    MessageLog.objects.update(provider_message_id='SM123')
    assert post_status(status).status_code == 200
    sent.refresh_from_db()
    assert sent.status == expected


@pytest.mark.django_db
def test_a_burst_of_reports_is_not_throttled(sent):
    assert {post_status('delivered').status_code for _ in range(30)} == {200}


@pytest.mark.django_db
def test_other_providers_messages_are_not_touched(sent):
    MessageLog.objects.update(provider='meta')
    assert post_status('failed').status_code == 409
    sent.refresh_from_db()
    assert sent.status == 'sent'


@pytest.mark.django_db
def test_a_signed_report_without_a_message_is_harmless():
    params = {'AccountSid': 'ACtest'}
    assert post_form(params, sign(params)).status_code == 200
