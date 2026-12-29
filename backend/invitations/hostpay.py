"""Money guests pay to hosts in the app (aso-ebi, gifts).

Each host's bank account is held by Paystack as a subaccount, so a checkout
settles the amount straight to the host's bank. The payer adds bidden's fee on
top, and bidden's share also bears Paystack's own fee. bidden never holds the
host's money. Everything here stays off until HOST_PAYMENTS_ONLINE is set.
"""

from __future__ import annotations

import math

from django.conf import settings
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from . import paystack
from .members import _display_name
from .models import PayoutAccount


def _error(detail: str, code: str, http_status=status.HTTP_400_BAD_REQUEST) -> Response:
    return Response({'detail': detail, 'code': code}, status=http_status)


def online_switched_on() -> bool:
    return bool(settings.HOST_PAYMENTS_ONLINE) and paystack.is_configured()


def payout_account_for(user) -> PayoutAccount | None:
    return PayoutAccount.objects.filter(user=user).first()


def payout_ready(user) -> bool:
    account = payout_account_for(user)
    return bool(account and account.is_ready)


def fee_for(amount_kobo: int) -> int:
    """bidden's fee for an in-app payment, paid on top by the payer."""
    if amount_kobo <= 0:
        return 0
    percent = math.ceil(amount_kobo * settings.HOST_PAYMENTS_FEE_PERCENT / 100)
    return percent + settings.HOST_PAYMENTS_FEE_FLAT_KOBO


def fee_settings() -> dict:
    return {
        'fee_percent': settings.HOST_PAYMENTS_FEE_PERCENT,
        'fee_flat_kobo': settings.HOST_PAYMENTS_FEE_FLAT_KOBO,
    }


def _mask(number: str) -> str:
    return f"······{number[-4:]}" if number else ''


def payout_payload(account: PayoutAccount | None) -> dict:
    return {
        'switched_on': online_switched_on(),
        'account': None if account is None else {
            'bank_code': account.bank_code,
            'bank_name': account.bank_name,
            'account_number': _mask(account.account_number),
            'account_name': account.account_name,
            'ready': account.is_ready,
        },
    }


@api_view(['GET', 'PUT'])
@permission_classes([IsAuthenticated])
def payout_account(request):
    """GET / PUT {bank_code, account_number} /api/payout-account/"""
    account = payout_account_for(request.user)
    if request.method == 'GET':
        return Response(payout_payload(account))
    if not online_switched_on():
        return _error('Paying in the app is not available yet.', 'online_payments_off', status.HTTP_503_SERVICE_UNAVAILABLE)
    bank_code = str(request.data.get('bank_code') or '').strip()
    account_number = str(request.data.get('account_number') or '').strip()
    if not bank_code:
        return _error('Choose your bank.', 'bank_required')
    if not (account_number.isdigit() and len(account_number) == 10):
        return _error('Enter the 10-digit account number (NUBAN).', 'invalid_account_number')
    try:
        banks = {bank['code']: bank['name'] for bank in paystack.list_banks()}
        if bank_code not in banks:
            return _error('Choose your bank.', 'bank_required')
        account_name = paystack.resolve_account(account_number, bank_code)
        if not account_name:
            return _error('We could not find that account. Check the number and bank.', 'account_not_found')
        business_name = _display_name(request.user) or account_name
        if account and account.subaccount_code:
            code = paystack.update_subaccount(
                account.subaccount_code, business_name=business_name, bank_code=bank_code, account_number=account_number,
            )
        else:
            code = paystack.create_subaccount(business_name=business_name, bank_code=bank_code, account_number=account_number)
    except paystack.PaystackError as exc:
        return _error(f'Could not check that account: {exc}', 'paystack_error', status.HTTP_502_BAD_GATEWAY)
    account, _ = PayoutAccount.objects.update_or_create(user=request.user, defaults={
        'bank_code': bank_code,
        'bank_name': banks[bank_code],
        'account_number': account_number,
        'account_name': account_name,
        'subaccount_code': code,
    })
    return Response(payout_payload(account))


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def payout_banks(request):
    """GET /api/payout-account/banks/"""
    if not online_switched_on():
        return Response([])
    try:
        return Response(paystack.list_banks())
    except paystack.PaystackError as exc:
        return _error(f'Could not load banks: {exc}', 'paystack_error', status.HTTP_502_BAD_GATEWAY)
