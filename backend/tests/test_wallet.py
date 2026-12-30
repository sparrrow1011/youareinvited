"""Wallet passes (A2): Apple .pkpass, the PassKit web service, Google save links,
and keeping passes current after the host edits them."""

import base64
import hashlib
import io
import json
import zipfile
from datetime import datetime, timedelta, timezone as dt_timezone
from unittest import mock

import pytest
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.hazmat.primitives.serialization import pkcs7, pkcs12
from cryptography.x509.oid import NameOID
from django.core.cache import cache
from django.utils.http import http_date
from rest_framework.test import APIClient

from invitations import wallet
from invitations.models import (
    AppleWalletDevice, AppleWalletRegistration, Event, Invitation, WalletPass,
)

CONSENTED = '2026-01-01T00:00:00Z'
PASS_TYPE = 'pass.live.bidden.test'
SERVICE = 'https://api.example.test/api/wallet/apple'


def _key():
    return rsa.generate_private_key(public_exponent=65537, key_size=2048)


def _cert(key, name):
    subject = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, name)])
    now = datetime.now(dt_timezone.utc)
    return (
        x509.CertificateBuilder()
        .subject_name(subject).issuer_name(subject)
        .public_key(key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - timedelta(days=1))
        .not_valid_after(now + timedelta(days=30))
        .sign(key, hashes.SHA256())
    )


def _b64(data: bytes) -> str:
    return base64.b64encode(data).decode()


@pytest.fixture(scope='module')
def apple_keys():
    key, wwdr_key = _key(), _key()
    cert = _cert(key, 'Pass Type ID: ' + PASS_TYPE)
    wwdr = _cert(wwdr_key, 'Apple WWDR (test)')
    return {
        'cert_pem': cert.public_bytes(serialization.Encoding.PEM),
        'key_pem': key.private_bytes(
            serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
            serialization.BestAvailableEncryption(b'secret'),
        ),
        'p12': pkcs12.serialize_key_and_certificates(
            b'bidden', key, cert, None, serialization.BestAvailableEncryption(b'secret'),
        ),
        'wwdr_der': wwdr.public_bytes(serialization.Encoding.DER),
        'cert': cert,
        'wwdr': wwdr,
    }


@pytest.fixture(scope='module')
def google_account():
    key = _key()
    return {
        'type': 'service_account',
        'client_email': 'wallet@bidden-test.iam.gserviceaccount.com',
        'private_key': key.private_bytes(
            serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption(),
        ).decode(),
        'private_key_id': 'abc123',
        'token_uri': 'https://oauth2.googleapis.com/token',
    }


@pytest.fixture(autouse=True)
def setup(monkeypatch, settings):
    cache.clear()
    monkeypatch.setattr(Invitation, 'generate_qr_code', lambda self: None)
    monkeypatch.setattr(Invitation, 'generate_e_invite', lambda self, **kwargs: None)
    for name in ('APPLE_WALLET_PASS_TYPE_ID', 'APPLE_WALLET_TEAM_ID', 'APPLE_WALLET_CERT_B64',
                 'APPLE_WALLET_KEY_B64', 'APPLE_WALLET_KEY_PASSWORD', 'APPLE_WALLET_WWDR_B64',
                 'GOOGLE_WALLET_ISSUER_ID', 'GOOGLE_WALLET_SERVICE_ACCOUNT_B64'):
        setattr(settings, name, '')
    settings.WALLET_WEB_SERVICE_URL = SERVICE
    settings.FRONTEND_URL = 'https://bidden.test'


@pytest.fixture
def apple_on(settings, apple_keys):
    settings.APPLE_WALLET_PASS_TYPE_ID = PASS_TYPE
    settings.APPLE_WALLET_TEAM_ID = 'TEAM123456'
    settings.APPLE_WALLET_CERT_B64 = _b64(apple_keys['cert_pem'])
    settings.APPLE_WALLET_KEY_B64 = _b64(apple_keys['key_pem'])
    settings.APPLE_WALLET_KEY_PASSWORD = 'secret'
    settings.APPLE_WALLET_WWDR_B64 = _b64(apple_keys['wwdr_der'])
    return apple_keys


