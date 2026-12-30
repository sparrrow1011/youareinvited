"""
Wallet passes (workplan A2): the guest's entry pass in Apple Wallet and Google Wallet.

Each wallet switches on by itself once its keys are in the environment
(docs/WALLET_SETUP.md); until then the guest page shows no wallet buttons and
the endpoints answer 404.

The pass shows the event, date, venue, the guest's table and seat, and how many
people the invitation admits. Its QR code is the same check-in link as the
guest page QR, so the gate scans it the same way.

Keeping passes current: when the host edits something the pass shows, a
background job (`refresh`) works out which passes changed, then
  - Apple: pushes an empty notification to every device holding the pass; the
    device then fetches the new pass from the PassKit web service below.
  - Google: PATCHes the pass object (and the event's class) through the API.
"""

from __future__ import annotations

import base64
import hashlib
import io
import json
import logging
import os
import tempfile
import zipfile
from datetime import date, datetime, time, timedelta, timezone as dt_timezone
from functools import lru_cache
from zoneinfo import ZoneInfo

from django.conf import settings
from django.db import models, transaction
from django.db.models.signals import post_save
from django.dispatch import receiver
from django.http import HttpResponse, JsonResponse
from django.utils import timezone
from django.utils.crypto import constant_time_compare, salted_hmac
from django.utils.http import http_date, parse_http_date_safe
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_http_methods

from .models import AppleWalletDevice, AppleWalletRegistration, Event, Invitation, WalletPass

logger = logging.getLogger(__name__)

LAGOS = ZoneInfo('Africa/Lagos')
BRAND_RGB = (0, 107, 95)
BRAND_HEX = '#006b5f'
GOOGLE_SAVE_URL = 'https://pay.google.com/gp/v/save/'
GOOGLE_API = 'https://walletobjects.googleapis.com/walletobjects/v1'
GOOGLE_SCOPE = 'https://www.googleapis.com/auth/wallet_object.issuer'

# Fields whose change alters what the pass shows. Saves that touch none of
# these (views, check-ins, RSVPs) never start a refresh.
INVITATION_PASS_FIELDS = {'name', 'table_number', 'seat_number', 'party_size', 'event', 'event_id'}
EVENT_PASS_FIELDS = {'name', 'date', 'start_time', 'venue_name', 'venue_address', 'google_maps_url'}


# ── Switches ──────────────────────────────────────────────────


def _b64(value: str) -> bytes:
    return base64.b64decode(value.strip()) if value else b''


def apple_enabled() -> bool:
    return bool(
        settings.APPLE_WALLET_PASS_TYPE_ID
        and settings.APPLE_WALLET_TEAM_ID
        and settings.APPLE_WALLET_CERT_B64
        and settings.APPLE_WALLET_WWDR_B64
    ) and _apple_identity() is not None


def google_enabled() -> bool:
    return bool(settings.GOOGLE_WALLET_ISSUER_ID) and _google_account() is not None


def availability() -> dict:
    return {'apple': apple_enabled(), 'google': google_enabled()}


def _apple_identity():
    return _load_apple_identity(
        settings.APPLE_WALLET_CERT_B64,
        settings.APPLE_WALLET_KEY_B64,
        settings.APPLE_WALLET_KEY_PASSWORD,
        settings.APPLE_WALLET_WWDR_B64,
    )


@lru_cache(maxsize=4)
def _load_apple_identity(cert_b64, key_b64, password, wwdr_b64):
    """(certificate, private key, WWDR certificate), or None if they don't load.

    The pass certificate can be a .p12 export (key inside, KEY_B64 empty) or a
    PEM certificate with a separate PEM key."""
    from cryptography import x509
    from cryptography.hazmat.primitives.serialization import load_pem_private_key, pkcs12

    pw = password.encode() if password else None
    try:
        cert_bytes = _b64(cert_b64)
        if cert_bytes.lstrip().startswith(b'-----BEGIN'):
            cert = x509.load_pem_x509_certificate(cert_bytes)
            key = load_pem_private_key(_b64(key_b64), password=pw)
        else:
            key, cert, _extra = pkcs12.load_key_and_certificates(cert_bytes, pw)
        wwdr_bytes = _b64(wwdr_b64)
        if wwdr_bytes.lstrip().startswith(b'-----BEGIN'):
            wwdr = x509.load_pem_x509_certificate(wwdr_bytes)
        else:
            wwdr = x509.load_der_x509_certificate(wwdr_bytes)
    except Exception:  # noqa: BLE001 - any bad key material means "not set up"
        logger.exception('Apple Wallet keys are set but could not be loaded.')
        return None
    if key is None or cert is None:
        logger.error('Apple Wallet certificate has no private key.')
        return None
    return cert, key, wwdr


