"""
Request authentication for the API (roadmap 3.1).

Kept apart from sessions.py because DRF loads this class while its own views
module is still importing, so this file must not import any views.
"""

from __future__ import annotations

from rest_framework_simplejwt.authentication import JWTAuthentication
from rest_framework_simplejwt.exceptions import AuthenticationFailed, InvalidToken
from rest_framework_simplejwt.settings import api_settings

VERSION_CLAIM = 'sv'


def session_version(user) -> int:
    profile = getattr(user, 'profile', None)
    return profile.session_version if profile else 0


def check_session_version(token, user) -> None:
    """Tokens issued before the user's last "sign out everywhere" stop working."""
    if int(token.get(VERSION_CLAIM, 0)) != session_version(user):
        raise InvalidToken({'detail': 'This session has ended. Please sign in again.', 'code': 'session_ended'})


class BiddenJWTAuthentication(JWTAuthentication):
    """simplejwt's bearer-token authentication, plus the session version check."""

    def get_user(self, validated_token):
        try:
            user_id = validated_token[api_settings.USER_ID_CLAIM]
        except KeyError:
            raise InvalidToken('Token contained no recognizable user identification')
        try:
            user = self.user_model.objects.select_related('profile').get(**{api_settings.USER_ID_FIELD: user_id})
        except self.user_model.DoesNotExist:
            raise AuthenticationFailed('User not found', code='user_not_found')
        if not user.is_active:
            raise AuthenticationFailed('User is inactive', code='user_inactive')
        check_session_version(validated_token, user)
        return user
