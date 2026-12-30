"""
Money in the admin app (roadmap 2.7).

  GET  /api/superadmin/payments/              plan payments (event upgrades, planner passes)
  POST /api/superadmin/payments/{id}/refund/  refund one through Paystack (superusers only)
  GET  /api/superadmin/guest-payments/        aso-ebi and gift payments made in the app
  GET  /api/superadmin/payouts/               hosts' payout accounts and what reached them

Guest payments settle straight to the host's bank (a Paystack subaccount), so
they are view-only here: bidden never holds that money.
"""

from __future__ import annotations

from django.db.models import Count, Q, Sum
from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAdminUser
from rest_framework.response import Response

from . import hostpay
from .models import AsoEbiOrder, Gift, Payment, PayoutAccount, Refund
from .refunds import RefundError, refundable_kobo, refunded_kobo, start_refund

PAGE_SIZE = 50


def _page(request) -> tuple[int, int]:
    try:
        page = max(int(request.query_params.get('page', 1)), 1)
    except ValueError:
        page = 1
    return (page - 1) * PAGE_SIZE, page


def _refund_dict(refund: Refund) -> dict:
    return {
        'id': str(refund.id),
        'amount_kobo': refund.amount_kobo,
        'reason': refund.reason,
        'status': refund.status,
        'failure_reason': refund.failure_reason,
        'undid_purchase': refund.undid_purchase,
        'requested_by': refund.requested_by.email if refund.requested_by_id else '',
        'created_at': refund.created_at,
        'processed_at': refund.processed_at,
    }


def _payment_dict(payment: Payment) -> dict:
    return {
        'id': str(payment.id),
        'reference': payment.reference,
        'kind': payment.kind,
        'label': payment.label,
        'user': {'id': payment.user_id, 'email': payment.user.email},
        'event': {'id': str(payment.event_id), 'name': payment.event_name} if payment.event_id else None,
        'event_name': payment.event_name,
        'amount_kobo': payment.amount_kobo,
        'refunded_kobo': refunded_kobo(payment),
        'refundable_kobo': refundable_kobo(payment),
        'status': payment.status,
        'channel': payment.channel,
        'failure_reason': payment.failure_reason,
        'paid_at': payment.paid_at,
        'created_at': payment.created_at,
        'refunds': [_refund_dict(r) for r in payment.refunds.all()],
    }


@api_view(['GET'])
@permission_classes([IsAdminUser])
def payments(request):
    """Plan payments, newest first. Filters: status, kind, q (reference, email, event)."""
    queryset = Payment.objects.select_related('user', 'tier', 'planner_plan').prefetch_related(
        'refunds__requested_by',
    )
    params = request.query_params
    if params.get('status') in Payment.Status.values:
        queryset = queryset.filter(status=params['status'])
    if params.get('status') == 'refunded':
        queryset = queryset.filter(refunds__status__in=[Refund.Status.PENDING, Refund.Status.PROCESSED]).distinct()
    if params.get('kind') in Payment.Kind.values:
        queryset = queryset.filter(kind=params['kind'])
    q = (params.get('q') or '').strip()
    if q:
        queryset = queryset.filter(
            Q(reference__icontains=q) | Q(user__email__icontains=q) | Q(event_name__icontains=q)
        )

    paid = Payment.objects.filter(status=Payment.Status.SUCCESS)
    refunded = Refund.objects.filter(status__in=[Refund.Status.PENDING, Refund.Status.PROCESSED])
    gross = paid.aggregate(n=Sum('amount_kobo'))['n'] or 0
    refunds_total = refunded.aggregate(n=Sum('amount_kobo'))['n'] or 0

    start, page = _page(request)
    total = queryset.count()
    return Response({
        'results': [_payment_dict(p) for p in queryset[start:start + PAGE_SIZE]],
        'count': total,
        'page': page,
        'page_size': PAGE_SIZE,
        'totals': {
            'paid_count': paid.count(),
            'gross_kobo': gross,
            'refunded_kobo': refunds_total,
            'net_kobo': gross - refunds_total,
            'pending_refunds': refunded.filter(status=Refund.Status.PENDING).count(),
        },
        'can_refund': request.user.is_superuser,
    })