def _google_account():
    return _load_google_account(settings.GOOGLE_WALLET_SERVICE_ACCOUNT_B64)


@lru_cache(maxsize=4)
def _load_google_account(account_b64):
    if not account_b64:
        return None
    try:
        info = json.loads(_b64(account_b64))
        if not (info.get('client_email') and info.get('private_key')):
            raise ValueError('service account JSON lacks client_email or private_key')
    except Exception:  # noqa: BLE001
        logger.exception('Google Wallet service account is set but could not be read.')
        return None
    return info


# ── What the pass shows ───────────────────────────────────────


def _event_date(event: Event) -> date | None:
    value = event.date
    if isinstance(value, str):  # an instance saved with a string, before reloading
        value = date.fromisoformat(value) if value else None
    return value


def _event_time(event: Event) -> time | None:
    value = event.start_time
    if isinstance(value, str):
        value = time.fromisoformat(value) if value else None
    return value


def pass_content(invitation: Invitation) -> dict:
    event = invitation.event
    day, start = _event_date(event), _event_time(event)
    return {
        'event': event.name,
        'date': day.isoformat() if day else '',
        'start_time': start.strftime('%H:%M') if start else '',
        'venue': event.venue_name,
        'address': event.venue_address,
        'maps': event.google_maps_url,
        'guest': invitation.name,
        'table': invitation.table_number,
        'seat': invitation.seat_number,
        'party_size': invitation.party_size,
        'qr': invitation.get_security_checkin_url(),
    }


def fingerprint(content: dict) -> str:
    return hashlib.sha256(json.dumps(content, sort_keys=True).encode()).hexdigest()


def _starts_at(event: Event) -> datetime | None:
    day = _event_date(event)
    if not day:
        return None
    return datetime.combine(day, _event_time(event) or time(0, 0), tzinfo=LAGOS)


def _when_text(event: Event) -> str:
    day, start = _event_date(event), _event_time(event)
    if not day:
        return ''
    text = f'{day:%a} {day.day} {day:%b %Y}'
    if start:
        hour = start.hour % 12 or 12
        text += f' · {hour}:{start:%M} {"AM" if start.hour < 12 else "PM"}'
    return text


def _admits_text(party_size: int) -> str:
    return '1 person' if party_size == 1 else f'{party_size} people'


def track(invitation: Invitation, *, google: bool = False) -> WalletPass:
    """Remember that this pass was handed out, so later edits reach it."""
    current = fingerprint(pass_content(invitation))
    wallet_pass, created = WalletPass.objects.get_or_create(
        invitation=invitation, defaults={'fingerprint': current, 'google_requested': google},
    )
    if not created and google and not wallet_pass.google_requested:
        wallet_pass.google_requested = True
        wallet_pass.save(update_fields=['google_requested'])
    return wallet_pass


# ── Apple: building the .pkpass ───────────────────────────────


def apple_auth_token(invitation_id) -> str:
    return salted_hmac('bidden.wallet.apple', str(invitation_id)).hexdigest()[:40]