@pytest.fixture
def google_on(settings, google_account):
    settings.GOOGLE_WALLET_ISSUER_ID = '3388000000012345678'
    settings.GOOGLE_WALLET_SERVICE_ACCOUNT_B64 = _b64(json.dumps(google_account).encode())
    return google_account


@pytest.fixture
def event(user):
    from datetime import time
    return Event.objects.create(
        guest_consent_at=CONSENTED, owner=user, name='Ada & Tolu', date='2027-02-14',
        start_time=time(16, 0), venue_name='Eko Hotel', venue_address='Victoria Island, Lagos',
    )


@pytest.fixture
def invitation(event):
    invitation = Invitation(event=event, name='Bayo Ade', table_number='7', seat_number='3', party_size=2)
    invitation._skip_image_generation = True
    invitation.save()
    return invitation


def _unzip(content: bytes) -> dict:
    with zipfile.ZipFile(io.BytesIO(content)) as archive:
        return {name: archive.read(name) for name in archive.namelist()}


def _apple(token=None):
    client = APIClient()
    if token:
        client.credentials(HTTP_AUTHORIZATION=f'ApplePass {token}')
    return client


def _register(invitation, device='device-1', push='push-token-1'):
    return _apple(wallet.apple_auth_token(invitation.id)).post(
        f'/api/wallet/apple/v1/devices/{device}/registrations/{PASS_TYPE}/{invitation.id}',
        {'pushToken': push}, format='json',
    )


# ── Switched off ──────────────────────────────────────────────


def test_wallets_are_off_until_keys_are_set(invitation):
    client = APIClient()
    data = client.get(f'/api/invitations/{invitation.id}/').json()
    assert data['wallet'] == {'apple': False, 'google': False}
    assert client.get(f'/api/invitations/{invitation.id}/wallet/apple/').status_code == 404
    assert client.get(f'/api/invitations/{invitation.id}/wallet/google/').status_code == 404
    assert not WalletPass.objects.exists()


def test_broken_keys_keep_the_wallet_off(settings, apple_on):
    settings.APPLE_WALLET_KEY_PASSWORD = 'wrong'
    assert wallet.apple_enabled() is False


# ── Apple pass ────────────────────────────────────────────────


def test_apple_pass_is_a_signed_pkpass_with_the_guest_details(apple_on, invitation):
    response = APIClient().get(f'/api/invitations/{invitation.id}/wallet/apple/')
    assert response.status_code == 200
    assert response['Content-Type'] == 'application/vnd.apple.pkpass'

    files = _unzip(response.content)
    assert {'pass.json', 'manifest.json', 'signature', 'icon.png', 'icon@2x.png', 'logo.png'} <= set(files)

    manifest = json.loads(files['manifest.json'])
    for name, body in files.items():
        if name not in ('manifest.json', 'signature'):
            assert manifest[name] == hashlib.sha1(body).hexdigest()

    # Signed by the pass certificate, with Apple's WWDR certificate included.
    certs = pkcs7.load_der_pkcs7_certificates(files['signature'])
    assert {c.subject for c in certs} == {apple_on['cert'].subject, apple_on['wwdr'].subject}

    data = json.loads(files['pass.json'])
    assert data['passTypeIdentifier'] == PASS_TYPE
    assert data['serialNumber'] == str(invitation.id)
    assert data['barcodes'][0]['message'] == invitation.get_security_checkin_url()
    assert data['webServiceURL'] == SERVICE
    assert data['authenticationToken'] == wallet.apple_auth_token(invitation.id)
    assert data['relevantDate'] == '2027-02-14T16:00:00+01:00'
    ticket = data['eventTicket']
    assert ticket['primaryFields'][0]['value'] == 'Ada & Tolu'
    aux = {f['key']: f['value'] for f in ticket['auxiliaryFields']}
    assert aux == {'table': '7', 'seat': '3', 'admits': '2 people'}
    secondary = {f['key']: f['value'] for f in ticket['secondaryFields']}
    assert secondary == {'guest': 'Bayo Ade', 'when': 'Sun 14 Feb 2027 · 4:00 PM'}
    assert 'checked_in' not in json.dumps(data)

    wallet_pass = WalletPass.objects.get(invitation=invitation)
    assert wallet_pass.fingerprint == wallet.fingerprint(wallet.pass_content(invitation))
    # Downloading again doesn't make a second record.
    APIClient().get(f'/api/invitations/{invitation.id}/wallet/apple/')
    assert WalletPass.objects.count() == 1


