import logging

from django.conf import settings
from django.contrib.auth import authenticate
from django.contrib.auth.models import User
from django.contrib.auth.password_validation import validate_password
from django.core.cache import cache
from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.validators import validate_email
from django.core import signing
from django.core.mail import send_mail
from django.utils import timezone
from google.oauth2 import id_token
from google.auth.transport import requests as google_requests

logger = logging.getLogger(__name__)
from rest_framework import status
from rest_framework.decorators import api_view, authentication_classes, permission_classes, throttle_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.tokens import RefreshToken

from . import accounts
from .account_serializers import AccountDeletionSerializer, AccountSettingsUpdateSerializer
from .limits import password_guesses, too_many_guesses
from .models import Event, Invitation
from .serializers import EventSerializer, InvitationSerializer
from .sessions import client_from, end_all_sessions, issue_tokens


def _brand_logo_url(profile):
    if not profile or not profile.brand_logo:
        return None

    try:
        return profile.brand_logo.url
    except ValueError:
        return None


def _user_payload(user):
    username = (user.username or user.email or '').strip()
    username_base = username.split('@', 1)[0] if '@' in username else username
    full_name = user.get_full_name().strip()
    raw_display_name = full_name or username_base or user.email or 'Organizer'
    normalized_display_name = raw_display_name.replace('.', ' ').replace('_', ' ').replace('-', ' ')
    display_name = ' '.join(part.capitalize() for part in normalized_display_name.split()) or 'Organizer'
    profile = getattr(user, 'profile', None)

    return {
        'id': user.id,
        'email': user.email,
        'username': user.username,
        'display_name': display_name,
        'avatar_initial': (username_base[:1] or 'U').upper(),
        'plan': profile.plan if profile else 'free',
        'brand_name': profile.brand_name if profile else '',
        'brand_logo_url': _brand_logo_url(profile),
        'show_event_branding': profile.show_branding_on_event_surfaces if profile else False,
        'email_verified': profile.email_verified if profile else True,
    }


def _settings_payload(user):
    profile = getattr(user, 'profile', None)
    event_queryset = Event.objects.filter(owner=user)

    return {
        **_user_payload(user),
        'has_password': accounts.has_password(user),
        'watermark_override': profile.watermark_override if profile else False,
        'default_whatsapp_message_template': (
            profile.default_whatsapp_message_template if profile else ''
        ),
        'total_events': event_queryset.count(),
        'protected_events': event_queryset.exclude(security_pin__isnull=True).exclude(security_pin='').count(),
        'frontend_url': settings.FRONTEND_URL,
        'backend_url': settings.BACKEND_URL,
        'media_storage': (
            's3' if settings.USE_S3_STORAGE else 'local'
        ) if not settings.IS_VERCEL or settings.USE_S3_STORAGE else 'unconfigured',
        'can_upload_brand_logo': (not settings.IS_VERCEL) or settings.USE_S3_STORAGE,
        'team_access_mode': 'security_pin_links',
    }


def send_verification_email(user):
    token = signing.dumps({'user_id': user.id}, salt='email-verification')
    link = f"{settings.FRONTEND_URL}/verify-email?token={token}"
    send_mail(
        subject='Verify your email for bidden',
        message=(
            f'Hi,\n\n'
            f'Please verify your email address by clicking the link below:\n\n'
            f'{link}\n\n'
            f'This link expires in 24 hours.\n\n'
            f'If you did not create an account, you can ignore this email.'
        ),
        from_email=settings.DEFAULT_FROM_EMAIL,
        recipient_list=[user.email],
        fail_silently=False,
    )


SIGNUP_SOURCES = {'guest_page'}


def _signup_source(data):
    """Where a new host came from, as sent by the signup page: ('guest_page', event)
    when they tapped "Create your own" on an invitation. Anything unknown is ignored."""
    from .models import Event

    source = str(data.get('signup_source') or '').strip()
    if source not in SIGNUP_SOURCES:
        return '', None
    event = None
    event_id = data.get('signup_event')
    if event_id:
        try:
            event = Event.objects.filter(pk=event_id).first()
        except (ValueError, DjangoValidationError):
            event = None
    return source, event