def _apple_pass_json(invitation: Invitation) -> dict:
    event = invitation.event
    content = pass_content(invitation)
    starts = _starts_at(event)

    aux = []
    if content['table']:
        aux.append({'key': 'table', 'label': 'TABLE', 'value': content['table']})
    if content['seat']:
        aux.append({'key': 'seat', 'label': 'SEAT', 'value': content['seat']})
    aux.append({'key': 'admits', 'label': 'ADMITS', 'value': _admits_text(content['party_size'])})

    secondary = [{'key': 'guest', 'label': 'GUEST', 'value': content['guest']}]
    when = _when_text(event)
    if when:
        secondary.append({'key': 'when', 'label': 'DATE', 'value': when})

    back = []
    if content['venue'] or content['address']:
        back.append({
            'key': 'venue', 'label': 'Venue',
            'value': '\n'.join(v for v in (content['venue'], content['address']) if v),
        })
    if content['maps']:
        back.append({
            'key': 'maps', 'label': 'Directions',
            'value': content['maps'],
            'attributedValue': f'<a href="{content["maps"]}">Open in Maps</a>',
        })
    back.append({
        'key': 'invite', 'label': 'Your invitation',
        'value': invitation.get_invitation_url(),
        'attributedValue': f'<a href="{invitation.get_invitation_url()}">Open your invitation</a>',
    })
    back.append({
        'key': 'note', 'label': 'At the gate',
        'value': 'Show this QR code at the entrance. It admits the number of people shown on the front.',
    })

    data = {
        'formatVersion': 1,
        'passTypeIdentifier': settings.APPLE_WALLET_PASS_TYPE_ID,
        'teamIdentifier': settings.APPLE_WALLET_TEAM_ID,
        'serialNumber': str(invitation.id),
        'organizationName': 'bidden',
        'description': f'Entry pass for {event.name}',
        'foregroundColor': 'rgb(255, 255, 255)',
        'labelColor': 'rgb(196, 236, 226)',
        'backgroundColor': f'rgb({BRAND_RGB[0]}, {BRAND_RGB[1]}, {BRAND_RGB[2]})',
        'sharingProhibited': True,
        'barcodes': [{
            'format': 'PKBarcodeFormatQR',
            'message': content['qr'],
            'messageEncoding': 'iso-8859-1',
        }],
        'barcode': {
            'format': 'PKBarcodeFormatQR',
            'message': content['qr'],
            'messageEncoding': 'iso-8859-1',
        },
        'eventTicket': {
            'primaryFields': [{'key': 'event', 'label': 'EVENT', 'value': content['event']}],
            'secondaryFields': secondary,
            'auxiliaryFields': aux,
            'backFields': back,
        },
    }
    if starts:
        data['relevantDate'] = starts.isoformat()
        # The pass greys out the day after the event.
        data['expirationDate'] = (
            datetime.combine(_event_date(event) + timedelta(days=2), time(0, 0), tzinfo=LAGOS).isoformat()
        )
    service_url = settings.WALLET_WEB_SERVICE_URL
    if service_url.startswith('https://') or (settings.DEBUG and service_url.startswith('http://')):
        data['webServiceURL'] = service_url
        data['authenticationToken'] = apple_auth_token(invitation.id)
    return data


@lru_cache(maxsize=1)
def _apple_images() -> dict:
    """Icon and logo drawn in the bidden colours. Built once per process."""
    from PIL import Image, ImageDraw, ImageFont

    fonts = os.path.join(os.path.dirname(__file__), 'fonts')
    serif = os.path.join(fonts, 'Newsreader.ttf')

    def png(img) -> bytes:
        buffer = io.BytesIO()
        img.save(buffer, format='PNG', optimize=True)
        return buffer.getvalue()

    def icon(size: int) -> bytes:
        img = Image.new('RGB', (size, size), BRAND_RGB)
        draw = ImageDraw.Draw(img)
        font = ImageFont.truetype(serif, int(size * 0.78))
        draw.text((size / 2, size * 0.46), 'b', font=font, fill='white', anchor='mm')
        return png(img)

    def logo(scale: int) -> bytes:
        width, height = 160 * scale, 50 * scale
        img = Image.new('RGBA', (width, height), (0, 0, 0, 0))
        draw = ImageDraw.Draw(img)
        font = ImageFont.truetype(serif, int(height * 0.7))
        draw.text((0, height / 2), 'bidden', font=font, fill='white', anchor='lm')
        return png(img)

    return {
        'icon.png': icon(29), 'icon@2x.png': icon(58), 'icon@3x.png': icon(87),
        'logo.png': logo(1), 'logo@2x.png': logo(2), 'logo@3x.png': logo(3),
    }


