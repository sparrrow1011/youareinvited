"""Request limits.

- GuestThrottle (the default): everyone not signed in. Generous, because many
  guests and ushers share one address (venue Wi-Fi, mobile networks) and their
  links are private and can't be guessed.
- AnonRateThrottle ('anon'): strict, on what costs money, sends email or makes
  records: signing in and up, orders, gifts and payments.
- Wrong guesses of a PIN or password: counted in the database, so every server
  process shares the count and a restart doesn't clear it.
"""

from __future__ import annotations

from datetime import timedelta

from django.contrib.auth.backends import ModelBackend
from django.core.exceptions import PermissionDenied
from django.utils import timezone
from django.utils.crypto import salted_hmac
from rest_framework import status
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle

from .models import WrongGuess

# (window, most wrong guesses in it) from one address at one PIN or account.
# Per address, so a stranger can't lock the real ushers or host out.
GUESS_LIMITS = [(timedelta(minutes=10), 10), (timedelta(days=1), 30)]


class GuestThrottle(AnonRateThrottle):
    scope = 'guest'


class PhotoUploadThrottle(AnonRateThrottle):
    """Uploads only; looking at the gallery has the usual guest limit."""

    scope = 'photo_upload'

    def allow_request(self, request, view):
        return request.method == 'GET' or super().allow_request(request, view)


def client_address(request) -> str:
    """The caller's address as our own nginx saw it: the last X-Forwarded-For
    entry. Earlier entries come from the caller and can be made up."""
    forwarded = request.META.get('HTTP_X_FORWARDED_FOR', '')
    return forwarded.split(',')[-1].strip() or request.META.get('REMOTE_ADDR', '')


class Guesses:
    """Wrong guesses from one address at one target, e.g. ('pin', event id)."""

    def __init__(self, request, kind: str, target):
        # Hashed: the table holds no addresses or emails.
        self.key = salted_hmac('invitations.wrong-guess', f'{kind}|{target}|{client_address(request)}').hexdigest()

    def blocked(self) -> bool:
        now = timezone.now()
        return any(
            WrongGuess.objects.filter(key=self.key, created_at__gt=now - window).count() >= most
            for window, most in GUESS_LIMITS
        )

    def wrong(self) -> None:
        WrongGuess.objects.filter(created_at__lt=timezone.now() - GUESS_LIMITS[-1][0]).delete()
        WrongGuess.objects.create(key=self.key)


def password_guesses(request, username) -> Guesses:
    return Guesses(request, 'password', str(username or '').strip().lower())


def too_many_guesses() -> Response:
    return Response(
        {'detail': 'Too many wrong tries. Please wait and try again later.', 'code': 'too_many_tries'},
        status=status.HTTP_429_TOO_MANY_REQUESTS,
    )


class LimitedModelBackend(ModelBackend):
    """Password sign-in with the wrong-guess limit, for the API and Django admin alike."""

    def authenticate(self, request, username=None, password=None, **kwargs):
        if request is None:  # not a web request, e.g. a management command
            return super().authenticate(request, username=username, password=password, **kwargs)
        guesses = password_guesses(request, username)
        if guesses.blocked():
            raise PermissionDenied
        user = super().authenticate(request, username=username, password=password, **kwargs)
        if user is None:
            guesses.wrong()
        return user
