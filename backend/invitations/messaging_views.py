"""Messaging endpoints: which channels are set up, and delivery reports from Termii, Meta and Twilio."""

import json
import logging

from django.http import HttpResponse
from rest_framework import status
from rest_framework.decorators import api_view, authentication_classes, permission_classes, throttle_classes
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
@throttle_classes([])  # a bulk send brings a burst of reports; the signature is the guard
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


@api_view(['GET', 'POST'])
@authentication_classes([])
@permission_classes([AllowAny])
@throttle_classes([])  # a bulk send brings a burst of reports; the signature is the guard
def meta_webhook(request):
    """/api/messaging/meta/webhook/ — WhatsApp Cloud API.

    GET: Meta checks the URL once, when it is saved in the App Dashboard.
    POST: message statuses (signed, X-Hub-Signature-256).
    """
    if request.method == 'GET':
        params = request.query_params
        if params.get('hub.mode') != 'subscribe' or not messaging.is_valid_meta_verify_token(
            params.get('hub.verify_token'),
        ):
            return Response({'detail': 'Invalid verify token.'}, status=status.HTTP_403_FORBIDDEN)
        return HttpResponse(params.get('hub.challenge', ''), content_type='text/plain')

    raw = request.body
    if not messaging.is_valid_meta_signature(raw, request.headers.get('X-Hub-Signature-256')):
        return Response({'detail': 'Invalid signature.'}, status=status.HTTP_401_UNAUTHORIZED)
    try:
        payload = json.loads(raw)
    except ValueError:
        return Response({'detail': 'Invalid JSON.'}, status=status.HTTP_400_BAD_REQUEST)
    # Guests' replies arrive here too (as `messages`); only statuses are used.
    try:
        reports = [
            report
            for entry in payload.get('entry') or []
            for change in entry.get('changes') or []
            for report in (change.get('value') or {}).get('statuses') or []
        ]
        # A report can arrive before the message it's about is saved. Ask Meta to
        # retry it, or the delivery (or the SMS after a failure) would be lost.
        retry = [
            messaging.handle_meta_status(report) is None and messaging.is_early_meta_report(report)
            for report in reports
        ]
    except (AttributeError, TypeError):
        return Response({'detail': 'Unexpected payload.'}, status=status.HTTP_400_BAD_REQUEST)
    if any(retry):
        return Response({'detail': 'Message not saved yet.'}, status=status.HTTP_409_CONFLICT)
    return Response({'received': True})


@api_view(['POST'])
@authentication_classes([])
@permission_classes([AllowAny])
@throttle_classes([])  # a bulk send brings a burst of reports; the signature is the guard
def twilio_webhook(request):
    """POST /api/messaging/twilio/webhook/ — WhatsApp delivery reports (form data, X-Twilio-Signature)."""
    params = request.POST
    if not messaging.is_valid_twilio_signature(params, request.headers.get('X-Twilio-Signature')):
        return Response({'detail': 'Invalid signature.'}, status=status.HTTP_401_UNAUTHORIZED)
    # As with Meta, a report can beat its message being saved. Twilio stops
    # after the 5 retries we ask for, so an unknown message can't loop.
    if messaging.handle_twilio_status(params) is None and messaging.is_final_twilio_status(params):
        return Response({'detail': 'Message not saved yet.'}, status=status.HTTP_409_CONFLICT)
    return Response({'received': True})