def test_a_p12_export_works_too(settings, apple_on, invitation):
    settings.APPLE_WALLET_CERT_B64 = _b64(apple_on['p12'])
    settings.APPLE_WALLET_KEY_B64 = ''
    assert wallet.apple_enabled()
    response = APIClient().get(f'/api/invitations/{invitation.id}/wallet/apple/')
    assert response.status_code == 200


def test_no_web_service_without_https(settings, apple_on, invitation):
    settings.WALLET_WEB_SERVICE_URL = 'http://localhost:8000/api/wallet/apple'
    settings.DEBUG = False
    data = json.loads(_unzip(wallet.build_pkpass(invitation))['pass.json'])
    assert 'webServiceURL' not in data and 'authenticationToken' not in data


def test_serializer_reports_which_wallets_are_on(apple_on, google_on, invitation):
    data = APIClient().get(f'/api/invitations/{invitation.id}/').json()
    assert data['wallet'] == {'apple': True, 'google': True}


# ── Apple web service ─────────────────────────────────────────


def test_device_registration_needs_the_pass_token(apple_on, invitation):
    wallet.track(invitation)
    url = f'/api/wallet/apple/v1/devices/d1/registrations/{PASS_TYPE}/{invitation.id}'
    assert _apple('wrong-token').post(url, {'pushToken': 'p'}, format='json').status_code == 401
    assert _apple().post(url, {'pushToken': 'p'}, format='json').status_code == 401
    assert _register(invitation, 'd1').status_code == 201
    assert _register(invitation, 'd1', push='new-token').status_code == 200
    assert AppleWalletDevice.objects.get().push_token == 'new-token'

    assert _apple(wallet.apple_auth_token(invitation.id)).delete(url).status_code == 200
    assert not AppleWalletRegistration.objects.exists()
    assert not AppleWalletDevice.objects.exists()


def test_a_pass_nobody_downloaded_cannot_register(apple_on, invitation):
    assert _register(invitation).status_code == 401


def test_device_asks_what_changed_and_gets_the_new_pass(apple_on, invitation):
    wallet_pass = wallet.track(invitation)
    _register(invitation)
    list_url = f'/api/wallet/apple/v1/devices/device-1/registrations/{PASS_TYPE}'

    first = APIClient().get(list_url)
    assert first.status_code == 200
    assert first.json()['serialNumbers'] == [str(invitation.id)]
    tag = first.json()['lastUpdated']
    assert APIClient().get(list_url, {'passesUpdatedSince': tag}).status_code == 204

    pass_url = f'/api/wallet/apple/v1/passes/{PASS_TYPE}/{invitation.id}'
    token = wallet.apple_auth_token(invitation.id)
    latest = _apple(token).get(pass_url)
    assert latest.status_code == 200
    assert latest['Last-Modified'] == http_date(wallet_pass.changed_at.timestamp())
    assert _apple(token).get(pass_url, HTTP_IF_MODIFIED_SINCE=latest['Last-Modified']).status_code == 304
    assert _apple('nope').get(pass_url).status_code == 401

    # The host moves the guest to another table.
    invitation.table_number = '12'
    invitation.save()
    with mock.patch.object(wallet, '_push_apple', return_value=set()) as push:
        assert wallet.refresh(invitation_ids=[invitation.id]) == 1
    push.assert_called_once_with({'push-token-1'})

    changed = APIClient().get(list_url, {'passesUpdatedSince': tag})
    assert changed.json()['serialNumbers'] == [str(invitation.id)]
    fresh = _apple(token).get(pass_url, HTTP_IF_MODIFIED_SINCE=latest['Last-Modified'])
    assert fresh.status_code == 200
    aux = json.loads(_unzip(fresh.content)['pass.json'])['eventTicket']['auxiliaryFields']
    assert {f['key']: f['value'] for f in aux}['table'] == '12'


