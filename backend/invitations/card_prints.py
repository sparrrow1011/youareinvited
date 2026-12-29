"""
Printable card PDFs (roadmap 2.5): start one, follow it, download it.

The PDF holds every guest's gate QR, so it is only ever served through the
signed-in download endpoint to people who run the event.
"""

from datetime import timedelta

from django.db import transaction
from django.http import FileResponse
from django.utils import timezone
from django.utils.text import slugify
from rest_framework import status
from rest_framework.response import Response

from . import card_pdf
from . import tasks as jobs
from .models import CardPrint, Invitation

KEEP = 3  # PDFs kept per event; older ones are deleted
STALE_AFTER = timedelta(minutes=20)  # a job this old has died; don't let it block


def _payload(job: CardPrint) -> dict:
    done = job.status == CardPrint.Status.DONE and bool(job.file)
    return {
        'id': str(job.id),
        'layout': job.layout,
        'tag': job.tag,
        'status': job.status,
        'card_count': job.card_count,
        'error': job.error,
        'created_at': job.created_at,
        'finished_at': job.finished_at,
        'download_url': f'/api/events/{job.event_id}/card-prints/{job.id}/download/' if done else None,
    }


WORKING = [CardPrint.Status.QUEUED, CardPrint.Status.RUNNING]


def _expire(event) -> None:
    """A job still working after STALE_AFTER has died: mark it failed so the
    host can try again (and the page stops waiting on it)."""
    event.card_prints.filter(
        status__in=WORKING, created_at__lt=timezone.now() - STALE_AFTER,
    ).update(
        status=CardPrint.Status.FAILED,
        error='Making the PDF took too long. Please try again.',
        finished_at=timezone.now(),
    )


def _active(event):
    _expire(event)
    return event.card_prints.filter(status__in=WORKING).first()


def _prune(event) -> None:
    active = _active(event)
    for old in event.card_prints.all()[KEEP:]:
        if active and old.pk == active.pk:
            continue
        old.file.delete(save=False)
        old.delete()


def list_or_create(request, event):
    if request.method == 'GET':
        _expire(event)
        guests = Invitation.objects.filter(event=event)
        tags = sorted({t for t in guests.exclude(tag='').values_list('tag', flat=True)}, key=str.lower)
        return Response({
            'prints': [_payload(job) for job in event.card_prints.all()[:KEEP]],
            'tags': tags,
            'guest_count': guests.count(),
        })

    layout = str(request.data.get('layout', 'a5')).strip().lower()
    if layout not in card_pdf.LAYOUTS:
        return Response({'layout': 'Choose a5 or a4.'}, status=status.HTTP_400_BAD_REQUEST)
    tag = str(request.data.get('tag', '') or '').strip()[:100]
    guests = jobs.print_guests(event, tag)
    if not guests.exists():
        detail = f'No guests are tagged "{tag}".' if tag else 'Add guests before printing cards.'
        return Response({'detail': detail}, status=status.HTTP_400_BAD_REQUEST)

    active = _active(event)
    if active:
        return Response(
            {'detail': 'A PDF is already being made for this event.', 'print': _payload(active)},
            status=status.HTTP_409_CONFLICT,
        )

    job = CardPrint.objects.create(event=event, requested_by=request.user, layout=layout, tag=tag)
    _prune(event)
    job_id, event_id = str(job.id), str(event.id)
    transaction.on_commit(lambda: jobs.build_card_pdf.enqueue(event_id=event_id, print_id=job_id))
    job.refresh_from_db()  # without a worker the PDF is already made
    return Response(_payload(job), status=status.HTTP_202_ACCEPTED)


def detail(request, event, print_id):
    _expire(event)
    job = event.card_prints.filter(pk=print_id).first()
    if not job:
        return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
    return Response(_payload(job))


def download(request, event, print_id):
    job = event.card_prints.filter(pk=print_id, status=CardPrint.Status.DONE).first()
    if not job or not job.file:
        return Response({'detail': 'This PDF is not ready.'}, status=status.HTTP_404_NOT_FOUND)
    name = slugify(event.name) or 'event'
    suffix = f'-{slugify(job.tag)}' if job.tag else ''
    response = FileResponse(
        job.file.open('rb'), as_attachment=True,
        filename=f'{name}{suffix}-cards-{job.layout}.pdf', content_type='application/pdf',
    )
    response['Cache-Control'] = 'private, no-store'
    return response
