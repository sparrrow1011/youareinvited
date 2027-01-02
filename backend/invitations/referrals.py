"""Hosts bring hosts (workplan C3).

Every host has a link. When someone signs up through it and pays for their first
plan, the host who shared it earns credit: a share of that payment, up to a cap
(REFERRAL_CREDIT_PERCENT, REFERRAL_CREDIT_MAX_KOBO). Credit comes off the price
of the host's own plans, up to half of each one. It is never paid out as cash.

Plans where the app sends the invitations neither earn nor take credit: the
messages cost nearly as much as the plan does.

A full refund undoes both sides: credit earned from that payment is taken back,
and credit used on it is returned.
"""

from __future__ import annotations

import secrets
from datetime import timedelta

from django.conf import settings
from django.core.mail import send_mail
from django.db import IntegrityError, transaction
from django.db.models import Sum
from django.utils import timezone
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from . import tasks as jobs
from .models import Payment, ReferralCredit, UserProfile
from .privacy import email_verified

EARNED, SPENT = ReferralCredit.Kind.EARNED, ReferralCredit.Kind.SPENT
MAX_SHARE = 2  # credit pays at most 1/MAX_SHARE of a plan
# A checkout someone walked away from stops holding its credit after this.
CHECKOUT_HOLD = timedelta(hours=24)
ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'  # no look-alikes: people read these out


def _new_code() -> str:
    return ''.join(secrets.choice(ALPHABET) for _ in range(8))


def code_for(user) -> str:
    """This host's referral code, made the first time it's needed."""
    profile, _ = UserProfile.objects.get_or_create(user=user)
    while not profile.referral_code:
        code = _new_code()
        try:
            with transaction.atomic():
                UserProfile.objects.filter(pk=profile.pk, referral_code__isnull=True).update(referral_code=code)
        except IntegrityError:
            continue  # someone else has it: try another
        profile.refresh_from_db(fields=['referral_code'])
    return profile.referral_code


def record_referrer(profile: UserProfile, data) -> list[str]:
    """Remember who brought a new host. Unknown codes are ignored. Returns the changed fields."""
    code = str(data.get('referral') or '').strip().lower()[:16]
    if not code:
        return []
    referrer = UserProfile.objects.filter(referral_code=code, user__is_active=True).exclude(pk=profile.pk).first()
    if referrer is None:
        return []
    profile.referred_by_id = referrer.user_id
    return ['referred_by']


# Balance ----------------------------------------------------------------------


def _total(user, kind) -> int:
    rows = ReferralCredit.objects.filter(user=user, kind=kind, void_at__isnull=True)
    return rows.aggregate(n=Sum('amount_kobo'))['n'] or 0


def _net(user) -> int:
    """Below zero when more was used than earned: the next credit makes up for it."""
    return _total(user, EARNED) - _total(user, SPENT)


def balance_kobo(user) -> int:
    return max(_net(user), 0)


def _open_checkouts(user):
    """Unpaid checkouts holding credit. Each one can still be paid, so each holds its own."""
    return Payment.objects.filter(
        user=user, status=Payment.Status.PENDING, credit_kobo__gt=0, created_at__gte=timezone.now() - CHECKOUT_HOLD,
    )


def held_kobo(user) -> int:
    held = _open_checkouts(user).aggregate(n=Sum('credit_kobo'))['n'] or 0
    return min(held, balance_kobo(user))


def _same_checkout(user, price_kobo: int, *, event=None, tier=None, planner_plan=None) -> Payment | None:
    """This very purchase, already started with credit and still open."""
    same = _open_checkouts(user).filter(event=event, tier=tier, planner_plan=planner_plan).exclude(authorization_url='')
    return next((p for p in same if p.amount_kobo + p.credit_kobo == price_kobo), None)


def usable_kobo(user, price_kobo: int, **purchase) -> int:
    """How much credit this purchase (event and tier, or planner_plan) gets now."""
    same = _same_checkout(user, price_kobo, **purchase)
    if same:
        return same.credit_kobo
    tier = purchase.get('tier')
    if tier is not None and tier.auto_send:
        return 0
    held = _open_checkouts(user).aggregate(n=Sum('credit_kobo'))['n'] or 0
    # Whole naira, so the price stays tidy.
    most = price_kobo // MAX_SHARE // 100 * 100
    return max(min(_net(user) - held, most), 0)


def open_checkout(user, price_kobo: int, *, fields: dict, **purchase) -> tuple[Payment, bool]:
    """The payment for this purchase, with credit taken off. Trying again reopens the
    one already started, so the same credit is never promised twice.
    Returns (payment, reopened)."""
    code_for(user)  # makes sure there is a profile to lock
    with transaction.atomic():
        UserProfile.objects.select_for_update().get(user=user)  # one checkout at a time
        same = _same_checkout(user, price_kobo, **purchase)
        if same:
            return same, True
        credit = usable_kobo(user, price_kobo, **purchase)
        return Payment.objects.create(
            user=user, amount_kobo=price_kobo - credit, credit_kobo=credit, **purchase, **fields,
        ), False


