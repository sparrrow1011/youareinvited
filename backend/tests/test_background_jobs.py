"""Background jobs: invite image generation and bulk WhatsApp sending."""

import io
from datetime import timedelta

import pytest
from django.test import override_settings
from django.utils import timezone
from django_tasks import TaskResultStatus
from django_tasks.backends.database.models import DBTaskResult

from invitations import messaging
from invitations import tasks as jobs
from invitations import views
from invitations.models import Event, Invitation, PlanTier

from .conftest import DATABASE_TASKS

# Hosts confirm guest-data consent once per event (NDPA); these tests are about other things.
CONSENTED = '2026-01-01T00:00:00Z'

LOCAL_STORAGE = {
    'default': {'BACKEND': 'django.core.files.storage.FileSystemStorage'},
    'staticfiles': {'BACKEND': 'django.contrib.staticfiles.storage.StaticFilesStorage'},
}


@pytest.fixture
def media(tmp_path):
    with override_settings(STORAGES=LOCAL_STORAGE, MEDIA_ROOT=tmp_path, MEDIA_URL='/media/'):
        yield tmp_path


@pytest.fixture
def job_queue(settings):
    """Store jobs in the database (as in production) instead of running them inline."""
    settings.TASKS = DATABASE_TASKS


@pytest.fixture
def event(user):
    return Event.objects.create(guest_consent_at=CONSENTED, owner=user, name='Wedding', date='2026-12-01')


def import_guests(client, event, rows):
    csv_file = io.BytesIO(("name,seat_number,tag,phone_number\n" + "\n".join(rows) + "\n").encode())
    csv_file.name = 'guests.csv'
    return client.post(
        '/api/invitations/bulk_import/',
        {'event': str(event.id), 'file': csv_file},
        format='multipart',
    )


def poll_progress(client, event):
    return client.post(
        '/api/invitations/generate_pending_images/',
        {'event': str(event.id)},
        format='json',
    )


def image_jobs(event):
    return jobs.event_jobs(jobs.generate_event_images, event.id)


# ── Image generation ──────────────────────────────────────────


@pytest.mark.django_db
def test_import_queues_one_image_job_and_returns_without_generating(
    auth_client, event, media, job_queue, django_capture_on_commit_callbacks,
):
    with django_capture_on_commit_callbacks(execute=True):
        response = import_guests(auth_client, event, ['Ada,,Family,', 'Tolu,,Friend,'])

    assert response.status_code == 201
    assert response.data['pending_images'] == 2
    assert image_jobs(event).ready().count() == 1
    # The request itself made no cards; the worker will.
    assert Invitation.objects.filter(event=event, images_generated=True).count() == 0


@pytest.mark.django_db
def test_image_job_generates_cards_for_every_pending_guest(auth_client, event, media, job_queue):
    import_guests(auth_client, event, ['Ada,,Family,', 'Tolu,,Friend,'])

    result = jobs.generate_event_images.call(event_id=str(event.id))

    assert result == {'processed': 2, 'failed': 0}
    for invitation in Invitation.objects.filter(event=event):
        assert invitation.images_generated
        assert invitation.qr_code.name and invitation.e_invite_image.name


@pytest.mark.django_db
def test_image_job_tries_each_guest_once_when_generation_fails(event, media, monkeypatch):
    Invitation.objects.bulk_create([
        Invitation(event=event, name='Ada'),
        Invitation(event=event, name='Tolu'),
    ])

    def broken(self, **kwargs):
        raise RuntimeError('renderer crashed')

    monkeypatch.setattr(Invitation, 'generate_e_invite', broken)

    result = jobs.generate_event_images.call(event_id=str(event.id))

    assert result == {'processed': 0, 'failed': 2}
    assert Invitation.objects.filter(event=event, images_generated=False).count() == 2


@pytest.mark.django_db
def test_polling_does_not_queue_a_second_job_while_one_is_waiting(
    auth_client, event, media, job_queue, django_capture_on_commit_callbacks,
):
    with django_capture_on_commit_callbacks(execute=True):
        import_guests(auth_client, event, ['Ada,,Family,'])

    response = poll_progress(auth_client, event)

    assert response.data == {'processed': 0, 'remaining': 1, 'in_progress': True}
    assert image_jobs(event).count() == 1


