"""Sending WhatsApp and SMS messages to guests.

Termii can send both, billed in naira:
  - WhatsApp: an approved template (business-initiated WhatsApp messages
    must use one), filled with the guest's name, the event name and the link.
  - SMS: the host's own message text.
WHATSAPP_PROVIDER=meta sends WhatsApp straight through Meta's Cloud API (also
approved templates); SMS stays with Termii. WHATSAPP_PROVIDER=twilio does the
same through Twilio.

A provider's first answer only means "accepted". Delivery reports (see
handle_termii_report, handle_meta_status and handle_twilio_status) update MessageLog later, and a
failed WhatsApp message then sends the SMS fallback.
https://developers.termii.com/messaging-api · /templates · /events-and-reports
https://developers.facebook.com/documentation/business-messaging/whatsapp/
https://www.twilio.com/docs/content · /docs/messaging/guides/track-outbound-message-status
"""

from __future__ import annotations

import hashlib
import hmac
import json
import logging
import unicodedata
from dataclasses import dataclass

import requests
from django.conf import settings
from django.db import transaction
from django.utils import timezone
from twilio.request_validator import RequestValidator

from . import allowance, invite_message
from .models import Invitation, MessageLog
from .phones import digits_only, try_normalize_phone

logger = logging.getLogger(__name__)

TIMEOUT_SECONDS = 15

CHANNEL_WHATSAPP = 'whatsapp'
CHANNEL_SMS = 'sms'
# WhatsApp first; SMS if WhatsApp is rejected or later reported as failed.
CHANNEL_WHATSAPP_THEN_SMS = 'whatsapp_sms'
SEND_CHANNELS = (CHANNEL_WHATSAPP, CHANNEL_SMS, CHANNEL_WHATSAPP_THEN_SMS)

# Three SMS parts. Each part is charged as its own message.
MAX_SMS_CHARS = 459
DEFAULT_SMS_TEMPLATE = "Hi {name}, you're invited to {event}. View your invitation: {link}"


@dataclass(frozen=True)
class SendResult:
    ok: bool
    provider: str
    message_id: str = ''
    error: str = ''


class MessagingError(Exception):
    """The provider is not configured, unreachable, or rejected the request."""


# ── Termii ────────────────────────────────────────────────────────────────────

def termii_sms_configured() -> bool:
    return bool(settings.TERMII_API_KEY and settings.TERMII_SENDER_ID)


def termii_whatsapp_configured() -> bool:
    return bool(
        settings.TERMII_API_KEY
        and settings.TERMII_WHATSAPP_DEVICE_ID
        and settings.TERMII_WHATSAPP_TEMPLATE_ID
    )


def _termii_post(path: str, payload: dict) -> dict:
    try:
        response = requests.post(
            f"{settings.TERMII_BASE_URL}{path}",
            json={'api_key': settings.TERMII_API_KEY, **payload},
            timeout=TIMEOUT_SECONDS,
        )
    except requests.RequestException as exc:
        logger.warning('Termii %s failed: %s', path, exc)
        raise MessagingError('Could not reach Termii.') from exc
    try:
        body = response.json()
    except ValueError as exc:
        raise MessagingError(f'Unexpected response from Termii (HTTP {response.status_code}).') from exc
    if response.status_code >= 400 or body.get('code') != 'ok':
        message = str(body.get('message') or f'HTTP {response.status_code}')
        raise MessagingError(message[:255])
    return body


def _message_id(body: dict) -> str:
    return str(body.get('message_id_str') or body.get('message_id') or '')


def termii_send_sms(to_e164: str, text: str) -> SendResult:
    if not termii_sms_configured():
        return SendResult(False, 'termii', error='Termii SMS is not configured.')
    try:
        body = _termii_post('/api/sms/send', {
            'to': digits_only(to_e164),
            'from': settings.TERMII_SENDER_ID,
            'sms': text,
            'type': 'plain',
            'channel': settings.TERMII_SMS_ROUTE,
        })
    except MessagingError as exc:
        return SendResult(False, 'termii', error=str(exc))
    return SendResult(True, 'termii', message_id=_message_id(body))