# Payments ---------------------------------------------------------------------


def on_paid(payment: Payment) -> None:
    """A plan was paid for: use the credit it was given, and thank whoever brought
    this host. Called once, inside fulfill_payment's transaction."""
    if payment.credit_kobo:
        ReferralCredit.objects.create(
            user_id=payment.user_id, kind=SPENT, amount_kobo=payment.credit_kobo, payment=payment,
        )
    if payment.tier is not None and payment.tier.auto_send:
        return
    profile = UserProfile.objects.filter(user_id=payment.user_id).first()
    if profile is None or not profile.referred_by_id or profile.referred_by_id == payment.user_id:
        return
    amount = min(
        payment.amount_kobo * settings.REFERRAL_CREDIT_PERCENT // 100, settings.REFERRAL_CREDIT_MAX_KOBO,
    ) // 100 * 100
    if amount <= 0:
        return
    # Once per host brought in, unless that first payment was fully refunded.
    credit, earned = ReferralCredit.objects.get_or_create(
        friend_id=payment.user_id, kind=EARNED, void_at=None,
        defaults={'user_id': profile.referred_by_id, 'amount_kobo': amount, 'payment': payment},
    )
    if earned:
        transaction.on_commit(lambda: jobs.send_credit_email.enqueue(credit_id=credit.pk), robust=True)


def email_credit(credit_id: int) -> bool:
    """Tell a host about credit they just earned, without saying who earned it for them.
    Returns whether it was sent. Raises if the mail server refuses, so the job can retry."""
    credit = ReferralCredit.objects.select_related('user').filter(
        pk=credit_id, kind=EARNED, void_at__isnull=True, user__is_active=True,
    ).first()
    if credit is None or not credit.user.email or not email_verified(credit.user):
        return False
    amount = f'₦{credit.amount_kobo // 100:,}'
    left = balance_kobo(credit.user) - held_kobo(credit.user)
    if left > 0:
        usage = (
            f'You now have ₦{left // 100:,} of credit to use. It comes off your next plan automatically, '
            f"up to half the price. Plans where bidden sends the invitations for you don't use credit."
        )
    else:  # the friend behind some spent credit was refunded, or a checkout holds it all
        usage = (
            'You have no credit free to use right now, because it went towards credit you used earlier '
            'or a payment you started.'
        )
    send_mail(
        subject=f"You've earned {amount} of bidden credit",
        message=(
            f'Hi,\n\nSomeone you invited to bidden has bought a plan, so you have earned {amount} of credit.\n\n'
            f'{usage}\n\n'
            f'See your credit and your link in Settings: {settings.FRONTEND_URL.rstrip("/")}/settings#refer\n\n'
            f'Thank you for sharing bidden.'
        ),
        from_email=settings.DEFAULT_FROM_EMAIL,
        recipient_list=[credit.user.email],
        fail_silently=False,
    )
    return True


def follow_refunds(payment: Payment, *, all_returned: bool) -> None:
    """Keep credit in step with a payment's refunds. All the money back: take back what
    it earned and return what it used. If a refund then fails, put both in place again."""
    entries = ReferralCredit.objects.filter(payment=payment)
    if all_returned:
        entries.filter(void_at__isnull=True).update(void_at=timezone.now())
        return
    for entry in entries.filter(void_at__isnull=False):
        # The friend may have paid again meanwhile and earned it anew: once per friend.
        if entry.kind == EARNED and ReferralCredit.objects.filter(
            friend_id=entry.friend_id, friend_id__isnull=False, kind=EARNED, void_at__isnull=True,
        ).exists():
            continue
        entry.void_at = None
        entry.save(update_fields=['void_at'])


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def summary(request):
    """GET /api/referrals/ — the host's own link, credit and how it is going.
    Never says who signed up: only how many, and what each one earned."""
    code = code_for(request.user)
    joined = UserProfile.objects.filter(referred_by=request.user).count()
    earned = ReferralCredit.objects.filter(user=request.user, kind=EARNED, void_at__isnull=True).order_by('-created_at')
    return Response({
        'on': settings.REFERRAL_CREDIT_PERCENT > 0,
        'code': code,
        'link': f"{settings.FRONTEND_URL.rstrip('/')}/signup?ref={code}",
        'percent': settings.REFERRAL_CREDIT_PERCENT,
        'max_kobo': settings.REFERRAL_CREDIT_MAX_KOBO,
        'balance_kobo': balance_kobo(request.user),
        'held_kobo': held_kobo(request.user),
        'earned_kobo': _total(request.user, EARNED),
        'joined': joined,
        'paid': earned.count(),
        'recent': [{'amount_kobo': row.amount_kobo, 'at': row.created_at} for row in earned[:5]],
    })