def test_wallet_log_is_accepted(apple_on):
    response = APIClient().post('/api/wallet/apple/v1/log', {'logs': ['hello']}, format='json')
    assert response.status_code == 200


def test_web_service_is_closed_when_apple_is_off(invitation):
    url = f'/api/wallet/apple/v1/passes/{PASS_TYPE}/{invitation.id}'
    assert _apple(wallet.apple_auth_token(invitation.id)).get(url).status_code == 404


# ── Apple push ────────────────────────────────────────────────


def test_push_drops_devices_apple_says_are_gone(apple_on, invitation):
    wallet.track(invitation)
    _register(invitation, 'live', push='live-token')
    _register(invitation, 'gone', push='gone-token')

    sent = []

    class FakeClient:
        def __init__(self, **kwargs):
            assert kwargs['http2'] is True
            cert_path, key_path = kwargs['cert']
            with open(key_path, 'rb') as handle:
                assert b'PRIVATE KEY' in handle.read()

        def __enter__(self):
            return self

        def __exit__(self, *exc):
            return False

        def post(self, url, headers, content):
            sent.append((url, headers['apns-topic']))
            return mock.Mock(status_code=410 if url.endswith('gone-token') else 200, content=b'', text='')

    with mock.patch('httpx.Client', FakeClient):
        assert wallet._push_apple({'live-token', 'gone-token'}) == set()

    assert sorted(sent) == [
        ('https://api.push.apple.com/3/device/gone-token', PASS_TYPE),
        ('https://api.push.apple.com/3/device/live-token', PASS_TYPE),
    ]
    assert list(AppleWalletDevice.objects.values_list('push_token', flat=True)) == ['live-token']


# ── Keeping passes current ────────────────────────────────────


def test_edits_to_what_the_pass_shows_start_a_refresh(apple_on, invitation, django_capture_on_commit_callbacks):
    wallet.track(invitation)
    with mock.patch('invitations.tasks.refresh_wallet_passes') as job:
        with django_capture_on_commit_callbacks(execute=True):
            invitation.arrived_count = 1
            invitation.checked_in = True
            invitation.save(update_fields=['arrived_count', 'checked_in', 'updated_at'])
        job.enqueue.assert_not_called()

        with django_capture_on_commit_callbacks(execute=True):
            invitation.party_size = 4
            invitation.save()
        job.enqueue.assert_called_once_with(invitation_ids=[str(invitation.id)])

        job.enqueue.reset_mock()
        with django_capture_on_commit_callbacks(execute=True):
            invitation.event.venue_name = 'Oriental Hotel'
            invitation.event.save()
        job.enqueue.assert_called_once_with(event_id=str(invitation.event_id))


def test_no_refresh_for_guests_without_a_pass(invitation, django_capture_on_commit_callbacks):
    with mock.patch('invitations.tasks.refresh_wallet_passes') as job:
        with django_capture_on_commit_callbacks(execute=True):
            invitation.party_size = 3
            invitation.save()
    job.enqueue.assert_not_called()


