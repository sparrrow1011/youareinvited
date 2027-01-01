"""
What each event is allowed to do, based on its plan.

Four ways an event gets its plan, in order:
  1. The owner has account-level Pro (set by staff): every paid feature,
     no guest limit, nothing to buy.
  2. A planner with an active planner pass covers it (roadmap 2.6): every
     paid feature while the pass lasts and they still run the event. Guests
     come from the planner's monthly allowance, not a per-event limit.
  3. The event has a paid PlanTier (plus any extra guests bought, see guest_packs.py).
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
            None if tier.guest_limit is None else tier.guest_limit + event.extra_guests,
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
    # 'event': the event's own limit. 'planner': the planner's guests this month.
    scope: str = 'event'
    pack_price_kobo: int | None = None  # 100 more guests, when they are sold

    def error_response_data(self) -> dict:
        from .guest_packs import PACK_SIZE

        pack = f'{PACK_SIZE} more for ₦{self.pack_price_kobo // 100:,}' if self.pack_price_kobo else ''
        if self.scope == 'planner':
            detail = (
                f'Your planner plan includes {self.limit:,} guests a month across your client events, '
                f'and {self.current:,} have been added this month. '
                + (f'Add {pack} on the Planner page, or wait until next month.' if pack else 'More can be added next month.')
            )
            code = 'planner_guest_limit_reached'
        else:
            detail = (
                f'This event allows {self.limit:,} guests on its current plan and already has {self.current:,}. '
                + (f'Add {pack} from Upgrade.' if pack else 'Upgrade the event to add more.')
            )
            code = 'guest_limit_reached'
        return {
            'detail': detail,
            'code': code,
            'guest_limit': self.limit,
            'guest_count': self.current,
            'requested': self.requested,
            'pack_price_kobo': self.pack_price_kobo,
        }


def check_guest_limit(event, adding: int) -> GuestLimitCheck:
    """Can `adding` more guests be added? Existing guests over the limit are kept."""
    from . import guest_packs

    plan = event_plan(event)
    if plan.source == SOURCE_PLANNER:
        month = guest_packs.planner_month(planner_cover(event))
        limit = month['limit']
        allowed = limit is None or month['used'] + adding <= limit
        return GuestLimitCheck(allowed, limit, month['used'], adding, 'planner', month['pack_price_kobo'])
    current = guest_count(event)
    allowed = plan.guest_limit is None or current + adding <= plan.guest_limit
    price = guest_packs.event_pack_price(event) if plan.source == SOURCE_PAID else None
    return GuestLimitCheck(allowed, plan.guest_limit, current, adding, 'event', price)


def upgrade_price_kobo(event, tier: PlanTier) -> int:
    """What it costs to move this event to `tier`: the difference from what it already has."""
    current = event.plan_tier.price_kobo if event.plan_tier_id else 0
    return max(tier.price_kobo - current, 0)


_SOURCE_NAMES = {SOURCE_ACCOUNT_PRO: 'Pro', SOURCE_PLANNER: 'Planner plan'}


def plan_summary(event) -> dict:
    """The event's plan as the API returns it."""
    from . import guest_packs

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
        'extra_guests': event.extra_guests if plan.source == SOURCE_PAID else 0,
        'pack_size': guest_packs.PACK_SIZE,
        'pack_price_kobo': guest_packs.event_pack_price(event) if plan.source == SOURCE_PAID else None,
    }
