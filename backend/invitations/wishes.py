"""The wishes guestbook: a message from each guest, kept for the hosts.

- One wish per invitation. It is signed with the name on the invitation, so
  nobody can write as somebody else, and the guest can change or delete it.
- Guests read each other's wishes; hosts can hide or delete any of them, or
  check each one before it shows (Event.wishes_mode).
- It works before and after the event, and for guests who can't make it.

Guests never see each other's invitation ids: those open an entry pass.
"""

from __future__ import annotations

import csv
import re
from datetime import datetime, timedelta, timezone

from django.db import transaction
from django.db.models import Q
from django.http import HttpResponse
from rest_framework import serializers, status
from rest_framework.generics import get_object_or_404
from rest_framework.response import Response

from .asoebi import _safe_cell
from .models import Event, Invitation, Wish

PAGE_SIZE = 30
EPOCH = datetime(1970, 1, 1, tzinfo=timezone.utc)


class WishMessageSerializer(serializers.Serializer):
    message = serializers.CharField(
        max_length=Wish.MAX_LENGTH,
        error_messages={
            'blank': 'Write a message first.',
            'required': 'Write a message first.',
            'max_length': 'Keep your message under {max_length} characters.',
        },
    )

    def validate_message(self, value):
        return re.sub(r'\n{3,}', '\n\n', value.replace('\r\n', '\n'))


class WishStateSerializer(serializers.Serializer):
    state = serializers.ChoiceField(choices=[Wish.State.SHOWN, Wish.State.HIDDEN])


def showing(event: Event) -> Q:
    """Which of the event's wishes other guests can read."""
    if event.wishes_mode == Event.WishesMode.OFF:
        return Q(pk__in=[])
    if event.wishes_mode == Event.WishesMode.REVIEW:
        return Q(state=Wish.State.SHOWN)
    return ~Q(state=Wish.State.HIDDEN)


def _is_showing(event: Event, wish: Wish) -> bool:
    if event.wishes_mode == Event.WishesMode.OFF:
        return False
    if event.wishes_mode == Event.WishesMode.REVIEW:
        return wish.state == Wish.State.SHOWN
    return wish.state != Wish.State.HIDDEN


def _payload(wish: Wish) -> dict:
    return {
        'id': str(wish.id),
        'name': wish.signed_by,
        'message': wish.message,
        'created_at': wish.created_at,
    }


def _mine(event: Event, wish: Wish | None) -> dict | None:
    if wish is None:
        return None
    return {
        **_payload(wish),
        'showing': _is_showing(event, wish),
        'waiting': event.wishes_mode == Event.WishesMode.REVIEW and wish.state == Wish.State.NEW,
    }


def _host_payload(event: Event, wish: Wish) -> dict:
    return {**_payload(wish), 'state': wish.state, 'showing': _is_showing(event, wish)}


def _page(request, queryset) -> tuple[list[Wish], str | None]:
    """One page, newest first, and where the next one starts (?before=), if any.

    Counted by time, not page number: new wishes, or a host approving the ones on
    screen, would shift numbered pages and skip some."""
    before = request.query_params.get('before')
    if before:
        try:
            queryset = queryset.filter(created_at__lt=EPOCH + timedelta(microseconds=int(before)))
        except (ValueError, OverflowError):
            pass
    rows = list(queryset[:PAGE_SIZE + 1])
    if len(rows) <= PAGE_SIZE:
        return rows, None
    rows = rows[:PAGE_SIZE]
    return rows, str((rows[-1].created_at - EPOCH) // timedelta(microseconds=1))


# ── Guests (the invitation link is their key) ──────────────────


def guest_wishes(request, invitation_id):
    """GET, PUT or DELETE /api/invitations/{id}/wishes/"""
    invitation = get_object_or_404(Invitation.objects.select_related('event'), pk=invitation_id)
    event = invitation.event
    if request.method == 'PUT':
        return _write(request, invitation)
    if request.method == 'DELETE':
        # Allowed even when the guestbook is off: it is their own message.
        Wish.objects.filter(invitation=invitation).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    shown = event.wishes.filter(showing(event)).select_related('invitation')
    # The guest's own wish has its own place on the page.
    rows, older = _page(request, shown.exclude(invitation__isnull=False, invitation=invitation))
    return Response({
        'mode': event.wishes_mode,
        'count': shown.count(),
        'mine': _mine(event, Wish.objects.filter(invitation=invitation).select_related('invitation').first()),
        'results': [_payload(w) for w in rows],
        'older': older,
    })


def _write(request, invitation: Invitation) -> Response:
    event = invitation.event
    if event.wishes_mode == Event.WishesMode.OFF:
        return Response({'detail': 'The host has closed the guestbook.', 'code': 'wishes_off'},
                        status=status.HTTP_403_FORBIDDEN)
    serializer = WishMessageSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    message = serializer.validated_data['message']

    with transaction.atomic():
        # Two taps on "Send" must not make two wishes.
        Invitation.objects.select_for_update().get(pk=invitation.pk)
        wish = Wish.objects.select_for_update().filter(invitation=invitation).first()
        created = wish is None
        if created:
            wish = Wish(event=event, invitation=invitation)
        if wish.message != message:
            wish.message = message
            # New words need a new look from hosts who check first. Hidden stays hidden.
            if wish.state == Wish.State.SHOWN:
                wish.state = Wish.State.NEW
        wish.name = invitation.name
        wish.save()
    return Response(_mine(event, wish), status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)


# ── Hosts (role checked by EventViewSet) ───────────────────────


def host_list(request, event: Event) -> Response:
    """GET /api/events/{id}/wishes/ — every wish, whatever its state. ?waiting=1
    gives only the ones a host hasn't checked."""
    wishes = event.wishes.select_related('invitation')
    waiting = wishes.filter(state=Wish.State.NEW)
    rows, older = _page(request, waiting if request.query_params.get('waiting') else wishes)
    return Response({
        'mode': event.wishes_mode,
        'count': wishes.count(),
        'waiting': waiting.count() if event.wishes_mode == Event.WishesMode.REVIEW else 0,
        'results': [_host_payload(event, w) for w in rows],
        'older': older,
    })


def host_detail(request, event: Event, wish_id) -> Response:
    """PATCH {state} or DELETE /api/events/{id}/wishes/{wish_id}/"""
    wish = get_object_or_404(event.wishes.select_related('invitation'), pk=wish_id)
    if request.method == 'DELETE':
        wish.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
    serializer = WishStateSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    wish.state = serializer.validated_data['state']
    wish.save(update_fields=['state', 'updated_at'])
    return Response(_host_payload(event, wish))


def host_export(event: Event) -> HttpResponse:
    """GET /api/events/{id}/wishes/export/ — a keepsake copy as a spreadsheet."""
    response = HttpResponse(content_type='text/csv; charset=utf-8')
    response['Content-Disposition'] = 'attachment; filename="wishes.csv"'
    response.write('\ufeff')  # so Excel reads ẹ, ọ and emoji properly
    writer = csv.writer(response)
    writer.writerow(['Name', 'Message', 'Date', 'Guests can see it'])
    for wish in event.wishes.select_related('invitation'):
        writer.writerow([
            _safe_cell(wish.signed_by), _safe_cell(wish.message),
            wish.created_at.strftime('%Y-%m-%d'), 'Yes' if _is_showing(event, wish) else 'No',
        ])
    return response