def termii_send_whatsapp_template(
    to_e164: str, *, name: str, event: str, link: str, template_id: str | None = None,
) -> SendResult:
    template_id = template_id or settings.TERMII_WHATSAPP_TEMPLATE_ID
    if not (settings.TERMII_API_KEY and settings.TERMII_WHATSAPP_DEVICE_ID and template_id):
        return SendResult(False, 'termii', error='Termii WhatsApp is not configured.')
    keys = [key.strip() for key in settings.TERMII_WHATSAPP_TEMPLATE_KEYS.split(',')]
    if len(keys) != 3 or not all(keys):
        return SendResult(False, 'termii', error='TERMII_WHATSAPP_TEMPLATE_KEYS must list 3 keys.')
    try:
        body = _termii_post('/api/send/template', {
            'phone_number': digits_only(to_e164),
            'device_id': settings.TERMII_WHATSAPP_DEVICE_ID,
            'template_id': template_id,
            'data': dict(zip(keys, [name, event, link])),
        })
    except MessagingError as exc:
        return SendResult(False, 'termii', error=str(exc))
    return SendResult(True, 'termii', message_id=_message_id(body))


def is_valid_termii_signature(raw_body: bytes, signature: str | None) -> bool:
    secret = settings.TERMII_WEBHOOK_SECRET
    if not secret or not signature:
        return False
    expected = hmac.new(secret.encode(), raw_body, hashlib.sha512).hexdigest()
    return hmac.compare_digest(expected, signature.strip().lower())


# ── Meta (WhatsApp Cloud API) ─────────────────────────────────────────────────

def _meta_configured(template_name: str) -> bool:
    return bool(settings.META_WHATSAPP_ACCESS_TOKEN and settings.META_WHATSAPP_PHONE_NUMBER_ID and template_name)


def _meta_error(error: dict) -> str:
    """One line for MessageLog.error, from an API error or a failed status."""
    details = (error.get('error_data') or {}).get('details')
    text = str(details or error.get('message') or error.get('title') or 'Unknown error')
    code = error.get('code')
    return (f'{text} (Meta {code})' if code else text)[:255]


def meta_send_whatsapp_template(
    to_e164: str, *, name: str, event: str, link: str, template_name: str | None = None,
) -> SendResult:
    template_name = template_name or settings.META_WHATSAPP_TEMPLATE_NAME
    if not _meta_configured(template_name):
        return SendResult(False, 'meta', error='Meta WhatsApp is not configured.')
    keys = [key.strip() for key in settings.META_WHATSAPP_TEMPLATE_KEYS.split(',')]
    if len(keys) != 3 or not all(keys):
        return SendResult(False, 'meta', error='META_WHATSAPP_TEMPLATE_KEYS must list 3 keys.')
    parameters = []
    for key, value in zip(keys, [name, event, link]):
        # Meta rejects values with line breaks, tabs or long runs of spaces.
        parameter = {'type': 'text', 'text': ' '.join(value.split())}
        if not key.isdigit():  # {{1}} placeholders are matched by order, {{name}} ones by name
            parameter['parameter_name'] = key
        parameters.append(parameter)
    try:
        response = requests.post(
            f'https://graph.facebook.com/{settings.META_GRAPH_API_VERSION}'
            f'/{settings.META_WHATSAPP_PHONE_NUMBER_ID}/messages',
            json={
                'messaging_product': 'whatsapp',
                'recipient_type': 'individual',
                'to': digits_only(to_e164),
                'type': 'template',
                'template': {
                    'name': template_name,
                    'language': {'code': settings.META_WHATSAPP_TEMPLATE_LANGUAGE},
                    'components': [{'type': 'body', 'parameters': parameters}],
                },
            },
            headers={'Authorization': f'Bearer {settings.META_WHATSAPP_ACCESS_TOKEN}'},
            timeout=TIMEOUT_SECONDS,
        )
    except requests.RequestException as exc:
        logger.warning('Meta WhatsApp send failed: %s', exc)
        return SendResult(False, 'meta', error='Could not reach Meta.')
    try:
        body = response.json()
    except ValueError:
        body = {}
    if response.status_code >= 400 or body.get('error'):
        return SendResult(False, 'meta', error=_meta_error(
            body.get('error') or {'message': f'Unexpected response from Meta (HTTP {response.status_code}).'},
        ))
    messages = body.get('messages') or [{}]
    return SendResult(True, 'meta', message_id=str(messages[0].get('id') or ''))


