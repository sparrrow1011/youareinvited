"""Aso-ebi (roadmap 2.2): coordinated fabric for a celebration or an event.

The host lists what buyers can order (fabric, gele, cap...), shares one link,
and keeps an order list with payment and collection status.

Two ways to pay:

- Bank transfer or cash (always available). The buyer sees the host's bank
  details, can say "I've sent it", and the host marks the order paid.
- In the app (when ASO_EBI_ONLINE_PAYMENTS is on, Paystack is configured,
  the owner has a payout account and turned it on). Paystack settles the
  fabric price straight to the host's bank through a subaccount; the buyer
  pays bidden's fee on top. bidden never holds the host's money.
"""

from __future__ import annotations

import csv
import logging
import math
import uuid

from django.conf import settings
from django.db import transaction
from django.db.models import Q, Sum
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework import serializers, status, viewsets
from rest_framework.decorators import action, api_view, permission_classes, throttle_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle

from . import access, paystack
from .members import _display_name
from .models import (
    AsoEbi, AsoEbiOption, AsoEbiOrder, AsoEbiOrderItem, Celebration, Event, PayoutAccount,
)
from .phones import InvalidPhoneNumber, normalize_phone

logger = logging.getLogger(__name__)

MAX_ITEM_QUANTITY = 50
REFERENCE_PREFIX = 'aso_'


def _error(detail: str, code: str, http_status=status.HTTP_400_BAD_REQUEST, **extra) -> Response:
    return Response({'detail': detail, 'code': code, **extra}, status=http_status)


# Rules -----------------------------------------------------------------------


def can_manage(aso: AsoEbi, user) -> bool:
    if aso.celebration_id:
        return access.can_manage_celebration(aso.celebration, user)
    return access.can_manage(aso.event, user)


def is_owner(aso: AsoEbi, user) -> bool:
    return bool(user and user.is_authenticated and aso.owner.id == user.id)


def online_switched_on() -> bool:
    return bool(settings.ASO_EBI_ONLINE_PAYMENTS) and paystack.is_configured()


def payout_account_for(user) -> PayoutAccount | None:
    return PayoutAccount.objects.filter(user=user).first()


def can_pay_online(aso: AsoEbi) -> bool:
    if not (aso.online_payments and online_switched_on()):
        return False
    account = payout_account_for(aso.owner)
    return bool(account and account.is_ready)


def fee_for(subtotal_kobo: int) -> int:
    """bidden's fee for an in-app payment, paid by the buyer on top."""
    if subtotal_kobo <= 0:
        return 0
    percent = math.ceil(subtotal_kobo * settings.ASO_EBI_FEE_PERCENT / 100)
    return percent + settings.ASO_EBI_FEE_FLAT_KOBO


def accepting_orders(aso: AsoEbi) -> bool:
    if not aso.is_open:
        return False
    return aso.order_deadline is None or timezone.localdate() <= aso.order_deadline


def sold_quantities(aso: AsoEbi) -> dict:
    """Quantity ordered per option, counting every order that isn't cancelled."""
    rows = (
        AsoEbiOrderItem.objects
        .filter(order__aso_ebi=aso)
        .exclude(order__status=AsoEbiOrder.Status.CANCELLED)
        .values('option_id')
        .annotate(total=Sum('quantity'))
    )
    return {row['option_id']: row['total'] for row in rows}


def _image_url(option: AsoEbiOption, request=None) -> str | None:
    if not option.image:
        return None
    try:
        url = option.image.url
    except ValueError:
        return None
    return request.build_absolute_uri(url) if request and url.startswith('/') else url


def _target_payload(aso: AsoEbi) -> dict:
    if aso.celebration_id:
        dates = [d for d in aso.celebration.events.values_list('date', flat=True) if d]
        return {
            'type': 'celebration', 'id': str(aso.celebration_id), 'name': aso.celebration.name,
            'date': min(dates) if dates else None,
        }
    return {'type': 'event', 'id': str(aso.event_id), 'name': aso.event.name, 'date': aso.event.date}


def _mask(number: str) -> str:
    return f"······{number[-4:]}" if number else ''


# Serializers -----------------------------------------------------------------


class AsoEbiSerializer(serializers.ModelSerializer):
    class Meta:
        model = AsoEbi
        fields = [
            'title', 'description', 'order_deadline', 'collection_note',
            'bank_name', 'account_number', 'account_name', 'is_open', 'online_payments',
        ]

    def validate_account_number(self, value):
        value = (value or '').strip()
        if value and (not value.isdigit() or len(value) != 10):
            raise serializers.ValidationError('Enter the 10-digit account number (NUBAN).')
        return value


class OptionSerializer(serializers.ModelSerializer):
    class Meta:
        model = AsoEbiOption
        fields = ['name', 'colour', 'description', 'price_kobo', 'quantity_available', 'image', 'is_active', 'sort_order']
        extra_kwargs = {'image': {'required': False, 'allow_null': True}}

    def validate_price_kobo(self, value):
        if value < 100:
            raise serializers.ValidationError('Set a price of at least ₦1.')
        return value


