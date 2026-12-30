"""Occasions (roadmap 2.4): what kind of event this is.

Choosing an occasion when creating an event picks a matching invitation
template and the default WhatsApp/SMS wording. Hosts can change both later.
"""

from __future__ import annotations

from dataclasses import dataclass

from django.db import models


class Occasion(models.TextChoices):
    WEDDING = 'wedding', 'Wedding'
    TRAD = 'trad', 'Traditional engagement'
    INTRODUCTION = 'introduction', 'Introduction'
    BIRTHDAY = 'birthday', 'Birthday'
    OWAMBE = 'owambe', 'Owambe party'
    NAMING = 'naming', 'Naming ceremony'
    GRADUATION = 'graduation', 'Graduation'
    THANKSGIVING = 'thanksgiving', 'Thanksgiving service'
    REMEMBRANCE = 'remembrance', 'Remembrance / celebration of life'
    OTHER = 'other', 'Something else'


@dataclass(frozen=True)
class OccasionDefaults:
    theme: str
    message: str


# Placeholders: {{name}} guest, {{event}} event name, {{link}} invitation link.
DEFAULTS: dict[str, OccasionDefaults] = {
    Occasion.WEDDING: OccasionDefaults(
        'wedding',
        "Dear {{name}}, you're invited to {{event}} 💍\nPlease open your invitation and RSVP: {{link}}",
    ),
    Occasion.TRAD: OccasionDefaults(
        'trad',
        "Dear {{name}}, our families invite you to {{event}} 🥁\nPlease open your invitation and RSVP: {{link}}",
    ),
    Occasion.INTRODUCTION: OccasionDefaults(
        'introduction',
        "Dear {{name}}, our families invite you to {{event}} 🤝\nPlease open your invitation and RSVP: {{link}}",
    ),
    Occasion.BIRTHDAY: OccasionDefaults(
        'birthday',
        "{{name}}, you're invited to {{event}} 🎉\nOpen your invitation and RSVP: {{link}}",
    ),
    Occasion.OWAMBE: OccasionDefaults(
        'owambe',
        "{{name}}, it's an owambe! You're invited to {{event}} 🎊\nOpen your invitation and RSVP: {{link}}",
    ),
    Occasion.NAMING: OccasionDefaults(
        'naming',
        "Dear {{name}}, come and rejoice with us at {{event}} 👶\nOpen your invitation and RSVP: {{link}}",
    ),
    Occasion.GRADUATION: OccasionDefaults(
        'graduation',
        "{{name}}, you're invited to celebrate {{event}} 🎓\nOpen your invitation and RSVP: {{link}}",
    ),
    Occasion.THANKSGIVING: OccasionDefaults(
        'thanksgiving',
        "Dear {{name}}, please join us to give thanks at {{event}} 🙏\nOpen your invitation and RSVP: {{link}}",
    ),
    Occasion.REMEMBRANCE: OccasionDefaults(
        'remembrance',
        "Dear {{name}}, the family invites you to {{event}}.\nDetails and RSVP: {{link}}",
    ),
}


def defaults_for(occasion: str) -> OccasionDefaults | None:
    return DEFAULTS.get(occasion)
