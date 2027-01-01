"""Fill in a host's invite message for one guest.

Hosts were shown {{name}}-style placeholders while the senders replaced
{name}, so both forms are accepted.
"""

from __future__ import annotations

import re

DEFAULT_WHATSAPP_TEMPLATE = "{{name}} invited you! 🎉\nView your invitation: {{link}}"

_PLACEHOLDER = re.compile(r'\{\{\s*(\w+)\s*\}\}|\{(\w+)\}')


def render(template: str, invitation, *, brand_name: str = '', default: str = DEFAULT_WHATSAPP_TEMPLATE,
           max_name: int | None = None) -> str:
    """Replace {{name}}, {{event}}, {{link}}, {{seat_number}}, {{tag}} and
    {{brand_name}} (or the single-brace forms). Unknown placeholders stay as typed.
    `max_name` cuts longer guest and event names."""
    message = (template or '').strip() or default
    event = getattr(invitation, 'event', None)
    values = {
        'name': (invitation.name or '')[:max_name],
        'event': (getattr(event, 'name', '') or '')[:max_name],
        'link': invitation.get_invitation_url(),
        'seat_number': invitation.seat_number or '',
        'tag': invitation.tag or '',
        'brand_name': brand_name or '',
    }

    def replace(match: re.Match) -> str:
        key = match.group(1) or match.group(2)
        return values[key] if key in values else match.group(0)

    return _PLACEHOLDER.sub(replace, message)
