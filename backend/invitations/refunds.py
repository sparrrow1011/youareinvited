"""
Refunds on plan payments (roadmap 2.7): event upgrades, planner passes and guest packs.

Staff start a refund from the admin app; it goes to Paystack straight away.
A full refund also takes back what was bought (the event drops to the tier it
had before, the pass loses its days, or the extra guests go) and undoes any
referral credit. Paystack confirms later by webhook (refund.processed /
refund.failed). If the refund fails, the buyer still has paid, so all of that is
put back.

Aso-ebi and gift payments are not refunded here: that money settles straight
to the host's bank, so it is the host's to return.
"""

from __future__ import annotations

import logging

from django.db import transaction
from django.db.models import Sum
from django.utils import timezone

from . import paystack, referrals
from . import tasks as jobs
from .models import Event, Payment, Refund
from .plans import event_tiers, set_tiers

logger = logging.getLogger(__name__)

COUNTED = [Refund.Status.PENDING, Refund.Status.PROCESSED]


class RefundError(ValueError):
    pass


def refunded_kobo(payment: Payment) -> int:
    """Refunded or on its way back (failed refunds don't count)."""
    cache = getattr(payment, '_prefetched_objects_cache', {}).get('refunds')
    if cache is not None:
        return sum(r.amount_kobo for r in cache if r.status in COUNTED)
    return payment.refunds.filter(status__in=COUNTED).aggregate(n=Sum('amount_kobo'))['n'] or 0


def refundable_kobo(payment: Payment) -> int:
    if payment.status != Payment.Status.SUCCESS:
        return 0
    return max(payment.amount_kobo - refunded_kobo(payment), 0)


def _kept_payments(event: Event) -> list[Payment]:
    """Plan payments for the event that were not fully refunded."""
    payments = (
        Payment.objects.filter(event=event, kind=Payment.Kind.EVENT_PLAN, status=Payment.Status.SUCCESS)
        .select_related('tier').prefetch_related('refunds')
    )
    return [p for p in payments if p.tier is not None and refunded_kobo(p) < p.amount_kobo]


def kept_kobo(event: Event) -> int:
    """What the host has paid for this event's plans, with credit and without refunds."""
    return sum(p.amount_kobo + p.credit_kobo - refunded_kobo(p) for p in _kept_payments(event))


def _all_returned(payment: Payment) -> bool:
    return refunded_kobo(payment) >= payment.amount_kobo


def _undo_purchase(refund: Refund, payment: Payment) -> bool:
    if payment.kind == Payment.Kind.GUEST_PACK:
        from .guest_packs import take_back
        return take_back(payment)
    if payment.kind == Payment.Kind.PLANNER_PASS:
        if not payment.planner_plan_id:
            return False
        from .planner import take_back_pass
        refund.pass_time_taken = take_back_pass(payment)
        return True
    if not payment.event_id:
        return False
    event = Event.objects.select_for_update().get(pk=payment.event_id)
    # Only if nothing later moved the event to another tier.
    held = event_tiers(event)
    if payment.tier not in held:
        return False
    others = [p.tier for p in _kept_payments(event) if p.pk != payment.pk]
    set_tiers(event, [*others, *(t for t in held if t != payment.tier)])
    event_id = str(event.id)
    transaction.on_commit(lambda: jobs.refresh_event_cards.enqueue(event_id=event_id))
    return True


def _restore_purchase(refund: Refund, payment: Payment) -> None:
    """The money never went back: give the buyer what they paid for again."""
    if payment.kind == Payment.Kind.GUEST_PACK:
        if refund.undid_purchase:
            from .guest_packs import give_back
            give_back(payment)
    elif payment.kind == Payment.Kind.PLANNER_PASS:
        if refund.pass_time_taken:
            from .planner import give_back_pass
            give_back_pass(payment, refund.pass_time_taken)
    elif payment.event_id and payment.tier_id:
        # Checked even when this refund did not lower the event itself: a later
        # refund may have, because this payment no longer counted then.
        event = Event.objects.select_for_update().get(pk=payment.event_id)
        if set_tiers(event, [*event_tiers(event), payment.tier]):
            event_id = str(event.id)
            transaction.on_commit(lambda: jobs.refresh_event_cards.enqueue(event_id=event_id))
    refund.undid_purchase = False
    refund.pass_time_taken = None