def test_refresh_job_runs_end_to_end(apple_on, invitation, django_capture_on_commit_callbacks):
    wallet.track(invitation)
    _register(invitation)
    with mock.patch.object(wallet, '_push_apple', return_value=set()) as push:
        with django_capture_on_commit_callbacks(execute=True):
            invitation.event.name = 'Ada & Tolu 2027'
            invitation.event.save()
    push.assert_called_once_with({'push-token-1'})
    # Nothing changed the second time round, so nothing is pushed.
    with mock.patch.object(wallet, '_push_apple') as push:
        assert wallet.refresh(event_id=invitation.event_id) == 0
    push.assert_not_called()


def test_a_failed_push_is_tried_again(apple_on, invitation):
    wallet.track(invitation)
    _register(invitation)
    invitation.seat_number = '9'
    invitation.save()
    with mock.patch.object(wallet, '_push_apple', side_effect=RuntimeError('apns down')):
        assert wallet.refresh(invitation_ids=[invitation.id]) == 1
    wallet_pass = WalletPass.objects.get()
    assert wallet_pass.fingerprint == wallet.fingerprint(wallet.pass_content(invitation))
    assert wallet_pass.apple_pending is True
    assert wallet.still_pending(invitation_ids=[invitation.id])

    # Apple answers with an error for the device: still pending.
    with mock.patch.object(wallet, '_push_apple', return_value={'push-token-1'}) as push:
        assert wallet.refresh(invitation_ids=[invitation.id]) == 0
    push.assert_called_once_with({'push-token-1'})
    assert WalletPass.objects.get().apple_pending is True

    # Next try, nothing changed but the missed update is sent and cleared.
    with mock.patch.object(wallet, '_push_apple', return_value=set()) as push:
        assert wallet.refresh(invitation_ids=[invitation.id]) == 0
    push.assert_called_once_with({'push-token-1'})
    assert not wallet.still_pending(invitation_ids=[invitation.id])
    with mock.patch.object(wallet, '_push_apple') as push:
        wallet.refresh(invitation_ids=[invitation.id])
    push.assert_not_called()


def test_failed_google_update_is_tried_again(google_on, invitation):
    wallet.track(invitation, google=True)
    invitation.party_size = 5
    invitation.save()
    session = mock.Mock()
    session.patch.return_value = mock.Mock(status_code=503, text='busy')
    with mock.patch.object(wallet, '_google_session', return_value=session):
        assert wallet.refresh(invitation_ids=[invitation.id]) == 1
    assert WalletPass.objects.get().google_pending is True

    session.patch.return_value = mock.Mock(status_code=200)
    with mock.patch.object(wallet, '_google_session', return_value=session):
        assert wallet.refresh(invitation_ids=[invitation.id]) == 0
    assert WalletPass.objects.get().google_pending is False


def test_refresh_job_schedules_a_retry_while_delivery_fails(settings, apple_on, invitation):
    from invitations import tasks as jobs
    from .conftest import DATABASE_TASKS

    settings.TASKS = DATABASE_TASKS
    wallet.track(invitation)
    _register(invitation)
    invitation.table_number = '20'
    invitation.save()
    with mock.patch.object(wallet, '_push_apple', return_value={'push-token-1'}):
        jobs.refresh_wallet_passes.call(invitation_ids=[str(invitation.id)])
    from django_tasks.backends.database.models import DBTaskResult
    queued = DBTaskResult.objects.get(task_path=jobs.refresh_wallet_passes.module_path)
    assert queued.args_kwargs['kwargs']['attempt'] == 1
    assert queued.run_after is not None

    # Once delivered, no further retry is queued.
    queued.delete()
    with mock.patch.object(wallet, '_push_apple', return_value=set()):
        jobs.refresh_wallet_passes.call(invitation_ids=[str(invitation.id)], attempt=1)
    assert not DBTaskResult.objects.exists()