def _sign(manifest: bytes) -> bytes:
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.serialization import pkcs7

    cert, key, wwdr = _apple_identity()
    return (
        pkcs7.PKCS7SignatureBuilder()
        .set_data(manifest)
        .add_signer(cert, key, hashes.SHA256())
        .add_certificate(wwdr)
        .sign(serialization.Encoding.DER, [pkcs7.PKCS7Options.DetachedSignature, pkcs7.PKCS7Options.Binary])
    )


def build_pkpass(invitation: Invitation) -> bytes:
    files = {'pass.json': json.dumps(_apple_pass_json(invitation), ensure_ascii=False).encode()}
    files.update(_apple_images())
    manifest = json.dumps(
        {name: hashlib.sha1(body).hexdigest() for name, body in files.items()},  # noqa: S324 - Apple requires SHA-1
        sort_keys=True,
    ).encode()
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, 'w', zipfile.ZIP_DEFLATED) as archive:
        for name, body in files.items():
            archive.writestr(name, body)
        archive.writestr('manifest.json', manifest)
        archive.writestr('signature', _sign(manifest))
    return buffer.getvalue()


def pkpass_response(invitation: Invitation, wallet_pass: WalletPass | None = None) -> HttpResponse:
    response = HttpResponse(build_pkpass(invitation), content_type='application/vnd.apple.pkpass')
    response['Content-Disposition'] = 'attachment; filename="bidden-pass.pkpass"'
    response['Cache-Control'] = 'no-store'
    if wallet_pass is not None:
        response['Last-Modified'] = http_date(wallet_pass.changed_at.timestamp())
    return response


# ── Apple: PassKit web service (Apple Wallet calls these) ─────
# https://developer.apple.com/documentation/walletpasses/adding-a-web-service-to-update-passes


def _authorised_pass(request, pass_type_id: str, serial: str) -> WalletPass | None:
    if pass_type_id != settings.APPLE_WALLET_PASS_TYPE_ID:
        return None
    header = request.headers.get('Authorization', '')
    scheme, _, token = header.partition(' ')
    if scheme != 'ApplePass' or not constant_time_compare(token.strip(), apple_auth_token(serial)):
        return None
    return (
        WalletPass.objects.select_related('invitation__event')
        .filter(invitation_id=serial).first()
    )


def _not_set_up():
    return HttpResponse(status=404)


def _since_tag(moment: datetime) -> str:
    return str(int(moment.timestamp() * 1_000_000))


@csrf_exempt
@require_http_methods(['POST', 'DELETE'])
def apple_registration(request, device_id, pass_type_id, serial):
    if not apple_enabled():
        return _not_set_up()
    try:
        wallet_pass = _authorised_pass(request, pass_type_id, str(serial))
    except Exception:  # bad UUID text
        wallet_pass = None
    if wallet_pass is None:
        return HttpResponse(status=401)

    if request.method == 'DELETE':
        AppleWalletRegistration.objects.filter(
            device__device_library_id=device_id, wallet_pass=wallet_pass,
        ).delete()
        AppleWalletDevice.objects.filter(device_library_id=device_id, registrations__isnull=True).delete()
        return HttpResponse(status=200)

    try:
        push_token = str(json.loads(request.body or b'{}').get('pushToken', '')).strip()
    except (ValueError, AttributeError):
        push_token = ''
    if not push_token or len(push_token) > 200 or len(device_id) > 128:
        return HttpResponse(status=400)
    with transaction.atomic():
        device, _ = AppleWalletDevice.objects.update_or_create(
            device_library_id=device_id, defaults={'push_token': push_token},
        )
        _, created = AppleWalletRegistration.objects.get_or_create(device=device, wallet_pass=wallet_pass)
    return HttpResponse(status=201 if created else 200)


