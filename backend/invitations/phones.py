"""Guest phone numbers, stored in international (E.164) format: +2348031234567.

Hosts type numbers the way they say them: 0803 123 4567, 803-123-4567,
2348031234567. Numbers without a country code are read as Nigerian.
"""

from __future__ import annotations

import phonenumbers

DEFAULT_REGION = 'NG'


class InvalidPhoneNumber(ValueError):
    pass


def normalize_phone(raw: str | None, region: str = DEFAULT_REGION) -> str:
    """Returns the number as +<country><number>, or '' for a blank entry.

    Raises InvalidPhoneNumber when it can't be a real phone number.
    """
    value = (raw or '').strip()
    if not value:
        return ''
    # "234803…" without a plus: read it as international, not as a local number.
    digits = ''.join(ch for ch in value if ch.isdigit())
    if not value.startswith('+') and value.startswith('00'):
        value = '+' + digits[2:]
    elif not value.startswith('+') and digits.startswith('234') and len(digits) == 13:
        value = '+' + digits
    try:
        parsed = phonenumbers.parse(value, region)
    except phonenumbers.NumberParseException as exc:
        raise InvalidPhoneNumber(f'"{raw}" is not a phone number.') from exc
    if not phonenumbers.is_valid_number(parsed):
        raise InvalidPhoneNumber(f'"{raw}" is not a valid phone number.')
    return phonenumbers.format_number(parsed, phonenumbers.PhoneNumberFormat.E164)


def try_normalize_phone(raw: str | None, region: str = DEFAULT_REGION) -> str | None:
    """Like normalize_phone, but returns None instead of raising."""
    try:
        return normalize_phone(raw, region)
    except InvalidPhoneNumber:
        return None


def digits_only(phone: str | None) -> str:
    """For wa.me links and Termii, which want 2348031234567 with no plus.

    Old rows that couldn't be converted are passed through as they are.
    """
    normalized = try_normalize_phone(phone) or (phone or '')
    return ''.join(ch for ch in normalized if ch.isdigit())