def start_refund(payment: Payment, *, amount_kobo: int | None, reason: str, by) -> Refund:
    """Refund `amount_kobo` (all that is left when None) through Paystack."""
    reason = (reason or '').strip()
    if not reason:
        raise RefundError('Say why you are refunding.')
    with transaction.atomic():
        payment = Payment.objects.select_for_update(of=('self',)).select_related('planner_plan').get(pk=payment.pk)
        left = refundable_kobo(payment)
        if left <= 0:
            raise RefundError('Nothing left to refund on this payment.')
        amount = left if amount_kobo is None else int(amount_kobo)
        if amount <= 0 or amount > left:
            raise RefundError(f'Refund between ₦1 and ₦{left / 100:,.2f}.')

        try:
            data = paystack.create_refund(transaction=payment.reference, amount_kobo=amount, note=reason)
        except paystack.PaystackError as exc:
            raise RefundError(f'Paystack refused the refund: {exc}') from exc

        full = amount == left and refunded_kobo(payment) == 0
        refund = Refund.objects.create(
            payment=payment,
            amount_kobo=amount,
            reason=reason[:300],
            requested_by=by,
            paystack_refund_id=str(data.get('id') or '')[:32],
        )
        _apply_status(refund, data.get('status'))
        if full and refund.status != Refund.Status.FAILED:
            refund.undid_purchase = _undo_purchase(refund, payment)
        refund.save()
        _follow_with_credit(payment)
    logger.info('Refund %s of %s kobo on %s by %s.', refund.id, amount, payment.reference, getattr(by, 'id', None))
    return refund


def _follow_with_credit(payment: Payment) -> None:
    """One refund or several: what counts is whether all the money is going back."""
    referrals.follow_refunds(payment, all_returned=_all_returned(payment))


def _apply_status(refund: Refund, paystack_status: str | None, reason: str = '') -> None:
    if paystack_status == 'processed':
        refund.status = Refund.Status.PROCESSED
        refund.processed_at = refund.processed_at or timezone.now()
    elif paystack_status == 'failed':
        refund.status = Refund.Status.FAILED
        refund.failure_reason = (reason or 'Paystack could not complete the refund.')[:255]


def apply_refund_webhook(event_name: str, data: dict) -> Refund | None:
    """Paystack's refund.* webhooks: update the matching refund."""
    refund_id = str(data.get('id') or data.get('refund_id') or '')
    refund = Refund.objects.filter(paystack_refund_id=refund_id).first() if refund_id else None
    if refund is None:
        reference = data.get('transaction_reference') or (data.get('transaction') or {}).get('reference')
        if reference:
            refund = Refund.objects.filter(
                payment__reference=reference, status=Refund.Status.PENDING,
            ).order_by('created_at').first()
    if refund is None:
        logger.info('Ignoring %s for unknown refund %s.', event_name, refund_id or data.get('transaction_reference'))
        return None
    status_value = data.get('status') or event_name.split('.', 1)[1]
    with transaction.atomic():
        payment = Payment.objects.select_for_update().get(pk=refund.payment_id)
        refund.refresh_from_db()  # webhooks repeat: read it again now that we hold the lock
        was_returned = _all_returned(payment)
        _apply_status(refund, status_value, data.get('merchant_note') or data.get('customer_note') or '')
        refund.save()
        is_returned = _all_returned(payment)
        if was_returned and not is_returned:
            _restore_purchase(refund, payment)
            refund.save()
        elif is_returned and not was_returned and refund.amount_kobo == payment.amount_kobo:
            # Reported failed, then went through after all.
            refund.undid_purchase = _undo_purchase(refund, payment)
            refund.save()
        _follow_with_credit(payment)
    return refund