@require_http_methods(['GET'])
def apple_updated_serials(request, device_id, pass_type_id):
    if not apple_enabled():
        return _not_set_up()
    if pass_type_id != settings.APPLE_WALLET_PASS_TYPE_ID:
        return HttpResponse(status=404)
    passes = WalletPass.objects.filter(apple_registrations__device__device_library_id=device_id)
    since = request.GET.get('passesUpdatedSince', '').strip()
    if since.isdigit():
        moment = datetime.fromtimestamp(int(since) / 1_000_000, tz=dt_timezone.utc)
        passes = passes.filter(changed_at__gt=moment)
    rows = list(passes.values_list('invitation_id', 'changed_at'))
    if not rows:
        return HttpResponse(status=204)
    return JsonResponse({
        'serialNumbers': [str(serial) for serial, _ in rows],
        'lastUpdated': _since_tag(max(changed for _, changed in rows)),
    })


@require_http_methods(['GET'])
def apple_latest_pass(request, pass_type_id, serial):
    if not apple_enabled():
        return _not_set_up()
    try:
        wallet_pass = _authorised_pass(request, pass_type_id, str(serial))
    except Exception:
        wallet_pass = None
    if wallet_pass is None:
        return HttpResponse(status=401)
    since = parse_http_date_safe(request.headers.get('If-Modified-Since', ''))
    if since is not None and int(wallet_pass.changed_at.timestamp()) <= since:
        return HttpResponse(status=304)
    return pkpass_response(wallet_pass.invitation, wallet_pass)


@csrf_exempt
@require_http_methods(['POST'])
def apple_log(request):
    try:
        logs = json.loads(request.body or b'{}').get('logs', [])
    except (ValueError, AttributeError):
        logs = []
    for line in logs[:20]:
        logger.warning('Apple Wallet: %s', str(line)[:500])
    return HttpResponse(status=200)


# ── Apple: push ───────────────────────────────────────────────


def _push_apple(tokens: set[str]) -> set[str]:
    """Tell each device that a pass changed. Apple then fetches it from us.
    Returns the tokens that weren't reached (worth trying again later)."""
    if not tokens:
        return set()
    import httpx
    from cryptography.hazmat.primitives import serialization

    cert, key, _wwdr = _apple_identity()
    with tempfile.TemporaryDirectory() as folder:
        cert_path = os.path.join(folder, 'cert.pem')
        key_path = os.path.join(folder, 'key.pem')
        for path, body in (
            (cert_path, cert.public_bytes(serialization.Encoding.PEM)),
            (key_path, key.private_bytes(
                serialization.Encoding.PEM,
                serialization.PrivateFormat.PKCS8,
                serialization.NoEncryption(),
            )),
        ):
            fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
            with os.fdopen(fd, 'wb') as handle:
                handle.write(body)

        gone, failed = [], set()
        with httpx.Client(http2=True, cert=(cert_path, key_path), timeout=10) as client:
            for token in tokens:
                try:
                    response = client.post(
                        f'{settings.APPLE_WALLET_APNS_HOST}/3/device/{token}',
                        headers={'apns-topic': settings.APPLE_WALLET_PASS_TYPE_ID},
                        content=b'{}',
                    )
                except httpx.HTTPError:
                    logger.warning('Apple Wallet push failed for one device.', exc_info=True)
                    failed.add(token)
                    continue
                if response.status_code == 410 or (
                    response.status_code == 400 and b'BadDeviceToken' in response.content
                ):
                    gone.append(token)
                elif response.status_code != 200:
                    logger.warning('Apple Wallet push answered %s: %s', response.status_code, response.text[:200])
                    failed.add(token)
    if gone:
        AppleWalletDevice.objects.filter(push_token__in=gone).delete()
    return failed


# ── Google ────────────────────────────────────────────────────


def _google_ids(invitation: Invitation) -> tuple[str, str]:
    issuer = settings.GOOGLE_WALLET_ISSUER_ID
    return f'{issuer}.ev_{invitation.event_id.hex}', f'{issuer}.inv_{invitation.id.hex}'


def _text(value: str) -> dict:
    return {'defaultValue': {'language': 'en', 'value': value}}