@pytest.mark.django_db
def test_polling_restarts_generation_when_no_job_exists(auth_client, event, job_queue):
    # e.g. guests imported before the worker was deployed
    Invitation.objects.bulk_create([Invitation(event=event, name='Ada')])

    response = poll_progress(auth_client, event)

    assert response.data['in_progress'] is True
    assert image_jobs(event).ready().count() == 1


@pytest.mark.django_db
def test_polling_reports_failure_instead_of_retrying_in_a_loop(auth_client, event, job_queue):
    Invitation.objects.bulk_create([Invitation(event=event, name='Ada')])
    result = jobs.generate_event_images.enqueue(event_id=str(event.id))
    DBTaskResult.objects.filter(pk=result.id).update(
        status=TaskResultStatus.SUCCEEDED,
        finished_at=timezone.now() - timedelta(seconds=5),
    )

    response = poll_progress(auth_client, event)

    assert response.data == {'processed': 0, 'remaining': 1, 'in_progress': False}
    assert image_jobs(event).count() == 1


@pytest.mark.django_db
def test_polling_without_worker_generates_one_batch_per_request(auth_client, event, media):
    Invitation.objects.bulk_create([Invitation(event=event, name=f'Guest {i}') for i in range(3)])

    response = auth_client.post(
        '/api/invitations/generate_pending_images/',
        {'event': str(event.id), 'batch_size': 2},
        format='json',
    )

    assert response.data == {'processed': 2, 'remaining': 1, 'in_progress': True}


@pytest.mark.django_db
def test_polling_another_organizers_event_is_not_found(api_client, other_user, event, job_queue):
    api_client.force_authenticate(user=other_user)

    response = poll_progress(api_client, event)

    assert response.status_code == 404
    assert image_jobs(event).count() == 0


@pytest.mark.django_db
def test_second_import_does_not_queue_another_job_while_one_is_waiting(
    auth_client, event, media, job_queue, django_capture_on_commit_callbacks,
):
    # Each request commits on its own, so run their on-commit hooks separately.
    with django_capture_on_commit_callbacks(execute=True):
        import_guests(auth_client, event, ['Ada,,Family,'])
    with django_capture_on_commit_callbacks(execute=True):
        import_guests(auth_client, event, ['Tolu,,Friend,'])

    assert image_jobs(event).count() == 1


# ── Bulk WhatsApp (paid, via the Twilio provider) ─────────────


class FakeTwilio:
    """Stands in for the Twilio template sender; records every message."""

    sent: list
    fail_for: set

    @classmethod
    def send(cls, to, *, name, event, link, template_sid=None):
        if to in cls.fail_for:
            return messaging.SendResult(False, 'twilio', error='undeliverable')
        cls.sent.append((to, name, link))
        return messaging.SendResult(True, 'twilio', message_id=f'SM{len(cls.sent)}')


def configure_twilio(settings):
    settings.WHATSAPP_PROVIDER = 'twilio'
    settings.BACKEND_URL = 'https://api.example.test'
    settings.TWILIO_ACCOUNT_SID = settings.TWILIO_AUTH_TOKEN = settings.TWILIO_WHATSAPP_NUMBER = 'test'
    settings.TWILIO_WHATSAPP_TEMPLATE_SID = 'HXinvite'


@pytest.fixture
def fake_twilio(monkeypatch, settings):
    FakeTwilio.sent = []
    FakeTwilio.fail_for = set()
    configure_twilio(settings)
    monkeypatch.setattr(messaging, 'twilio_send_whatsapp_template', FakeTwilio.send)
    return FakeTwilio


@pytest.fixture
def paid_event(event):
    event.plan_tier = PlanTier.objects.get(code='send-500')
    event.save()
    return event


@pytest.fixture
def guests(event):
    return [
        _guest(event, 'Ada', '+2348060000001'),
        _guest(event, 'Tolu', '+2348060000002'),
        _guest(event, 'Kemi', ''),
    ]


def _guest(event, name, phone):
    invitation = Invitation(event=event, name=name, phone_number=phone)
    invitation._skip_image_generation = True
    invitation.save()
    return invitation


def send(client, event, invitations):
    return client.post(
        '/api/invitations/bulk_send_whatsapp/',
        {'event': str(event.id), 'invitation_ids': [str(i.id) for i in invitations]},
        format='json',
    )


