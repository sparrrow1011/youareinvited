"""Where new hosts come from (workplan C1).

Guest pages invite the guest to host something of their own, in four places:
the footer, right after a reply, on the thank-you page, and on gift pages. The
reply and thank-you ones are tried in two wordings, so we can see which one
brings in more hosts.

The place and wording travel in the signup link. Views and taps are only
daily totals: nothing says which guest saw or tapped what.
"""

from __future__ import annotations

from datetime import timedelta

from django.core.exceptions import ValidationError
from django.db.models import Count, F, Sum
from django.utils import timezone
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny, IsAdminUser
from rest_framework.response import Response

from .models import Event, SignupPromptCount, UserProfile

FOOTER, REPLY, THANKS, GIFTS = 'guest_page', 'guest_reply', 'guest_thanks', 'guest_gift'
# Every place on a guest page that links to signup.
GUEST_SOURCES = {
    FOOTER: 'Footer link',
    REPLY: 'After a reply',
    THANKS: 'Thank-you page',
    GIFTS: 'Gift pages',
}
TESTED_PLACES = (REPLY, THANKS)
WORDINGS = ('a', 'b')
REPORT_DAYS = 30


def record_source(profile: UserProfile, data) -> list[str]:
    """Set where a new host came from, as sent by the signup page. Unknown values
    are ignored, so a bad link never blocks a signup. Returns the changed fields."""
    source = str(data.get('signup_source') or '').strip()
    if source not in GUEST_SOURCES:
        return []
    wording = str(data.get('signup_wording') or '').strip()
    event = None
    if data.get('signup_event'):
        try:
            event = Event.objects.filter(pk=data['signup_event']).first()
        except (ValueError, TypeError, ValidationError):
            event = None
    profile.signup_source = source
    profile.signup_wording = wording if source in TESTED_PLACES and wording in WORDINGS else ''
    profile.signup_event = event
    return ['signup_source', 'signup_wording', 'signup_event']


@api_view(['POST'])
@permission_classes([AllowAny])
def prompt_seen(request):
    """POST /api/signup-prompts/ {place, wording, action: 'shown'|'tapped'}
    Adds one to today's total for that wording."""
    place, wording, action = (str(request.data.get(k) or '') for k in ('place', 'wording', 'action'))
    if place not in TESTED_PLACES or wording not in WORDINGS or action not in ('shown', 'tapped'):
        return Response({'detail': 'Unknown prompt.'}, status=status.HTTP_400_BAD_REQUEST)
    row, _ = SignupPromptCount.objects.get_or_create(day=timezone.now().date(), place=place, wording=wording)
    SignupPromptCount.objects.filter(pk=row.pk).update(**{action: F(action) + 1})
    return Response(status=status.HTTP_204_NO_CONTENT)


def _share(part: int, whole: int) -> float:
    return round(part / whole * 100, 1) if whole else 0.0


@api_view(['GET'])
@permission_classes([IsAdminUser])
def superadmin_signup_sources(request):
    """GET /api/superadmin/signup-sources/ — the last 30 days: how many new hosts
    came from guest pages, from which place, and how each wording is doing."""
    start = timezone.now().date() - timedelta(days=REPORT_DAYS - 1)
    new_hosts = UserProfile.objects.filter(user__date_joined__date__gte=start, user__is_staff=False)
    total = new_hosts.count()
    signups = {
        (row['signup_source'], row['signup_wording']): row['n']
        for row in new_hosts.filter(signup_source__in=GUEST_SOURCES)
        .values('signup_source', 'signup_wording').annotate(n=Count('pk')).order_by()
    }
    prompts = {
        (row['place'], row['wording']): row
        for row in SignupPromptCount.objects.filter(day__gte=start)
        .values('place', 'wording').annotate(shown_n=Sum('shown'), tapped_n=Sum('tapped')).order_by()
    }

    places = []
    for place, label in GUEST_SOURCES.items():
        wordings = []
        for wording in WORDINGS if place in TESTED_PLACES else ():
            counts = prompts.get((place, wording), {})
            shown, joined = counts.get('shown_n') or 0, signups.get((place, wording), 0)
            wordings.append({
                'wording': wording,
                'shown': shown,
                'tapped': counts.get('tapped_n') or 0,
                'signups': joined,
                'signup_rate': _share(joined, shown),
            })
        places.append({
            'place': place,
            'label': label,
            'signups': sum(n for (source, _), n in signups.items() if source == place),
            'wordings': wordings,
        })
    from_guest_pages = sum(signups.values())
    referred = new_hosts.filter(referred_by__isnull=False).count()
    return Response({
        'days': REPORT_DAYS,
        'new_hosts': total,
        'from_guest_pages': from_guest_pages,
        'share_percent': _share(from_guest_pages, total),
        'from_referrals': referred,
        'places': places,
    })
