"""
API schema, docs and app config for /api/v1/ (roadmap 3.1).

  GET /api/v1/schema/      OpenAPI 3 schema   staff only in production, open on a DEBUG server
  GET /api/v1/docs/        Swagger UI         same
  GET /api/v1/app/config/  app settings       anyone; lets old app builds be told to update
"""

from __future__ import annotations

from django.conf import settings
from drf_spectacular.views import SpectacularAPIView, SpectacularSwaggerView
from rest_framework.decorators import api_view, authentication_classes, permission_classes, throttle_classes
from rest_framework.permissions import AllowAny, BasePermission
from rest_framework.response import Response

from . import paystack

API_VERSION = 1
HIDDEN_PATHS = ('/api/v1/schema/', '/api/v1/docs/')


class StaffOrDebug(BasePermission):
    message = 'The API docs are for bidden staff.'

    def has_permission(self, request, view):
        if settings.DEBUG:
            return True
        user = request.user
        return bool(user and user.is_authenticated and user.is_staff)


def only_v1_paths(endpoints):
    """drf-spectacular hook: document the /api/v1/ routes once, not their /api/ twins."""
    return [
        endpoint for endpoint in endpoints
        if endpoint[0].startswith('/api/v1/') and not endpoint[0].startswith(HIDDEN_PATHS)
    ]


class SchemaView(SpectacularAPIView):
    permission_classes = [StaffOrDebug]


class DocsView(SpectacularSwaggerView):
    permission_classes = [StaffOrDebug]


@api_view(['GET'])
@authentication_classes([])
@permission_classes([AllowAny])
@throttle_classes([])  # called on every app launch, often from shared venue Wi-Fi
def app_config(_request):
    return Response({
        'api_version': API_VERSION,
        'min_app_version': settings.APP_MIN_VERSION,
        'latest_app_version': settings.APP_LATEST_VERSION,
        'store_urls': {
            'android': settings.APP_ANDROID_STORE_URL,
            'ios': settings.APP_IOS_STORE_URL,
        },
        'features': {
            'payments': paystack.is_configured(),
            'host_payments_online': bool(settings.HOST_PAYMENTS_ONLINE),
        },
    })
