"""Everything bidden holds for one host, as one JSON download (NDPA s.34(1)(b),
the right to a copy). Secrets that would let someone into an event or a
payment (PINs, wall keys, payment links) are left out."""

from __future__ import annotations

from django.db.models import Q
from django.utils import timezone

from .models import (
    AsoEbi, AsoEbiOption, AsoEbiOrder, AsoEbiOrderItem, Celebration, CelebrationGuest, CelebrationMember, CheckIn, Event, EventMember, EventPhoto, Gift,
    GiftPage, MessageLog, Payment, PayoutAccount, PlannerClient, ReferralCredit, Refund,
    Reminder, Wish, WishlistItem,
)

# Words in field names that hold keys rather than the person's data
# (security_pin, wall_key, authorization_url, ...).
_SECRET_WORDS = {'secret', 'token', 'pin', 'key', 'hash', 'authorization', 'password'}


def _rows(queryset) -> list[dict]:
    fields = [
        f.attname for f in queryset.model._meta.concrete_fields
        if not _SECRET_WORDS & set(f.attname.lower().split('_'))
    ]
    return list(queryset.values(*fields))


def export_for(user, *, account: dict, events_data, invitations_data) -> dict:
    owned = Q(event__owner=user) | Q(celebration__owner=user)
    aso_ebis = AsoEbi.objects.filter(owned)
    gift_pages = GiftPage.objects.filter(owned)
    payments = Payment.objects.filter(user=user)
    return {
        'exported_at': timezone.now().isoformat(),
        'account': account,
        'events': events_data,
        'invitations': invitations_data,
        'celebrations': _rows(Celebration.objects.filter(owner=user)),
        'celebration_guests': _rows(CelebrationGuest.objects.filter(celebration__owner=user)),
        'celebration_team': _rows(CelebrationMember.objects.filter(celebration__owner=user)),
        'event_team': _rows(EventMember.objects.filter(event__owner=user)),
        'reminders': _rows(Reminder.objects.filter(event__owner=user)),
        'messages': _rows(MessageLog.objects.filter(event__owner=user)),
        'gate_arrivals': _rows(CheckIn.objects.filter(event__owner=user)),
        'photos': _rows(EventPhoto.objects.filter(event__owner=user)),
        'guestbook': _rows(Wish.objects.filter(event__owner=user)),
        'aso_ebi': _rows(aso_ebis),
        'aso_ebi_options': _rows(AsoEbiOption.objects.filter(aso_ebi__in=aso_ebis)),
        'aso_ebi_orders': _rows(AsoEbiOrder.objects.filter(aso_ebi__in=aso_ebis)),
        'aso_ebi_order_items': _rows(AsoEbiOrderItem.objects.filter(order__aso_ebi__in=aso_ebis)),
        'gift_pages': _rows(gift_pages),
        'wishlist_items': _rows(WishlistItem.objects.filter(gift_page__in=gift_pages)),
        'gifts': _rows(Gift.objects.filter(gift_page__in=gift_pages)),
        'payments': _rows(payments),
        'refunds': _rows(Refund.objects.filter(payment__in=payments)),
        'referral_credit': _rows(ReferralCredit.objects.filter(user=user)),
        'payout_account': _rows(PayoutAccount.objects.filter(user=user)),
        'planner_clients': _rows(PlannerClient.objects.filter(planner=user)),
        'events_i_help_run': list(
            Event.objects.filter(members__user=user).exclude(owner=user).values('id', 'name', 'date')
        ),
    }