@api_view(['POST'])
@permission_classes([AllowAny])
@throttle_classes([AnonRateThrottle])
def register(request):
    email = request.data.get('email', '').strip().lower()
    password = request.data.get('password', '')

    if not email or not password:
        return Response(
            {'detail': 'Email and password are required.'},
            status=status.HTTP_400_BAD_REQUEST
        )

    try:
        validate_email(email)
    except DjangoValidationError:
        return Response(
            {'detail': 'Enter a valid email address.'},
            status=status.HTTP_400_BAD_REQUEST
        )

    if User.objects.filter(email=email).exists():
        return Response(
            {'detail': 'An account with this email already exists.'},
            status=status.HTTP_400_BAD_REQUEST
        )

    try:
        validate_password(password)
    except DjangoValidationError as e:
        return Response(
            {'detail': e.messages},
            status=status.HTTP_400_BAD_REQUEST
        )

    user = User.objects.create_user(username=email, email=email, password=password)
    profile = getattr(user, 'profile', None)
    if profile:
        profile.email_verified = False
        profile.signup_source, profile.signup_event = _signup_source(request.data)
        # The signup page says creating an account means agreeing to the Terms and Privacy Policy.
        profile.terms_accepted_at = timezone.now()
        profile.save(update_fields=['email_verified', 'signup_source', 'signup_event', 'terms_accepted_at'])

    try:
        send_verification_email(user)
    except Exception:
        logger.exception('Failed to send verification email to user %s', user.id)

    return Response(issue_tokens(user, client_from(request)), status=status.HTTP_201_CREATED)


@api_view(['POST'])
@authentication_classes([])  # a signed-in caller gets the same limit
@permission_classes([AllowAny])
@throttle_classes([AnonRateThrottle])
def login(request):
    email = request.data.get('email', '').strip().lower()
    password = request.data.get('password', '')

    if password_guesses(request, email).blocked():
        return too_many_guesses()
    user = authenticate(request, username=email, password=password)
    if user is None:
        return Response(
            {'detail': 'Invalid email or password.'},
            status=status.HTTP_401_UNAUTHORIZED
        )

    return Response({**issue_tokens(user, client_from(request)), 'is_staff': user.is_staff})


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def logout(request):
    """Ends this device's session ({refresh}), or every session ({everywhere: true})."""
    if str(request.data.get('everywhere', '')).lower() in ('true', '1'):
        end_all_sessions(request.user)
        return Response({'detail': 'Signed out on every device.'})
    try:
        refresh_token = request.data.get('refresh')
        if refresh_token:
            token = RefreshToken(refresh_token)
            if str(token.get('user_id')) == str(request.user.pk):
                token.blacklist()
    except TokenError:
        # Token invalid or already blacklisted — treat as already logged out
        pass
    return Response({'detail': 'Logged out.'})


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def me(request):
    return Response(_user_payload(request.user))


@api_view(['GET', 'PATCH'])
@permission_classes([IsAuthenticated])
def account_settings(request):
    if request.method == 'GET':
        return Response(_settings_payload(request.user))

    if request.FILES.get('brand_logo') and settings.IS_VERCEL and not settings.USE_S3_STORAGE:
        return Response(
            {
                'detail': (
                    'Brand logo uploads require S3 storage on Vercel. '
                    'Set AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, and AWS_STORAGE_BUCKET_NAME first.'
                )
            },
            status=status.HTTP_400_BAD_REQUEST,
        )

    serializer = AccountSettingsUpdateSerializer(
        request.user,
        data=request.data,
        partial=True,
        context={'user': request.user},
    )
    serializer.is_valid(raise_exception=True)
    serializer.save()
    payload = _settings_payload(request.user)
    if request.data.get('new_password'):
        # A new password signs out every other device. This one gets fresh tokens.
        end_all_sessions(request.user)
        payload['tokens'] = issue_tokens(request.user, client_from(request))
    return Response(payload)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def export_account_data(request):
    events = Event.objects.filter(owner=request.user)
    invitations = Invitation.objects.filter(event__owner=request.user).select_related('event')

    payload = {
        'exported_at': timezone.now().isoformat(),
        'account': _settings_payload(request.user),
        'events': EventSerializer(events, many=True).data,
        'invitations': InvitationSerializer(invitations, many=True).data,
    }
    response = Response(payload)
    response['Content-Disposition'] = (
        f'attachment; filename="bidden-account-export-{request.user.id}.json"'
    )
    return response