class ItemInputSerializer(serializers.Serializer):
    option = serializers.UUIDField()
    quantity = serializers.IntegerField(min_value=1, max_value=MAX_ITEM_QUANTITY)


class OrderInputSerializer(serializers.Serializer):
    buyer_name = serializers.CharField(max_length=120)
    buyer_phone = serializers.CharField(max_length=30, required=False, allow_blank=True, default='')
    buyer_email = serializers.EmailField(required=False, allow_blank=True, default='')
    note = serializers.CharField(max_length=300, required=False, allow_blank=True, default='')
    items = ItemInputSerializer(many=True)

    def validate_buyer_name(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError('Enter a name.')
        return value

    def validate_buyer_phone(self, value):
        value = (value or '').strip()
        if not value:
            return ''
        try:
            return normalize_phone(value)
        except InvalidPhoneNumber as exc:
            raise serializers.ValidationError(str(exc)) from exc

    def validate_items(self, items):
        if not items:
            raise serializers.ValidationError('Choose at least one item.')
        merged: dict = {}
        for item in items:
            merged[item['option']] = merged.get(item['option'], 0) + item['quantity']
        if any(quantity > MAX_ITEM_QUANTITY for quantity in merged.values()):
            raise serializers.ValidationError(f'Order at most {MAX_ITEM_QUANTITY} of each item.')
        return [{'option': option, 'quantity': quantity} for option, quantity in merged.items()]


class PublicOrderInputSerializer(OrderInputSerializer):
    consent = serializers.BooleanField()
    pay_online = serializers.BooleanField(required=False, default=False)

    def validate_buyer_phone(self, value):
        value = super().validate_buyer_phone(value)
        if not value:
            raise serializers.ValidationError('Enter your phone number so the host can reach you.')
        return value

    def validate_consent(self, value):
        if not value:
            raise serializers.ValidationError('Please agree to share your details with the host.')
        return value


# Payloads ----------------------------------------------------------------------


def option_payload(option: AsoEbiOption, sold: dict, request=None, public=False) -> dict:
    ordered = sold.get(option.id, 0)
    remaining = None if option.quantity_available is None else max(option.quantity_available - ordered, 0)
    data = {
        'id': str(option.id),
        'name': option.name,
        'colour': option.colour,
        'description': option.description,
        'price_kobo': option.price_kobo,
        'image_url': _image_url(option, request),
        'remaining': remaining,
    }
    if not public:
        data.update({
            'quantity_available': option.quantity_available,
            'is_active': option.is_active,
            'sort_order': option.sort_order,
            'ordered': ordered,
        })
    return data


def order_payload(order: AsoEbiOrder) -> dict:
    return {
        'id': str(order.id),
        'buyer_name': order.buyer_name,
        'buyer_phone': order.buyer_phone,
        'buyer_email': order.buyer_email,
        'note': order.note,
        'status': order.status,
        'payment_method': order.payment_method,
        'subtotal_kobo': order.subtotal_kobo,
        'fee_kobo': order.fee_kobo,
        'total_kobo': order.total_kobo,
        'transfer_claimed_at': order.transfer_claimed_at,
        'paid_at': order.paid_at,
        'collected_at': order.collected_at,
        'added_by_host': order.added_by_host,
        'created_at': order.created_at,
        'items': [
            {
                'option': str(item.option_id), 'name': item.option_name,
                'unit_price_kobo': item.unit_price_kobo, 'quantity': item.quantity,
            }
            for item in order.items.all()
        ],
    }


def summary_payload(aso: AsoEbi) -> dict:
    orders = aso.orders.exclude(status=AsoEbiOrder.Status.CANCELLED)
    paid = orders.filter(status=AsoEbiOrder.Status.PAID)
    pending = orders.filter(status=AsoEbiOrder.Status.PENDING)
    return {
        'orders': orders.count(),
        'paid_orders': paid.count(),
        'pending_orders': pending.count(),
        'transfers_to_confirm': pending.filter(transfer_claimed_at__isnull=False).count(),
        'collected': paid.filter(collected_at__isnull=False).count(),
        'paid_kobo': paid.aggregate(total=Sum('subtotal_kobo'))['total'] or 0,
        'refunds_needed': aso.orders.filter(
            status=AsoEbiOrder.Status.CANCELLED, payment_method=AsoEbiOrder.Method.ONLINE,
        ).count(),
        'pending_kobo': pending.aggregate(total=Sum('subtotal_kobo'))['total'] or 0,
    }


def aso_payload(aso: AsoEbi, user, request=None, full=True) -> dict:
    data = {
        'id': str(aso.id),
        'title': aso.title,
        'description': aso.description,
        'order_deadline': aso.order_deadline,
        'collection_note': aso.collection_note,
        'bank_name': aso.bank_name,
        'account_number': aso.account_number,
        'account_name': aso.account_name,
        'is_open': aso.is_open,
        'accepting_orders': accepting_orders(aso),
        'online_payments': aso.online_payments,
        'target': _target_payload(aso),
        'is_owner': is_owner(aso, user),
        'summary': summary_payload(aso),
        'created_at': aso.created_at,
    }
    if full:
        sold = sold_quantities(aso)
        account = payout_account_for(aso.owner)
        data['options'] = [option_payload(o, sold, request) for o in aso.options.all()]
        data['online'] = {
            'switched_on': online_switched_on(),
            'payout_ready': bool(account and account.is_ready),
            'active': can_pay_online(aso),
            'fee_percent': settings.ASO_EBI_FEE_PERCENT,
            'fee_flat_kobo': settings.ASO_EBI_FEE_FLAT_KOBO,
        }
    return data


def public_aso_payload(aso: AsoEbi, request=None) -> dict:
    sold = sold_quantities(aso)
    return {
        'id': str(aso.id),
        'title': aso.title,
        'description': aso.description,
        'order_deadline': aso.order_deadline,
        'collection_note': aso.collection_note,
        'accepting_orders': accepting_orders(aso),
        'target': _target_payload(aso),
        'host_name': _display_name(aso.owner),
        'options': [option_payload(o, sold, request, public=True) for o in aso.options.filter(is_active=True)],
        'can_pay_online': can_pay_online(aso),
        'fee_percent': settings.ASO_EBI_FEE_PERCENT,
        'fee_flat_kobo': settings.ASO_EBI_FEE_FLAT_KOBO,
    }


def public_order_payload(order: AsoEbiOrder) -> dict:
    aso = order.aso_ebi
    data = order_payload(order)
    data.pop('added_by_host')
    data['aso_ebi'] = {
        'id': str(aso.id),
        'title': aso.title,
        'target': _target_payload(aso),
        'collection_note': aso.collection_note,
        'host_name': _display_name(aso.owner),
    }
    data['can_pay_online'] = order.status == AsoEbiOrder.Status.PENDING and can_pay_online(aso)
    data['online_total_kobo'] = order.subtotal_kobo + fee_for(order.subtotal_kobo)
    # Bank details only while the order still needs paying.
    if order.status == AsoEbiOrder.Status.PENDING:
        data['bank'] = {
            'bank_name': aso.bank_name, 'account_number': aso.account_number, 'account_name': aso.account_name,
        } if aso.account_number else None
    return data


# Placing orders ----------------------------------------------------------------


class OrderProblem(Exception):
    def __init__(self, detail: str, code: str):
        super().__init__(detail)
        self.detail = detail
        self.code = code


def create_order(aso: AsoEbi, data: dict, *, by_host=False, consent=False) -> AsoEbiOrder:
    """Check stock and prices under a lock, then save the order and its items."""
    with transaction.atomic():
        option_ids = [item['option'] for item in data['items']]
        options = {
            o.id: o for o in AsoEbiOption.objects.select_for_update().filter(aso_ebi=aso, pk__in=option_ids)
        }
        missing = [str(i) for i in option_ids if i not in options or not options[i].is_active]
        if missing:
            raise OrderProblem('One of those items is no longer available.', 'unknown_option')
        sold = sold_quantities(aso)
        subtotal = 0
        lines = []
        for item in data['items']:
            option = options[item['option']]
            if option.quantity_available is not None:
                left = option.quantity_available - sold.get(option.id, 0)
                if item['quantity'] > left:
                    raise OrderProblem(
                        f'Only {max(left, 0)} left of {option.name}.' if left > 0 else f'{option.name} is sold out.',
                        'sold_out',
                    )
            subtotal += option.price_kobo * item['quantity']
            lines.append((option, item['quantity']))
        order = AsoEbiOrder.objects.create(
            aso_ebi=aso,
            buyer_name=data['buyer_name'],
            buyer_phone=data.get('buyer_phone', ''),
            buyer_email=data.get('buyer_email', ''),
            note=data.get('note', ''),
            subtotal_kobo=subtotal,
            added_by_host=by_host,
            consent_at=timezone.now() if consent else None,
        )
        AsoEbiOrderItem.objects.bulk_create([
            AsoEbiOrderItem(
                order=order, option=option, option_name=option.name,
                unit_price_kobo=option.price_kobo, quantity=quantity,
            )
            for option, quantity in lines
        ])
    return order


def check_stock_to_restore(order: AsoEbiOrder) -> None:
    """Raise OrderProblem if bringing back this cancelled order would oversell.
    Locks the option rows first (as create_order does) so two restores, or a
    restore and a new order, can't both take the last pieces. Call inside a
    transaction and keep it open until the order's new status is saved."""
    items = list(order.items.all())
    options = {
        o.id: o for o in AsoEbiOption.objects.select_for_update().filter(pk__in=[i.option_id for i in items])
    }
    sold = sold_quantities(order.aso_ebi)
    for item in items:
        option = options[item.option_id]
        if option.quantity_available is not None and sold.get(option.id, 0) + item.quantity > option.quantity_available:
            raise OrderProblem(f'Not enough {option.name} left to bring this order back.', 'sold_out')


def start_online_payment(order: AsoEbiOrder, email: str) -> str:
    """Start a Paystack checkout for a pending order. Returns the checkout URL."""
    aso = order.aso_ebi
    account = payout_account_for(aso.owner)
    if not (can_pay_online(aso) and account):
        raise OrderProblem('Paying in the app is not available for this aso-ebi.', 'online_unavailable')
    fee = fee_for(order.subtotal_kobo)
    reference = f'{REFERENCE_PREFIX}{uuid.uuid4().hex}'
    order.fee_kobo = fee
    order.paystack_reference = reference
    if email:
        order.buyer_email = email
    order.save(update_fields=['fee_kobo', 'paystack_reference', 'buyer_email', 'updated_at'])
    try:
        data = paystack.initialize_transaction(
            email=order.buyer_email,
            amount_kobo=order.total_kobo,
            reference=reference,
            callback_url=f"{settings.FRONTEND_URL.rstrip('/')}/o/{order.id}",
            metadata={
                'kind': 'aso_ebi',
                'aso_ebi_order_id': str(order.id),
                'cancel_action': f"{settings.FRONTEND_URL.rstrip('/')}/o/{order.id}?payment=cancelled",
            },
            subaccount=account.subaccount_code,
            transaction_charge_kobo=fee,
        )
    except paystack.PaystackError as exc:
        raise OrderProblem(f'Could not start the payment: {exc}', 'paystack_error') from exc
    return data.get('authorization_url') or ''


def fulfill_order_payment(reference: str, transaction_data: dict) -> AsoEbiOrder | None:
    """Mark an order paid from a Paystack transaction. Safe to repeat.
    Returns None if the transaction isn't for an aso-ebi order."""
    metadata = transaction_data.get('metadata') or {}
    if isinstance(metadata, str):
        metadata = {}
    order_id = metadata.get('aso_ebi_order_id')
    if not (reference or '').startswith(REFERENCE_PREFIX) and not order_id:
        return None
    with transaction.atomic():
        query = Q(paystack_reference=reference)
        if order_id:
            # An earlier checkout for the same order (the buyer retried) can still succeed.
            try:
                query |= Q(pk=uuid.UUID(str(order_id)))
            except ValueError:
                pass
        order = AsoEbiOrder.objects.select_for_update().filter(query).first()
        if order is None:
            return None
        if order.status == AsoEbiOrder.Status.PAID or order.payment_method == AsoEbiOrder.Method.ONLINE:
            return order  # already recorded
        if transaction_data.get('status') != 'success':
            return order
        amount = transaction_data.get('amount')
        currency = (transaction_data.get('currency') or '').upper()
        # The current checkout's total is stored; an earlier one used the same fee rule.
        if order.paystack_reference == reference:
            expected = order.total_kobo
        else:
            expected = order.subtotal_kobo + fee_for(order.subtotal_kobo)
        if currency != 'NGN' or not isinstance(amount, int) or amount < expected:
            logger.error('Aso-ebi payment %s: expected %s NGN, got %s %s.', reference, expected, amount, currency)
            return order
        if order.status == AsoEbiOrder.Status.CANCELLED:
            # Paid after the host cancelled it. Bring it back only if the stock is
            # still there; otherwise record the payment on the cancelled order so
            # the host sees it needs refunding.
            try:
                check_stock_to_restore(order)
            except OrderProblem:
                logger.warning('Aso-ebi order %s was paid online after it was cancelled; refund needed.', order.id)
            else:
                order.status = AsoEbiOrder.Status.PAID
        else:
            order.status = AsoEbiOrder.Status.PAID
        order.payment_method = AsoEbiOrder.Method.ONLINE
        order.paid_at = parse_datetime(transaction_data.get('paid_at') or '') or timezone.now()
        order.paystack_reference = reference
        order.fee_kobo = amount - order.subtotal_kobo
        order.paystack_transaction_id = str(transaction_data.get('id') or '')[:32]
        order.channel = (transaction_data.get('channel') or '')[:32]
        order.save()
    logger.info('Aso-ebi order %s paid online (%s).', order.id, reference)
    return order


# Host endpoints ----------------------------------------------------------------


class AsoEbiViewSet(viewsets.GenericViewSet):
    """
    /api/aso-ebi/                      GET ?celebration= | ?event=, POST
    /api/aso-ebi/{id}/                 GET, PATCH, DELETE
    /api/aso-ebi/{id}/options/         POST
    /api/aso-ebi/{id}/options/{opt}/   PATCH, DELETE
    /api/aso-ebi/{id}/orders/          GET ?status=, POST (host adds an order)
    /api/aso-ebi/{id}/orders/{order}/  PATCH
    /api/aso-ebi/{id}/orders/export/   GET (CSV)
    """

    permission_classes = [IsAuthenticated]
    lookup_value_regex = '[0-9a-f-]{36}'

    def get_queryset(self):
        return AsoEbi.objects.select_related('celebration__owner', 'event__owner')

    def _get(self, pk, owner=False) -> AsoEbi | Response:
        aso = get_object_or_404(self.get_queryset(), pk=pk)
        if not can_manage(aso, self.request.user):
            # Hide it from people with no access, like any other object they can't see.
            return _error('Not found.', 'not_found', status.HTTP_404_NOT_FOUND)
        if owner and not is_owner(aso, self.request.user):
            return _error('Only the owner can do that.', 'forbidden', status.HTTP_403_FORBIDDEN)
        return aso

    def _target(self, data) -> tuple[dict, Response | None]:
        user = self.request.user
        celebration_id, event_id = data.get('celebration'), data.get('event')
        if bool(celebration_id) == bool(event_id):
            return {}, _error('Choose a celebration or an event.', 'target_required')
        try:
            if celebration_id:
                celebration = get_object_or_404(Celebration, pk=celebration_id)
                if not access.can_manage_celebration(celebration, user):
                    return {}, _error('Not found.', 'not_found', status.HTTP_404_NOT_FOUND)
                return {'celebration': celebration}, None
            event = get_object_or_404(Event, pk=event_id)
        except (ValueError, serializers.ValidationError):
            return {}, _error('Not found.', 'not_found', status.HTTP_404_NOT_FOUND)
        if not access.can_manage(event, user):
            return {}, _error('Not found.', 'not_found', status.HTTP_404_NOT_FOUND)
        return {'event': event}, None

    def _check_online(self, aso: AsoEbi, turning_on: bool) -> Response | None:
        if not turning_on or aso.online_payments:
            return None
        if not is_owner(aso, self.request.user):
            return _error('Only the owner can turn on paying in the app.', 'forbidden', status.HTTP_403_FORBIDDEN)
        if not online_switched_on():
            return _error('Paying in the app is not available yet.', 'online_payments_off')
        account = payout_account_for(self.request.user)
        if not (account and account.is_ready):
            return _error('Add the bank account you want to be paid into first.', 'payout_account_required')
        return None

    # Aso-ebi ------------------------------------------------------------------

    def list(self, request):
        target, problem = self._target(request.query_params)
        if problem:
            return problem
        items = self.get_queryset().filter(**target)
        return Response([aso_payload(a, request.user, request, full=False) for a in items])

    def create(self, request):
        target, problem = self._target(request.data)
        if problem:
            return problem
        serializer = AsoEbiSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        if serializer.validated_data.get('online_payments'):
            return _error('Add your items first, then turn on paying in the app.', 'online_later')
        aso = serializer.save(created_by=request.user, **target)
        return Response(aso_payload(aso, request.user, request), status=status.HTTP_201_CREATED)

    def retrieve(self, request, pk=None):
        aso = self._get(pk)
        if isinstance(aso, Response):
            return aso
        return Response(aso_payload(aso, request.user, request))

    def partial_update(self, request, pk=None):
        aso = self._get(pk)
        if isinstance(aso, Response):
            return aso
        serializer = AsoEbiSerializer(aso, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        if 'online_payments' in serializer.validated_data:
            turning_on = serializer.validated_data['online_payments']
            problem = self._check_online(aso, turning_on)
            if problem:
                return problem
            if not turning_on and not aso.online_payments:
                serializer.validated_data.pop('online_payments')
        serializer.save()
        return Response(aso_payload(aso, request.user, request))

    def destroy(self, request, pk=None):
        aso = self._get(pk)
        if isinstance(aso, Response):
            return aso
        if aso.orders.exists():
            return _error(
                'This aso-ebi has orders, so it can\'t be deleted. Close it to stop new orders.',
                'has_orders', status.HTTP_409_CONFLICT,
            )
        aso.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    # Options ------------------------------------------------------------------

    @action(detail=True, methods=['post'])
    def options(self, request, pk=None):
        aso = self._get(pk)
        if isinstance(aso, Response):
            return aso
        serializer = OptionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        if 'sort_order' not in serializer.validated_data:
            serializer.validated_data['sort_order'] = aso.options.count()
        option = serializer.save(aso_ebi=aso)
        return Response(option_payload(option, {}, request), status=status.HTTP_201_CREATED)

    @action(detail=True, methods=['patch', 'delete'], url_path=r'options/(?P<option_id>[0-9a-f-]{36})')
    def option_detail(self, request, pk=None, option_id=None):
        aso = self._get(pk)
        if isinstance(aso, Response):
            return aso
        option = get_object_or_404(AsoEbiOption, pk=option_id, aso_ebi=aso)
        if request.method == 'DELETE':
            if option.order_items.exists():
                # Orders refer to it; hide it from buyers instead.
                option.is_active = False
                option.save(update_fields=['is_active'])
                return Response(option_payload(option, sold_quantities(aso), request))
            if option.image:
                option.image.delete(save=False)
            option.delete()
            return Response(status=status.HTTP_204_NO_CONTENT)
        serializer = OptionSerializer(option, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        old_image = option.image.name if option.image else ''
        option = serializer.save()
        if old_image and 'image' in serializer.validated_data and (option.image.name if option.image else '') != old_image:
            option.image.storage.delete(old_image)
        return Response(option_payload(option, sold_quantities(aso), request))

    # Orders -------------------------------------------------------------------

    @action(detail=True, methods=['get', 'post'])
    def orders(self, request, pk=None):
        aso = self._get(pk)
        if isinstance(aso, Response):
            return aso
        if request.method == 'GET':
            orders = aso.orders.prefetch_related('items')
            wanted = request.query_params.get('status')
            if wanted in AsoEbiOrder.Status.values:
                orders = orders.filter(status=wanted)
            return Response([order_payload(o) for o in orders])

        serializer = OrderInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        paid_with = request.data.get('payment_method') or ''
        if paid_with and paid_with not in (AsoEbiOrder.Method.TRANSFER, AsoEbiOrder.Method.CASH):
            return _error('Choose bank transfer or cash.', 'invalid_method')
        try:
            order = create_order(aso, serializer.validated_data, by_host=True)
        except OrderProblem as problem:
            return _error(problem.detail, problem.code)
        if paid_with:
            order.status = AsoEbiOrder.Status.PAID
            order.payment_method = paid_with
            order.paid_at = timezone.now()
            order.marked_paid_by = request.user
            order.save(update_fields=['status', 'payment_method', 'paid_at', 'marked_paid_by', 'updated_at'])
        return Response(order_payload(order), status=status.HTTP_201_CREATED)

    @action(detail=True, methods=['patch'], url_path=r'orders/(?P<order_id>[0-9a-f-]{36})')
    def order_detail(self, request, pk=None, order_id=None):
        """PATCH {status, payment_method, collected, note}."""
        aso = self._get(pk)
        if isinstance(aso, Response):
            return aso
        with transaction.atomic():
            order = get_object_or_404(AsoEbiOrder.objects.select_for_update(), pk=order_id, aso_ebi=aso)
            fields = {'updated_at'}
            new_status = request.data.get('status')
            if new_status is not None and new_status != order.status:
                if order.payment_method == AsoEbiOrder.Method.ONLINE:
                    if order.status == AsoEbiOrder.Status.PAID:
                        return _error(
                            'This order was paid in the app. Contact support to refund it.', 'paid_online',
                        )
                    # Cancelled, then paid in the app: it can only come back as paid.
                    if new_status not in (AsoEbiOrder.Status.PAID, AsoEbiOrder.Status.PENDING):
                        return _error('Unknown status.', 'invalid_status')
                    try:
                        check_stock_to_restore(order)
                    except OrderProblem as problem:
                        return _error(problem.detail, problem.code)
                    order.status = AsoEbiOrder.Status.PAID
                    order.save(update_fields=['status', 'updated_at'])
                    return Response(order_payload(order))
                if order.status == AsoEbiOrder.Status.CANCELLED and new_status in (
                    AsoEbiOrder.Status.PAID, AsoEbiOrder.Status.PENDING,
                ):
                    try:
                        check_stock_to_restore(order)
                    except OrderProblem as problem:
                        return _error(problem.detail, problem.code)
                if new_status == AsoEbiOrder.Status.CANCELLED and order.paystack_reference:
                    problem = self._settle_checkout(order)
                    if problem:
                        return problem
                if new_status == AsoEbiOrder.Status.PAID:
                    method = request.data.get('payment_method') or AsoEbiOrder.Method.TRANSFER
                    if method not in (AsoEbiOrder.Method.TRANSFER, AsoEbiOrder.Method.CASH):
                        return _error('Choose bank transfer or cash.', 'invalid_method')
                    order.payment_method = method
                    order.paid_at = timezone.now()
                    order.marked_paid_by = request.user
                    order.fee_kobo = 0  # no in-app fee on money paid to the host directly
                    fields |= {'payment_method', 'paid_at', 'marked_paid_by', 'fee_kobo'}
                elif new_status == AsoEbiOrder.Status.PENDING:
                    order.payment_method = ''
                    order.paid_at = None
                    order.marked_paid_by = None
                    order.collected_at = None
                    fields |= {'payment_method', 'paid_at', 'marked_paid_by', 'collected_at'}
                elif new_status == AsoEbiOrder.Status.CANCELLED:
                    order.collected_at = None
                    fields.add('collected_at')
                else:
                    return _error('Unknown status.', 'invalid_status')
                order.status = new_status
                fields.add('status')
            if 'collected' in request.data:
                collected = request.data.get('collected') in (True, 'true', '1', 1)
                if collected and order.status != AsoEbiOrder.Status.PAID:
                    return _error('Mark the order paid before it is collected.', 'not_paid')
                order.collected_at = (order.collected_at or timezone.now()) if collected else None
                fields.add('collected_at')
            if 'note' in request.data:
                order.note = str(request.data.get('note') or '')[:300]
                fields.add('note')
            order.save(update_fields=list(fields))
        return Response(order_payload(order))

    def _settle_checkout(self, order: AsoEbiOrder) -> Response | None:
        """Before cancelling an order that started paying in the app, ask Paystack
        whether that checkout went through. If it did, record it and refuse."""
        try:
            data = paystack.verify_transaction(order.paystack_reference)
        except paystack.PaystackError as exc:
            return _error(
                f'This order started paying in the app and we could not check it: {exc}. Try again shortly.',
                'paystack_error', status.HTTP_502_BAD_GATEWAY,
            )
        fulfill_order_payment(order.paystack_reference, data)
        order.refresh_from_db()
        if order.status == AsoEbiOrder.Status.PAID:
            return _error('This order was just paid in the app, so it can\'t be cancelled.', 'paid_online',
                          status.HTTP_409_CONFLICT)
        return None

    @action(detail=True, methods=['get'], url_path='orders/export')
    def export_orders(self, request, pk=None):
        aso = self._get(pk)
        if isinstance(aso, Response):
            return aso
        response = HttpResponse(content_type='text/csv')
        response['Content-Disposition'] = 'attachment; filename="aso-ebi-orders.csv"'
        writer = csv.writer(response)
        writer.writerow(['Name', 'Phone', 'Items', 'Note', 'Amount (NGN)', 'Status', 'Paid by', 'Paid at', 'Collected'])
        for order in aso.orders.prefetch_related('items'):
            writer.writerow([
                _safe_cell(order.buyer_name),
                _safe_cell(order.buyer_phone),
                _safe_cell('; '.join(f'{i.quantity} × {i.option_name}' for i in order.items.all())),
                _safe_cell(order.note),
                f'{order.subtotal_kobo / 100:.2f}',
                order.get_status_display(),
                order.get_payment_method_display() if order.payment_method else '',
                order.paid_at.strftime('%Y-%m-%d %H:%M') if order.paid_at else '',
                'Yes' if order.collected_at else 'No',
            ])
        return response


def _safe_cell(value: str) -> str:
    """Stop spreadsheet apps treating buyer-typed text as a formula."""
    value = value or ''
    return f"'{value}" if value[:1] in ('=', '+', '-', '@', '\t', '\r') else value


# Payout account (owner) ----------------------------------------------------------


def payout_payload(account: PayoutAccount | None) -> dict:
    return {
        'switched_on': online_switched_on(),
        'account': None if account is None else {
            'bank_code': account.bank_code,
            'bank_name': account.bank_name,
            'account_number': _mask(account.account_number),
            'account_name': account.account_name,
            'ready': account.is_ready,
        },
    }


@api_view(['GET', 'PUT'])
@permission_classes([IsAuthenticated])
def payout_account(request):
    """GET / PUT {bank_code, account_number} /api/payout-account/"""
    account = payout_account_for(request.user)
    if request.method == 'GET':
        return Response(payout_payload(account))
    if not online_switched_on():
        return _error('Paying in the app is not available yet.', 'online_payments_off', status.HTTP_503_SERVICE_UNAVAILABLE)
    bank_code = str(request.data.get('bank_code') or '').strip()
    account_number = str(request.data.get('account_number') or '').strip()
    if not bank_code:
        return _error('Choose your bank.', 'bank_required')
    if not (account_number.isdigit() and len(account_number) == 10):
        return _error('Enter the 10-digit account number (NUBAN).', 'invalid_account_number')
    try:
        banks = {bank['code']: bank['name'] for bank in paystack.list_banks()}
        if bank_code not in banks:
            return _error('Choose your bank.', 'bank_required')
        account_name = paystack.resolve_account(account_number, bank_code)
        if not account_name:
            return _error('We could not find that account. Check the number and bank.', 'account_not_found')
        business_name = _display_name(request.user) or account_name
        if account and account.subaccount_code:
            code = paystack.update_subaccount(
                account.subaccount_code, business_name=business_name, bank_code=bank_code, account_number=account_number,
            )
        else:
            code = paystack.create_subaccount(business_name=business_name, bank_code=bank_code, account_number=account_number)
    except paystack.PaystackError as exc:
        return _error(f'Could not check that account: {exc}', 'paystack_error', status.HTTP_502_BAD_GATEWAY)
    account, _ = PayoutAccount.objects.update_or_create(user=request.user, defaults={
        'bank_code': bank_code,
        'bank_name': banks[bank_code],
        'account_number': account_number,
        'account_name': account_name,
        'subaccount_code': code,
    })
    return Response(payout_payload(account))


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def payout_banks(request):
    """GET /api/payout-account/banks/"""
    if not online_switched_on():
        return Response([])
    try:
        return Response(paystack.list_banks())
    except paystack.PaystackError as exc:
        return _error(f'Could not load banks: {exc}', 'paystack_error', status.HTTP_502_BAD_GATEWAY)


# Public (buyers) -----------------------------------------------------------------


def _public_aso(aso_id) -> AsoEbi:
    return get_object_or_404(AsoEbi.objects.select_related('celebration__owner', 'event__owner'), pk=aso_id)


def _public_order(order_id) -> AsoEbiOrder:
    return get_object_or_404(
        AsoEbiOrder.objects.select_related('aso_ebi__celebration__owner', 'aso_ebi__event__owner')
        .prefetch_related('items'),
        pk=order_id,
    )


@api_view(['GET'])
@permission_classes([AllowAny])
def public_aso_ebi(request, aso_id):
    """GET /api/aso-ebi-shop/{id}/ — what buyers can order."""
    return Response(public_aso_payload(_public_aso(aso_id), request))


@api_view(['POST'])
@permission_classes([AllowAny])
@throttle_classes([AnonRateThrottle])
def public_place_order(request, aso_id):
    """POST /api/aso-ebi-shop/{id}/orders/ {buyer_name, buyer_phone, buyer_email?, note,
    items: [{option, quantity}], consent, pay_online?}"""
    aso = _public_aso(aso_id)
    if not accepting_orders(aso):
        return _error('This aso-ebi is no longer taking orders.', 'closed')
    serializer = PublicOrderInputSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    data = serializer.validated_data
    if data['pay_online']:
        if not can_pay_online(aso):
            return _error('Paying in the app is not available for this aso-ebi.', 'online_unavailable')
        if not data['buyer_email']:
            return _error('Enter your email to pay in the app.', 'email_required')
    try:
        order = create_order(aso, data, consent=True)
        authorization_url = start_online_payment(order, data['buyer_email']) if data['pay_online'] else None
    except OrderProblem as problem:
        if problem.code == 'paystack_error':
            # The order stands; the buyer can pay by transfer or retry from their order page.
            return Response({**public_order_payload(order), 'payment_error': problem.detail}, status=status.HTTP_201_CREATED)
        return _error(problem.detail, problem.code)
    return Response({**public_order_payload(order), 'authorization_url': authorization_url}, status=status.HTTP_201_CREATED)


@api_view(['GET'])
@permission_classes([AllowAny])
def public_order(request, order_id):
    """GET /api/aso-ebi-orders/{id}/ — the buyer's order page. The id is their key."""
    return Response(public_order_payload(_public_order(order_id)))


@api_view(['POST'])
@permission_classes([AllowAny])
@throttle_classes([AnonRateThrottle])
def public_transfer_sent(request, order_id):
    """POST /api/aso-ebi-orders/{id}/transfer-sent/ — the buyer says they paid by transfer."""
    order = _public_order(order_id)
    if order.status == AsoEbiOrder.Status.PENDING and order.transfer_claimed_at is None:
        order.transfer_claimed_at = timezone.now()
        order.save(update_fields=['transfer_claimed_at', 'updated_at'])
    return Response(public_order_payload(order))


@api_view(['POST'])
@permission_classes([AllowAny])
@throttle_classes([AnonRateThrottle])
def public_pay(request, order_id):
    """POST /api/aso-ebi-orders/{id}/pay/ {email?} — start (or retry) paying in the app."""
    order = _public_order(order_id)
    if order.status != AsoEbiOrder.Status.PENDING:
        return _error('This order no longer needs paying.', 'not_pending')
    email = str(request.data.get('email') or order.buyer_email or '').strip()
    try:
        serializers.EmailField().run_validation(email)
    except serializers.ValidationError:
        return _error('Enter your email to pay in the app.', 'email_required')
    try:
        url = start_online_payment(order, email)
    except OrderProblem as problem:
        return _error(problem.detail, problem.code, status.HTTP_502_BAD_GATEWAY if problem.code == 'paystack_error' else 400)
    return Response({'authorization_url': url})


@api_view(['POST'])
@permission_classes([AllowAny])
@throttle_classes([AnonRateThrottle])
def public_verify(request, order_id):
    """POST /api/aso-ebi-orders/{id}/verify/ — check the payment after returning from Paystack."""
    order = _public_order(order_id)
    if order.status == AsoEbiOrder.Status.PENDING and order.paystack_reference:
        try:
            fulfill_order_payment(order.paystack_reference, paystack.verify_transaction(order.paystack_reference))
        except paystack.PaystackError as exc:
            return _error(f'Could not confirm the payment yet: {exc}', 'paystack_error', status.HTTP_502_BAD_GATEWAY)
        order = _public_order(order_id)
    return Response(public_order_payload(order))
