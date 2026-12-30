"""Which theme dresses a guest-facing page (B4): the aso-ebi shop, gift page,
order and gift receipts use the same look as the event's guest page."""

from __future__ import annotations

LOOKS = {'wedding', 'trad', 'birthday', 'owambe', 'naming', 'thanksgiving', 'remembrance'}


def _theme(event) -> str:
    return event.theme if event and event.theme in LOOKS else ''


def look_for(event=None, celebration=None) -> str:
    """The theme id for an event, or for a celebration: the host's chosen event,
    else its first event with a theme. '' means the plain bidden look."""
    if event is not None:
        return _theme(event)
    if celebration is None:
        return ''
    if celebration.look_event_id and celebration.look_event and celebration.look_event.celebration_id == celebration.pk:
        chosen = _theme(celebration.look_event)
        if chosen:
            return chosen
    for theme in celebration.events.order_by('date', 'start_time', 'created_at').values_list('theme', flat=True):
        if theme in LOOKS:
            return theme
    return ''
