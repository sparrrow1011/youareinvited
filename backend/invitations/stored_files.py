"""Deleting uploaded and generated files when the rows that point at them go.

A database cascade never calls Model.delete(), so files have to be listed
before the rows are deleted and removed afterwards. The worker does the
removing: one event can have a thousand files, too slow for a web request.
"""
from django.db import transaction
from django.db.models import Q

from .models import (
    AsoEbiOption, CardPrint, Event, EventPhoto, Invitation, UserProfile, WishlistItem,
)

DEFAULT, PRIVATE = 'default', 'private'
BATCH = 200


def _names(queryset, *fields, storage=DEFAULT):
    return [
        (storage, name)
        for row in queryset.values_list(*fields)
        for name in row if name
    ]


def event_files(events) -> list[tuple[str, str]]:
    """(storage, name) for every file belonging to these events."""
    return [
        *_names(Invitation.objects.filter(event__in=events), 'qr_code', 'e_invite_image'),
        *_names(EventPhoto.objects.filter(event__in=events), 'image', 'screen_image'),
        *_names(CardPrint.objects.filter(event__in=events), 'file', storage=PRIVATE),
        *_names(AsoEbiOption.objects.filter(aso_ebi__event__in=events), 'image'),
        *_names(WishlistItem.objects.filter(gift_page__event__in=events), 'image'),
        *_names(
            Event.objects.filter(pk__in=events),
            'background_image', 'theme_hero_image', 'theme_secondary_image',
        ),
    ]


def account_files(user) -> list[tuple[str, str]]:
    return [
        *event_files(Event.objects.filter(owner=user)),
        *_names(AsoEbiOption.objects.filter(aso_ebi__celebration__owner=user), 'image'),
        *_names(WishlistItem.objects.filter(gift_page__celebration__owner=user), 'image'),
        *_names(UserProfile.objects.filter(user=user), 'brand_logo'),
    ]


def still_used(name: str) -> bool:
    """Artwork and logo paths are built from names, so two events (or two hosts)
    can share one file."""
    return (
        Event.objects.filter(
            Q(background_image=name) | Q(theme_hero_image=name) | Q(theme_secondary_image=name)
        ).exists()
        or UserProfile.objects.filter(brand_logo=name).exists()
    )


def delete_when_committed(files) -> None:
    from . import tasks as jobs  # avoids a circular import

    files = [list(item) for item in dict.fromkeys(files)]
    for start in range(0, len(files), BATCH):
        batch = files[start:start + BATCH]
        transaction.on_commit(lambda batch=batch: jobs.delete_files.enqueue(files=batch))