@api_view(['DELETE'])
@permission_classes([IsAuthenticated])
def delete_account(request):
    serializer = AccountDeletionSerializer(data=request.data, context={'user': request.user})
    serializer.is_valid(raise_exception=True)
    accounts.delete_account(request.user)
    return Response(status=status.HTTP_204_NO_CONTENT)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def resend_verification(request):
    user = request.user
    profile = getattr(user, 'profile', None)

    if profile and profile.email_verified:
        return Response(
            {'detail': 'Email is already verified.'},
            status=status.HTTP_400_BAD_REQUEST
        )

    cache_key = f'verify_resend_{user.id}'
    if cache.get(cache_key):
        return Response(
            {'detail': 'Please wait 60 seconds before requesting another verification email.'},
            status=status.HTTP_429_TOO_MANY_REQUESTS
        )

    cache.set(cache_key, True, 60)

    try:
        send_verification_email(user)
    except Exception:
        cache.delete(cache_key)
        return Response(
            {'detail': 'Failed to send email. Please try again.'},
            status=status.HTTP_500_INTERNAL_SERVER_ERROR
        )

    return Response({'detail': 'Verification email sent.'})


@api_view(['GET'])
@permission_classes([AllowAny])
def verify_email(request):
    token = request.query_params.get('token', '')
    if not token:
        return Response({'detail': 'Token is required.'}, status=status.HTTP_400_BAD_REQUEST)

    try:
        data = signing.loads(token, max_age=86400, salt='email-verification')
        user_id = data['user_id']
    except signing.SignatureExpired:
        return Response({'detail': 'Verification link has expired.'}, status=status.HTTP_400_BAD_REQUEST)
    except (signing.BadSignature, KeyError):
        return Response({'detail': 'Invalid verification link.'}, status=status.HTTP_400_BAD_REQUEST)

    try:
        user = User.objects.get(pk=user_id)
    except User.DoesNotExist:
        return Response({'detail': 'User not found.'}, status=status.HTTP_400_BAD_REQUEST)

    profile = getattr(user, 'profile', None)
    if profile:
        profile.email_verified = True
        profile.save(update_fields=['email_verified'])
    else:
        logger.warning('verify_email: no profile found for user %s, email_verified not set', user.id)

    return Response(issue_tokens(user, client_from(request)))


@api_view(['POST'])
@permission_classes([AllowAny])
@throttle_classes([AnonRateThrottle])
def google_auth(request):
    id_token_str = request.data.get('id_token', '').strip()
    if not id_token_str:
        return Response({'detail': 'id_token is required.'}, status=status.HTTP_400_BAD_REQUEST)

    google_client_id = settings.GOOGLE_CLIENT_ID
    if not google_client_id:
        return Response(
            {'detail': 'Google login is not configured.'},
            status=status.HTTP_503_SERVICE_UNAVAILABLE
        )

    try:
        payload = id_token.verify_oauth2_token(
            id_token_str,
            google_requests.Request(),
            google_client_id,
        )
    except ValueError:
        return Response({'detail': 'Invalid Google token.'}, status=status.HTTP_400_BAD_REQUEST)

    email = payload.get('email', '').strip().lower()
    name = payload.get('name', '').strip()

    if not email:
        return Response(
            {'detail': 'Google account has no email address.'},
            status=status.HTTP_400_BAD_REQUEST
        )

    user, created = User.objects.get_or_create(
        email=email,
        defaults={'username': email},
    )

    if created:
        name_parts = name.split(' ', 1)
        user.first_name = name_parts[0] if name_parts else ''
        user.last_name = name_parts[1] if len(name_parts) > 1 else ''
        user.save(update_fields=['first_name', 'last_name'])

    profile = getattr(user, 'profile', None)
    if created and profile:
        profile.email_verified = True
        profile.terms_accepted_at = timezone.now()
        profile.save(update_fields=['email_verified', 'terms_accepted_at'])

    return Response(issue_tokens(user, client_from(request)))
