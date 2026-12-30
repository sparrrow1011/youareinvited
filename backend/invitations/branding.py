"""Whose brand guests see on an event (workplan C3).

1. The owner's, when they turned it on in Settings.
2. Otherwise the planner's, when their planner plan covers the event, they still
   run it, and they turned their brand on for this event in their workspace.
3. Otherwise none.
"""

from __future__ import annotations

from .plans import planner_cover


def brand_profile(event):
    """The UserProfile whose name and logo guests see, or None."""
    if event is None:
        return None
    owner = getattr(event.owner, 'profile', None)
    if owner and owner.uses_event_branding():
        return owner
    planner = planner_cover(event)  # cached on the event
    if planner is None or not event._planner_cover_link.show_brand:
        return None
    profile = getattr(planner, 'profile', None)
    return profile if profile and profile.has_brand_identity() else None


def brand_payload(event) -> dict:
    profile = brand_profile(event)
    if profile is None:
        return {'show_event_branding': False, 'brand_name': '', 'brand_logo_url': None, 'brand_by': ''}
    try:
        logo = profile.brand_logo.url if profile.brand_logo else None
    except ValueError:
        logo = None
    return {
        'show_event_branding': True,
        'brand_name': profile.brand_name,
        'brand_logo_url': logo,
        # A planner is not the host, so pages say "Planned by".
        'brand_by': 'host' if profile.user_id == event.owner_id else 'planner',
    }
