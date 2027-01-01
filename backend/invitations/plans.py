"""
What each event is allowed to do, based on its plan.

Four ways an event gets its plan, in order:
  1. The owner has account-level Pro (set by staff): every paid feature,
     no guest limit, nothing to buy.
  2. A planner with an active planner pass covers it (roadmap 2.6): no
     watermark, and a reminder for the first PLANNER_REMINDER_LIMIT guests who
     haven't answered, while the pass lasts and they still run the event. Guests
     come from the planner's monthly allowance, not a per-event limit.
     Invitations sent by the app are bought per event, as a PlanTier.
  3. The event has a paid PlanTier (plus any extra guests bought, see
     guest_packs.py; those raise the guest limit, not the messages we send).
  4. Otherwise it's free: FREE_GUEST_LIMIT guests, watermark, no auto-send.

Every message the app sends costs real money, so paid tiers allow one
invitation and one reminder per guest, up to the guest limit (allowance.py).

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

# A pass covers up to 10 events for one price, so its reminders are capped.
PLANNER_REMINDER_LIMIT = 100
# Most messages of each kind for one event, whatever its guest limit. The price of
# the biggest plan covers this many; raise it only along with a dearer plan.
MAX_MESSAGES = 1000


@dataclass(frozen=True)
class EventPlan:
    source: str
    tier: PlanTier | None
    guest_limit: int | None  # None = unlimited
    watermark: bool
    auto_send: bool
    gallery: bool
    auto_reminders: bool = False
    # Messages the app may send for this event; None = no limit.
    invite_limit: int | None = 0
    reminder_limit: int | None = 0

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


def event_tiers(event) -> list[PlanTier]:
    """The plans the event has paid for: none, one, or rarely two."""
    return [t for t in (event.plan_tier, event.second_tier) if t is not None]


def _message_limit(tiers) -> int:
    return max((MAX_MESSAGES if t.guest_limit is None else min(t.guest_limit, MAX_MESSAGES) for t in tiers), default=0)


def event_plan(event) -> EventPlan:
    profile = _profile(event)
    watermark_override = bool(profile and profile.watermark_override)
    gallery_flag = bool((event.features or {}).get('gallery'))

    if profile and profile.plan == 'pro':
        return EventPlan(
            SOURCE_ACCOUNT_PRO, None, None, watermark=False, auto_send=True, gallery=True,
            auto_reminders=True, invite_limit=None, reminder_limit=None,
        )

    tiers = event_tiers(event)
    tier = tiers[0] if tiers else None
    invite_limit = _message_limit([t for t in tiers if t.auto_send])
    reminder_limit = _message_limit([t for t in tiers if t.auto_reminders])
    if planner_cover(event) is not None:
        return EventPlan(
            SOURCE_PLANNER, tier, None, watermark=False, auto_send=invite_limit > 0, gallery=True,
            auto_reminders=True, invite_limit=invite_limit,
            reminder_limit=max(reminder_limit, PLANNER_REMINDER_LIMIT),
        )

    if tier is not None:
        limits = [t.guest_limit for t in tiers]
        return EventPlan(
            SOURCE_PAID,
            tier,
            None if None in limits else max(limits) + event.extra_guests,
            watermark=not any(t.removes_watermark for t in tiers) and not watermark_override,
            auto_send=invite_limit > 0,
            gallery=any(t.gallery for t in tiers) or gallery_flag,
            auto_reminders=reminder_limit > 0,
            invite_limit=invite_limit,
            reminder_limit=reminder_limit,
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


def covers(tier: PlanTier, other: PlanTier) -> bool:
    """Does `tier` include everything `other` does? Neither may cover the other:
    500 guests you message yourself, against 200 guests we message for you."""
    enough_guests = tier.guest_limit is None or (
        other.guest_limit is not None and tier.guest_limit >= other.guest_limit
    )
    return (
        enough_guests
        and tier.auto_send >= other.auto_send
        and tier.auto_reminders >= other.auto_reminders
    )


def best_tiers(tiers) -> list[PlanTier]:
    """Of the plans paid for, those that no other one includes, dearest first."""
    kept: list[PlanTier] = []
    for tier in sorted({t.pk: t for t in tiers if t is not None}.values(), key=lambda t: -t.price_kobo):
        if any(covers(other, tier) for other in kept):
            continue
        kept = [other for other in kept if not covers(tier, other)] + [tier]
    return kept


def set_tiers(event, tiers) -> bool:
    """Put the event on the best of these plans. True if that changed anything."""
    first, second = (*best_tiers(tiers), None, None)[:2]
    if (event.plan_tier, event.second_tier) == (first, second):
        return False
    event.plan_tier, event.second_tier = first, second
    event.save(update_fields=['plan_tier', 'second_tier'])
    return True


def upgrade_price_kobo(event, tier: PlanTier) -> int:
    """What it costs to move this event to `tier`: the difference from what it already has."""
    if event.second_tier_id:
        from .refunds import kept_kobo

        return max(tier.price_kobo - kept_kobo(event), 0)
    current = event.plan_tier.price_kobo if event.plan_tier_id else 0
    return max(tier.price_kobo - current, 0)


def upgrade_problem(event, tier: PlanTier) -> tuple[str, str] | None:
    """Why this event can't buy `tier`, as (code, message), or None if it can."""
    plan, current = event_plan(event), event_tiers(event)
    if plan.source == SOURCE_ACCOUNT_PRO:
        return 'already_unlocked', 'Your account already includes every paid feature.'
    if current:
        if any(covers(t, tier) for t in current):
            return 'already_on_tier', 'This event is already on this plan or a bigger one.'
        if not all(covers(tier, t) for t in current):
            return 'loses_features', 'This plan leaves out something your current plan gives you.'
        if upgrade_price_kobo(event, tier) <= 0:
            return 'already_on_tier', 'This event is already on this plan or a bigger one.'
    if plan.source == SOURCE_PLANNER and not tier.auto_send:
        return 'already_unlocked', 'A planner plan already covers this event.'
    guests = guest_count(event)
    if tier.guest_limit is not None and guests > tier.guest_limit + event.extra_guests:
        return 'too_small', f'This event already has {guests} guests.'
    return None


_SOURCE_NAMES = {SOURCE_ACCOUNT_PRO: 'Pro', SOURCE_PLANNER: 'Planner plan'}


def plan_summary(event) -> dict:
    """The event's plan as the API returns it."""
    from . import guest_packs

    plan = event_plan(event)
    return {
        'source': plan.source,
        'is_paid': plan.is_paid,
        'tier': plan.tier.code if plan.tier else None,
        'tier_name': ' + '.join(t.name for t in event_tiers(event)) if plan.tier else _SOURCE_NAMES.get(plan.source, 'Free'),
        'guest_limit': plan.guest_limit,
        'guest_count': guest_count(event),
        'watermark': plan.watermark,
        'auto_send': plan.auto_send,
        'auto_reminders': plan.auto_reminders,
        # Invitations the app can still send for this event; None = no limit.
        'invites_left': None if plan.invite_limit is None else max(plan.invite_limit - event.auto_invites_used, 0),
        'gallery': plan.gallery,
        'multiple_gates': plan.multiple_gates,
        'extra_guests': event.extra_guests if plan.source == SOURCE_PAID else 0,
        'pack_size': guest_packs.PACK_SIZE,
        'pack_price_kobo': guest_packs.event_pack_price(event) if plan.source == SOURCE_PAID else None,
    }