def test_google_updates_clear_removed_fields(google_on, invitation, event):
    wallet.track(invitation, google=True)
    invitation.seat_number = ''
    invitation.save()
    event.venue_name = ''
    event.venue_address = ''
    event.start_time = None
    event.save()
    session = mock.Mock()
    session.patch.return_value = mock.Mock(status_code=200)
    with mock.patch.object(wallet, '_google_session', return_value=session):
        wallet.refresh(event_id=event.id)
    bodies = {call.args[0].split('/')[-2]: call.kwargs['json'] for call in session.patch.call_args_list}
    assert bodies['eventTicketObject']['seatInfo'] is None
    assert bodies['eventTicketClass']['venue'] is None
    # The date is still set (no start time means midnight), so it is sent, not cleared.
    assert bodies['eventTicketClass']['dateTime']['start'].startswith('2027-02-14')
    # The save link (an insert) never carries nulls.
    from google.auth import jwt
    url = wallet.google_save_url(invitation)
    claims = jwt.decode(url[len(wallet.GOOGLE_SAVE_URL):], verify=False)
    assert 'seatInfo' not in claims['payload']['eventTicketObjects'][0]
    assert 'venue' not in claims['payload']['eventTicketClasses'][0]


# ── Google ────────────────────────────────────────────────────


def test_google_save_link_carries_the_pass(google_on, invitation):
    from google.auth import jwt

    response = APIClient().get(f'/api/invitations/{invitation.id}/wallet/google/')
    assert response.status_code == 200
    url = response.json()['url']
    assert url.startswith(wallet.GOOGLE_SAVE_URL)

    claims = jwt.decode(url[len(wallet.GOOGLE_SAVE_URL):], verify=False)
    assert claims['iss'] == google_on['client_email']
    assert claims['typ'] == 'savetowallet'
    assert claims['origins'] == ['https://bidden.test']
    ticket_class = claims['payload']['eventTicketClasses'][0]
    ticket = claims['payload']['eventTicketObjects'][0]
    assert ticket_class['id'] == f'3388000000012345678.ev_{invitation.event_id.hex}'
    assert ticket_class['eventName']['defaultValue']['value'] == 'Ada & Tolu'
    assert ticket_class['dateTime']['start'] == '2027-02-14T16:00:00+01:00'
    assert ticket['id'] == f'3388000000012345678.inv_{invitation.id.hex}'
    assert ticket['classId'] == ticket_class['id']
    assert ticket['barcode'] == {'type': 'QR_CODE', 'value': invitation.get_security_checkin_url()}
    assert ticket['ticketHolderName'] == 'Bayo Ade'
    assert ticket['seatInfo']['seat']['defaultValue']['value'] == '3'
    modules = {m['id']: m['body'] for m in ticket['textModulesData']}
    assert modules['table'] == '7' and modules['admits'] == '2 people'

    assert WalletPass.objects.get(invitation=invitation).google_requested is True


def test_google_passes_are_patched_when_they_change(google_on, invitation, event):
    other = Invitation(event=event, name='Kemi', party_size=1)
    other._skip_image_generation = True
    other.save()
    wallet.track(invitation, google=True)
    wallet.track(other, google=True)

    session = mock.Mock()
    session.patch.side_effect = lambda url, **kw: mock.Mock(status_code=404 if 'inv_' + other.id.hex in url else 200)
    event.date = '2027-03-01'
    event.save()
    with mock.patch.object(wallet, '_google_session', return_value=session):
        assert wallet.refresh(event_id=event.id) == 2

    urls = [call.args[0] for call in session.patch.call_args_list]
    class_urls = [u for u in urls if '/eventTicketClass/' in u]
    assert len(class_urls) == 1  # the event's class is updated once
    assert sum('/eventTicketObject/' in u for u in urls) == 2
    class_body = session.patch.call_args_list[urls.index(class_urls[0])].kwargs['json']
    assert 'reviewStatus' not in class_body
    assert class_body['dateTime']['start'].startswith('2027-03-01')
