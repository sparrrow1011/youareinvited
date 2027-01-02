"""
Background jobs.

Jobs are stored in the database and executed by a separate worker process
(`python manage.py db_worker`). See TASKS in api/settings.py.

Job arguments must be JSON-serialisable, so model instances are passed by id.
Event-scoped jobs take `event_id` as a keyword argument so that
`event_jobs()` can find them.
"""

import logging
from datetime import timedelta
from uuid import UUID

from django.utils import timezone
from django_tasks import DEFAULT_TASK_BACKEND_ALIAS, task, task_backends

from .models import Event, Invitation
from .plans import shows_watermark

logger = logging.getLogger(__name__)

IMAGE_BATCH_SIZE = 25


def uses_job_queue() -> bool:
    """True when jobs are stored and run by a worker, False when they run inline."""
    from django_tasks.backends.database import DatabaseBackend

    return isinstance(task_backends[DEFAULT_TASK_BACKEND_ALIAS], DatabaseBackend)


def event_jobs(job, event_id):
    """Database rows for `job` enqueued for one event. Only valid with the job queue."""
    from django_tasks.backends.database.models import DBTaskResult

    return DBTaskResult.objects.filter(
        task_path=job.module_path,
        args_kwargs__kwargs__event_id=str(event_id),
    )


def has_active_job(job, event_id) -> bool:
    if not uses_job_queue():
        return False
    return (event_jobs(job, event_id).ready() | event_jobs(job, event_id).running()).exists()


def has_queued_job(job, event_id) -> bool:
    """True if a job for this event is waiting to start (it will see all current rows)."""
    if not uses_job_queue():
        return False
    return event_jobs(job, event_id).ready().exists()


def queued_invitations(event_id) -> set:
    """Ids of guests in invitation jobs that are waiting or running. A job that
    stopped without finishing is ignored after an hour."""
    if not uses_job_queue():
        return set()
    jobs = event_jobs(send_invitations, event_id)
    recent = (jobs.ready() | jobs.running()).filter(enqueued_at__gte=timezone.now() - timedelta(hours=1))
    return {
        UUID(guest_id)
        for args in recent.values_list('args_kwargs', flat=True)
        for guest_id in args['kwargs']['invitation_ids']
    }


def finished_recently(job, event_id, within=timedelta(seconds=60)) -> bool:
    if not uses_job_queue():
        return False
    return event_jobs(job, event_id).finished().filter(
        finished_at__gte=timezone.now() - within,
    ).exists()


def _shows_watermark(event) -> bool:
    return shows_watermark(event)


def _generate_images(invitation, show_watermark: bool) -> bool:
    """Create any missing QR / e-invite image. Returns True when both exist."""
    if not invitation.qr_code:
        invitation.generate_qr_code()
    if not invitation.e_invite_image:
        invitation.generate_e_invite(show_watermark=show_watermark)

    if not (invitation.qr_code and invitation.e_invite_image):
        logger.warning(
            'Invitation %s missing images after generation: qr=%s, e_invite=%s',
            invitation.id, bool(invitation.qr_code), bool(invitation.e_invite_image),
        )
        return False

    invitation.save(update_fields=['qr_code', 'e_invite_image'])
    Invitation.objects.filter(pk=invitation.pk).update(images_generated=True)
    return True


@task()
def generate_event_images(*, event_id: str, limit: int | None = None) -> dict:
    """
    Generate QR codes and e-invite images for an event's invitations that
    don't have them yet. Safe to run more than once: finished invitations
    are skipped.

    `limit` caps how many invitations one run handles. It is only used when
    jobs run inline (no worker) so a single request stays short.
    """
    try:
        event = Event.objects.select_related('owner__profile').get(pk=event_id)
    except Event.DoesNotExist:
        logger.info('Skipping image generation: event %s no longer exists.', event_id)
        return {'processed': 0, 'failed': 0}

    show_watermark = _shows_watermark(event)
    processed = failed = 0
    attempted: set = set()

    # Re-query in small batches until nothing is left, so guests imported
    # while this job is running are picked up too. Each invitation is tried
    # once per run, so a broken one can't loop forever.
    while limit is None or len(attempted) < limit:
        batch_size = IMAGE_BATCH_SIZE if limit is None else min(IMAGE_BATCH_SIZE, limit - len(attempted))
        batch = list(
            Invitation.objects
            .filter(event=event, images_generated=False)
            .exclude(pk__in=attempted)
            .order_by('created_at')[:batch_size]
        )
        if not batch:
            break
        for invitation in batch:
            attempted.add(invitation.pk)
            try:
                if _generate_images(invitation, show_watermark):
                    processed += 1
                else:
                    failed += 1
            except Exception:
                logger.exception('Failed to generate images for invitation %s.', invitation.id)
                failed += 1

    return {'processed': processed, 'failed': failed}