def _google_class(invitation: Invitation, *, new: bool) -> dict:
    event = invitation.event
    class_id, _ = _google_ids(invitation)
    data = {
        'id': class_id,
        'issuerName': 'bidden',
        'eventName': _text(event.name),
        'hexBackgroundColor': BRAND_HEX,
    }
    if new:
        data['reviewStatus'] = 'UNDER_REVIEW'
    # Updates are PATCHes, which keep any field left out. Send null for a
    # field the host has since cleared so Google removes it.
    if event.venue_name or event.venue_address:
        data['venue'] = {
            'name': _text(event.venue_name or event.venue_address),
            'address': _text(event.venue_address or event.venue_name),
        }
    elif not new:
        data['venue'] = None
    starts = _starts_at(event)
    if starts:
        data['dateTime'] = {'start': starts.isoformat()}
    elif not new:
        data['dateTime'] = None
    return data


def _google_object(invitation: Invitation, *, patch: bool = False) -> dict:
    content = pass_content(invitation)
    class_id, object_id = _google_ids(invitation)
    modules = []
    if content['table']:
        modules.append({'id': 'table', 'header': 'Table', 'body': content['table']})
    modules.append({'id': 'admits', 'header': 'Admits', 'body': _admits_text(content['party_size'])})
    when = _when_text(invitation.event)
    if when:
        modules.append({'id': 'when', 'header': 'Date', 'body': when})
    data = {
        'id': object_id,
        'classId': class_id,
        'state': 'ACTIVE',
        'ticketHolderName': content['guest'],
        'hexBackgroundColor': BRAND_HEX,
        'barcode': {'type': 'QR_CODE', 'value': content['qr']},
        'textModulesData': modules,
        'linksModuleData': {'uris': [
            {'id': 'invite', 'uri': invitation.get_invitation_url(), 'description': 'Your invitation'},
        ] + ([{'id': 'maps', 'uri': content['maps'], 'description': 'Directions'}] if content['maps'] else [])},
    }
    if content['seat']:
        data['seatInfo'] = {'seat': _text(content['seat'])}
    elif patch:
        data['seatInfo'] = None  # clear a seat the host removed (see _google_class)
    return data


def google_save_url(invitation: Invitation) -> str:
    from google.auth import crypt, jwt

    info = _google_account()
    signer = crypt.RSASigner.from_service_account_info(info)
    claims = {
        'iss': info['client_email'],
        'aud': 'google',
        'typ': 'savetowallet',
        'origins': [settings.FRONTEND_URL],
        'payload': {
            'eventTicketClasses': [_google_class(invitation, new=True)],
            'eventTicketObjects': [_google_object(invitation)],
        },
    }
    token = jwt.encode(signer, claims)
    if isinstance(token, bytes):
        token = token.decode()
    return GOOGLE_SAVE_URL + token


def _google_session():
    from google.auth.transport.requests import AuthorizedSession
    from google.oauth2 import service_account

    credentials = service_account.Credentials.from_service_account_info(
        _google_account(), scopes=[GOOGLE_SCOPE],
    )
    return AuthorizedSession(credentials)


def _update_google(invitations: list[Invitation]) -> set:
    """PATCH each pass (and its event's class once). Returns the ids of the
    invitations whose update didn't go through."""
    if not invitations:
        return set()
    session = _google_session()
    class_ok: dict[str, bool] = {}

    def patch(kind: str, resource_id: str, body: dict) -> bool:
        try:
            response = session.patch(f'{GOOGLE_API}/{kind}/{resource_id}', json=body, timeout=10)
        except Exception:  # noqa: BLE001
            logger.warning('Google Wallet update failed for %s.', resource_id, exc_info=True)
            return False
        # 404: the guest asked for the pass but never saved it. Nothing to update.
        if response.status_code in (200, 404):
            return True
        logger.warning('Google Wallet answered %s for %s: %s',
                       response.status_code, resource_id, response.text[:200])
        return False

    failed = set()
    for invitation in invitations:
        class_id, object_id = _google_ids(invitation)
        if class_id not in class_ok:
            class_ok[class_id] = patch('eventTicketClass', class_id, _google_class(invitation, new=False))
        object_ok = patch('eventTicketObject', object_id, _google_object(invitation, patch=True))
        if not (class_ok[class_id] and object_ok):
            failed.add(invitation.pk)
    return failed


