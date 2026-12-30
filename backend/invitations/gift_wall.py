"""The live gift wall (workplan C2): gifts on a screen at the venue as they come in.

A gift is on the wall only when all of these hold:
- the hosts turned the wall on (never for a celebration of life);
- the sender ticked "show my name and message on the screen";
- the money was received;
- the hosts haven't hidden it, or have approved it when they check each one first.

Amounts show only if the sender also asked for that. The screen's address holds
a secret key, separate from the gift page's link, and the hosts can change it.
The wall gets its own ids for gifts: a gift's real id opens the sender's receipt.
"""

from __future__ import annotations

import secrets

from django.db.models import Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.crypto import salted_hmac
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from .models import Gift, GiftPage

WALL_SIZE = 40  # newest gifts sent to the screen


def new_key() -> str:
    return secrets.token_urlsafe(18)


def _is_remembrance(page: GiftPage) -> bool:
    from .gifts import is_remembrance  # gifts imports this module
    return is_remembrance({'celebration': page.celebration, 'event': page.event})


def is_live(page: GiftPage) -> bool:
    return page.wall_on and not _is_remembrance(page)


def on_wall(page: GiftPage):
    """The gifts the screen may show, newest first."""
    gifts = page.gifts.filter(status=Gift.Status.RECEIVED, wall_consent_at__isnull=False)
    if page.wall_review:
        gifts = gifts.filter(wall_state=Gift.WallState.SHOWN)
    else:
        gifts = gifts.exclude(wall_state=Gift.WallState.HIDDEN)
    return gifts.order_by('-received_at', '-created_at')


def ask_consent(gift: Gift, *, show: bool, show_amount: bool) -> None:
    """Save the sender's choice. Saying yes again keeps the first date."""
    gift.wall_consent_at = (gift.wall_consent_at or timezone.now()) if show else None
    gift.wall_show_amount = show and show_amount
    gift.save(update_fields=['wall_consent_at', 'wall_show_amount', 'updated_at'])


def host_payload(page: GiftPage) -> dict:
    """The wall as its hosts see it, inside page_payload."""
    waiting = 0
    if page.wall_review:
        waiting = page.gifts.filter(
            status=Gift.Status.RECEIVED, wall_consent_at__isnull=False, wall_state=Gift.WallState.AUTO,
        ).count()
    return {
        'available': not _is_remembrance(page),
        'on': is_live(page),
        'review': page.wall_review,
        'key': page.wall_key if page.wall_on else '',
        'showing': on_wall(page).count(),
        'waiting': waiting,
    }


def giver_payload(gift: Gift) -> dict:
    """The sender's own choice, inside public_gift_payload."""
    return {
        'available': is_live(gift.gift_page) and gift.status != Gift.Status.CANCELLED,
        'show': gift.wall_consent_at is not None,
        'show_amount': gift.wall_show_amount,
    }


def update_wall(page: GiftPage, data) -> Response | None:
    """PATCH /api/gift-pages/{id}/wall/ {on?, review?, new_link?}. Returns a problem, or None."""
    fields = ['updated_at']
    if 'on' in data:
        page.wall_on = data['on'] in (True, 'true', 1)
        if page.wall_on and _is_remembrance(page):
            return Response(
                {'detail': 'The gift wall is not available for a celebration of life.', 'code': 'not_available'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        fields.append('wall_on')
    if 'review' in data:
        page.wall_review = data['review'] in (True, 'true', 1)
        fields.append('wall_review')
    if (page.wall_on and not page.wall_key) or data.get('new_link') in (True, 'true', 1):
        page.wall_key = new_key()
        fields.append('wall_key')
    page.save(update_fields=fields)
    return None


@api_view(['GET'])
@permission_classes([AllowAny])
def public_wall(request, key):
    """GET /api/gift-wall/{key}/ — what the screen at the venue shows."""
    from .asoebi import _target_payload

    page = get_object_or_404(
        GiftPage.objects.select_related('celebration__owner', 'event__owner'), Q(wall_key=key) & ~Q(wall_key=''),
    )
    if not is_live(page):
        return Response({'detail': 'This gift wall is off.', 'code': 'off'}, status=status.HTTP_404_NOT_FOUND)
    gifts = on_wall(page)
    return Response({
        'gift_page': str(page.id),
        'is_open': page.is_open,
        'target': _target_payload(page),
        'count': gifts.count(),
        'gifts': [
            {
                'id': salted_hmac('invitations.gift-wall', str(gift.pk)).hexdigest()[:20],
                'name': gift.giver_name,
                'message': gift.message,
                'amount_kobo': gift.amount_kobo if gift.wall_show_amount else None,
                'item': gift.item.name if gift.item_id else None,
                'received_at': gift.received_at,
            }
            for gift in gifts.select_related('item')[:WALL_SIZE]
        ],
    })
