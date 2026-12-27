"""
Minimal Paystack client: start a checkout, confirm a transaction, and
check webhook signatures. https://paystack.com/docs/api/

Amounts are in kobo (₦1 = 100 kobo). Only the secret key is used, and only
on the server.
"""

import hashlib
import hmac
import logging

import requests
from django.conf import settings

logger = logging.getLogger(__name__)

TIMEOUT_SECONDS = 15


class PaystackError(Exception):
    """Paystack is not configured, unreachable, or rejected the request."""


def is_configured() -> bool:
    return bool(settings.PAYSTACK_SECRET_KEY)


def _request(method: str, path: str, **kwargs) -> dict:
    if not is_configured():
        raise PaystackError('Paystack is not configured (PAYSTACK_SECRET_KEY is missing).')
    try:
        response = requests.request(
            method,
            f"{settings.PAYSTACK_BASE_URL}{path}",
            headers={'Authorization': f'Bearer {settings.PAYSTACK_SECRET_KEY}'},
            timeout=TIMEOUT_SECONDS,
            **kwargs,
        )
    except requests.RequestException as exc:
        logger.warning('Paystack %s %s failed: %s', method, path, exc)
        raise PaystackError('Could not reach Paystack. Please try again.') from exc

    try:
        body = response.json()
    except ValueError as exc:
        raise PaystackError(f'Unexpected response from Paystack (HTTP {response.status_code}).') from exc

    if response.status_code >= 400 or not body.get('status'):
        message = body.get('message') or f'HTTP {response.status_code}'
        logger.warning('Paystack %s %s rejected: %s', method, path, message)
        raise PaystackError(message)
    return body.get('data') or {}


def initialize_transaction(*, email: str, amount_kobo: int, reference: str,
                           callback_url: str, metadata: dict) -> dict:
    """Start a checkout. Returns data with `authorization_url` to send the customer to."""
    return _request('POST', '/transaction/initialize', json={
        'email': email,
        'amount': amount_kobo,
        'currency': 'NGN',
        'reference': reference,
        'callback_url': callback_url,
        'metadata': metadata,
    })


def verify_transaction(reference: str) -> dict:
    """Fetch a transaction's current state from Paystack."""
    return _request('GET', f'/transaction/verify/{requests.utils.quote(reference, safe="")}')


def is_valid_webhook_signature(raw_body: bytes, signature: str | None) -> bool:
    """Paystack signs webhook bodies with HMAC-SHA512 using the secret key."""
    if not signature or not is_configured():
        return False
    expected = hmac.new(
        settings.PAYSTACK_SECRET_KEY.encode(), raw_body, hashlib.sha512,
    ).hexdigest()
    return hmac.compare_digest(expected, signature)
