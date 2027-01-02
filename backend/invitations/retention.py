"""Erasing guests' details once their event is long past (NDPA storage limit).

Off unless GUEST_DATA_RETENTION_MONTHS is set, because erasing can't be undone.
Names, RSVP answers, head counts, gate arrivals, gift messages, wishes and photos stay
as the host's record of the event.
"""
import calendar
from datetime import date

from django.conf import settings
from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from .models import AsoEbiOrder, Celebration, CelebrationGuest, Event, Gift, Invitation, MessageLog


def months_before(day: date, months: int) -> date:
    index = day.year * 12 + day.month - 1 - months
    year, month = divmod(index, 12)
    month += 1
    return date(year, month, min(day.day, calendar.monthrange(year, month)[1]))


def _expired(cutoff):
    # A celebration's guests are shared, so it counts as over with its last event.
    celebrations = Celebration.objects.filter(created_at__date__lt=cutoff).exclude(
        pk__in=Event.objects.filter(celebration__isnull=False, date__gte=cutoff).values('celebration_id')
    )
    events = Event.objects.filter(
        Q(celebration__isnull=True, date__lt=cutoff) | Q(celebration__in=celebrations)
    )
    return events, celebrations


def erase_old_guest_details(months: int | None = None, dry_run: bool = False) -> dict:
    """Returns how many rows had details to erase. Safe to run repeatedly."""
    if months is None:
        months = settings.GUEST_DATA_RETENTION_MONTHS
    counts = {'invitations': 0, 'celebration_guests': 0, 'messages': 0, 'gifts': 0, 'orders': 0}
    if months < 1:
        return counts

    events, celebrations = _expired(months_before(timezone.localdate(), months))
    rows = {
        'invitations': (
            Invitation.objects.filter(event__in=events).filter(
                (Q(phone_number__isnull=False) & ~Q(phone_number=''))
                | Q(meal_choices__isnull=False)
                | ~Q(meal_preference='') | ~Q(allergies='') | ~Q(rsvp_note='')
                | Q(needs_parking=True) | Q(needs_hotel_info=True)
            ),
            {
                'phone_number': None, 'meal_preference': '', 'meal_choices': None, 'allergies': '',
                'allergies_consent_at': None, 'rsvp_note': '',
                'needs_parking': False, 'needs_hotel_info': False, 'updated_at': timezone.now(),
            },
        ),
        'celebration_guests': (
            CelebrationGuest.objects.filter(celebration__in=celebrations).exclude(phone_number=''),
            {'phone_number': ''},
        ),
        'messages': (
            MessageLog.objects.filter(event__in=events).filter(~Q(to='') | ~Q(fallback_text='')),
            {'to': '', 'fallback_text': ''},
        ),
        'gifts': (
            Gift.objects.filter(
                Q(gift_page__event__in=events) | Q(gift_page__celebration__in=celebrations)
            ).filter(~Q(giver_phone='') | ~Q(giver_email='') | Q(wall_consent_at__isnull=False)),
            {'giver_phone': '', 'giver_email': '', 'wall_consent_at': None, 'wall_show_amount': False},
        ),
        'orders': (
            AsoEbiOrder.objects.filter(
                Q(aso_ebi__event__in=events) | Q(aso_ebi__celebration__in=celebrations)
            ).filter(~Q(buyer_phone='') | ~Q(buyer_email='') | ~Q(note='')),
            {'buyer_phone': '', 'buyer_email': '', 'note': ''},
        ),
    }
    with transaction.atomic():
        for key, (queryset, blank) in rows.items():
            counts[key] = queryset.count() if dry_run else queryset.update(**blank)
    return counts