@api_view(['POST'])
@permission_classes([IsAdminUser])
def refund(request, payment_id):
    """Refund a plan payment: {amount_kobo?, reason}. Leave out amount_kobo for all that is left."""
    if not request.user.is_superuser:
        return Response({'detail': 'Only superusers can refund payments.'}, status=status.HTTP_403_FORBIDDEN)
    payment = get_object_or_404(Payment, pk=payment_id)
    amount = request.data.get('amount_kobo')
    if amount in ('', None):
        amount = None
    else:
        try:
            amount = int(amount)
        except (TypeError, ValueError):
            return Response({'amount_kobo': 'Enter an amount in kobo.'}, status=status.HTTP_400_BAD_REQUEST)
    try:
        start_refund(payment, amount_kobo=amount, reason=request.data.get('reason', ''), by=request.user)
    except RefundError as exc:
        return Response({'detail': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
    payment = Payment.objects.select_related('user', 'tier', 'planner_plan').prefetch_related(
        'refunds__requested_by',
    ).get(pk=payment.pk)
    return Response(_payment_dict(payment), status=status.HTTP_201_CREATED)


def _host_of(page_or_aso) -> tuple[str, str]:
    """(host email, what it belongs to) for an aso-ebi or gift page."""
    owner = page_or_aso.event.owner if page_or_aso.event_id else (
        page_or_aso.celebration.owner if page_or_aso.celebration_id else None
    )
    name = page_or_aso.event.name if page_or_aso.event_id else (
        page_or_aso.celebration.name if page_or_aso.celebration_id else ''
    )
    return (owner.email if owner else ''), name


@api_view(['GET'])
@permission_classes([IsAdminUser])
def guest_payments(request):
    """Aso-ebi orders and gifts paid (or being paid) in the app, newest first."""
    kind = request.query_params.get('type', '')
    q = (request.query_params.get('q') or '').strip()
    rows = []
    if kind in ('', 'asoebi'):
        orders = AsoEbiOrder.objects.filter(paystack_reference__isnull=False).select_related(
            'aso_ebi__event__owner', 'aso_ebi__celebration__owner',
        )
        if q:
            orders = orders.filter(
                Q(buyer_name__icontains=q) | Q(paystack_reference__icontains=q)
                | Q(aso_ebi__event__owner__email__icontains=q) | Q(aso_ebi__celebration__owner__email__icontains=q)
            )
        for order in orders[:200]:
            host, belongs_to = _host_of(order.aso_ebi)
            rows.append({
                'type': 'asoebi', 'id': str(order.id), 'payer': order.buyer_name, 'host': host,
                'for': f'{belongs_to} · {order.aso_ebi.title}', 'amount_kobo': order.subtotal_kobo,
                'fee_kobo': order.fee_kobo, 'status': order.status, 'paid': order.status == AsoEbiOrder.Status.PAID,
                'channel': order.channel, 'reference': order.paystack_reference,
                'date': order.paid_at or order.created_at,
            })
    if kind in ('', 'gift'):
        gifts = Gift.objects.filter(paystack_reference__isnull=False).select_related(
            'gift_page__event__owner', 'gift_page__celebration__owner',
        )
        if q:
            gifts = gifts.filter(
                Q(giver_name__icontains=q) | Q(paystack_reference__icontains=q)
                | Q(gift_page__event__owner__email__icontains=q) | Q(gift_page__celebration__owner__email__icontains=q)
            )
        for gift in gifts[:200]:
            host, belongs_to = _host_of(gift.gift_page)
            rows.append({
                'type': 'gift', 'id': str(gift.id), 'payer': gift.giver_name, 'host': host,
                'for': belongs_to, 'amount_kobo': gift.amount_kobo, 'fee_kobo': gift.fee_kobo,
                'status': gift.status, 'paid': gift.status == Gift.Status.RECEIVED,
                'channel': gift.channel, 'reference': gift.paystack_reference,
                'date': gift.received_at or gift.created_at,
            })
    rows.sort(key=lambda row: row['date'], reverse=True)
    paid = [row for row in rows if row['paid']]
    return Response({
        'results': rows[:200],
        'totals': {
            'paid_count': len(paid),
            'to_hosts_kobo': sum(row['amount_kobo'] for row in paid),
            'fees_kobo': sum(row['fee_kobo'] for row in paid),
        },
    })


def _online_totals(owner_ids) -> dict:
    """Per host: in-app money that reached them, and bidden's fees on it."""
    totals = {owner_id: {'count': 0, 'to_host_kobo': 0, 'fees_kobo': 0} for owner_id in owner_ids}
    sources = [
        (AsoEbiOrder.objects.filter(paystack_reference__isnull=False, status=AsoEbiOrder.Status.PAID),
         'subtotal_kobo', ('aso_ebi__event__owner', 'aso_ebi__celebration__owner')),
        (Gift.objects.filter(paystack_reference__isnull=False, status=Gift.Status.RECEIVED),
         'amount_kobo', ('gift_page__event__owner', 'gift_page__celebration__owner')),
    ]
    for queryset, amount_field, owner_paths in sources:
        for owner_path in owner_paths:
            rows = (
                queryset.filter(**{f'{owner_path}__in': owner_ids})
                .values(owner_path)
                .annotate(n=Count('pk'), amount=Sum(amount_field), fees=Sum('fee_kobo'))
            )
            for row in rows:
                entry = totals[row[owner_path]]
                entry['count'] += row['n']
                entry['to_host_kobo'] += row['amount'] or 0
                entry['fees_kobo'] += row['fees'] or 0
    return totals


@api_view(['GET'])
@permission_classes([IsAdminUser])
def payouts(request):
    """Hosts' payout accounts (bank numbers masked) and what has reached each one."""
    accounts = list(PayoutAccount.objects.select_related('user').order_by('-updated_at'))
    totals = _online_totals([a.user_id for a in accounts])
    results = []
    for account in accounts:
        entry = totals.get(account.user_id, {'count': 0, 'to_host_kobo': 0, 'fees_kobo': 0})
        results.append({
            'id': account.id,
            'host': {'id': account.user_id, 'email': account.user.email},
            'bank_name': account.bank_name,
            'account_number': hostpay._mask(account.account_number),
            'account_name': account.account_name,
            'ready': account.is_ready,
            'updated_at': account.updated_at,
            **entry,
        })
    return Response({
        'results': results,
        'online_payments_on': hostpay.online_switched_on(),
        'totals': {
            'accounts': len(results),
            'ready': sum(1 for r in results if r['ready']),
            'to_hosts_kobo': sum(r['to_host_kobo'] for r in results),
            'fees_kobo': sum(r['fees_kobo'] for r in results),
        },
    })