def is_valid_meta_signature(raw_body: bytes, signature: str | None) -> bool:
    secret = settings.META_APP_SECRET
    if not secret or not signature:
        return False
    expected = 'sha256=' + hmac.new(secret.encode(), raw_body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected.encode(), signature.strip().encode())


def is_valid_meta_verify_token(token: str | None) -> bool:
    expected = settings.META_WEBHOOK_VERIFY_TOKEN
    return bool(expected and token) and hmac.compare_digest(expected.encode(), token.encode())


# ── Twilio (WhatsApp only) ────────────────────────────────────────────────────

TWILIO_WEBHOOK_PATH = '/api/messaging/twilio/webhook/'


def twilio_webhook_url() -> str:
    """Where Twilio posts delivery reports. Its signature covers this exact URL."""
    return f"{settings.BACKEND_URL.rstrip('/')}{TWILIO_WEBHOOK_PATH}"


def _twilio_configured(template_sid: str) -> bool:
    # Without BACKEND_URL there are no delivery reports, and Twilio only says
    # "queued" up front: a rejected message would look sent forever.
    return bool(
        settings.TWILIO_ACCOUNT_SID and settings.TWILIO_AUTH_TOKEN and settings.TWILIO_WHATSAPP_NUMBER
        and settings.BACKEND_URL and template_sid
    )


def _twilio_error(code, text: str) -> str:
    text = text or 'Unknown error'
    return (f'{text} (Twilio {code})' if code else text)[:255]


def twilio_send_whatsapp_template(
    to_e164: str, *, name: str, event: str, link: str, template_sid: str | None = None,
) -> SendResult:
    template_sid = template_sid or settings.TWILIO_WHATSAPP_TEMPLATE_SID
    if not _twilio_configured(template_sid):
        return SendResult(False, 'twilio', error='Twilio WhatsApp is not configured.')
    # The templates use {{1}}, {{2}}, {{3}}. WhatsApp rejects values with line breaks.
    variables = {str(i): ' '.join(value.split()) for i, value in enumerate([name, event, link], start=1)}
    try:
        response = requests.post(
            f'https://api.twilio.com/2010-04-01/Accounts/{settings.TWILIO_ACCOUNT_SID}/Messages.json',
            data={
                'From': f'whatsapp:{settings.TWILIO_WHATSAPP_NUMBER}',
                'To': f'whatsapp:{to_e164}',
                'ContentSid': template_sid,
                'ContentVariables': json.dumps(variables),
                # By default Twilio doesn't retry a report we answer with an error;
                # the webhook needs that for reports that beat MessageLog.
                'StatusCallback': f'{twilio_webhook_url()}#rc=5&rp=all',
            },
            auth=(settings.TWILIO_ACCOUNT_SID, settings.TWILIO_AUTH_TOKEN),
            timeout=TIMEOUT_SECONDS,
        )
    except requests.RequestException as exc:
        logger.warning('Twilio WhatsApp send failed: %s', type(exc).__name__)  # exc holds the account SID
        return SendResult(False, 'twilio', error='Could not reach Twilio.')
    try:
        body = response.json()
    except ValueError:
        body = {}
    if response.status_code >= 400 or not body.get('sid'):
        return SendResult(False, 'twilio', error=_twilio_error(
            body.get('code'), body.get('message') or f'Unexpected response from Twilio (HTTP {response.status_code}).',
        ))
    return SendResult(True, 'twilio', message_id=body['sid'])


