"""Digital gifts (roadmap 2.3): guests give the hosts money, any amount or
towards a wishlist item, with a message. The hosts keep a thank-you list.

Like aso-ebi, there are two ways to give:

- Bank transfer or cash (always available). The guest records their gift and
  message, sees the hosts' bank details, can say "I've sent it", and the host
  marks it received.
- In the app (when HOST_PAYMENTS_ONLINE is on, Paystack is configured, the
  owner has a payout account and turned it on). Paystack settles the gift to
  the host's bank; the guest pays bidden's fee on top.

Only the hosts and their team see gifts. Guests see their own gift, and
wishlist progress as a percentage. A sender can also agree to show their name
and message on the gift wall at the venue (gift_wall.py).
"""

from __future__ import annotations

import csv
import logging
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

from . import access, gift_wall, guest_refs, paystack, privacy
from .asoebi import _image_url, _safe_cell, _target_payload
from .hostpay import fee_for, fee_settings, online_switched_on, payout_account_for, payout_ready
from .members import public_host_name
from .models import Celebration, CelebrationGuest, Event, Gift, GiftPage, Invitation, WishlistItem
from .phones import InvalidPhoneNumber, normalize_phone

logger = logging.getLogger(__name__)

REFERENCE_PREFIX = 'gift_'
MIN_GIFT_KOBO = 10000          # ₦100
MAX_GIFT_KOBO = 1_000_000_000  # ₦10,000,000


def _error(detail: str, code: str, http_status=status.HTTP_400_BAD_REQUEST, **extra) -> Response:
    return Response({'detail': detail, 'code': code, **extra}, status=http_status)


class GiftProblem(Exception):
    def __init__(self, detail: str, code: str):
        super().__init__(detail)
        self.detail = detail
        self.code = code


# Rules -----------------------------------------------------------------------


def is_remembrance(target: dict) -> bool:
    """A celebration of life: guests 'support the family' rather than give gifts."""
    if target.get('event') is not None:
        return target['event'].occasion == 'remembrance'
    celebration = target.get('celebration')
    return bool(celebration and celebration.events.filter(occasion='remembrance').exists())


def can_manage(page: GiftPage, user) -> bool:
    if page.celebration_id:
        return access.can_manage_celebration(page.celebration, user)
    return access.can_manage(page.event, user)


def is_owner(page: GiftPage, user) -> bool:
    return bool(user and user.is_authenticated and page.owner.id == user.id)


def can_pay_online(page: GiftPage) -> bool:
    return bool(page.online_payments and online_switched_on() and payout_ready(page.owner))


def open_gift_page_for_event(event: Event) -> GiftPage | None:
    """The gift page a guest of this event should see: the event's own, or its celebration's."""
    page = GiftPage.objects.filter(event=event, is_open=True).first()
    if page is None and event.celebration_id:
        page = GiftPage.objects.filter(celebration_id=event.celebration_id, is_open=True).first()
    return page


def given_towards(page: GiftPage) -> dict:
    """Amount given towards each wishlist item, counting every gift not marked not received."""
    rows = (
        Gift.objects.filter(gift_page=page, item__isnull=False)
        .exclude(status=Gift.Status.CANCELLED)
        .values('item_id')
        .annotate(total=Sum('amount_kobo'))
    )
    return {row['item_id']: row['total'] for row in rows}


# Serializers -----------------------------------------------------------------


class GiftPageSerializer(serializers.ModelSerializer):
    class Meta:
        model = GiftPage
        fields = [
            'title', 'message', 'accepts_cash', 'bank_name', 'account_number', 'account_name',
            'is_open', 'online_payments',
        ]

    def validate_account_number(self, value):
        value = (value or '').strip()
        if value and (not value.isdigit() or len(value) != 10):
            raise serializers.ValidationError('Enter the 10-digit account number (NUBAN).')
        return value


class WishlistItemSerializer(serializers.ModelSerializer):
    class Meta:
        model = WishlistItem
        fields = ['name', 'description', 'price_kobo', 'allow_partial', 'image', 'is_active', 'sort_order']
        extra_kwargs = {'image': {'required': False, 'allow_null': True}}

    def validate_price_kobo(self, value):
        if value < MIN_GIFT_KOBO:
            raise serializers.ValidationError('Set a price of at least ₦100.')
        if value > MAX_GIFT_KOBO:
            raise serializers.ValidationError('That price is too high.')
        return value