@pytest.mark.django_db
def test_paid_bulk_send_queues_a_job_and_sends_nothing_in_the_request(
    auth_client, paid_event, event, guests, fake_twilio, job_queue,
):
    response = send(auth_client, event, guests)

    assert response.status_code == 202
    assert response.data['queued'] is True
    assert response.data['sent_via'] == 'twilio'
    assert response.data['invitation_count'] == 2  # Kemi has no phone number
    assert response.data['failed_count'] == 1
    assert fake_twilio.sent == []
    job = DBTaskResult.objects.get(pk=response.data['job_id'])
    assert sorted(job.args_kwargs['kwargs']['invitation_ids']) == sorted(str(g.id) for g in guests[:2])


@pytest.mark.django_db
def test_paid_bulk_send_still_rejects_missing_twilio_config(
    auth_client, paid_event, event, guests, settings, job_queue,
):
    configure_twilio(settings)
    settings.TWILIO_WHATSAPP_TEMPLATE_SID = ''
    settings.TERMII_API_KEY = ''

    response = send(auth_client, event, guests)

    assert response.status_code == 400
    assert response.data['code'] == 'channel_unavailable'
    assert DBTaskResult.objects.count() == 0


@pytest.mark.django_db
def test_send_job_messages_each_guest_and_records_it(paid_event, event, guests, fake_twilio):
    ada, tolu, kemi = guests

    result = jobs.send_whatsapp_invitations.call(
        event_id=str(event.id),
        invitation_ids=[str(ada.id), str(tolu.id), str(kemi.id)],
        message_template='Hi {name}, open {link}',
        batch_started_at=timezone.now().isoformat(),
    )

    assert result == {'sent': 2, 'failed': 1, 'skipped': 0, 'sms_fallbacks': 0, 'over_limit': 0}
    assert [phone for phone, _, _ in fake_twilio.sent] == ['+2348060000001', '+2348060000002']
    assert fake_twilio.sent[0][1:] == ('Ada', ada.get_invitation_url())
    ada.refresh_from_db(); kemi.refresh_from_db()
    assert ada.whatsapp_sent_at is not None
    assert kemi.whatsapp_sent_at is None


@pytest.mark.django_db
def test_send_job_rerun_does_not_message_anyone_twice(paid_event, event, guests, fake_twilio):
    ada, tolu, _ = guests
    kwargs = dict(
        event_id=str(event.id),
        invitation_ids=[str(ada.id), str(tolu.id)],
        message_template='',
        batch_started_at=timezone.now().isoformat(),
    )

    jobs.send_whatsapp_invitations.call(**kwargs)
    rerun = jobs.send_whatsapp_invitations.call(**kwargs)

    assert rerun == {'sent': 0, 'failed': 0, 'skipped': 2, 'sms_fallbacks': 0, 'over_limit': 0}
    assert len(fake_twilio.sent) == 2


@pytest.mark.django_db
def test_send_job_keeps_successful_sends_when_another_fails(paid_event, event, guests, fake_twilio):
    ada, tolu, _ = guests
    fake_twilio.fail_for = {'+2348060000002'}

    result = jobs.send_whatsapp_invitations.call(
        event_id=str(event.id),
        invitation_ids=[str(ada.id), str(tolu.id)],
        message_template='',
        batch_started_at=timezone.now().isoformat(),
    )

    assert result == {'sent': 1, 'failed': 1, 'skipped': 0, 'sms_fallbacks': 0, 'over_limit': 0}
    ada.refresh_from_db(); tolu.refresh_from_db()
    assert ada.whatsapp_sent_at is not None
    assert tolu.whatsapp_sent_at is None


@pytest.mark.django_db
def test_send_job_a_new_batch_resends_to_previously_messaged_guests(paid_event, event, guests, fake_twilio):
    ada = guests[0]
    ada.whatsapp_sent_at = timezone.now() - timedelta(days=1)
    ada.save(update_fields=['whatsapp_sent_at'])

    result = jobs.send_whatsapp_invitations.call(
        event_id=str(event.id),
        invitation_ids=[str(ada.id)],
        message_template='',
        batch_started_at=timezone.now().isoformat(),
    )

    assert result['sent'] == 1