def is_valid_twilio_signature(params, signature: str | None) -> bool:
    if not (settings.TWILIO_AUTH_TOKEN and settings.BACKEND_URL and signature):
        return False
    return RequestValidator(settings.TWILIO_AUTH_TOKEN).validate(twilio_webhook_url(), params, signature)


# ── What can be sent ──────────────────────────────────────────────────────────

def whatsapp_configured() -> bool:
    if settings.WHATSAPP_PROVIDER == 'twilio':
        return _twilio_configured(settings.TWILIO_WHATSAPP_TEMPLATE_SID)
    if settings.WHATSAPP_PROVIDER == 'meta':
        return _meta_configured(settings.META_WHATSAPP_TEMPLATE_NAME)
    return termii_whatsapp_configured()


def sms_configured() -> bool:
    return termii_sms_configured()


def available_channels() -> dict:
    """Which channels automatic sending can use right now."""
    whatsapp, sms = whatsapp_configured(), sms_configured()
    return {
        CHANNEL_WHATSAPP: whatsapp,
        CHANNEL_SMS: sms,
        CHANNEL_WHATSAPP_THEN_SMS: whatsapp and sms,
        'whatsapp_provider': settings.WHATSAPP_PROVIDER,
    }


def channel_available(channel: str) -> bool:
    return bool(available_channels().get(channel))


def reminder_whatsapp_configured() -> bool:
    if settings.WHATSAPP_PROVIDER == 'twilio':
        return _twilio_configured(settings.TWILIO_WHATSAPP_REMINDER_TEMPLATE_SID)
    if settings.WHATSAPP_PROVIDER == 'meta':
        return _meta_configured(settings.META_WHATSAPP_REMINDER_TEMPLATE_NAME)
    return bool(
        settings.TERMII_API_KEY and settings.TERMII_WHATSAPP_DEVICE_ID
        and settings.TERMII_WHATSAPP_REMINDER_TEMPLATE_ID
    )


def reminder_channels() -> dict:
    """Which channels reminders can use. WhatsApp needs its own approved reminder template."""
    whatsapp, sms = reminder_whatsapp_configured(), sms_configured()
    return {
        CHANNEL_WHATSAPP: whatsapp,
        CHANNEL_SMS: sms,
        CHANNEL_WHATSAPP_THEN_SMS: whatsapp and sms,
        'whatsapp_provider': settings.WHATSAPP_PROVIDER,
    }


def usable_channel(preferred: str, channels: dict) -> str | None:
    """The preferred channel, or the next best one that is set up."""
    if channels.get(preferred):
        return preferred
    for channel in (CHANNEL_WHATSAPP_THEN_SMS, CHANNEL_WHATSAPP, CHANNEL_SMS):
        if channels.get(channel):
            return channel
    return None


# ── Sending to one guest ──────────────────────────────────────────────────────

def render(template: str, invitation: Invitation) -> str:
    return invite_message.render(template, invitation, default='')


# The GSM-7 alphabet plain SMS uses. Anything else (emoji, curly quotes) would
# need Unicode encoding, which Termii doesn't document a `type` for and which
# cuts each SMS part from 160 to 70 characters.
GSM7_CHARS = set(
    '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?'
    '¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà'
    '^{}\\[~]|€'
)
GSM7_DOUBLE = set('^{}\\[~]|€')  # each takes the space of two characters
GSM7_REPLACEMENTS = {
    '\u2018': "'", '\u2019': "'", '\u201c': '"', '\u201d': '"',
    '\u2013': '-', '\u2014': '-', '\u2026': '...', '\u00a0': ' ', '\u20a6': 'N',  # ₦
}


def _gsm_char(ch: str) -> str:
    if ch in GSM7_CHARS:
        return ch
    if ch in GSM7_REPLACEMENTS:
        return GSM7_REPLACEMENTS[ch]
    # Yoruba and Igbo letters (Ọ, ẹ, ṣ, ń, ọ̀) keep their base letter without the marks.
    base = ''.join(part for part in unicodedata.normalize('NFKD', ch) if not unicodedata.combining(part))
    return ''.join(part for part in base if part in GSM7_CHARS)


