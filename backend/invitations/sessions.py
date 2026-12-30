"""
Sign-in sessions for the website and the phone apps (roadmap 3.1).

Every sign-in returns a short access token (1 hour) and a refresh token.
Refresh tokens rotate: each use returns a new pair and retires the old one.

  website  refresh lasts REFRESH_TOKEN_LIFETIME (14 days) from its last use
  app      refresh lasts APP_REFRESH_TOKEN_LIFETIME (60 days) from its last use

A client says it is the app with {"client": "app"} in the sign-in body or the
`X-Bidden-Client: app` header.

"Sign out everywhere" (a password change, or logout with everywhere=true)
bumps `UserProfile.session_version`. Every token carries the version it was
issued under (`sv`), and tokens from an older version stop working at once,
access tokens included. Tokens issued before this existed have no `sv` and
count as version 0.
"""

from __future__ import annotations

from django.conf import settings
from django.db.models import F
from rest_framework_simplejwt.exceptions import InvalidToken, TokenError
from rest_framework_simplejwt.serializers import TokenRefreshSerializer
from rest_framework_simplejwt.settings import api_settings
from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework_simplejwt.views import TokenRefreshView

from .authentication import VERSION_CLAIM, check_session_version, session_version
from .models import UserProfile

APP = 'app'
WEB = 'web'
CLIENT_CLAIM = 'client'


def client_from(request) -> str:
    """'app' when the request says it comes from the phone app, else 'web'."""
    claimed = ''
    try:
        claimed = str(request.data.get('client', '') or '')
    except Exception:  # noqa: BLE001 - unparsable body: fall back to the header
        claimed = ''
    claimed = claimed or request.headers.get('X-Bidden-Client', '')
    return APP if claimed.strip().lower() == APP else WEB


def issue_tokens(user, client: str = WEB) -> dict:
    """A fresh access and refresh token for this user and client."""
    refresh = RefreshToken.for_user(user)
    refresh[VERSION_CLAIM] = session_version(user)
    if client == APP:
        refresh[CLIENT_CLAIM] = APP
        refresh.set_exp(lifetime=settings.APP_REFRESH_TOKEN_LIFETIME)
    access = refresh.access_token  # copies sv and client
    return {'access': str(access), 'refresh': str(refresh)}


def end_all_sessions(user) -> None:
    """Every token issued so far stops working, on every device."""
    UserProfile.objects.filter(user=user).update(session_version=F('session_version') + 1)
    if hasattr(user, 'profile'):
        user.profile.refresh_from_db(fields=['session_version'])


class RotatingRefreshSerializer(TokenRefreshSerializer):
    """Refresh with rotation that keeps the app's longer lifetime and refuses
    tokens from an ended session or a removed account."""

    def validate(self, attrs):
        try:
            refresh = self.token_class(attrs['refresh'])
        except TokenError as exc:
            raise InvalidToken(exc.args[0])

        from django.contrib.auth.models import User

        user = User.objects.select_related('profile').filter(
            **{api_settings.USER_ID_FIELD: refresh.get(api_settings.USER_ID_CLAIM)}
        ).first()
        if user is None or not user.is_active:
            raise InvalidToken({'detail': 'This account is no longer available.', 'code': 'user_inactive'})
        check_session_version(refresh, user)

        data = {'access': str(refresh.access_token)}
        try:
            refresh.blacklist()  # the old refresh token can't be used again
        except AttributeError:
            pass
        refresh.set_jti()
        if refresh.get(CLIENT_CLAIM) == APP:
            refresh.set_exp(lifetime=settings.APP_REFRESH_TOKEN_LIFETIME)
        else:
            refresh.set_exp()
        refresh.set_iat()
        data['refresh'] = str(refresh)
        return data


class RefreshView(TokenRefreshView):
    """POST /api/auth/refresh/ {refresh} → {access, refresh}. The old refresh token is retired."""

    serializer_class = RotatingRefreshSerializer

