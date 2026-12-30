"""Which theme dresses a guest-facing page (B4): the aso-ebi shop, gift page,
order and gift receipts use the same look as the event's guest page, in the
host's chosen colours (B6)."""

from __future__ import annotations

from .cards import STYLES

# Every theme with a card style also dresses the guest pages; '' is the plain bidden look.
LOOKS = {theme for theme in STYLES if theme}


def _themed(event) -> bool:
    return bool(event) and event.theme in LOOKS


def dressing_event(event=None, celebration=None):
    """The event whose theme dresses the page: the event itself, or for a
    celebration the host's chosen event, else its first event with a theme."""
    if event is not None:
        return event if _themed(event) else None
    if celebration is None:
        return None
    chosen = celebration.look_event if celebration.look_event_id else None
    if chosen is not None and chosen.celebration_id == celebration.pk and _themed(chosen):
        return chosen
    for candidate in celebration.events.order_by('date', 'start_time', 'created_at'):
        if _themed(candidate):
            return candidate
    return None


def look_for(event=None, celebration=None) -> str:
    """The theme id, or '' for the plain bidden look."""
    dressing = dressing_event(event, celebration)
    return dressing.theme if dressing else ''


def colourway_for(event=None, celebration=None) -> str:
    """The host's colour option for that theme ('' = the theme as designed)."""
    dressing = dressing_event(event, celebration)
    if not dressing or not isinstance(dressing.theme_data, dict):
        return ''
    value = dressing.theme_data.get('colourway')
    return value if isinstance(value, str) else ''