def gsm_safe(text: str) -> str:
    """Text a plain SMS can carry: accents and punctuation simplified, emoji dropped."""
    kept = ''.join(_gsm_char(ch) for ch in unicodedata.normalize('NFC', text))
    # Dropping an emoji can leave doubled or trailing spaces.
    return '\n'.join(' '.join(line.split()) for line in kept.split('\n')).strip()


def sms_length(text: str) -> int:
    """The length the network charges for."""
    return len(text) + sum(ch in GSM7_DOUBLE for ch in text)


def _own_sms(template: str, invitation: Invitation) -> str:
    """One of our own short texts. Very long names are cut to keep it within the limit."""
    text = gsm_safe(render(template, invitation))
    if sms_length(text) > MAX_SMS_CHARS:
        text = gsm_safe(invite_message.render(template, invitation, default='', max_name=60))
    return text


def sms_text(message_template: str, invitation: Invitation) -> str:
    """The host's own message, or our short one when theirs is too long for an SMS."""
    text = gsm_safe(render((message_template or '').strip() or DEFAULT_SMS_TEMPLATE, invitation))
    if sms_length(text) > MAX_SMS_CHARS:
        text = _own_sms(DEFAULT_SMS_TEMPLATE, invitation)
    return text


def _log(
    invitation: Invitation, channel: str, to: str, result: SendResult, fallback_text: str = '', reminder=None,
    is_reminder: bool = False,
) -> MessageLog:
    return MessageLog.objects.create(
        reminder=reminder,
        is_reminder=is_reminder,
        event_id=invitation.event_id,
        invitation=invitation,
        channel=channel,
        provider=result.provider,
        to=to,
        provider_message_id=result.message_id,
        status=MessageLog.Status.SENT if result.ok else MessageLog.Status.FAILED,
        error=result.error[:255],
        fallback_text=fallback_text if result.ok else '',
    )


def send_sms(
    invitation: Invitation, text: str, to: str, reminder=None, *, is_reminder: bool = False,
) -> MessageLog:
    # A fallback can go out after its Reminder row was deleted.
    is_reminder = is_reminder or reminder is not None
    result = termii_send_sms(to, text)
    if result.ok and not is_reminder:
        Invitation.objects.filter(pk=invitation.pk).update(sms_sent_at=timezone.now())
    return _log(invitation, MessageLog.Channel.SMS, to, result, reminder=reminder, is_reminder=is_reminder)


def send_whatsapp(
    invitation: Invitation, message_template: str, to: str, fallback_text: str = '',
    *, reminder=None,
) -> MessageLog:
    """The approved invitation (or reminder) template, through the chosen provider."""
    values = {
        'name': invitation.name, 'event': invitation.event.name, 'link': invitation.get_invitation_url(),
    }
    if settings.WHATSAPP_PROVIDER == 'twilio':
        result = twilio_send_whatsapp_template(
            to, **values, template_sid=settings.TWILIO_WHATSAPP_REMINDER_TEMPLATE_SID if reminder else None,
        )
    elif settings.WHATSAPP_PROVIDER == 'meta':
        result = meta_send_whatsapp_template(
            to, **values, template_name=settings.META_WHATSAPP_REMINDER_TEMPLATE_NAME if reminder else None,
        )
    else:
        result = termii_send_whatsapp_template(
            to, **values, template_id=settings.TERMII_WHATSAPP_REMINDER_TEMPLATE_ID if reminder else None,
        )
    if result.ok and reminder is None:
        Invitation.objects.filter(pk=invitation.pk).update(whatsapp_sent_at=timezone.now())
    return _log(
        invitation, MessageLog.Channel.WHATSAPP, to, result, fallback_text,
        reminder=reminder, is_reminder=reminder is not None,
    )