class GiftInputSerializer(serializers.Serializer):
    giver_name = serializers.CharField(max_length=120)
    giver_phone = serializers.CharField(max_length=30, required=False, allow_blank=True, default='')
    giver_email = serializers.EmailField(required=False, allow_blank=True, default='')
    message = serializers.CharField(max_length=1000, required=False, allow_blank=True, default='')
    amount_kobo = serializers.IntegerField(min_value=MIN_GIFT_KOBO, max_value=MAX_GIFT_KOBO)
    item = serializers.UUIDField(required=False, allow_null=True, default=None)

    def validate_giver_name(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError('Enter a name.')
        return value

    def validate_giver_phone(self, value):
        value = (value or '').strip()
        if not value:
            return ''
        try:
            return normalize_phone(value)
        except InvalidPhoneNumber as exc:
            raise serializers.ValidationError(str(exc)) from exc


class PublicGiftInputSerializer(GiftInputSerializer):
    consent = serializers.BooleanField()
    pay_online = serializers.BooleanField(required=False, default=False)
    # The gift wall at the venue: their own choice, never needed to give.
    wall = serializers.BooleanField(required=False, default=False)
    wall_amount = serializers.BooleanField(required=False, default=False)
    # Whose page the gift came from (guest_refs). The ids are the older form, still sent by open pages.
    ref = serializers.CharField(max_length=64, required=False, allow_blank=True, default='')
    invitation = serializers.UUIDField(required=False, allow_null=True, default=None)
    guest = serializers.UUIDField(required=False, allow_null=True, default=None)

    def validate_consent(self, value):
        if not value:
            raise serializers.ValidationError('Please agree to share your name and message with the hosts.')
        return value


# Payloads ----------------------------------------------------------------------


def item_payload(item: WishlistItem, given: dict, request=None, public=False) -> dict:
    total = given.get(item.id, 0)
    remaining = max(item.price_kobo - total, 0)
    data = {
        'id': str(item.id),
        'name': item.name,
        'description': item.description,
        'price_kobo': item.price_kobo,
        'allow_partial': item.allow_partial,
        'image_url': _image_url(item, request),
        'percent': min(100, round(total * 100 / item.price_kobo)) if item.price_kobo else 0,
        'remaining_kobo': remaining,
    }
    if not public:
        data.update({'given_kobo': total, 'is_active': item.is_active, 'sort_order': item.sort_order})
    return data


def gift_payload(gift: Gift) -> dict:
    return {
        'id': str(gift.id),
        'giver_name': gift.giver_name,
        'giver_phone': gift.giver_phone,
        'giver_email': gift.giver_email,
        'message': gift.message,
        'amount_kobo': gift.amount_kobo,
        'fee_kobo': gift.fee_kobo,
        'total_kobo': gift.total_kobo,
        'item': {'id': str(gift.item_id), 'name': gift.item.name} if gift.item_id else None,
        'status': gift.status,
        'payment_method': gift.payment_method,
        'transfer_claimed_at': gift.transfer_claimed_at,
        'received_at': gift.received_at,
        'thanked_at': gift.thanked_at,
        'added_by_host': gift.added_by_host,
        'wall': {
            'agreed': gift.wall_consent_at is not None, 'show_amount': gift.wall_show_amount, 'state': gift.wall_state,
        },
        'created_at': gift.created_at,
    }


def summary_payload(page: GiftPage) -> dict:
    gifts = page.gifts.exclude(status=Gift.Status.CANCELLED)
    received = gifts.filter(status=Gift.Status.RECEIVED)
    pending = gifts.filter(status=Gift.Status.PENDING)
    return {
        'gifts': gifts.count(),
        'received': received.count(),
        'received_kobo': received.aggregate(total=Sum('amount_kobo'))['total'] or 0,
        'pending': pending.count(),
        'pending_kobo': pending.aggregate(total=Sum('amount_kobo'))['total'] or 0,
        'transfers_to_confirm': pending.filter(transfer_claimed_at__isnull=False).count(),
        'to_thank': received.filter(thanked_at__isnull=True).count(),
    }


def page_payload(page: GiftPage, user, request=None, full=True) -> dict:
    data = {
        'id': str(page.id),
        'title': page.title,
        'message': page.message,
        'accepts_cash': page.accepts_cash,
        'bank_name': page.bank_name,
        'account_number': page.account_number,
        'account_name': page.account_name,
        'is_open': page.is_open,
        'online_payments': page.online_payments,
        'target': _target_payload(page),
        'is_owner': is_owner(page, user),
        'summary': summary_payload(page),
        'wall': gift_wall.host_payload(page),
        'created_at': page.created_at,
    }
    if full:
        given = given_towards(page)
        data['items'] = [item_payload(i, given, request) for i in page.items.all()]
        data['online'] = {
            'switched_on': online_switched_on(),
            'payout_ready': payout_ready(page.owner),
            'active': can_pay_online(page),
            **fee_settings(),
        }
    return data


def public_page_payload(page: GiftPage, request=None) -> dict:
    given = given_towards(page)
    return {
        'id': str(page.id),
        'title': page.title,
        'message': page.message,
        'accepts_cash': page.accepts_cash,
        'is_open': page.is_open,
        'target': _target_payload(page),
        'host_name': public_host_name(page.owner),
        'items': [item_payload(i, given, request, public=True) for i in page.items.filter(is_active=True)],
        'can_pay_online': can_pay_online(page),
        'wall_on': gift_wall.is_live(page),
        **fee_settings(),
    }


def public_gift_payload(gift: Gift) -> dict:
    page = gift.gift_page
    data = gift_payload(gift)
    for private in ('added_by_host', 'thanked_at'):
        data.pop(private)
    data['wall'] = gift_wall.giver_payload(gift)
    data['gift_page'] = {
        'id': str(page.id), 'title': page.title, 'target': _target_payload(page), 'host_name': public_host_name(page.owner),
    }
    data['can_pay_online'] = gift.status == Gift.Status.PENDING and can_pay_online(page)
    data['online_total_kobo'] = gift.amount_kobo + fee_for(gift.amount_kobo)
    if gift.status == Gift.Status.PENDING:
        data['bank'] = {
            'bank_name': page.bank_name, 'account_number': page.account_number, 'account_name': page.account_name,
        } if page.account_number else None
    return data


# Giving ------------------------------------------------------------------------


def create_gift(page: GiftPage, data: dict, *, by_host=False, consent=False,
                invitation=None, celebration_guest=None) -> Gift:
    """Check the wishlist item (under a lock) and save the gift."""
    with transaction.atomic():
        item = None
        if data.get('item'):
            item = WishlistItem.objects.select_for_update().filter(pk=data['item'], gift_page=page).first()
            if item is None or not item.is_active:
                raise GiftProblem('That wishlist item is no longer available.', 'unknown_item')
            remaining = item.price_kobo - given_towards(page).get(item.id, 0)
            if remaining <= 0:
                raise GiftProblem(f'{item.name} has already been given. Thank you!', 'fully_given')
            if not item.allow_partial and data['amount_kobo'] != item.price_kobo:
                raise GiftProblem(f'{item.name} is given as a whole.', 'whole_item_only')
            if data['amount_kobo'] > remaining:
                raise GiftProblem(
                    f'Only ₦{remaining / 100:,.0f} is left towards {item.name}.', 'more_than_remaining',
                )
        elif not page.accepts_cash and not by_host:
            raise GiftProblem('Choose something from the wishlist.', 'item_required')
        return Gift.objects.create(
            gift_page=page,
            item=item,
            invitation=invitation,
            celebration_guest=celebration_guest,
            giver_name=data['giver_name'],
            giver_phone=data.get('giver_phone', ''),
            giver_email=data.get('giver_email', ''),
            message=data.get('message', ''),
            amount_kobo=data['amount_kobo'],
            added_by_host=by_host,
            consent_at=timezone.now() if consent else None,
        )


def start_online_payment(gift: Gift, email: str) -> str:
    page = gift.gift_page
    account = payout_account_for(page.owner)
    if not (can_pay_online(page) and account):
        raise GiftProblem('Giving in the app is not available here.', 'online_unavailable')
    fee = fee_for(gift.amount_kobo)
    reference = f'{REFERENCE_PREFIX}{uuid.uuid4().hex}'
    gift.fee_kobo = fee
    gift.paystack_reference = reference
    if email:
        gift.giver_email = email
    gift.save(update_fields=['fee_kobo', 'paystack_reference', 'giver_email', 'updated_at'])
    base = settings.FRONTEND_URL.rstrip('/')
    try:
        data = paystack.initialize_transaction(
            email=gift.giver_email,
            amount_kobo=gift.total_kobo,
            reference=reference,
            callback_url=f'{base}/gift/{gift.id}',
            metadata={
                'kind': 'gift',
                'gift_id': str(gift.id),
                'cancel_action': f'{base}/gift/{gift.id}?payment=cancelled',
            },
            subaccount=account.subaccount_code,
            transaction_charge_kobo=fee,
        )
    except paystack.PaystackError as exc:
        raise GiftProblem(f'Could not start the payment: {exc}', 'paystack_error') from exc
    return data.get('authorization_url') or ''


def fulfill_gift_payment(reference: str, transaction_data: dict) -> Gift | None:
    """Mark a gift received from a Paystack transaction. Safe to repeat.
    Returns None if the transaction isn't for a gift."""
    metadata = transaction_data.get('metadata') or {}
    if isinstance(metadata, str):
        metadata = {}
    gift_id = metadata.get('gift_id')
    if not (reference or '').startswith(REFERENCE_PREFIX) and not gift_id:
        return None
    with transaction.atomic():
        query = Q(paystack_reference=reference)
        if gift_id:
            try:
                query |= Q(pk=uuid.UUID(str(gift_id)))  # an earlier checkout for the same gift
            except ValueError:
                pass
        gift = Gift.objects.select_for_update().filter(query).first()
        if gift is None:
            return None
        if gift.payment_method == Gift.Method.ONLINE and gift.status == Gift.Status.RECEIVED:
            return gift
        if transaction_data.get('status') != 'success':
            return gift
        amount = transaction_data.get('amount')
        currency = (transaction_data.get('currency') or '').upper()
        expected = gift.total_kobo if gift.paystack_reference == reference else gift.amount_kobo + fee_for(gift.amount_kobo)
        if currency != 'NGN' or not isinstance(amount, int) or amount < expected:
            logger.error('Gift payment %s: expected %s NGN, got %s %s.', reference, expected, amount, currency)
            return gift
        # The money reached the host, so the gift counts even if it had been
        # marked not received in the meantime.
        gift.status = Gift.Status.RECEIVED
        gift.payment_method = Gift.Method.ONLINE
        gift.received_at = parse_datetime(transaction_data.get('paid_at') or '') or timezone.now()
        gift.paystack_reference = reference
        gift.fee_kobo = amount - gift.amount_kobo
        gift.paystack_transaction_id = str(transaction_data.get('id') or '')[:32]
        gift.channel = (transaction_data.get('channel') or '')[:32]
        gift.save()
    logger.info('Gift %s received online (%s).', gift.id, reference)
    return gift


# Host endpoints ----------------------------------------------------------------


class GiftPageViewSet(viewsets.GenericViewSet):
    """
    /api/gift-pages/                     GET ?celebration= | ?event=, POST
    /api/gift-pages/{id}/                GET, PATCH, DELETE
    /api/gift-pages/{id}/wall/           PATCH (the screen at the venue)
    /api/gift-pages/{id}/items/          POST
    /api/gift-pages/{id}/items/{item}/   PATCH, DELETE
    /api/gift-pages/{id}/gifts/          GET ?status=, POST (host records a gift)
    /api/gift-pages/{id}/gifts/{gift}/   PATCH
    /api/gift-pages/{id}/gifts/export/   GET (CSV)
    """

    permission_classes = [IsAuthenticated]
    lookup_value_regex = '[0-9a-f-]{36}'

    def get_queryset(self):
        return GiftPage.objects.select_related('celebration__owner', 'event__owner')

    def _get(self, pk) -> GiftPage | Response:
        page = get_object_or_404(self.get_queryset(), pk=pk)
        if not can_manage(page, self.request.user):
            return _error('Not found.', 'not_found', status.HTTP_404_NOT_FOUND)
        return page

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

    # Page -----------------------------------------------------------------------

    def list(self, request):
        target, problem = self._target(request.query_params)
        if problem:
            return problem
        return Response([page_payload(p, request.user, request, full=False) for p in self.get_queryset().filter(**target)])

    def create(self, request):
        target, problem = self._target(request.data)
        if problem:
            return problem
        existing = GiftPage.objects.filter(**target).first()
        if existing:
            return _error('There is already a gift page here.', 'exists', status.HTTP_409_CONFLICT, id=str(existing.id))
        serializer = GiftPageSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        serializer.validated_data.pop('online_payments', None)
        if 'title' not in request.data and is_remembrance(target):
            serializer.validated_data['title'] = 'Support the family'
        page = serializer.save(created_by=request.user, **target)
        return Response(page_payload(page, request.user, request), status=status.HTTP_201_CREATED)

    def retrieve(self, request, pk=None):
        page = self._get(pk)
        if isinstance(page, Response):
            return page
        return Response(page_payload(page, request.user, request))

    def partial_update(self, request, pk=None):
        page = self._get(pk)
        if isinstance(page, Response):
            return page
        serializer = GiftPageSerializer(page, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        if serializer.validated_data.get('online_payments') and not page.online_payments:
            if not is_owner(page, request.user):
                return _error('Only the owner can turn on giving in the app.', 'forbidden', status.HTTP_403_FORBIDDEN)
            if not online_switched_on():
                return _error('Giving in the app is not available yet.', 'online_payments_off')
            if not payout_ready(request.user):
                return _error('Add the bank account you want to be paid into first.', 'payout_account_required')
        serializer.save()
        return Response(page_payload(page, request.user, request))

    def destroy(self, request, pk=None):
        page = self._get(pk)
        if isinstance(page, Response):
            return page
        if page.gifts.exists():
            return _error(
                'This gift page has gifts, so it can\'t be deleted. Close it to stop new gifts.',
                'has_gifts', status.HTTP_409_CONFLICT,
            )
        page.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=True, methods=['patch'])
    def wall(self, request, pk=None):
        """PATCH {on?, review?, new_link?}: the gift wall at the venue."""
        page = self._get(pk)
        if isinstance(page, Response):
            return page
        return gift_wall.update_wall(page, request.data) or Response(page_payload(page, request.user, request))

    # Wishlist -------------------------------------------------------------------

    @action(detail=True, methods=['post'])
    def items(self, request, pk=None):
        page = self._get(pk)
        if isinstance(page, Response):
            return page
        serializer = WishlistItemSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        if 'sort_order' not in serializer.validated_data:
            serializer.validated_data['sort_order'] = page.items.count()
        item = serializer.save(gift_page=page)
        return Response(item_payload(item, {}, request), status=status.HTTP_201_CREATED)

    @action(detail=True, methods=['patch', 'delete'], url_path=r'items/(?P<item_id>[0-9a-f-]{36})')
    def item_detail(self, request, pk=None, item_id=None):
        page = self._get(pk)
        if isinstance(page, Response):
            return page
        item = get_object_or_404(WishlistItem, pk=item_id, gift_page=page)
        if request.method == 'DELETE':
            if item.gifts.exists():
                item.is_active = False  # gifts refer to it: hide it instead
                item.save(update_fields=['is_active'])
                return Response(item_payload(item, given_towards(page), request))
            if item.image:
                item.image.delete(save=False)
            item.delete()
            return Response(status=status.HTTP_204_NO_CONTENT)
        serializer = WishlistItemSerializer(item, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        old_image = item.image.name if item.image else ''
        item = serializer.save()
        if old_image and 'image' in serializer.validated_data and (item.image.name if item.image else '') != old_image:
            item.image.storage.delete(old_image)
        return Response(item_payload(item, given_towards(page), request))

    # Gifts ----------------------------------------------------------------------

    @action(detail=True, methods=['get', 'post'])
    def gifts(self, request, pk=None):
        page = self._get(pk)
        if isinstance(page, Response):
            return page
        if request.method == 'GET':
            gifts = page.gifts.select_related('item')
            wanted = request.query_params.get('status')
            if wanted in Gift.Status.values:
                gifts = gifts.filter(status=wanted)
            return Response([gift_payload(g) for g in gifts])

        serializer = GiftInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        method = request.data.get('payment_method') or Gift.Method.CASH
        if method not in (Gift.Method.TRANSFER, Gift.Method.CASH):
            return _error('Choose bank transfer or cash.', 'invalid_method')
        try:
            gift = create_gift(page, serializer.validated_data, by_host=True)
        except GiftProblem as problem:
            return _error(problem.detail, problem.code)
        # The host records gifts they already have (e.g. cash on the day).
        gift.status = Gift.Status.RECEIVED
        gift.payment_method = method
        gift.received_at = timezone.now()
        gift.confirmed_by = request.user
        gift.save(update_fields=['status', 'payment_method', 'received_at', 'confirmed_by', 'updated_at'])
        return Response(gift_payload(gift), status=status.HTTP_201_CREATED)

    @action(detail=True, methods=['patch'], url_path=r'gifts/(?P<gift_id>[0-9a-f-]{36})')
    def gift_detail(self, request, pk=None, gift_id=None):
        """PATCH {status, payment_method, thanked, wall_state}."""
        page = self._get(pk)
        if isinstance(page, Response):
            return page
        with transaction.atomic():
            gift = get_object_or_404(Gift.objects.select_for_update(of=('self',)).select_related('item'), pk=gift_id, gift_page=page)
            fields = {'updated_at'}
            new_status = request.data.get('status')
            if new_status is not None and new_status != gift.status:
                if gift.payment_method == Gift.Method.ONLINE and gift.status == Gift.Status.RECEIVED:
                    return _error('This gift was given in the app, so it stays received.', 'given_online')
                if new_status == Gift.Status.CANCELLED and gift.paystack_reference:
                    problem = self._settle_checkout(gift)
                    if problem:
                        return problem
                if gift.status == Gift.Status.CANCELLED and gift.item_id and new_status in Gift.Status.values:
                    # Bringing it back counts towards the item again: lock and check it.
                    item = WishlistItem.objects.select_for_update().get(pk=gift.item_id)
                    if given_towards(page).get(item.id, 0) + gift.amount_kobo > item.price_kobo:
                        return _error(f'{item.name} has already been given in full.', 'fully_given')
                if new_status == Gift.Status.RECEIVED:
                    method = request.data.get('payment_method') or Gift.Method.TRANSFER
                    if method not in (Gift.Method.TRANSFER, Gift.Method.CASH):
                        return _error('Choose bank transfer or cash.', 'invalid_method')
                    gift.payment_method = method
                    gift.received_at = timezone.now()
                    gift.confirmed_by = request.user
                    gift.fee_kobo = 0
                    fields |= {'payment_method', 'received_at', 'confirmed_by', 'fee_kobo'}
                elif new_status in (Gift.Status.PENDING, Gift.Status.CANCELLED):
                    gift.payment_method = ''
                    gift.received_at = None
                    gift.confirmed_by = None
                    gift.thanked_at = None
                    fields |= {'payment_method', 'received_at', 'confirmed_by', 'thanked_at'}
                else:
                    return _error('Unknown status.', 'invalid_status')
                gift.status = new_status
                fields.add('status')
            if 'thanked' in request.data:
                thanked = request.data.get('thanked') in (True, 'true', '1', 1)
                if thanked and gift.status != Gift.Status.RECEIVED:
                    return _error('Mark the gift received before you thank them.', 'not_received')
                gift.thanked_at = (gift.thanked_at or timezone.now()) if thanked else None
                fields.add('thanked_at')
            if 'wall_state' in request.data:
                # Hosts can hide or approve what the sender agreed to show, never show the rest.
                if request.data['wall_state'] not in Gift.WallState.values:
                    return _error('Unknown choice.', 'invalid_wall_state')
                gift.wall_state = request.data['wall_state']
                fields.add('wall_state')
            gift.save(update_fields=list(fields))
        return Response(gift_payload(gift))

    def _settle_checkout(self, gift: Gift) -> Response | None:
        """Before marking a gift not received, ask Paystack whether its checkout went through."""
        try:
            data = paystack.verify_transaction(gift.paystack_reference)
        except paystack.PaystackError as exc:
            return _error(
                f'This gift started in the app and we could not check it: {exc}. Try again shortly.',
                'paystack_error', status.HTTP_502_BAD_GATEWAY,
            )
        fulfill_gift_payment(gift.paystack_reference, data)
        gift.refresh_from_db()
        if gift.status == Gift.Status.RECEIVED:
            return _error('This gift was just given in the app.', 'given_online', status.HTTP_409_CONFLICT)
        return None

    @action(detail=True, methods=['get'], url_path='gifts/export')
    def export_gifts(self, request, pk=None):
        page = self._get(pk)
        if isinstance(page, Response):
            return page
        response = HttpResponse(content_type='text/csv')
        response['Content-Disposition'] = 'attachment; filename="gifts.csv"'
        writer = csv.writer(response)
        writer.writerow(['Name', 'Phone', 'Email', 'Towards', 'Amount (NGN)', 'Message', 'Status', 'Given by', 'Received', 'Thanked'])
        for gift in page.gifts.select_related('item'):
            writer.writerow([
                _safe_cell(gift.giver_name),
                _safe_cell(gift.giver_phone),
                _safe_cell(gift.giver_email),
                _safe_cell(gift.item.name if gift.item_id else 'Cash gift'),
                f'{gift.amount_kobo / 100:.2f}',
                _safe_cell(gift.message),
                gift.get_status_display(),
                gift.get_payment_method_display() if gift.payment_method else '',
                gift.received_at.strftime('%Y-%m-%d %H:%M') if gift.received_at else '',
                'Yes' if gift.thanked_at else 'No',
            ])
        return response


# Public (givers) -----------------------------------------------------------------


def _public_page(page_id) -> GiftPage:
    return get_object_or_404(GiftPage.objects.select_related('celebration__owner', 'event__owner'), pk=page_id)


def _public_gift(gift_id) -> Gift:
    return get_object_or_404(
        Gift.objects.select_related('item', 'gift_page__celebration__owner', 'gift_page__event__owner'), pk=gift_id,
    )


def _giver_link(page: GiftPage, data: dict) -> tuple[Invitation | None, CelebrationGuest | None]:
    """The guest the gift came from, if they used their own link and it belongs here."""
    invitation = guest = None
    if data.get('ref'):
        target = Q(event_id=page.event_id) if page.event_id else Q(event__celebration_id=page.celebration_id)
        invitation = guest_refs.find(data['ref'], Invitation.objects.filter(target))
        if invitation is None and page.celebration_id:
            guest = guest_refs.find(data['ref'], CelebrationGuest.objects.filter(celebration_id=page.celebration_id))
        return invitation, guest
    if data.get('invitation'):
        invitation = Invitation.objects.select_related('event').filter(pk=data['invitation']).first()
        if invitation and not (
            (page.event_id and invitation.event_id == page.event_id)
            or (page.celebration_id and invitation.event.celebration_id == page.celebration_id)
        ):
            invitation = None
    if data.get('guest') and page.celebration_id:
        guest = CelebrationGuest.objects.filter(pk=data['guest'], celebration_id=page.celebration_id).first()
    return invitation, guest


@api_view(['GET'])
@permission_classes([AllowAny])
def public_gift_page(request, page_id):
    """GET /api/gift-shop/{id}/ — what guests can give."""
    return Response(public_page_payload(_public_page(page_id), request))


@api_view(['POST'])
@permission_classes([AllowAny])
@throttle_classes([AnonRateThrottle])
def public_give(request, page_id):
    """POST /api/gift-shop/{id}/gifts/ {giver_name, giver_phone?, giver_email?, message,
    amount_kobo, item?, consent, pay_online?, wall?, wall_amount?, ref?}"""
    page = _public_page(page_id)
    if not page.is_open:
        return _error('This gift page is closed.', 'closed')
    serializer = PublicGiftInputSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    data = serializer.validated_data
    if data['pay_online']:
        if not can_pay_online(page):
            return _error('Giving in the app is not available here.', 'online_unavailable')
        if not data['giver_email']:
            return _error('Enter your email to give in the app.', 'email_required')
    invitation, guest = _giver_link(page, data)
    try:
        gift = create_gift(page, data, consent=True, invitation=invitation, celebration_guest=guest)
        if data['wall'] and gift_wall.is_live(page):
            gift_wall.ask_consent(gift, show=True, show_amount=data['wall_amount'])
        authorization_url = start_online_payment(gift, data['giver_email']) if data['pay_online'] else None
    except GiftProblem as problem:
        if problem.code == 'paystack_error':
            return Response({**public_gift_payload(gift), 'payment_error': problem.detail}, status=status.HTTP_201_CREATED)
        return _error(problem.detail, problem.code)
    return Response({**public_gift_payload(gift), 'authorization_url': authorization_url}, status=status.HTTP_201_CREATED)


@api_view(['GET'])
@permission_classes([AllowAny])
def public_gift(request, gift_id):
    """GET /api/gifts/{id}/ — the giver's own gift. The id is their key."""
    return Response(public_gift_payload(_public_gift(gift_id)))


@api_view(['POST'])
@permission_classes([AllowAny])
def public_transfer_sent(request, gift_id):
    """POST /api/gifts/{id}/transfer-sent/"""
    gift = _public_gift(gift_id)
    if gift.status == Gift.Status.PENDING and gift.transfer_claimed_at is None:
        gift.transfer_claimed_at = timezone.now()
        gift.save(update_fields=['transfer_claimed_at', 'updated_at'])
    return Response(public_gift_payload(gift))


@api_view(['POST'])
@permission_classes([AllowAny])
def public_wall_choice(request, gift_id):
    """POST /api/gifts/{id}/wall/ {show, show_amount?} — the sender puts their gift on the wall or takes it off."""
    gift = _public_gift(gift_id)
    show = request.data.get('show') in (True, 'true', 1)
    if show and not gift_wall.giver_payload(gift)['available']:
        return _error('There is no gift wall here.', 'not_available')
    gift_wall.ask_consent(gift, show=show, show_amount=request.data.get('show_amount') in (True, 'true', 1))
    return Response(public_gift_payload(gift))


@api_view(['POST'])
@permission_classes([AllowAny])
def public_remove_details(request, gift_id):
    """POST /api/gifts/{id}/remove-my-details/ — the giver erases their contact details and message."""
    privacy.erase_gifts(Gift.objects.filter(pk=gift_id))
    return Response(public_gift_payload(_public_gift(gift_id)))


@api_view(['POST'])
@permission_classes([AllowAny])
@throttle_classes([AnonRateThrottle])
def public_pay(request, gift_id):
    """POST /api/gifts/{id}/pay/ {email?} — start (or retry) giving in the app."""
    gift = _public_gift(gift_id)
    if gift.status != Gift.Status.PENDING:
        return _error('This gift no longer needs paying.', 'not_pending')
    email = str(request.data.get('email') or gift.giver_email or '').strip()
    try:
        serializers.EmailField().run_validation(email)
    except serializers.ValidationError:
        return _error('Enter your email to give in the app.', 'email_required')
    try:
        url = start_online_payment(gift, email)
    except GiftProblem as problem:
        return _error(problem.detail, problem.code, status.HTTP_502_BAD_GATEWAY if problem.code == 'paystack_error' else 400)
    return Response({'authorization_url': url})


@api_view(['POST'])
@permission_classes([AllowAny])
@throttle_classes([AnonRateThrottle])
def public_verify(request, gift_id):
    """POST /api/gifts/{id}/verify/ — check the payment after returning from Paystack."""
    gift = _public_gift(gift_id)
    if gift.status == Gift.Status.PENDING and gift.paystack_reference:
        try:
            fulfill_gift_payment(gift.paystack_reference, paystack.verify_transaction(gift.paystack_reference))
        except paystack.PaystackError as exc:
            return _error(f'Could not confirm the payment yet: {exc}', 'paystack_error', status.HTTP_502_BAD_GATEWAY)
        gift = _public_gift(gift_id)
    return Response(public_gift_payload(gift))
