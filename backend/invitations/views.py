import csv
import io
import logging
import tempfile
import uuid
import zipfile
from PIL import Image as PilImage
from collections import Counter, defaultdict
from io import BytesIO
from urllib.parse import quote

import qrcode as qrcode_module
from django.utils.text import slugify

from django.conf import settings
from django.core.paginator import EmptyPage, Paginator
from django.core.files.base import ContentFile
from django.http import FileResponse, HttpResponse
from rest_framework import viewsets, status
from rest_framework.decorators import action
from rest_framework.permissions import IsAuthenticated, IsAdminUser
from .permissions import EventRolePermission
from rest_framework.response import Response
from django.contrib.auth.hashers import make_password, check_password
from django.core import signing
from django.core.exceptions import ValidationError
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.db import transaction
from django.db.models import Q
from django.db.utils import OperationalError, ProgrammingError
from .models import AsoEbiOrder, Gift, Invitation, Event, EventPhoto, Gate, Reminder, MAX_PARTY_SIZE
from .serializers import (
    InvitationSerializer,
    InvitationCreateSerializer,
    CheckInSerializer,
    RSVPSerializer,
    EventSerializer,
    SetSecurityPinSerializer,
)
from . import card_prints as printing, invite_message, occasions
from . import tasks as jobs
from . import billing
from . import guest_packs
from . import allowance, messaging
from . import members
from . import reminders as reminder_logic
from . import gate as gate_logic
from . import checklist as checklist_logic
from . import meals
from . import privacy
from . import photo_details, photo_wall, wallet, wishes
from .limits import GuestThrottle, Guesses, PhotoUploadThrottle, too_many_guesses
from .stored_files import delete_when_committed, event_files
from .branding import brand_payload
from .plans import check_guest_limit, cover_hint, event_plan, shows_watermark
from . import access
from .phones import digits_only, try_normalize_phone

logger = logging.getLogger(__name__)

PHOTOS_PER_ZIP = 25



def media_storage_unavailable_response(detail: str) -> Response | None:
    if settings.IS_VERCEL and not settings.USE_S3_STORAGE:
        return Response(
            {'detail': detail},
            status=status.HTTP_400_BAD_REQUEST,
        )
    return None


def _rate(numerator: int, denominator: int) -> float:
    return round((numerator / denominator * 100), 1) if denominator else 0.0


def _hour_label(hour: int) -> str:
    meridiem = 'AM' if hour < 12 else 'PM'
    display_hour = hour % 12 or 12
    return f'{display_hour}:00 {meridiem}'


def _generate_whatsapp_link(invitation: Invitation, event: Event) -> str:
    """Generate a WhatsApp share link for a guest invitation."""
    # The event's message, or the default one
    message = invite_message.render(event.whatsapp_message_template, invitation)

    # Encode message for URL
    encoded_message = quote(message)

    # Return wa.me link with phone number if available
    if invitation.phone_number:
        return f"https://wa.me/{digits_only(invitation.phone_number)}?text={encoded_message}"
    else:
        # Fallback to wa.me without phone number
        return f"https://wa.me/?text={encoded_message}"


def _normalise_csv_header(value: str | None) -> str:
    return (value or '').strip().lower()


def _normalise_csv_row(row: dict) -> dict[str, str]:
    return {
        _normalise_csv_header(key): (value or '').strip()
        for key, value in row.items()
        if key is not None
    }


def _build_invitation_analytics(user):
    events = list(
        access.managed_events(user).order_by('-date', '-created_at')
    )
    invitations = list(
        Invitation.objects.filter(event__in=access.managed_events(user))
        .select_related('event')
        .order_by('created_at')
    )

    invitations_by_event: dict[str, list[Invitation]] = defaultdict(list)
    tag_totals: dict[str, dict[str, int | str | float]] = {}
    hourly_counts: Counter[int] = Counter()

    total_opens = 0
    total_viewed = 0
    total_whatsapp_shares = 0
    total_link_shares = 0
    total_checked_in = 0

    for invitation in invitations:
        invitations_by_event[str(invitation.event_id)].append(invitation)
        total_opens += invitation.view_count
        total_whatsapp_shares += invitation.whatsapp_share_count
        total_link_shares += invitation.link_share_count

        if invitation.first_viewed_at or invitation.view_count > 0:
            total_viewed += 1

        if invitation.checked_in:
            total_checked_in += 1

        tag_label = invitation.tag.strip() or 'Uncategorized'
        bucket = tag_totals.setdefault(tag_label, {
            'tag': tag_label,
            'count': 0,
            'checked_in': 0,
        })
        bucket['count'] += 1
        if invitation.checked_in:
            bucket['checked_in'] += 1

        if invitation.checked_in_at:
            local_hour = timezone.localtime(invitation.checked_in_at).hour
            hourly_counts[local_hour] += 1

    total_sent = len(invitations)
    total_pending = total_sent - total_checked_in

    event_comparison = []
    for event in events:
        event_invitations = invitations_by_event.get(str(event.id), [])
        invitations_sent = len(event_invitations)
        viewed_invitations = sum(
            1 for invitation in event_invitations
            if invitation.first_viewed_at or invitation.view_count > 0
        )
        invitation_opens = sum(invitation.view_count for invitation in event_invitations)
        whatsapp_shares = sum(invitation.whatsapp_share_count for invitation in event_invitations)
        link_shares = sum(invitation.link_share_count for invitation in event_invitations)
        checked_in = sum(1 for invitation in event_invitations if invitation.checked_in)
        pending = invitations_sent - checked_in

        event_comparison.append({
            'event_id': str(event.id),
            'event_name': event.name,
            'event_date': str(event.date),
            'invitations_sent': invitations_sent,
            'viewed_invitations': viewed_invitations,
            'invitation_opens': invitation_opens,
            'whatsapp_shares': whatsapp_shares,
            'link_shares': link_shares,
            'total_shares': whatsapp_shares + link_shares,
            'checked_in': checked_in,
            'pending': pending,
            'view_rate': _rate(viewed_invitations, invitations_sent),
            'check_in_rate': _rate(checked_in, invitations_sent),
        })

    event_comparison.sort(
        key=lambda row: (row['invitations_sent'], row['event_date'], row['event_name']),
        reverse=True,
    )

    tag_breakdown = []
    for item in sorted(tag_totals.values(), key=lambda row: (row['count'], row['tag']), reverse=True):
        count = int(item['count'])
        checked_in = int(item['checked_in'])
        tag_breakdown.append({
            'tag': item['tag'],
            'count': count,
            'checked_in': checked_in,
            'pending': count - checked_in,
            'check_in_rate': _rate(checked_in, count),
        })

    hourly_distribution = [
        {'hour': hour, 'label': _hour_label(hour), 'count': hourly_counts.get(hour, 0)}
        for hour in range(24)
    ]
    peak_check_in_times = sorted(
        [item for item in hourly_distribution if item['count'] > 0],
        key=lambda item: (item['count'], -item['hour']),
        reverse=True,
    )[:5]

    return {
        'totals': {
            'total_events': len(events),
            'invitations_sent': total_sent,
            'invitation_opens': total_opens,
            'viewed_invitations': total_viewed,
            'whatsapp_shares': total_whatsapp_shares,
            'link_shares': total_link_shares,
            'total_shares': total_whatsapp_shares + total_link_shares,
            'checked_in': total_checked_in,
            'pending': total_pending,
            'check_in_rate': _rate(total_checked_in, total_sent),
            'view_rate': _rate(total_viewed, total_sent),
        },
        'funnel': {
            'created': total_sent,
            'viewed': total_viewed,
            'arrived': total_checked_in,
        },
        'guest_status': {
            'checked_in': total_checked_in,
            'pending': total_pending,
        },
        'tag_breakdown': tag_breakdown,
        'event_comparison': event_comparison,
        'peak_check_in_times': peak_check_in_times,
        'check_in_by_hour': hourly_distribution,
    }