def send_invitation(invitation: Invitation, channel: str, message_template: str) -> list[MessageLog]:
    """Send one guest their invitation link on the chosen channel.

    Returns the messages logged (an SMS fallback adds a second one). Raises
    nothing: failures are recorded on the log.
    """
    to = try_normalize_phone(invitation.phone_number)
    if not to:
        return []
    if channel == CHANNEL_SMS:
        return [send_sms(invitation, sms_text(message_template, invitation), to)]

    fallback = sms_text(message_template, invitation) if channel == CHANNEL_WHATSAPP_THEN_SMS else ''
    whatsapp = send_whatsapp(invitation, message_template, to, fallback_text=fallback)
    if whatsapp.status == MessageLog.Status.FAILED and channel == CHANNEL_WHATSAPP_THEN_SMS:
        return [whatsapp, send_sms(invitation, fallback, to)]
    return [whatsapp]


# ── Reminders ─────────────────────────────────────────────────────────────────

REMINDER_NOT_OPENED_SMS = "Hi {name}, a reminder that you're invited to {event} on {date}. Open your invitation: {link}"
REMINDER_NOT_RESPONDED_SMS = "Hi {name}, will you make it to {event} on {date}? Please RSVP here: {link}"


def reminder_sms_text(invitation: Invitation) -> str:
    """Guests who never opened the invite get a nudge to open it; the rest are asked to RSVP."""
    template = REMINDER_NOT_RESPONDED_SMS if invitation.first_viewed_at else REMINDER_NOT_OPENED_SMS
    event_date = invitation.event.date
    date_text = event_date.strftime('%a %-d %b') if hasattr(event_date, 'strftime') else str(event_date)
    return _own_sms(template.replace('{date}', date_text), invitation)


def send_reminder(invitation: Invitation, reminder, channel: str) -> list[MessageLog]:
    """Send one guest a reminder on the channel. Failures are recorded, never raised."""
    to = try_normalize_phone(invitation.phone_number)
    if not to:
        return []
    text = reminder_sms_text(invitation)
    if channel == CHANNEL_SMS:
        return [send_sms(invitation, text, to, reminder=reminder)]

    fallback = text if channel == CHANNEL_WHATSAPP_THEN_SMS else ''
    whatsapp = send_whatsapp(
        invitation, text, to, fallback_text=fallback, reminder=reminder,
    )
    if whatsapp.status == MessageLog.Status.FAILED and channel == CHANNEL_WHATSAPP_THEN_SMS:
        return [whatsapp, send_sms(invitation, text, to, reminder=reminder)]
    return [whatsapp]


# ── Delivery reports ──────────────────────────────────────────────────────────

DELIVERED_STATUSES = {'delivered'}
FAILED_STATUSES = {'message failed', 'rejected', 'expired', 'dnd active on phone number', 'failed'}


def handle_termii_report(payload: dict) -> MessageLog | None:
    """Apply one Termii delivery report. Returns the message it was about, if known."""
    message_id = str(payload.get('message_id') or '').strip()
    if not message_id:
        return None
    log = MessageLog.objects.filter(provider='termii', provider_message_id=message_id).select_related(
        'invitation__event',
    ).first()
    if log is None:
        return None
    status = str(payload.get('status') or '').strip().lower()
    if status in DELIVERED_STATUSES:
        new_status = MessageLog.Status.DELIVERED
    elif status in FAILED_STATUSES:
        new_status = MessageLog.Status.FAILED
    else:
        return log  # "Message Sent" and the like: nothing new yet.

    return _apply_report(log, new_status, str(payload.get('status')))


META_DELIVERED_STATUSES = ('delivered', 'read')  # 'read' can arrive without a 'delivered'


def is_early_meta_report(payload: dict) -> bool:
    """A delivery or failure from the last minute. If its message is unknown, we may still be saving it."""
    try:
        age = timezone.now().timestamp() - int(payload.get('timestamp') or 0)
    except (TypeError, ValueError):
        return False
    return payload.get('status') in (*META_DELIVERED_STATUSES, 'failed') and age < 60


