"""Nigeria Data Protection Act (NDPA) pieces, and the email verification rule.

- Hosts confirm, once per event, that they may share their guests' details.
- Guests can remove their own details from their invitation page.
- Messages the app sends (WhatsApp/SMS) need a verified email; everything
  else works before verifying.
"""
from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework import status
from rest_framework.response import Response

from .models import AsoEbiOrder, EventPhoto, Gift, Invitation, MessageLog
from .stored_files import delete_when_committed

GUEST_CONSENT_TEXT = (
    'I have my guests’ permission to share their names and phone numbers with bidden '
    'so it can send their invitations.'
)


def email_verified(user) -> bool:
    profile = getattr(user, 'profile', None)
    return bool(profile is None or profile.email_verified)


def unverified_response():
    return Response(
        {'detail': 'Verify your email address to send invitations.', 'code': 'email_unverified'},
        status=status.HTTP_403_FORBIDDEN,
    )


def consent_required_response():
    return Response(
        {'detail': 'Confirm you have your guests’ permission before adding them.',
         'code': 'guest_consent_required', 'consent_text': GUEST_CONSENT_TEXT},
        status=status.HTTP_400_BAD_REQUEST,
    )


def record_guest_consent(event, user):
    if event.guest_consent_at is None:
        event.guest_consent_at = timezone.now()
        event.guest_consent_by = user
        event.save(update_fields=['guest_consent_at', 'guest_consent_by'])


def _erase_gifts_and_orders(linked, targets, phones) -> None:
    """Clear contact details on gifts and aso-ebi orders this guest made: gifts
    given from their link (`linked`), and anything at these events or
    celebrations under one of their numbers. The name and amount stay, as the
    host's record of the money."""
    events, celebrations = targets
    phones = [phone for phone in phones if phone]
    Gift.objects.filter(
        linked
        | (Q(giver_phone__in=phones) & (
            Q(gift_page__event__in=events) | Q(gift_page__celebration__in=celebrations)))
    ).update(giver_phone='', giver_email='', message='')
    AsoEbiOrder.objects.filter(
        Q(aso_ebi__event__in=events) | Q(aso_ebi__celebration__in=celebrations),
        buyer_phone__in=phones,
    ).update(buyer_phone='', buyer_email='', note='')


def _erase_photos(photos) -> None:
    files = [('default', name) for name in photos.values_list('image', flat=True) if name]
    photos.delete()
    delete_when_committed(files)


@transaction.atomic
def remove_guest_details(invitation: Invitation) -> Invitation:
    """Erase what a guest told us or the host uploaded about them, except their
    name (the gate needs it) and the counts the host has already seen."""
    celebration = invitation.event.celebration_id
    _erase_gifts_and_orders(
        Q(invitation=invitation),
        ([invitation.event_id], [celebration] if celebration else []),
        [invitation.phone_number],
    )
    _erase_photos(EventPhoto.objects.filter(uploaded_by=invitation))
    invitation.phone_number = None
    invitation.meal_preference = ''
    invitation.allergies = ''
    invitation.allergies_consent_at = None
    invitation.rsvp_note = ''
    invitation.needs_parking = False
    invitation.needs_hotel_info = False
    invitation.details_removed_at = timezone.now()
    invitation.save(update_fields=[
        'phone_number', 'meal_preference', 'allergies', 'allergies_consent_at', 'rsvp_note',
        'needs_parking', 'needs_hotel_info', 'details_removed_at', 'updated_at',
    ])
    # Message history keeps the outcome but not the number.
    MessageLog.objects.filter(invitation=invitation).update(to='', fallback_text='')
    return invitation


@transaction.atomic
def remove_celebration_guest_details(guest) -> None:
    """A celebration guest is one person across several events: erase their number
    from the shared guest and from every one of their invitations."""
    _erase_gifts_and_orders(
        Q(celebration_guest=guest),
        (list(guest.celebration.events.values_list('pk', flat=True)), [guest.celebration_id]),
        [guest.phone_number],
    )
    guest.phone_number = ''
    guest.details_removed_at = guest.details_removed_at or timezone.now()
    guest.save(update_fields=['phone_number', 'details_removed_at'])
    for invitation in guest.invitations.select_related('event'):
        remove_guest_details(invitation)