def print_guests(event, tag: str = ''):
    """The guests a card PDF covers, in the order a family would hand cards out."""
    guests = Invitation.objects.filter(event=event)
    if tag:
        guests = guests.filter(tag=tag)
    return guests.order_by('tag', 'table_number', 'seat_number', 'name', 'created_at')


@task()
def build_card_pdf(*, event_id: str, print_id: str) -> dict:
    """Draw every guest's card and save them as one PDF (roadmap 2.5)."""
    import tempfile

    from django.core.files import File

    from . import card_pdf
    from .models import CardPrint

    try:
        job = CardPrint.objects.select_related('event__owner__profile', 'event__plan_tier').get(pk=print_id)
    except CardPrint.DoesNotExist:
        return {'cards': 0}
    event = job.event
    CardPrint.objects.filter(pk=job.pk).update(status=CardPrint.Status.RUNNING)
    show_watermark = _shows_watermark(event)

    def cards_in_order():
        for invitation in print_guests(event, job.tag).iterator(chunk_size=50):
            invitation.event = event  # reuse the loaded event, owner and plan
            if not invitation.qr_code:
                invitation.generate_qr_code()
                invitation.save(update_fields=['qr_code'])
            yield card_pdf.card_for(invitation, show_watermark=show_watermark)

    try:
        with tempfile.TemporaryFile() as out:
            count = card_pdf.write_pdf(out, cards_in_order(), job.layout)
            out.seek(0)
            job.file.save(f'{job.id}.pdf', File(out), save=False)
        job.status = CardPrint.Status.DONE
        job.card_count = count
        job.finished_at = timezone.now()
        job.save(update_fields=['file', 'status', 'card_count', 'finished_at'])
    except Exception:
        logger.exception('Card PDF %s failed.', job.id)
        CardPrint.objects.filter(pk=job.pk).update(
            status=CardPrint.Status.FAILED, finished_at=timezone.now(),
            error='Could not make the PDF. Please try again.',
        )
        return {'cards': 0}
    return {'cards': count}


@task()
def delete_files(*, files: list) -> dict:
    """Remove [storage, name] files whose rows are gone (see stored_files.py)."""
    from django.core.files.storage import storages

    from .stored_files import still_used

    deleted = 0
    for storage, name in files:
        if still_used(name):
            continue
        try:
            storages[storage].delete(name)
            deleted += 1
        except Exception:
            logger.exception('Could not delete a file from %s storage.', storage)
    return {'deleted': deleted}


@task()
def prepare_photo_wall(*, event_id: str) -> dict:
    """Screen copies of the photos added before the host turned the wall on."""
    from .models import EventPhoto
    from .photo_wall import make_copy

    photos = EventPhoto.objects.filter(event_id=event_id, screen_image='').select_related('event__owner')
    return {'made': sum(make_copy(photo) for photo in photos.iterator())}


@task()
def refresh_event_cards(*, event_id: str) -> dict:
    """
    Redraw the cards an event already has, e.g. without the watermark after
    the event is upgraded. Guests without a card yet are left to
    generate_event_images.
    """
    try:
        event = Event.objects.select_related('owner__profile', 'plan_tier').get(pk=event_id)
    except Event.DoesNotExist:
        return {'refreshed': 0, 'failed': 0}

    show_watermark = _shows_watermark(event)
    refreshed = failed = 0
    invitations = Invitation.objects.filter(event=event).exclude(e_invite_image='').order_by('created_at')
    for invitation in invitations.iterator():
        try:
            # Deterministic paths: remove the old file so local storage reuses the
            # name instead of saving a renamed copy (S3 overwrites in place).
            invitation.e_invite_image.delete(save=False)
            invitation.generate_e_invite(show_watermark=show_watermark)
            invitation.save(update_fields=['e_invite_image'])
            refreshed += 1
        except Exception:
            logger.exception('Failed to refresh card for invitation %s.', invitation.id)
            # The old file may already be gone; clear the record so
            # generate_event_images makes a fresh card.
            Invitation.objects.filter(pk=invitation.pk).update(images_generated=False, e_invite_image='')
            failed += 1

    return {'refreshed': refreshed, 'failed': failed}


def build_whatsapp_message(template: str, invitation) -> str:
    from .invite_message import render

    return render(template, invitation)