class InvitationViewSet(viewsets.ModelViewSet):
    queryset = Invitation.objects.all()
    serializer_class = InvitationSerializer

    def get_queryset(self):
        if self.action in ('admin_undo_check_in', 'regenerate_images'):
            return Invitation.objects.all().select_related('event__owner__profile')
        queryset = Invitation.objects.filter(
            event__in=access.managed_events(self.request.user)
        ).select_related('event__owner__profile').order_by('-created_at')

        event_id = self.request.query_params.get('event')
        if event_id:
            queryset = queryset.filter(event_id=event_id)

        search = self.request.query_params.get('search', '').strip()
        if search:
            queryset = queryset.filter(
                Q(name__icontains=search) |
                Q(seat_number__icontains=search) |
                Q(tag__icontains=search) |
                Q(phone_number__icontains=search)
            )

        rsvp = self.request.query_params.get('rsvp', '').strip().lower()
        if rsvp == 'attending':
            queryset = queryset.filter(rsvp_responded_at__isnull=False, rsvp_attending=True)
        elif rsvp == 'not_attending':
            queryset = queryset.filter(rsvp_responded_at__isnull=False, rsvp_attending=False)
        elif rsvp == 'no_response':
            queryset = queryset.filter(rsvp_responded_at__isnull=True)

        check_in_status = self.request.query_params.get('check_in_status', '').strip().lower()
        if check_in_status == 'checked_in':
            queryset = queryset.filter(checked_in=True)
        elif check_in_status == 'pending':
            queryset = queryset.filter(checked_in=False)

        open_status = self.request.query_params.get('open_status', '').strip().lower()
        if open_status == 'opened':
            queryset = queryset.filter(first_viewed_at__isnull=False)
        elif open_status == 'not_opened':
            queryset = queryset.filter(first_viewed_at__isnull=True)

        return queryset

    def list(self, request, *args, **kwargs):
        queryset = self.get_queryset()
        page_size_param = request.query_params.get('page_size')
        if not page_size_param:
            serializer = self.get_serializer(queryset, many=True)
            return Response(serializer.data)

        try:
            page_size = min(max(int(page_size_param), 1), 100)
        except (TypeError, ValueError):
            return Response({'detail': 'page_size must be a positive integer.'}, status=status.HTTP_400_BAD_REQUEST)

        try:
            page_number = max(int(request.query_params.get('page', 1)), 1)
        except (TypeError, ValueError):
            return Response({'detail': 'page must be a positive integer.'}, status=status.HTTP_400_BAD_REQUEST)

        paginator = Paginator(queryset, page_size)
        try:
            page = paginator.page(page_number)
        except EmptyPage:
            page = paginator.page(paginator.num_pages or 1)

        serializer = self.get_serializer(page.object_list, many=True)
        payload = {
            'count': paginator.count,
            'page': page.number,
            'page_size': page_size,
            'total_pages': paginator.num_pages,
            'results': serializer.data,
        }

        event_id = request.query_params.get('event')
        if event_id:
            event_queryset = Invitation.objects.filter(
                event_id=event_id,
                event__in=access.managed_events(request.user),
            )
            total = event_queryset.count()
            checked_in = event_queryset.filter(checked_in=True).count()
            payload['stats'] = {
                'total_invitations': total,
                'checked_in': checked_in,
                'pending': total - checked_in,
                'check_in_rate': _rate(checked_in, total),
            }

        return Response(payload)

    def get_permissions(self):
        if self.action in ('retrieve', 'check_in', 'track_share', 'rsvp', 'remove_my_details',
                           'wallet_apple', 'wallet_google', 'guest_wishes'):
            # Guests can view their invitation; check_in handles its own auth logic
            return []
        if self.action in ('admin_undo_check_in', 'regenerate_images'):
            # Only Django admin/staff users
            return [IsAdminUser()]
        # Everything else (list, create, update, destroy, stats) requires auth
        return [IsAuthenticated()]

    def get_serializer_class(self):
        if self.action == 'create':
            return InvitationCreateSerializer
        return InvitationSerializer

    def create(self, request, *args, **kwargs):
        storage_error = media_storage_unavailable_response(
            'Invitation image generation requires S3 storage on Vercel.'
            'Set AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, and AWS_STORAGE_BUCKET_NAME first.'
        )
        if storage_error is not None:
            return storage_error
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        event = serializer.validated_data.get('event')
        if event is not None and event.guest_consent_at is None:
            return privacy.consent_required_response()
        if event is not None:
            limit_check = check_guest_limit(event, 1)
            if not limit_check.allowed:
                return Response(limit_check.error_response_data(), status=status.HTTP_402_PAYMENT_REQUIRED)
        invitation = serializer.save()
        response_serializer = InvitationSerializer(invitation)
        return Response(response_serializer.data, status=status.HTTP_201_CREATED)

    def retrieve(self, request, *args, **kwargs):
        """
        Public endpoint — any guest can view their invitation by ID.
        Bypasses the owner-scoped queryset used for organizer actions.
        """
        invitation = get_object_or_404(
            Invitation.objects.select_related('event__owner__profile').prefetch_related(
                'event__schedule_items',
                'event__gift_links',
            ),
            pk=kwargs['pk'],
        )
        if request.query_params.get('track_view') == '1':
            invitation.record_view()
        serializer = self.get_serializer(invitation)
        return Response(serializer.data)

    @action(detail=True, methods=['post'], permission_classes=[], authentication_classes=[])
    def track_share(self, request, pk=None):
        invitation = get_object_or_404(
            Invitation.objects.select_related('event__owner__profile').prefetch_related(
                'event__schedule_items',
                'event__gift_links',
            ),
            pk=pk,
        )
        channel = str(request.data.get('channel', '')).strip().lower()

        if channel not in {'whatsapp', 'link'}:
            return Response(
                {'detail': 'channel must be either "whatsapp" or "link".'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        invitation.record_share(channel)
        return Response({
            'channel': channel,
            'whatsapp_share_count': invitation.whatsapp_share_count,
            'link_share_count': invitation.link_share_count,
        })

    @action(detail=True, methods=['post'], url_path='remove-my-details',
            permission_classes=[], authentication_classes=[])
    def remove_my_details(self, request, pk=None):
        """POST /api/invitations/{id}/remove-my-details/ — the guest erases their phone
        number, meal and notes (NDPA). The invitation link is the guest's key."""
        invitation = get_object_or_404(
            Invitation.objects.select_related('event__owner__profile').prefetch_related(
                'event__schedule_items',
                'event__gift_links',
            ),
            pk=pk,
        )
        if invitation.celebration_guest_id:
            # Same person on the celebration's other events: remove it there too.
            with transaction.atomic():
                privacy.remove_celebration_guest_details(invitation.celebration_guest)
            invitation.refresh_from_db()
        else:
            privacy.remove_guest_details(invitation)
        return Response(InvitationSerializer(invitation, context={'request': request}).data)

    @action(detail=True, methods=['get', 'put', 'delete'], url_path='wishes',
            permission_classes=[], authentication_classes=[])
    def guest_wishes(self, request, pk=None):
        """/api/invitations/{id}/wishes/ — read the guestbook; write, change or delete your own wish."""
        return wishes.guest_wishes(request, pk)

    @action(detail=True, methods=['get'], url_path='wallet/apple',
            permission_classes=[], authentication_classes=[])
    def wallet_apple(self, request, pk=None):
        """GET /api/invitations/{id}/wallet/apple/ — the guest's entry pass as an
        Apple Wallet .pkpass. 404 until Apple Wallet keys are set."""
        if not wallet.apple_enabled():
            return Response({'detail': 'Apple Wallet is not set up yet.'}, status=status.HTTP_404_NOT_FOUND)
        invitation = get_object_or_404(Invitation.objects.select_related('event'), pk=pk)
        wallet_pass = wallet.track(invitation)
        return wallet.pkpass_response(invitation, wallet_pass)

    @action(detail=True, methods=['get'], url_path='wallet/google',
            permission_classes=[], authentication_classes=[])
    def wallet_google(self, request, pk=None):
        """GET /api/invitations/{id}/wallet/google/ — {url} of the "Save to Google
        Wallet" link for the guest's entry pass. 404 until Google Wallet keys are set."""
        if not wallet.google_enabled():
            return Response({'detail': 'Google Wallet is not set up yet.'}, status=status.HTTP_404_NOT_FOUND)
        invitation = get_object_or_404(Invitation.objects.select_related('event'), pk=pk)
        wallet.track(invitation, google=True)
        return Response({'url': wallet.google_save_url(invitation)})

    @action(detail=True, methods=['post'], permission_classes=[], authentication_classes=[])
    def rsvp(self, request, pk=None):
        invitation = get_object_or_404(
            Invitation.objects.select_related('event__owner__profile').prefetch_related(
                'event__schedule_items',
                'event__gift_links',
            ),
            pk=pk,
        )
        serializer = RSVPSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        if serializer.validated_data['attending'] and serializer.validated_data['guest_count'] > invitation.party_size:
            admits = invitation.party_size
            return Response(
                {'guest_count': [f'This invitation admits {admits} {"person" if admits == 1 else "people"}.']},
                status=status.HTTP_400_BAD_REQUEST,
            )
        choices = serializer.validated_data.get('meal_choices')
        if not serializer.validated_data['attending']:
            choices = None  # keep what they chose, in case they change their mind
        elif choices is not None:
            choices = meals.check_choices(
                choices, invitation.event.meal_menu, serializer.validated_data['guest_count'],
            )
        invitation.record_rsvp(
            attending=serializer.validated_data['attending'],
            guest_count=serializer.validated_data['guest_count'],
            meal_preference=serializer.validated_data.get('meal_preference'),
            allergies=serializer.validated_data.get('allergies'),
            needs_parking=serializer.validated_data.get('needs_parking'),
            needs_hotel_info=serializer.validated_data.get('needs_hotel_info'),
            note=serializer.validated_data.get('note'),
            meal_choices=choices,
        )
        return Response(self.get_serializer(invitation).data)

    @action(detail=True, methods=['post'], permission_classes=[])
    def check_in(self, request, pk=None):
        """
        Check in a whole party in one go (the older, online-only gate flow).
        Needs a gate token (X-Security-Token) or a signed-in user with any
        role on the event. The offline gate page uses
        POST /api/events/{id}/gate/check-ins/ instead, which counts arrivals.
        """
        invitation = get_object_or_404(Invitation, pk=pk)
        actor = gate_logic.authenticate_gate(request, invitation.event_id)
        if isinstance(actor, Response):
            return actor
        if invitation.checked_in:
            return Response({'detail': 'Already checked in'}, status=status.HTTP_400_BAD_REQUEST)

        import uuid as uuid_module
        gate_logic.record_check_ins(actor.event, actor, [{
            'client_id': str(uuid_module.uuid4()),
            'invitation_id': str(invitation.id),
            'count': invitation.party_size,
            'usher_name': request.data.get('usher_name', ''),
        }])
        invitation.refresh_from_db()
        return Response(InvitationSerializer(invitation).data)

    @action(detail=True, methods=['post'])
    def admin_undo_check_in(self, request, pk=None):
        """
        Admin-only endpoint to undo a guest check-in.
        Requires Django staff/superuser status.
        """
        invitation = self.get_object()
        gate_logic.reset_arrivals(invitation)
        invitation.refresh_from_db()

        serializer = InvitationSerializer(invitation)
        return Response(serializer.data)

    @action(detail=True, methods=['post'])
    def regenerate_images(self, request, pk=None):
        """
        Admin-only endpoint to regenerate QR code and e-invite image.
        Requires Django staff/superuser status.
        """
        invitation = self.get_object()
        invitation.generate_qr_code()
        invitation.generate_e_invite(show_watermark=shows_watermark(invitation.event))
        invitation.save()
        serializer = InvitationSerializer(invitation)
        return Response(serializer.data)

    @action(detail=False, methods=['post'])
    def generate_pending_images(self, request):
        """
        POST /api/invitations/generate_pending_images/
        Reports progress of invite image generation for an event and makes
        sure a background job is working on it.

        Accepts:
          - event: event UUID (required)
          - batch_size: invitations per call when jobs run inline without a
            worker (default 10, max 20, optional)
        Returns:
          - processed: invitations finished during this call (inline mode only;
            always 0 when a worker does the work)
          - remaining: invitations still without images
          - in_progress: True while a job is queued or running. When it is
            False and remaining > 0, generation failed for the rest and the
            client should stop polling.
        """
        event_id = request.data.get('event')
        batch_size = request.data.get('batch_size', 10)

        if not event_id:
            return Response({'detail': 'Event is required.'}, status=status.HTTP_400_BAD_REQUEST)

        try:
            batch_size = max(1, min(int(batch_size), 20))
        except (TypeError, ValueError):
            batch_size = 10

        try:
            event = access.managed_events(request.user).get(pk=event_id)
        except Event.DoesNotExist:
            return Response({'detail': 'Event not found.'}, status=status.HTTP_404_NOT_FOUND)

        def pending_count():
            return Invitation.objects.filter(event=event, images_generated=False).count()

        processed = 0
        remaining = pending_count()

        if remaining and jobs.uses_job_queue():
            job = jobs.generate_event_images
            in_progress = jobs.has_active_job(job, event.id)
            # Start a job if none is running, unless one just finished: then
            # whatever is still pending failed, and retrying in a loop won't help.
            if not in_progress and not jobs.finished_recently(job, event.id):
                job.enqueue(event_id=str(event.id))
                in_progress = True
        elif remaining:
            # No worker: generate one batch inside this request.
            result = jobs.generate_event_images.enqueue(event_id=str(event.id), limit=batch_size)
            processed = (result.return_value or {}).get('processed', 0)
            remaining = pending_count()
            in_progress = remaining > 0 and processed > 0
        else:
            in_progress = False

        return Response({
            'processed': processed,
            'remaining': remaining,
            'in_progress': in_progress,
        }, status=status.HTTP_200_OK)

    @action(detail=False, methods=['post'])
    def bulk_delete(self, request):
        """
        POST /api/invitations/bulk_delete/
        Accepts:
          - event: event UUID
          - invitation_ids: list of invitation UUIDs
        Returns { deleted: N }
        """
        event_id = request.data.get('event')
        invitation_ids = request.data.get('invitation_ids')

        if not event_id:
            return Response({'detail': 'Event is required.'}, status=status.HTTP_400_BAD_REQUEST)
        if not isinstance(invitation_ids, list) or not invitation_ids:
            return Response({'detail': 'invitation_ids must be a non-empty list.'}, status=status.HTTP_400_BAD_REQUEST)

        try:
            event = access.managed_events(request.user).get(pk=event_id)
        except Event.DoesNotExist:
            return Response({'detail': 'Event not found.'}, status=status.HTTP_404_NOT_FOUND)

        deleted, _ = Invitation.objects.filter(
            event=event,
            id__in=invitation_ids,
        ).delete()
        return Response({'deleted': deleted}, status=status.HTTP_200_OK)

    @action(detail=False, methods=['post'])
    def bulk_import(self, request):
        """
        POST /api/invitations/bulk_import/
        Accepts a multipart form with:
          - event: event UUID
          - file: CSV with columns name, seat_number, tag, optional phone_number
        Returns { created: N, errors: [...] }
        """
        storage_error = media_storage_unavailable_response(
            'Bulk import requires Cloudinary storage on Vercel because each invitation '
            'writes QR code and e-invite media files.'
        )
        if storage_error is not None:
            return storage_error

        event_id = request.data.get('event')
        csv_file = request.FILES.get('file')

        if not event_id or not csv_file:
            return Response(
                {'detail': 'Both event and file are required.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            event = access.managed_events(request.user).get(pk=event_id)
        except Event.DoesNotExist:
            return Response({'detail': 'Event not found.'}, status=status.HTTP_404_NOT_FOUND)
        if event.guest_consent_at is None:
            return privacy.consent_required_response()

        try:
            text = csv_file.read().decode('utf-8-sig')  # utf-8-sig strips BOM from Excel exports
        except UnicodeDecodeError:
            return Response({'detail': 'File must be UTF-8 encoded.'}, status=status.HTTP_400_BAD_REQUEST)

        reader = csv.DictReader(io.StringIO(text))
        required = {'name', 'seat_number', 'tag'}
        headers = {_normalise_csv_header(c) for c in (reader.fieldnames or [])}
        if not required.issubset(headers):
            return Response(
                {'detail': f'CSV must have columns: {", ".join(sorted(required))}'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        rows = [_normalise_csv_row(row) for row in reader]
        limit_check = check_guest_limit(event, sum(1 for row in rows if row.get('name', '')))
        if not limit_check.allowed:
            return Response(limit_check.error_response_data(), status=status.HTTP_402_PAYMENT_REQUIRED)

        created = 0
        errors = []
        warnings = []
        for i, row in enumerate(rows, start=2):  # row 1 is header
            name = row.get('name', '')
            seat = row.get('seat_number', '')
            tag = row.get('tag', '')
            raw_phone = row.get('phone_number', '')
            raw_party = next(
                (row[key] for key in ('party_size', 'admits', 'party size') if row.get(key)), '',
            )
            if not name:
                errors.append(f'Row {i}: name is required.')
                continue
            # Store +234…; a bad number shouldn't lose the guest, so import them without it.
            phone_number = try_normalize_phone(raw_phone)
            if phone_number is None:
                warnings.append(f'Row {i}: "{raw_phone}" is not a valid phone number, so {name} was added without one.')
                phone_number = ''
            party_size = 1
            if raw_party:
                try:
                    party_size = int(raw_party)
                except ValueError:
                    party_size = 0
                if not 1 <= party_size <= MAX_PARTY_SIZE:
                    warnings.append(f'Row {i}: "{raw_party}" is not a party size from 1 to {MAX_PARTY_SIZE}, so {name} admits 1.')
                    party_size = 1
            try:
                with transaction.atomic():
                    inv = Invitation(
                        event=event,
                        name=name,
                        seat_number=seat,
                        tag=tag,
                        phone_number=phone_number,
                        party_size=party_size,
                    )
                    inv._skip_image_generation = True
                    inv.save()
            except Exception as exc:
                logger.exception('Bulk import failed on row %s for event %s.', i, event.id)
                errors.append(f'Row {i}: could not create invitation ({exc}).')
                continue
            created += 1

        # Count total pending across the whole event (pre-existing + new)
        # so the frontend progress bar total matches what generate_pending_images will process.
        total_pending = Invitation.objects.filter(
            event=event, images_generated=False
        ).count()

        # With a worker, images are generated in the background straight away,
        # even if the organizer closes the page. Without one (inline mode), the
        # page's generate_pending_images polling does the work in batches.
        if total_pending and jobs.uses_job_queue() and not jobs.has_queued_job(jobs.generate_event_images, event.id):
            transaction.on_commit(
                lambda: jobs.generate_event_images.enqueue(event_id=str(event.id))
            )

        return Response({
            'created': created,
            'errors': errors,
            'warnings': warnings,
            'pending_images': total_pending,
        }, status=status.HTTP_201_CREATED)

    @action(detail=False, methods=['get'])
    def stats(self, request):
        """
        Get invitation statistics.
        """
        try:
            qs = Invitation.objects.filter(event__in=access.managed_events(request.user))
            total = qs.count()
            checked_in = qs.filter(checked_in=True).count()
        except (OperationalError, ProgrammingError):
            return Response({
                'total_invitations': 0, 'checked_in': 0,
                'pending': 0, 'check_in_rate': 0,
                'warning': 'Database not initialized.'
            }, status=status.HTTP_200_OK)

        pending = total - checked_in

        return Response({
            'total_invitations': total,
            'checked_in': checked_in,
            'pending': pending,
            'check_in_rate': (checked_in / total * 100) if total > 0 else 0
        })

    @action(detail=False, methods=['get'])
    def analytics(self, request):
        try:
            return Response(_build_invitation_analytics(request.user))
        except (OperationalError, ProgrammingError):
            return Response({
                'totals': {
                    'total_events': 0,
                    'invitations_sent': 0,
                    'invitation_opens': 0,
                    'viewed_invitations': 0,
                    'whatsapp_shares': 0,
                    'link_shares': 0,
                    'total_shares': 0,
                    'checked_in': 0,
                    'pending': 0,
                    'check_in_rate': 0,
                    'view_rate': 0,
                },
                'funnel': {'created': 0, 'viewed': 0, 'arrived': 0},
                'guest_status': {'checked_in': 0, 'pending': 0},
                'tag_breakdown': [],
                'event_comparison': [],
                'peak_check_in_times': [],
                'check_in_by_hour': [],
                'warning': 'Database not initialized.',
            }, status=status.HTTP_200_OK)

    @action(detail=False, methods=['get'], url_path='analytics/export')
    def analytics_export(self, request):
        analytics = _build_invitation_analytics(request.user)
        output = io.StringIO()
        writer = csv.writer(output)

        writer.writerow(['bidden Analytics Report'])
        writer.writerow(['Generated At', timezone.now().isoformat()])
        writer.writerow([])
        writer.writerow(['Summary'])
        writer.writerow(['Metric', 'Value'])
        writer.writerow(['Total Events', analytics['totals']['total_events']])
        writer.writerow(['Invitations Sent', analytics['totals']['invitations_sent']])
        writer.writerow(['Invitation Opens', analytics['totals']['invitation_opens']])
        writer.writerow(['Viewed Invitations', analytics['totals']['viewed_invitations']])
        writer.writerow(['WhatsApp Shares', analytics['totals']['whatsapp_shares']])
        writer.writerow(['Link Shares', analytics['totals']['link_shares']])
        writer.writerow(['Checked In', analytics['totals']['checked_in']])
        writer.writerow(['Pending', analytics['totals']['pending']])
        writer.writerow(['View Rate %', analytics['totals']['view_rate']])
        writer.writerow(['Check-in Rate %', analytics['totals']['check_in_rate']])
        writer.writerow([])

        writer.writerow(['Event Comparison'])
        writer.writerow([
            'Event',
            'Date',
            'Invitations Sent',
            'Viewed Invitations',
            'Invitation Opens',
            'WhatsApp Shares',
            'Link Shares',
            'Total Shares',
            'Checked In',
            'Pending',
            'View Rate %',
            'Check-in Rate %',
        ])
        for row in analytics['event_comparison']:
            writer.writerow([
                row['event_name'],
                row['event_date'],
                row['invitations_sent'],
                row['viewed_invitations'],
                row['invitation_opens'],
                row['whatsapp_shares'],
                row['link_shares'],
                row['total_shares'],
                row['checked_in'],
                row['pending'],
                row['view_rate'],
                row['check_in_rate'],
            ])

        writer.writerow([])
        writer.writerow(['Guest Tag Breakdown'])
        writer.writerow(['Tag', 'Guests', 'Checked In', 'Pending', 'Check-in Rate %'])
        for row in analytics['tag_breakdown']:
            writer.writerow([
                row['tag'],
                row['count'],
                row['checked_in'],
                row['pending'],
                row['check_in_rate'],
            ])

        response = HttpResponse(output.getvalue(), content_type='text/csv')
        response['Content-Disposition'] = 'attachment; filename="bidden-analytics-report.csv"'
        return response

    @action(detail=False, methods=['post'])
    def bulk_send_whatsapp(self, request):
        """
        Send invitation links to selected guests.

        - Paid events: sent automatically in a background job, by WhatsApp
          (approved template through Termii, Meta or Twilio), SMS (Termii), or WhatsApp then SMS.
          Each guest gets one; sending stops at the plan's limit (allowance.py).
        - Other events: wa.me links the host sends by hand. The website opens each
          guest's own link (whatsapp_share_url) and calls mark_sent instead.

        POST /api/invitations/bulk_send_whatsapp/
        Accepts:
          - event: event UUID (required)
          - invitation_ids: list of invitation UUIDs (required)
          - channel: 'whatsapp', 'sms' or 'whatsapp_sms' (paid events; default
            is the best one set up, preferring 'whatsapp_sms')

        Returns:
          - invitation_count: guests queued (paid) or links made (free)
          - already_sent_count: guests skipped because the app already sent theirs (paid)
          - failed_count: guests skipped for a missing or invalid number
          - link_preview: example wa.me link (free events)
          - timestamp: ISO datetime string of when the send started
          - sent_via: 'termii', 'meta', 'twilio', 'sms' (paid) or 'wa_me' (free)
          - channel, queued, job_id: paid events only
        """
        event_id = request.data.get('event')
        invitation_ids = request.data.get('invitation_ids', [])

        if not event_id or not invitation_ids:
            return Response(
                {'detail': 'Both event and invitation_ids are required.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            event = access.managed_events(request.user).get(pk=event_id)
        except Event.DoesNotExist:
            return Response({'detail': 'Event not found.'}, status=status.HTTP_404_NOT_FOUND)

        # Paid events send automatically; free events get wa.me links.
        send_automatically = event_plan(event).auto_send
        # The app only sends on behalf of hosts with a verified email; wa.me
        # links go out from the host's own phone, so they work before verifying.
        if send_automatically and not privacy.email_verified(request.user):
            return privacy.unverified_response()

        # Fetch invitations for this event
        invitations = Invitation.objects.filter(
            event=event,
            id__in=invitation_ids
        )

        # Prepare message template
        message_template = (event.whatsapp_message_template or '').strip() or invite_message.DEFAULT_WHATSAPP_TEMPLATE

        # Track results
        now = timezone.now()
        updated_count = 0
        failed_count = 0
        preview_link = ''
        sent_via = 'wa_me'  # default

        if send_automatically:
            # Paid events: send in a background job. Sending hundreds of
            # messages one by one takes far longer than a web request may run.
            channels = messaging.available_channels()
            channel = request.data.get('channel') or next(
                (c for c in (messaging.CHANNEL_WHATSAPP_THEN_SMS, messaging.CHANNEL_WHATSAPP, messaging.CHANNEL_SMS)
                 if channels[c]),
                messaging.CHANNEL_WHATSAPP_THEN_SMS,
            )
            if channel not in messaging.SEND_CHANNELS:
                return Response(
                    {'detail': f'channel must be one of: {", ".join(messaging.SEND_CHANNELS)}.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            if not channels[channel]:
                return Response(
                    {'detail': 'Automatic sending is not set up for this channel yet. Contact support.',
                     'code': 'channel_unavailable', 'channels': channels},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            sent_via = 'sms' if channel == messaging.CHANNEL_SMS else channels['whatsapp_provider']

            invitation_list = list(invitations.only('id', 'phone_number'))
            reachable = [inv for inv in invitation_list if try_normalize_phone(inv.phone_number)]
            failed_count = len(invitation_list) - len(reachable)
            queued = jobs.queued_invitations(event.id)
            invited = allowance.invited(event, reachable) | (queued & {inv.id for inv in reachable})
            sendable_ids = [str(inv.id) for inv in reachable if inv.id not in invited]
            if invited and not sendable_ids:
                return Response(
                    {'detail': 'These guests already got their invitation, or it is on its way. To message them again, '
                               'send it from your own WhatsApp.', 'code': 'already_sent'},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            left = allowance.remaining(event, queued=queued)
            if len(sendable_ids) > left:
                return Response(
                    {'detail': f'This plan can send {left} more invitation{"" if left == 1 else "s"} for you, and '
                               f'you chose {len(sendable_ids)} guests. Choose fewer, or send from your own WhatsApp.',
                     'code': 'invite_limit_reached', 'invites_left': left},
                    status=status.HTTP_402_PAYMENT_REQUIRED,
                )

            job_id = None
            if sendable_ids:
                result = jobs.send_invitations.enqueue(
                    event_id=str(event.id),
                    invitation_ids=sendable_ids,
                    channel=channel,
                    message_template=message_template,
                    batch_started_at=now.isoformat(),
                )
                job_id = str(result.id)

            return Response({
                'invitation_count': len(sendable_ids),
                'failed_count': failed_count,
                'already_sent_count': len(invited),
                'link_preview': '',
                'timestamp': now.isoformat(),
                'sent_via': sent_via,
                'channel': channel,
                'queued': True,
                'job_id': job_id,
            }, status=status.HTTP_202_ACCEPTED)

        else:
            # Free account: Generate wa.me/ links
            with transaction.atomic():
                for invitation in invitations:
                    # Prepare personalized message
                    personalized_message = invite_message.render(message_template, invitation)

                    # Encode for wa.me/
                    encoded_message = quote(personalized_message)

                    # Generate wa.me link with phone number if available
                    if invitation.phone_number:
                        wa_link = f"https://wa.me/{digits_only(invitation.phone_number)}?text={encoded_message}"
                    else:
                        wa_link = f"https://wa.me/?text={encoded_message}"

                    # Update timestamp
                    invitation.whatsapp_sent_at = now
                    invitation.save(update_fields=['whatsapp_sent_at'])
                    updated_count += 1

                    # Use first link as preview
                    if not preview_link:
                        preview_link = wa_link

        return Response({
            'invitation_count': updated_count,
            'failed_count': failed_count,
            'link_preview': preview_link,
            'timestamp': now.isoformat(),
            'sent_via': sent_via,
        }, status=status.HTTP_200_OK)

    @action(detail=False, methods=['post'])
    def mark_sent(self, request):
        """POST /api/invitations/mark_sent/ {event, invitation_ids}
        The host opened WhatsApp to send these guests their invitation themselves."""
        try:
            event = access.managed_events(request.user).get(pk=request.data.get('event'))
            guests = Invitation.objects.filter(event=event, id__in=request.data.get('invitation_ids') or [])
            now = timezone.now()
            marked = guests.update(whatsapp_sent_at=now)
        except (Event.DoesNotExist, ValidationError, TypeError, ValueError):
            return Response({'detail': 'Event or guests not found.'}, status=status.HTTP_404_NOT_FOUND)
        return Response({'marked': marked, 'sent_at': now})


class EventViewSet(viewsets.ModelViewSet):
    serializer_class = EventSerializer

    def get_queryset(self):
        # Every event the user has a role on; EventRolePermission decides what
        # each role may do, and team actions check roles themselves.
        user = self.request.user
        return (
            access.with_roles(access.events_for(user), user)
            .annotate(may_be_covered=cover_hint())
            .select_related('owner__profile', 'plan_tier', 'celebration')
            .prefetch_related('schedule_items', 'gift_links')
            .order_by('-date', '-created_at')
        )

    def perform_create(self, serializer):
        profile = getattr(self.request.user, 'profile', None)
        default_template = getattr(profile, 'default_whatsapp_message_template', '').strip() if profile else ''
        data = serializer.validated_data
        extra = {'owner': self.request.user}

        # The occasion picks the starting template and wording; anything the
        # host chose themselves (here or as their account default) wins.
        occasion = occasions.defaults_for(data.get('occasion', ''))
        if occasion and not data.get('theme'):
            extra['theme'] = occasion.theme
        if not data.get('whatsapp_message_template', '').strip():
            if default_template:
                extra['whatsapp_message_template'] = default_template
            elif occasion:
                extra['whatsapp_message_template'] = occasion.message

        event = serializer.save(**extra)
        from . import planner  # imports views' neighbours; keep it lazy
        planner.on_event_joined(event, self.request.user)

    # Event details drawn on the themed card; changing one redraws the cards.
    CARD_FIELDS = ('theme', 'theme_data', 'name', 'date', 'start_time', 'venue_name', 'venue_address')
    INLINE_REFRESH_LIMIT = 50  # without a worker, only redraw small events inline

    def perform_update(self, serializer):
        before = {name: getattr(serializer.instance, name) for name in self.CARD_FIELDS}
        event = serializer.save()
        changed = any(getattr(event, name) != value for name, value in before.items())
        if not changed or event.has_template():
            return
        if jobs.uses_job_queue():
            if jobs.has_queued_job(jobs.refresh_event_cards, event.id):
                return
        elif event.invitations.count() > self.INLINE_REFRESH_LIMIT:
            return
        event_id = str(event.id)
        transaction.on_commit(lambda: jobs.refresh_event_cards.enqueue(event_id=event_id))

    @action(detail=True, methods=['get'])
    def meals(self, request, pk=None):
        """GET /api/events/{id}/meals/ — what guests chose from the menu."""
        return meals.summary_response(self.get_object())

    @action(detail=True, methods=['get'], url_path='meals/export')
    def meals_export(self, request, pk=None):
        return meals.export_response(self.get_object())

    @action(detail=True, methods=['get', 'post'], url_path='card-prints')
    def card_prints(self, request, pk=None):
        """GET/POST /api/events/{id}/card-prints/ — printable card PDFs."""
        return printing.list_or_create(request, self.get_object())

    @action(detail=True, methods=['get'], url_path=r'card-prints/(?P<print_id>[0-9a-f-]{36})')
    def card_print_detail(self, request, pk=None, print_id=None):
        return printing.detail(request, self.get_object(), print_id)

    @action(detail=True, methods=['get'], url_path=r'card-prints/(?P<print_id>[0-9a-f-]{36})/download')
    def card_print_download(self, request, pk=None, print_id=None):
        return printing.download(request, self.get_object(), print_id)

    def get_permissions(self):
        if self.action in (
            'public_info', 'verify_security_pin', 'photos', 'security_guests',
            'gate_snapshot', 'gate_check_ins', 'gate_undo',
        ):
            return []
        return [EventRolePermission()]

    def create(self, request, *args, **kwargs):
        if any(request.FILES.get(field) for field in ('background_image', 'theme_hero_image', 'theme_secondary_image')):
            storage_error = media_storage_unavailable_response(
                'Image uploads require S3 storage on Vercel.'
                'Set AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, and AWS_STORAGE_BUCKET_NAME first.'
            )
            if storage_error is not None:
                return storage_error
        return super().create(request, *args, **kwargs)

    def update(self, request, *args, **kwargs):
        if any(request.FILES.get(field) for field in ('background_image', 'theme_hero_image', 'theme_secondary_image')):
            storage_error = media_storage_unavailable_response(
                'Image uploads require S3 storage on Vercel.'
                'Set AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, and AWS_STORAGE_BUCKET_NAME first.'
            )
            if storage_error is not None:
                return storage_error
        return super().update(request, *args, **kwargs)

    def destroy(self, request, *args, **kwargs):
        event = self.get_object()
        if AsoEbiOrder.objects.filter(aso_ebi__event=event).exists():
            return Response({
                'detail': 'This event has aso-ebi orders, so it can\'t be deleted. Close the aso-ebi instead.',
                'code': 'has_aso_ebi_orders',
            }, status=status.HTTP_409_CONFLICT)
        if Gift.objects.filter(gift_page__event=event).exists():
            return Response({
                'detail': 'This event has gifts, so it can\'t be deleted. Close the gift page instead.',
                'code': 'has_gifts',
            }, status=status.HTTP_409_CONFLICT)
        files = event_files([event.pk])
        with transaction.atomic():
            response = super().destroy(request, *args, **kwargs)
            delete_when_committed(files)
        return response

    @action(detail=True, methods=['get'], permission_classes=[], authentication_classes=[])
    def public_info(self, request, pk=None):
        event = get_object_or_404(Event.objects.select_related('owner__profile'), pk=pk)
        return Response({
            'id': str(event.id),
            'name': event.name,
            'date': str(event.date),
            **brand_payload(event),
        })

    @action(detail=True, methods=['post'], permission_classes=[], authentication_classes=[])
    def verify_security_pin(self, request, pk=None):
        event = get_object_or_404(Event, pk=pk)
        if event.security_pin is None:
            return Response({'detail': 'No security PIN configured for this event.'}, status=status.HTTP_403_FORBIDDEN)
        pin = request.data.get('pin')
        if pin is None:
            return Response({'detail': 'pin is required.'}, status=status.HTTP_400_BAD_REQUEST)
        guesses = Guesses(request, 'pin', event.pk)
        if guesses.blocked():
            return too_many_guesses()
        if not check_password(str(pin), event.security_pin):
            guesses.wrong()
            return Response({'detail': 'Invalid PIN.'}, status=status.HTTP_401_UNAUTHORIZED)
        return Response({'token': gate_logic.make_gate_token(event)})

    @action(detail=True, methods=['post'])
    def gate_token(self, request, pk=None):
        """POST /api/events/{id}/gate_token/ — the gate token the PIN would give,
        for anyone signed in with a role on the event (ushers need no PIN)."""
        event = self.get_object()  # EventRolePermission: any role
        return Response({'token': gate_logic.make_gate_token(event, request.user)})

    @action(detail=True, methods=['get'], url_path='security-guests', permission_classes=[])
    def security_guests(self, request, pk=None):
        """Gate guest list (online search). Open to the shared PIN link
        (X-Security-Token) and to anyone signed in with a role on the event."""
        actor = gate_logic.authenticate_gate(request, pk)
        if isinstance(actor, Response):
            return actor

        queryset = Invitation.objects.filter(event_id=pk).order_by('name')
        search = request.query_params.get('search', '').strip()
        if search:
            queryset = queryset.filter(
                Q(name__icontains=search) |
                Q(seat_number__icontains=search) |
                Q(tag__icontains=search) |
                Q(table_number__icontains=search) |
                Q(group_label__icontains=search) |
                Q(phone_number__icontains=search)
            )

        try:
            page_size = min(max(int(request.query_params.get('page_size', 100)), 1), 200)
        except (TypeError, ValueError):
            return Response({'detail': 'page_size must be a positive integer.'}, status=status.HTTP_400_BAD_REQUEST)

        try:
            page_number = max(int(request.query_params.get('page', 1)), 1)
        except (TypeError, ValueError):
            return Response({'detail': 'page must be a positive integer.'}, status=status.HTTP_400_BAD_REQUEST)

        paginator = Paginator(queryset, page_size)
        try:
            page = paginator.page(page_number)
        except EmptyPage:
            page = paginator.page(paginator.num_pages or 1)

        results = [
            {
                'id': str(invitation.id),
                'name': invitation.name,
                'seat_number': invitation.seat_number,
                'tag': invitation.tag,
                'table_number': invitation.table_number,
                'group_label': invitation.group_label,
                'phone_number': invitation.phone_number,
                'checked_in': invitation.checked_in,
                'checked_in_at': invitation.checked_in_at,
                'party_size': invitation.party_size,
                'arrived_count': invitation.arrived_count,
                'rsvp_attending': invitation.rsvp_attending,
                'rsvp_responded_at': invitation.rsvp_responded_at,
            }
            for invitation in page.object_list
        ]

        return Response({
            'count': paginator.count,
            'page': page.number,
            'page_size': page_size,
            'total_pages': paginator.num_pages,
            'results': results,
        })

    @action(detail=True, methods=['get', 'post'], url_path='photos', permission_classes=[],
            throttle_classes=[GuestThrottle, PhotoUploadThrottle])
    def photos(self, request, pk=None):
        """
        GET  /api/events/{id}/photos/?invitation={uuid}  — list photos (guest or owner)
        POST /api/events/{id}/photos/?invitation={uuid}  — upload a photo (guest only)
        """
        event = get_object_or_404(Event, pk=pk)

        # Hosts (owner, co-host, planner) may list photos with their JWT
        # without an invitation param.
        is_owner = access.can_manage(event, request.user)

        # Non-owners (guests) cannot access if gallery feature is disabled.
        # Owners always have access so they can see their upgrade state.
        if not is_owner and not event_plan(event).gallery:
            return Response(
                {'detail': 'Photo Gallery is not enabled for this event.'},
                status=status.HTTP_403_FORBIDDEN,
            )

        if not is_owner:
            # Guest path — require a checked-in invitation UUID.
            invitation_id = request.query_params.get('invitation')
            if not invitation_id:
                return Response(
                    {'detail': 'invitation query param is required.'},
                    status=status.HTTP_403_FORBIDDEN,
                )
            try:
                invitation = Invitation.objects.get(pk=invitation_id, event=event)
            except (Invitation.DoesNotExist, ValueError):
                return Response(
                    {'detail': 'Invalid invitation.'},
                    status=status.HTTP_403_FORBIDDEN,
                )
            # From the day after (B5), guests who said they were coming can join in
            # too: not every guest is scanned at the gate.
            came = invitation.checked_in or (
                event.is_over and invitation.rsvp_attending and invitation.rsvp_responded_at is not None
            )
            if not came:
                return Response(
                    {'detail': 'Photos open once you are checked in, or the day after for guests who said they were coming.'},
                    status=status.HTTP_403_FORBIDDEN,
                )
        else:
            invitation = None  # owner, no uploader attribution

        # ── GET — list all photos ──────────────────────────────────────────────
        if request.method == 'GET':
            photos_qs = EventPhoto.objects.filter(event=event).select_related('uploaded_by')
            data = [
                {
                    'id': str(p.id),
                    'image_url': p.image.url,
                    'uploaded_at': p.uploaded_at.isoformat(),
                    'uploaded_by_name': p.uploaded_by.name if p.uploaded_by else None,
                    **({'wall_state': p.wall_state} if is_owner else {}),
                }
                for p in photos_qs
            ]
            return Response(data)

        # ── POST — upload a photo ─────────────────────────────────────────────
        if is_owner:
            return Response(
                {'detail': 'Use a guest invitation to upload photos.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        image = request.FILES.get('image')
        if not image:
            return Response(
                {'detail': 'image field is required.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if image.size > 10 * 1024 * 1024:
            return Response(
                {'detail': 'Image must be 10 MB or smaller.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        allowed_types = {'image/jpeg', 'image/png', 'image/webp'}
        if image.content_type not in allowed_types:
            return Response(
                {'detail': 'Only JPEG, PNG, and WEBP images are allowed.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Verify the file is actually a valid image (not just a spoofed Content-Type)
        try:
            img_check = PilImage.open(image)
            img_check.verify()
            image.seek(0)  # reset after verify() consumed the buffer
            # Other guests can open this file, so it must not say where it was taken.
            image = ContentFile(photo_details.without_details(image.read()), name=image.name)
        except Exception:
            return Response(
                {'detail': 'File is not a valid image.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        photo = EventPhoto.objects.create(
            event=event,
            uploaded_by=invitation,
            image=image,
        )
        if event.photo_wall_on:
            photo_wall.make_copy(photo)  # now, not in a job: the screen is waiting for it
        return Response(
            {
                'id': str(photo.id),
                'image_url': photo.image.url,
                'uploaded_at': photo.uploaded_at.isoformat(),
            },
            status=status.HTTP_201_CREATED,
        )

    @action(
        detail=True,
        methods=['patch', 'delete'],
        url_path=r'photos/(?P<photo_id>[^/.]+)',
    )
    def delete_photo(self, request, pk=None, photo_id=None):
        """DELETE /api/events/{id}/photos/{photo_id}/ — hosts only. PATCH {wall_state} shows or
        hides it on the photo wall."""
        event = self.get_object()  # EventRolePermission: owner, co-host or planner
        photo = get_object_or_404(EventPhoto, pk=photo_id, event=event)
        if request.method == 'PATCH':
            return photo_wall.set_state(request, photo)
        photo.image.delete(save=False)
        if photo.screen_image:
            photo.screen_image.delete(save=False)
        photo.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=True, methods=['get', 'patch'], url_path='photo-wall')
    def photo_wall_settings(self, request, pk=None):
        """/api/events/{id}/photo-wall/ — the live photo wall, for hosts."""
        return photo_wall.host_settings(request, self.get_object())

    @action(detail=True, methods=['get'], url_path='photos-download')
    def photos_download(self, request, pk=None):
        """GET /api/events/{id}/photos-download/?photos=<id>,<id> — a zip of those photos (hosts
        only), at most PHOTOS_PER_ZIP. The server is small: a whole album at once could run
        it out of memory or time. The page names the photos, so one deleted during a long
        download can't make another be skipped. 404 if none of them are left."""
        event = self.get_object()
        try:
            ids = [uuid.UUID(value) for value in request.query_params.get('photos', '').split(',')]
        except ValueError:
            ids = []
        if not 1 <= len(ids) <= PHOTOS_PER_ZIP:
            return Response(
                {'detail': f'Choose 1 to {PHOTOS_PER_ZIP} photos to download.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        photos = list(event.photos.filter(pk__in=ids).order_by('uploaded_at', 'id'))
        if not photos:
            return Response(
                {'detail': 'No photos to download.'},
                status=status.HTTP_404_NOT_FOUND,
            )

        out = tempfile.TemporaryFile()
        with zipfile.ZipFile(out, 'w', zipfile.ZIP_STORED) as zf:  # photos don't get smaller
            for photo in photos:
                ext = photo.image.name.rsplit('.', 1)[-1] if '.' in photo.image.name else 'jpg'
                try:
                    with photo.image.open('rb') as f:
                        zf.writestr(f"{photo.id}.{ext}", f.read())
                except FileNotFoundError:
                    logger.warning('Photo %s has no file; left out of the download.', photo.pk)
        out.seek(0)

        event_slug = slugify(event.name) or str(event.id)
        return FileResponse(
            out, as_attachment=True, filename=f'{event_slug}-photos.zip', content_type='application/zip',
        )

    @action(detail=True, methods=['get'], url_path='wishes')
    def wishes(self, request, pk=None):
        """GET /api/events/{id}/wishes/ — the whole guestbook, for hosts."""
        return wishes.host_list(request, self.get_object())

    @action(detail=True, methods=['get'], url_path='wishes/export')
    def wishes_export(self, request, pk=None):
        return wishes.host_export(self.get_object())

    @action(detail=True, methods=['patch', 'delete'], url_path=r'wishes/(?P<wish_id>[0-9a-f-]{36})')
    def wish_detail(self, request, pk=None, wish_id=None):
        return wishes.host_detail(request, self.get_object(), wish_id)

    @action(detail=True, methods=['get'], url_path='photo-qr')
    def photo_qr(self, request, pk=None):
        """GET /api/events/{id}/photo-qr/ — return venue QR PNG (owner only)."""
        event = self.get_object()
        frontend_url = settings.FRONTEND_URL.rstrip('/')
        upload_url = f"{frontend_url}/events/{event.id}/photos"

        qr = qrcode_module.QRCode(box_size=10, border=4)
        qr.add_data(upload_url)
        qr.make(fit=True)
        img = qr.make_image(fill_color='black', back_color='white')

        buf = BytesIO()
        img.save(buf, format='PNG')
        buf.seek(0)
        return HttpResponse(buf.read(), content_type='image/png')

    # ── Gate (ushers' phones) ──────────────────────────────────

    @action(detail=True, methods=['get'], url_path='gate')
    def gate_snapshot(self, request, pk=None):
        """GET /api/events/{id}/gate/ — guest list, gates and counts for a gate
        phone to keep offline. Gate token or any role on the event."""
        actor = gate_logic.authenticate_gate(request, pk)
        if isinstance(actor, Response):
            return actor
        data = gate_logic.snapshot(actor.event)
        data['usher_name'] = actor.usher_name() if actor.user else None
        return Response(data)

    @action(detail=True, methods=['post'], url_path='gate/check-ins')
    def gate_check_ins(self, request, pk=None):
        """POST /api/events/{id}/gate/check-ins/ {check_ins: [{client_id,
        invitation_id, count, gate_id, usher_name, scanned_at}]} — record
        check-ins made at the gate, online or synced later. Safe to resend."""
        actor = gate_logic.authenticate_gate(request, pk)
        if isinstance(actor, Response):
            return actor
        try:
            results = gate_logic.record_check_ins(actor.event, actor, request.data.get('check_ins'))
        except gate_logic.CheckInError as error:
            return Response({'detail': str(error)}, status=status.HTTP_400_BAD_REQUEST)
        return Response({'results': results, 'totals': gate_logic.totals(actor.event)})

    @action(detail=True, methods=['post'], url_path=r'gate/check-ins/(?P<client_id>[0-9a-fA-F-]{36})/undo')
    def gate_undo(self, request, pk=None, client_id=None):
        """POST /api/events/{id}/gate/check-ins/{client_id}/undo/ — take back a check-in (a mis-tap)."""
        actor = gate_logic.authenticate_gate(request, pk)
        if isinstance(actor, Response):
            return actor
        invitation = gate_logic.undo_check_in(actor.event, client_id)
        if invitation is None:
            return Response({'detail': 'Check-in not found.'}, status=status.HTTP_404_NOT_FOUND)
        return Response({'guest': gate_logic.guest_state(invitation), 'totals': gate_logic.totals(actor.event)})

    # ── Gates (host) ───────────────────────────────────────────

    @action(detail=True, methods=['get', 'post'])
    def gates(self, request, pk=None):
        """GET lists the event's gates and arrival counts; POST {name} adds a gate."""
        event = self.get_object()
        if request.method == 'POST':
            try:
                gate_logic.create_gate(event, request.data.get('name'))
            except gate_logic.GateError as error:
                return Response({'detail': str(error), 'code': error.code}, status=error.http_status)
            return Response(gate_logic.gates_payload(event), status=status.HTTP_201_CREATED)
        return Response(gate_logic.gates_payload(event))

    @action(detail=True, methods=['patch', 'delete'], url_path=r'gates/(?P<gate_id>\d+)')
    def gate_detail(self, request, pk=None, gate_id=None):
        """PATCH {name} renames a gate; DELETE removes it (its arrivals are kept)."""
        event = self.get_object()
        gate = get_object_or_404(Gate, pk=gate_id, event=event)
        if request.method == 'DELETE':
            gate.delete()
            return Response(gate_logic.gates_payload(event))
        try:
            gate_logic.rename_gate(gate, request.data.get('name'))
        except gate_logic.GateError as error:
            return Response({'detail': str(error), 'code': error.code}, status=error.http_status)
        return Response(gate_logic.gates_payload(event))

    @action(detail=True, methods=['get', 'post'])
    def reminders(self, request, pk=None):
        """GET lists the event's RSVP reminders; POST adds one {days_before, send_time, enabled, channel}."""
        event = self.get_object()
        if request.method == 'GET':
            return Response(reminder_logic.reminders_payload(event))
        if not event_plan(event).auto_reminders:
            return Response(
                {'detail': 'Automatic reminders come with a paid plan.', 'code': 'upgrade_required'},
                status=status.HTTP_402_PAYMENT_REQUIRED,
            )
        reminder_logic.ensure_default_reminders(event)
        serializer = reminder_logic.ReminderSerializer(data=request.data, context={'event': event})
        serializer.is_valid(raise_exception=True)
        serializer.save(event=event)
        return Response(serializer.data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=['patch', 'delete'], url_path=r'reminders/(?P<reminder_id>\d+)')
    def reminder_detail(self, request, pk=None, reminder_id=None):
        """PATCH moves, switches or changes a scheduled reminder; DELETE removes it."""
        event = self.get_object()
        reminder = get_object_or_404(Reminder, pk=reminder_id, event=event)
        if request.method == 'DELETE':
            reminder.delete()
            return Response(status=status.HTTP_204_NO_CONTENT)
        serializer = reminder_logic.ReminderSerializer(
            reminder, data=request.data, partial=True, context={'event': event},
        )
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)

    @action(detail=True, methods=['post'], url_path='guest-consent')
    def guest_consent(self, request, pk=None):
        """POST /api/events/{id}/guest-consent/ — the host confirms they may share their
        guests' details (NDPA). Needed once per event before adding guests."""
        event = self.get_object()
        privacy.record_guest_consent(event, request.user)
        return Response({'guest_consent_at': event.guest_consent_at, 'consent_text': privacy.GUEST_CONSENT_TEXT})

    # ── Event home checklist ───────────────────────────────────

    @action(detail=True, methods=['get'])
    def checklist(self, request, pk=None):
        """GET /api/events/{id}/checklist/ — steps to a ready event, progress and the next step."""
        return Response(checklist_logic.checklist(self.get_object()))

    @action(detail=True, methods=['post'], url_path='checklist/skip')
    def checklist_skip(self, request, pk=None):
        """POST {key, skipped} — skip an optional checklist step, or bring it back."""
        event = self.get_object()
        try:
            checklist_logic.set_skipped(event, request.data.get('key'), request.data.get('skipped', True) is not False)
        except checklist_logic.SkipError as error:
            return Response({'detail': str(error)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(checklist_logic.checklist(event))

    @action(detail=False, methods=['get'])
    def attention(self, request):
        """GET /api/events/attention/ — for the dashboard: progress and next step for
        each event the user runs, and what needs doing soon."""
        return Response(checklist_logic.attention(access.managed_events(request.user)))

    @action(detail=True, methods=['get'])
    def members(self, request, pk=None):
        """GET /api/events/{id}/members/ — owner, team members and open invite links."""
        return members.team(request, self.get_object())

    @action(detail=True, methods=['patch', 'delete'], url_path=r'members/(?P<member_id>\d+)')
    def member_detail(self, request, pk=None, member_id=None):
        """PATCH changes a member's role; DELETE removes a member (or lets them leave)."""
        return members.change_member(request, self.get_object(), member_id)

    @action(detail=True, methods=['post'])
    def invites(self, request, pk=None):
        """POST /api/events/{id}/invites/ {role, label} — create a team invite link (owner only)."""
        return members.create_invite(request, self.get_object())

    @action(detail=True, methods=['delete'], url_path=r'invites/(?P<invite_id>[0-9a-f-]+)')
    def revoke_invite(self, request, pk=None, invite_id=None):
        """DELETE /api/events/{id}/invites/{invite_id}/ — cancel an unused invite link."""
        return members.revoke_invite(request, self.get_object(), invite_id)

    @action(detail=True, methods=['post'])
    def checkout(self, request, pk=None):
        """POST /api/events/{id}/checkout/ {tier} — start a Paystack checkout to upgrade this event."""
        return billing.start_checkout(request, self.get_object())

    @action(detail=True, methods=['post'])
    def guest_pack(self, request, pk=None):
        """POST /api/events/{id}/guest_pack/ {packs} — pay for 100 more guests per pack."""
        return guest_packs.start_event_checkout(request, self.get_object())

    @action(detail=True, methods=['post'])
    def set_security_pin(self, request, pk=None):
        event = self.get_object()  # hosts only (EventRolePermission)
        serializer = SetSecurityPinSerializer(data=request.data)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
        pin = serializer.validated_data['pin']
        if pin is None:
            event.security_pin = None
            event.save(update_fields=['security_pin'])
            return Response({'security_pin_set': False})
        event.security_pin = make_password(pin)
        event.save(update_fields=['security_pin'])
        return Response({'security_pin_set': True})
