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
                           callback_url: str, metadata: dict, subaccount: str = '',
                           transaction_charge_kobo: int | None = None) -> dict:
    """Start a checkout. Returns data with `authorization_url` to send the customer to.

    With `subaccount`, Paystack settles the payment to that subaccount (the
    host's bank) except `transaction_charge_kobo`, which stays with bidden.
    bidden's share also bears Paystack's own fee.
    """
    payload = {
        'email': email,
        'amount': amount_kobo,
        'currency': 'NGN',
        'reference': reference,
        'callback_url': callback_url,
        'metadata': metadata,
    }
    if subaccount:
        payload['subaccount'] = subaccount
        payload['bearer'] = 'account'
        if transaction_charge_kobo is not None:
            payload['transaction_charge'] = transaction_charge_kobo
    return _request('POST', '/transaction/initialize', json=payload)


def list_banks() -> list[dict]:
    """Nigerian banks Paystack can pay into: [{name, code}, ...]."""
    data = _request('GET', '/bank', params={'country': 'nigeria', 'currency': 'NGN', 'perPage': 100})
    banks = data if isinstance(data, list) else []
    return [{'name': bank.get('name', ''), 'code': bank.get('code', '')} for bank in banks if bank.get('active', True)]


def resolve_account(account_number: str, bank_code: str) -> str:
    """The account holder's name, as the bank has it."""
    data = _request('GET', '/bank/resolve', params={'account_number': account_number, 'bank_code': bank_code})
    return (data.get('account_name') or '').strip()


def create_subaccount(*, business_name: str, bank_code: str, account_number: str) -> str:
    """Register the host's bank account with Paystack. Returns the subaccount code."""
    data = _request('POST', '/subaccount', json={
        'business_name': business_name[:100],
        'settlement_bank': bank_code,
        'account_number': account_number,
        # Ignored when each checkout sets transaction_charge; required by Paystack.
        'percentage_charge': 0,
    })
    return data.get('subaccount_code') or ''


def update_subaccount(code: str, *, business_name: str, bank_code: str, account_number: str) -> str:
    data = _request('PUT', f'/subaccount/{requests.utils.quote(code, safe="")}', json={
        'business_name': business_name[:100],
        'settlement_bank': bank_code,
        'account_number': account_number,
    })
    return data.get('subaccount_code') or code


def verify_transaction(reference: str) -> dict:
    """Fetch a transaction's current state from Paystack."""
    return _request('GET', f'/transaction/verify/{requests.utils.quote(reference, safe="")}')


def create_refund(*, transaction: str, amount_kobo: int, note: str) -> dict:
    """Refund all or part of a transaction (its reference or id). Paystack
    answers with the refund, usually still pending; a webhook follows."""
    return _request('POST', '/refund', json={
        'transaction': transaction, 'amount': amount_kobo, 'merchant_note': note[:300],
    })


def fetch_refund(refund_id: str) -> dict:
    return _request('GET', f'/refund/{requests.utils.quote(refund_id, safe="")}')


def is_valid_webhook_signature(raw_body: bytes, signature: str | None) -> bool:
    """Paystack signs webhook bodies with HMAC-SHA512 using the secret key."""
    if not signature or not is_configured():
        return False
    expected = hmac.new(
        settings.PAYSTACK_SECRET_KEY.encode(), raw_body, hashlib.sha512,
    ).hexdigest()
    return hmac.compare_digest(expected, signature)
