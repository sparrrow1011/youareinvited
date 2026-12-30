"""A guest's reference for aso-ebi and gift links.

A guest's page address holds their id, and the id is the key to their entry
pass. Shop links get shared, so they carry a reference instead: it tells us
whose order or gift it is, but can't be turned back into the id.
"""

from __future__ import annotations

from django.utils.crypto import constant_time_compare, salted_hmac

from .models import CelebrationGuest, Invitation


def ref_for(guest: CelebrationGuest | Invitation) -> str:
    return _ref(type(guest), guest.pk)


def _ref(model, pk) -> str:
    return salted_hmac('invitations.guest-ref', f'{model.__name__}|{pk}').hexdigest()[:32]


def find(ref: str, queryset):
    """The guest in `queryset` with this reference, or None."""
    if not ref:
        return None
    for pk in queryset.values_list('pk', flat=True).iterator():
        if constant_time_compare(_ref(queryset.model, pk), ref):
            return queryset.model.objects.get(pk=pk)
    return None