def handle_meta_status(payload: dict) -> MessageLog | None:
    """Apply one entry of a Meta webhook's `statuses`. Returns the message it was about, if known."""
    message_id = str(payload.get('id') or '').strip()
    if not message_id:
        return None
    log = MessageLog.objects.filter(provider='meta', provider_message_id=message_id).select_related(
        'invitation__event',
    ).first()
    if log is None:
        return None
    status = payload.get('status')
    if status in META_DELIVERED_STATUSES:
        return _apply_report(log, MessageLog.Status.DELIVERED)
    if status == 'failed':
        errors = payload.get('errors') or [{}]
        # Meta doesn't promise order: a late 'failed' must not undo a delivery.
        return _apply_report(
            log, MessageLog.Status.FAILED, _meta_error(errors[0]), keep=(MessageLog.Status.DELIVERED,),
        )
    return log


TWILIO_DELIVERED_STATUSES = ('delivered', 'read')
TWILIO_FAILED_STATUSES = ('failed', 'undelivered')


def is_final_twilio_status(params) -> bool:
    return params.get('MessageStatus') in (*TWILIO_DELIVERED_STATUSES, *TWILIO_FAILED_STATUSES)


def handle_twilio_status(params) -> MessageLog | None:
    """Apply one Twilio status callback. Returns the message it was about, if known."""
    message_id = params.get('MessageSid', '').strip()
    if not message_id:
        return None
    log = MessageLog.objects.filter(provider='twilio', provider_message_id=message_id).select_related(
        'invitation__event',
    ).first()
    if log is None:
        return None
    status = params.get('MessageStatus')
    if status in TWILIO_DELIVERED_STATUSES:
        return _apply_report(log, MessageLog.Status.DELIVERED)
    if status in TWILIO_FAILED_STATUSES:
        error = _twilio_error(params.get('ErrorCode'), params.get('ChannelStatusMessage') or f'Message {status}')
        # Twilio doesn't promise order: a late failure must not undo a delivery.
        return _apply_report(log, MessageLog.Status.FAILED, error, keep=(MessageLog.Status.DELIVERED,))
    return log


def _apply_report(log: MessageLog, new_status: str, error: str = '', keep: tuple = ()) -> MessageLog:
    """Save a delivery report, and queue the SMS fallback if WhatsApp failed.

    A message whose status is in `keep` is left as it is.
    """
    updated = MessageLog.objects.filter(pk=log.pk).exclude(status__in=(new_status, *keep)).update(
        status=new_status,
        error='' if new_status == MessageLog.Status.DELIVERED else error[:255],
    )
    was_failed = log.status == MessageLog.Status.FAILED
    log.refresh_from_db()
    # Only messages that reached the guest count against the plan. With an SMS to
    # fall back on, that SMS takes this message's place.
    if updated and not log.fallback_text:
        if new_status == MessageLog.Status.FAILED:
            allowance.release(log.event_id, is_reminder=log.is_reminder)
        elif was_failed:
            allowance.retake(log.event_id, is_reminder=log.is_reminder)
    if (
        updated and new_status == MessageLog.Status.FAILED
        and log.channel == MessageLog.Channel.WHATSAPP and log.fallback_text and not log.fallback_sent
    ):
        from . import tasks  # tasks imports this module

        transaction.on_commit(lambda: tasks.send_fallback_sms.enqueue(message_log_id=str(log.pk)))
    return log


def send_fallback_sms(log: MessageLog) -> MessageLog | None:
    """Send a failed WhatsApp message's SMS fallback, once."""
    if not log.fallback_text:
        return None
    claimed = MessageLog.objects.filter(pk=log.pk, fallback_sent=False).update(fallback_sent=True)
    if not claimed:
        return None  # another report already sent it
    sms = send_sms(log.invitation, log.fallback_text, log.to, reminder=log.reminder, is_reminder=log.is_reminder)
    if sms.status == MessageLog.Status.FAILED:
        allowance.release(log.event_id, is_reminder=log.is_reminder)
    return sms
