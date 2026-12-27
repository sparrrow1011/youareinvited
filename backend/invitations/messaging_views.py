"""Messaging endpoints: which channels are set up, and Termii delivery reports."""

import json
import logging

from rest_framework import status
from rest_framework.decorators import api_view, authentication_classes, permission_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response

from . import messaging

logger = logging.getLogger(__name__)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def channels(request):
    """GET /api/messaging/channels/ — which channels automatic sending can use."""
    return Response(messaging.available_channels())


@api_view(['POST'])
@authentication_classes([])
@permission_classes([AllowAny])
def termii_webhook(request):
    """POST /api/messaging/termii/webhook/ — Termii delivery reports (signed, X-Termii-Signature)."""
    raw = request.body
    if not messaging.is_valid_termii_signature(raw, request.headers.get('X-Termii-Signature')):
        return Response({'detail': 'Invalid signature.'}, status=status.HTTP_401_UNAUTHORIZED)
    try:
        payload = json.loads(raw or b'{}')
    except ValueError:
        return Response({'detail': 'Invalid JSON.'}, status=status.HTTP_400_BAD_REQUEST)
    # Termii may batch reports; accept one object or a list.
    reports = payload if isinstance(payload, list) else [payload]
    for report in reports:
        if isinstance(report, dict):
            messaging.handle_termii_report(report)
    return Response({'received': True})