@task()
def send_invitations(
    *,
    event_id: str,
    invitation_ids: list[str],
    channel: str,
    message_template: str,
    batch_started_at: str,
) -> dict:
    """
    Send invitation links by WhatsApp, SMS, or WhatsApp then SMS, one guest at a time.

    Each send is saved straight away, so a crash part-way through keeps the
    record of messages that already went out. Guests the app has already sent an
    invitation to are skipped, so nobody gets it twice, and sending stops at the
    plan's limit (allowance.py). `batch_started_at` is no longer used; jobs
    queued before an update still pass it.
    """
    from . import allowance
    from .messaging import CHANNEL_SMS, send_invitation
    from .models import MessageLog
    from .phones import try_normalize_phone

    invitations = Invitation.objects.filter(
        event_id=event_id,
        id__in=invitation_ids,
    ).select_related('event__owner__profile', 'event__plan_tier').order_by('created_at')

    sent = failed = skipped = over_limit = sms_fallbacks = 0
    for invitation in invitations.iterator():
        if not try_normalize_phone(invitation.phone_number):
            failed += 1
            continue
        if allowance.invited(invitation.event, [invitation]):
            skipped += 1
            continue
        if not allowance.reserve(invitation.event):
            over_limit += 1
            continue

        logs = send_invitation(invitation, channel, message_template)
        if any(log.status != MessageLog.Status.FAILED for log in logs):
            sent += 1
        else:
            allowance.release(event_id)
            failed += 1
            logger.error(
                'Invitation %s could not be sent: %s', invitation.id,
                '; '.join(log.error for log in logs) or 'no message sent',
            )
        if channel != CHANNEL_SMS and any(log.channel == MessageLog.Channel.SMS for log in logs):
            sms_fallbacks += 1

    return {
        'sent': sent, 'failed': failed, 'skipped': skipped, 'over_limit': over_limit, 'sms_fallbacks': sms_fallbacks,
    }


@task()
def send_whatsapp_invitations(
    *,
    event_id: str,
    invitation_ids: list[str],
    message_template: str,
    batch_started_at: str,
) -> dict:
    """Jobs queued before SMS support used this name; they send by WhatsApp only."""
    return send_invitations.call(
        event_id=event_id,
        invitation_ids=invitation_ids,
        channel='whatsapp',
        message_template=message_template,
        batch_started_at=batch_started_at,
    )


@task()
def send_fallback_sms(*, message_log_id: str) -> dict:
    """Send the SMS for a WhatsApp message that the provider reported as failed."""
    from .messaging import send_fallback_sms as send
    from .models import MessageLog

    log = MessageLog.objects.select_related('invitation__event').filter(pk=message_log_id).first()
    if log is None:
        return {'sent': False, 'reason': 'message not found'}
    sms = send(log)
    return {'sent': bool(sms and sms.status != MessageLog.Status.FAILED)}


@task()
def send_reminder(*, reminder_id: int) -> dict:
    """Send an RSVP reminder to every guest who hasn't answered (see reminders.py)."""
    from .reminders import run_reminder

    return run_reminder(reminder_id)


WALLET_RETRY_MINUTES = [1, 5, 15, 60, 180]


@task()
def refresh_wallet_passes(event_id=None, invitation_ids=None, attempt=0):
    """Push changed wallet passes to Apple and Google (see invitations/wallet.py).
    If a delivery failed, try again later with growing gaps."""
    from . import wallet

    changed = wallet.refresh(event_id=event_id, invitation_ids=invitation_ids)
    if changed:
        logger.info('Wallet passes refreshed: %s changed.', changed)
    if (
        attempt < len(WALLET_RETRY_MINUTES)
        and uses_job_queue()
        and wallet.still_pending(event_id=event_id, invitation_ids=invitation_ids)
    ):
        refresh_wallet_passes.using(
            run_after=timezone.now() + timedelta(minutes=WALLET_RETRY_MINUTES[attempt]),
        ).enqueue(event_id=event_id, invitation_ids=invitation_ids, attempt=attempt + 1)
    return changed


EMAIL_RETRY_MINUTES = [5, 30, 180]


@task()
def send_credit_email(*, credit_id: int, attempt: int = 0) -> bool:
    """Tell a host they earned referral credit (see referrals.py). If the mail
    server is down, try again later with growing gaps."""
    from .referrals import email_credit

    try:
        return email_credit(credit_id)
    except Exception:  # noqa: BLE001 - whatever went wrong, the credit itself is safe
        logger.exception('Could not email about referral credit %s.', credit_id)
    if attempt < len(EMAIL_RETRY_MINUTES) and uses_job_queue():
        send_credit_email.using(
            run_after=timezone.now() + timedelta(minutes=EMAIL_RETRY_MINUTES[attempt]),
        ).enqueue(credit_id=credit_id, attempt=attempt + 1)
    return False
