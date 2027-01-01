"""Emails staff when the Twilio balance runs low.

WhatsApp messages stop when the balance is used up, including ones hosts have
paid for. The scheduler checks every few minutes, as one big event can use most
of it in a single send.

One email goes out when the balance drops below TWILIO_LOW_BALANCE, another when
a quarter of that is left, and another when it is used up. The last two repeat
daily until someone tops up.
"""

from __future__ import annotations

import logging
from datetime import timedelta
from decimal import Decimal, InvalidOperation

import requests
from django.conf import settings
from django.core.mail import send_mail
from django.utils import timezone

from .models import BalanceAlert

logger = logging.getLogger(__name__)

DEFAULT_LOW = Decimal('20')
LEVELS = [BalanceAlert.Level.LOW, BalanceAlert.Level.URGENT, BalanceAlert.Level.EMPTY]  # mild to worst
REPEAT_AFTER = timedelta(hours=23)  # a little under a day, so the time doesn't drift later
INVITE_COST_USD = Decimal('0.0566')  # Meta's charge for an invitation in Nigeria, plus Twilio's fee
TIMEOUT_SECONDS = 15


def _low_balance() -> Decimal:
    try:
        amount = Decimal(settings.TWILIO_LOW_BALANCE)
    except InvalidOperation:
        amount = Decimal('NaN')
    if amount.is_finite() and amount > 0:
        return amount
    logger.error('TWILIO_LOW_BALANCE must be a number above 0, like 20. Using %s.', DEFAULT_LOW)
    return DEFAULT_LOW


def twilio_balance() -> tuple[Decimal, str] | None:
    """The account's balance and currency, or None if Twilio didn't say."""
    try:
        response = requests.get(
            f'https://api.twilio.com/2010-04-01/Accounts/{settings.TWILIO_ACCOUNT_SID}/Balance.json',
            auth=(settings.TWILIO_ACCOUNT_SID, settings.TWILIO_AUTH_TOKEN),
            timeout=TIMEOUT_SECONDS,
        )
        if response.status_code != 200:
            logger.error('Could not read the Twilio balance (HTTP %s).', response.status_code)
            return None
        body = response.json()
        balance = Decimal(str(body['balance']))
        if not balance.is_finite():
            raise ValueError('not a number')
        return balance, str(body.get('currency') or 'USD')
    except requests.RequestException as exc:
        logger.warning('Could not reach Twilio for the balance: %s', type(exc).__name__)  # exc holds the account SID
    except (ValueError, KeyError, TypeError, AttributeError, InvalidOperation):
        logger.error('Twilio sent a balance we could not read.')
    return None


def _email(balance: Decimal, currency: str, level: str) -> tuple[str, str]:
    amount = f'${balance:,.2f}' if currency == 'USD' else f'{balance:,.2f} {currency}'
    if level == BalanceAlert.Level.EMPTY:
        subject = 'Twilio balance used up: WhatsApp messages are failing'
        left = 'WhatsApp invitations and reminders will fail until you top up.'
    else:
        subject = f'{"Urgent: " if level == BalanceAlert.Level.URGENT else ""}Twilio balance is low ({amount})'
        left = 'When it runs out, WhatsApp invitations and reminders will fail, including ones hosts have paid for.'
        if currency == 'USD':
            left = f'That is enough for about {int(balance / INVITE_COST_USD):,} invitations. {left}'
    repeat = (
        'You will get another warning if it drops much further.'
        if level == BalanceAlert.Level.LOW else 'You will get this email every day until you top up.'
    )
    return subject, (
        f'Hi,\n\nYour Twilio balance is {amount}. {left}\n\n'
        f'Top up in the Twilio Console, under Billing: https://console.twilio.com\n\n{repeat}'
    )


def check_twilio_balance() -> bool:
    """Email a warning if one is due. Returns whether it was sent."""
    if settings.WHATSAPP_PROVIDER != 'twilio' or not (settings.TWILIO_ACCOUNT_SID and settings.TWILIO_AUTH_TOKEN):
        return False
    found = twilio_balance()
    if found is None:
        return False
    balance, currency = found
    low = _low_balance()
    alerts = BalanceAlert.objects.filter(provider='twilio')
    if balance >= low:
        alerts.delete()  # topped up: the next drop warns again
        return False

    if balance <= 0:
        level = BalanceAlert.Level.EMPTY
    else:
        level = BalanceAlert.Level.URGENT if balance < low / 4 else BalanceAlert.Level.LOW
    now = timezone.now()
    last = alerts.first()
    if last is not None:
        if LEVELS.index(level) < LEVELS.index(last.level):
            alerts.update(level=level)  # a small top-up: warn again if it drops back
            last.level = level
        repeat = level != BalanceAlert.Level.LOW and now - last.sent_at >= REPEAT_AFTER
        if last.level == level and not repeat:
            return False

    if not settings.ALERT_EMAILS:
        logger.warning('The Twilio balance is low, but ALERT_EMAILS is empty, so nobody was told.')
        return False
    subject, message = _email(balance, currency, level)
    try:
        send_mail(subject, message, settings.DEFAULT_FROM_EMAIL, settings.ALERT_EMAILS, fail_silently=False)
    except Exception:  # noqa: BLE001 - a mail outage must not stop the scheduler; it tries again next time
        logger.exception('Could not send the low balance warning.')
        return False
    BalanceAlert.objects.update_or_create(provider='twilio', defaults={'level': level, 'sent_at': now})
    return True