# ── Keeping passes current ────────────────────────────────────


def _scope(event_id=None, invitation_ids=None):
    passes = WalletPass.objects.select_related('invitation__event')
    if event_id is not None:
        passes = passes.filter(invitation__event_id=event_id)
    if invitation_ids is not None:
        passes = passes.filter(invitation_id__in=invitation_ids)
    return passes


def refresh(*, event_id=None, invitation_ids=None) -> int:
    """Re-check the passes in scope and send out the ones whose content changed,
    plus any earlier change that didn't reach Apple or Google. Returns how many
    passes changed this time."""
    changed, to_send = 0, []
    now = timezone.now()
    for wallet_pass in _scope(event_id, invitation_ids):
        current = fingerprint(pass_content(wallet_pass.invitation))
        if current != wallet_pass.fingerprint:
            wallet_pass.fingerprint = current
            # Apple compares Last-Modified in whole seconds, so always move to a
            # later second than the copy a device may already hold.
            wallet_pass.changed_at = max(now, wallet_pass.changed_at + timedelta(seconds=1))
            # Cleared only once the update has been delivered.
            wallet_pass.apple_pending = True
            wallet_pass.google_pending = wallet_pass.google_requested
            wallet_pass.save(update_fields=['fingerprint', 'changed_at', 'apple_pending', 'google_pending'])
            changed += 1
        if wallet_pass.apple_pending or wallet_pass.google_pending:
            to_send.append(wallet_pass)
    if not to_send:
        return changed

    apple_passes = [p for p in to_send if p.apple_pending]
    if apple_passes and apple_enabled():
        tokens_by_pass: dict[int, set[str]] = {}
        for pass_id, token in AppleWalletRegistration.objects.filter(
            wallet_pass__in=apple_passes,
        ).values_list('wallet_pass_id', 'device__push_token'):
            tokens_by_pass.setdefault(pass_id, set()).add(token)
        try:
            failed = _push_apple(set().union(*tokens_by_pass.values()) if tokens_by_pass else set())
        except Exception:  # noqa: BLE001 - keep the passes pending and try again later
            logger.exception('Apple Wallet push failed.')
        else:
            for wallet_pass in apple_passes:
                if not (tokens_by_pass.get(wallet_pass.pk, set()) & failed):
                    wallet_pass.apple_pending = False

    google_passes = [p for p in to_send if p.google_pending]
    if google_passes and google_enabled():
        try:
            failed = _update_google([p.invitation for p in google_passes])
        except Exception:  # noqa: BLE001
            logger.exception('Google Wallet update failed.')
        else:
            for wallet_pass in google_passes:
                if wallet_pass.invitation_id not in failed:
                    wallet_pass.google_pending = False

    for wallet_pass in to_send:
        wallet_pass.save(update_fields=['apple_pending', 'google_pending'])
    return changed


def still_pending(*, event_id=None, invitation_ids=None) -> bool:
    return _scope(event_id, invitation_ids).filter(
        models.Q(apple_pending=True) | models.Q(google_pending=True),
    ).exists()


def _touches(update_fields, watched: set[str]) -> bool:
    return update_fields is None or bool(watched & set(update_fields))


def _enqueue(**kwargs) -> None:
    from . import tasks as jobs

    transaction.on_commit(lambda: jobs.refresh_wallet_passes.enqueue(**kwargs))


@receiver(post_save, sender=Invitation, dispatch_uid='wallet_invitation_saved')
def _invitation_saved(sender, instance, created, update_fields=None, **kwargs):
    if created or not _touches(update_fields, INVITATION_PASS_FIELDS):
        return
    if WalletPass.objects.filter(invitation_id=instance.pk).exists():
        _enqueue(invitation_ids=[str(instance.pk)])


@receiver(post_save, sender=Event, dispatch_uid='wallet_event_saved')
def _event_saved(sender, instance, created, update_fields=None, **kwargs):
    if created or not _touches(update_fields, EVENT_PASS_FIELDS):
        return
    if WalletPass.objects.filter(invitation__event_id=instance.pk).exists():
        _enqueue(event_id=str(instance.pk))
