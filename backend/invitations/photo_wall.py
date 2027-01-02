"""The live photo wall: guests' photos on a screen at the venue as they are added.

- Hosts turn it on for an event whose plan has the photo album. They can hide
  any photo, or check each one before it shows.
- The screen's address holds a secret key the hosts can change. Only hosts get
  it: ushers can open the event but not the wall's settings.
- The screen gets a smaller copy of each photo, never the original. Phone photos
  are several MB each, too slow on venue Wi-Fi, and can carry where they were taken.
"""

from __future__ import annotations

import io
import logging
import secrets

from django.core.files.base import ContentFile
from django.db.models import Q
from django.shortcuts import get_object_or_404
from PIL import Image, ImageOps
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from .looks import colourway_for, look_for
from .models import Event, EventPhoto
from .plans import event_plan

logger = logging.getLogger(__name__)

WALL_SIZE = 60  # newest photos sent to the screen
COPY_PX = 1600


def is_live(event: Event) -> bool:
    return event.photo_wall_on and event_plan(event).gallery


def on_wall(event: Event):
    """The photos the screen may show, newest first."""
    photos = event.photos.exclude(screen_image='')
    if event.photo_wall_review:
        return photos.filter(wall_state=EventPhoto.WallState.SHOWN)
    return photos.exclude(wall_state=EventPhoto.WallState.HIDDEN)


def make_copy(photo: EventPhoto) -> bool:
    """The screen's copy of a photo: upright, smaller, without its hidden details."""
    try:
        with photo.image.open('rb') as source, Image.open(source) as original:
            original.draft('RGB', (COPY_PX, COPY_PX))  # decodes big JPEGs at a lower size: much faster
            picture = ImageOps.exif_transpose(original)
            picture.thumbnail((COPY_PX, COPY_PX))
            if picture.mode in ('RGBA', 'LA', 'P'):
                picture = picture.convert('RGBA')
                sheet = Image.new('RGB', picture.size, 'white')
                sheet.paste(picture, mask=picture.getchannel('A'))
                picture = sheet
            out = io.BytesIO()
            clean = Image.new('RGB', picture.size)
            clean.paste(picture.convert('RGB'))
            clean.save(out, 'JPEG', quality=82, optimize=True)
    except Exception:
        logger.exception('Could not make the wall copy of photo %s.', photo.pk)
        return False
    photo.screen_image.save(f'{photo.pk}.jpg', ContentFile(out.getvalue()), save=False)
    # update(), not save(): a photo deleted meanwhile must not come back.
    if not EventPhoto.objects.filter(pk=photo.pk).update(screen_image=photo.screen_image.name):
        photo.screen_image.delete(save=False)
        return False
    return True


def host_payload(event: Event) -> dict:
    waiting = 0
    if event.photo_wall_review:
        waiting = event.photos.filter(wall_state=EventPhoto.WallState.AUTO).count()
    return {
        'available': event_plan(event).gallery,
        'on': event.photo_wall_on,
        'review': event.photo_wall_review,
        'key': event.photo_wall_key if event.photo_wall_on else '',
        'waiting': waiting,
    }


def _yes(value) -> bool:
    return value in (True, 'true', 1)


def host_settings(request, event: Event) -> Response:
    """GET, or PATCH {on?, review?, new_link?}, /api/events/{id}/photo-wall/"""
    if request.method == 'PATCH':
        data = request.data
        fields = []
        if 'on' in data:
            event.photo_wall_on = _yes(data['on'])
            if event.photo_wall_on and not event_plan(event).gallery:
                return Response({'detail': 'The photo wall comes with the photo album, on a paid plan.',
                                 'code': 'not_available'}, status=status.HTTP_403_FORBIDDEN)
            fields.append('photo_wall_on')
        if 'review' in data:
            event.photo_wall_review = _yes(data['review'])
            fields.append('photo_wall_review')
        if (event.photo_wall_on and not event.photo_wall_key) or _yes(data.get('new_link')):
            event.photo_wall_key = secrets.token_urlsafe(18)
            fields.append('photo_wall_key')
        if fields:
            event.save(update_fields=fields)
        if 'on' in data and event.photo_wall_on and event.photos.filter(screen_image='').exists():
            from . import tasks as jobs  # avoids a circular import
            jobs.prepare_photo_wall.enqueue(event_id=str(event.pk))
    return Response(host_payload(event))


def set_state(request, photo: EventPhoto) -> Response:
    """PATCH /api/events/{id}/photos/{photo_id}/ {wall_state}"""
    state = request.data.get('wall_state')
    if state not in (EventPhoto.WallState.SHOWN, EventPhoto.WallState.HIDDEN):
        return Response({'detail': 'Unknown choice.', 'code': 'invalid_wall_state'},
                        status=status.HTTP_400_BAD_REQUEST)
    EventPhoto.objects.filter(pk=photo.pk).update(wall_state=state)
    return Response({'id': str(photo.pk), 'wall_state': state})


@api_view(['GET'])
@permission_classes([AllowAny])
def public_wall(request, key):
    """GET /api/photo-wall/{key}/ — what the screen at the venue shows."""
    event = get_object_or_404(
        Event.objects.select_related('owner__profile', 'plan_tier'),
        Q(photo_wall_key=key) & ~Q(photo_wall_key=''),
    )
    if not is_live(event):
        return Response({'detail': 'This photo wall is off.', 'code': 'off'}, status=status.HTTP_404_NOT_FOUND)
    photos = on_wall(event)
    return Response({
        'event': str(event.pk),
        'name': event.name,
        'hashtag': event.hashtag,
        'occasion': event.occasion,
        'look': look_for(event=event),
        'colourway': colourway_for(event=event),
        'count': photos.count(),
        'photos': [
            {'id': str(p.pk), 'image_url': p.screen_image.url, 'by': p.uploaded_by.name if p.uploaded_by else ''}
            for p in photos.select_related('uploaded_by')[:WALL_SIZE]
        ],
    })
