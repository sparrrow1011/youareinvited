"""
What each event is allowed to do, based on its plan.

Three ways an event gets its plan, in order:
  1. The owner has account-level Pro (set by staff): every paid feature,
     no guest limit, nothing to buy. This is the future planner plan.
  2. The event has a paid PlanTier.
  3. Otherwise it's free: FREE_GUEST_LIMIT guests, watermark, no auto-send.

Staff overrides still apply on top: `UserProfile.watermark_override` removes
the watermark, and the per-event `features['gallery']` flag turns the
gallery on.

All feature checks should go through `event_plan()` rather than reading
`profile.plan` or `event.features` directly.
"""

from dataclasses import dataclass

from .models import FREE_GUEST_LIMIT, Invitation, PlanTier

SOURCE_FREE = 'free'
SOURCE_PAID = 'paid'
SOURCE_ACCOUNT_PRO = 'account_pro'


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


def event_plan(event) -> EventPlan:
    profile = _profile(event)
    watermark_override = bool(profile and profile.watermark_override)
    gallery_flag = bool((event.features or {}).get('gallery'))

    if profile and profile.plan == 'pro':
        return EventPlan(SOURCE_ACCOUNT_PRO, None, None, watermark=False, auto_send=True, gallery=True)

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


def plan_summary(event) -> dict:
    """The event's plan as the API returns it."""
    plan = event_plan(event)
    return {
        'source': plan.source,
        'is_paid': plan.is_paid,
        'tier': plan.tier.code if plan.tier else None,
        'tier_name': plan.tier.name if plan.tier else ('Pro' if plan.source == SOURCE_ACCOUNT_PRO else 'Free'),
        'guest_limit': plan.guest_limit,
        'guest_count': guest_count(event),
        'watermark': plan.watermark,
        'auto_send': plan.auto_send,
        'gallery': plan.gallery,
        'multiple_gates': plan.multiple_gates,
    }
