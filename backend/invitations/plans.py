"""
What each event is allowed to do, based on its plan.

Four ways an event gets its plan, in order:
  1. The owner has account-level Pro (set by staff): every paid feature,
     no guest limit, nothing to buy.
  2. A planner with an active planner pass covers it (roadmap 2.6): every
     paid feature while the pass lasts and they still run the event.
  3. The event has a paid PlanTier.
  4. Otherwise it's free: FREE_GUEST_LIMIT guests, watermark, no auto-send.

Staff overrides still apply on top: `UserProfile.watermark_override` removes
the watermark, and the per-event `features['gallery']` flag turns the
gallery on.

All feature checks should go through `event_plan()` rather than reading
`profile.plan` or `event.features` directly.
"""

from dataclasses import dataclass

from django.utils import timezone

from .models import FREE_GUEST_LIMIT, Invitation, PlannerEvent, PlanTier

SOURCE_FREE = 'free'
SOURCE_PAID = 'paid'
SOURCE_ACCOUNT_PRO = 'account_pro'
SOURCE_PLANNER = 'planner'


@dataclass(frozen=True)
class EventPlan:
    source: str
    tier: PlanTier | None
    guest_limit: int | None  # None = unlimited
    watermark: bool
    auto_send: bool
    gallery: bool

    @property
    def is_paid(self) -> bool:
        return self.source != SOURCE_FREE

    @property
    def multiple_gates(self) -> bool:
        """Free events check in at one gate; paid events can name several."""
        return self.is_paid


def _profile(event):
    try:
        return event.owner.profile
    except Exception:
        return None


def cover_hint():
    """Annotation for event lists: could a planner pass cover this event? When it
    is False, planner_cover() needs no query."""
    from django.db.models import Exists, OuterRef

    return Exists(PlannerEvent.objects.filter(
        event=OuterRef('pk'), covered=True, planner__profile__planner_until__gt=timezone.now(),
    ))


def planner_cover(event):
    """The planner whose active pass covers this event, or None. Cached on the event."""
    if hasattr(event, '_planner_cover'):
        return event._planner_cover
    if getattr(event, 'may_be_covered', None) is False:
        event._planner_cover = event._planner_cover_link = None
        return None
    from . import access  # access imports models; keep plans importable on its own

    cover = cover_link = None
    if event.pk:
        links = (
            PlannerEvent.objects.filter(
                event_id=event.pk, covered=True, planner__profile__planner_until__gt=timezone.now(),
            )
            .select_related('planner__profile')
            .order_by('created_at')
        )
        for link in links:
            # Lost their place on the team: the pass no longer applies here.
            if access.role_for(event, link.planner) in access.PLANNER_COVER_ROLES:
                cover, cover_link = link.planner, link
                break
    event._planner_cover, event._planner_cover_link = cover, cover_link
    return cover


def event_plan(event) -> EventPlan:
    profile = _profile(event)
    watermark_override = bool(profile and profile.watermark_override)
    gallery_flag = bool((event.features or {}).get('gallery'))

    if profile and profile.plan == 'pro':
        return EventPlan(SOURCE_ACCOUNT_PRO, None, None, watermark=False, auto_send=True, gallery=True)

    if planner_cover(event) is not None:
        return EventPlan(SOURCE_PLANNER, None, None, watermark=False, auto_send=True, gallery=True)

    tier = event.plan_tier
    if tier is not None:
        return EventPlan(
            SOURCE_PAID,
            tier,
            tier.guest_limit,
            watermark=not tier.removes_watermark and not watermark_override,
            auto_send=tier.auto_send,
            gallery=tier.gallery or gallery_flag,
        )

    return EventPlan(
        SOURCE_FREE,
        None,
        FREE_GUEST_LIMIT,
        watermark=not watermark_override,
        auto_send=False,
        gallery=gallery_flag,
    )


def shows_watermark(event) -> bool:
    return event_plan(event).watermark


def guest_count(event) -> int:
    return Invitation.objects.filter(event=event).count()


@dataclass(frozen=True)
class GuestLimitCheck:
    allowed: bool
    limit: int | None
    current: int
    requested: int

    def error_response_data(self) -> dict:
        return {
            'detail': (
                f'This event allows {self.limit} guests on its current plan and already has '
                f'{self.current}. Upgrade the event to add more.'
            ),
            'code': 'guest_limit_reached',
            'guest_limit': self.limit,
            'guest_count': self.current,
            'requested': self.requested,
        }


def check_guest_limit(event, adding: int) -> GuestLimitCheck:
    """Can `adding` more guests be added? Existing guests over the limit are kept."""
    plan = event_plan(event)
    current = guest_count(event)
    allowed = plan.guest_limit is None or current + adding <= plan.guest_limit
    return GuestLimitCheck(allowed, plan.guest_limit, current, adding)


def upgrade_price_kobo(event, tier: PlanTier) -> int:
    """What it costs to move this event to `tier`: the difference from what it already has."""
    current = event.plan_tier.price_kobo if event.plan_tier_id else 0
    return max(tier.price_kobo - current, 0)


_SOURCE_NAMES = {SOURCE_ACCOUNT_PRO: 'Pro', SOURCE_PLANNER: 'Planner plan'}


def plan_summary(event) -> dict:
    """The event's plan as the API returns it."""
    plan = event_plan(event)
    return {
        'source': plan.source,
        'is_paid': plan.is_paid,
        'tier': plan.tier.code if plan.tier else None,
        'tier_name': plan.tier.name if plan.tier else _SOURCE_NAMES.get(plan.source, 'Free'),
        'guest_limit': plan.guest_limit,
        'guest_count': guest_count(event),
        'watermark': plan.watermark,
        'auto_send': plan.auto_send,
        'gallery': plan.gallery,
        'multiple_gates': plan.multiple_gates,
    }
