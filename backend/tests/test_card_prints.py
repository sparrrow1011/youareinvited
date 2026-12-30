"""Printable invitation cards (roadmap 2.5)."""

import datetime
from io import BytesIO
from types import SimpleNamespace

import pytest
from django.contrib.auth.models import User
from django.core.files.storage import FileSystemStorage
from PIL import Image
from rest_framework.test import APIClient

from invitations import card_pdf, cards
from invitations.models import CardPrint, Event, EventMember, Invitation

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def media(settings, tmp_path, monkeypatch):
    settings.MEDIA_ROOT = tmp_path / 'media'
    private = FileSystemStorage(location=tmp_path / 'private', base_url=None)
    monkeypatch.setattr(CardPrint._meta.get_field('file'), 'storage', private)


@pytest.fixture
def host(user):
    client = APIClient()
    client.force_authenticate(user=user)
    return client


@pytest.fixture
def event(user):
    return Event.objects.create(
        owner=user, name='Adaeze & Tunde', date='2027-04-10', theme='trad', venue_name='Enugu',
    )


def add_guests(event, *names, tag=''):
    return [Invitation.objects.create(event=event, name=name, tag=tag) for name in names]


def url(event, rest=''):
    return f'/api/events/{event.id}/card-prints/{rest}'


@pytest.fixture
def make(host, django_capture_on_commit_callbacks):
    """POST a print and run its job, as the worker would after the request."""
    def run(event, **data):
        with django_capture_on_commit_callbacks(execute=True):
            response = host.post(url(event), data, format='json')
        if response.status_code != 202:
            return response
        return host.get(url(event, f"{response.data['id']}/"))
    return run


# ── drawing ───────────────────────────────────────────────────────────────


@pytest.mark.parametrize('theme', ['', 'wedding', 'birthday', 'trad', 'owambe', 'naming', 'thanksgiving', 'remembrance', 'unknown'])
def test_every_template_draws_a_card(theme):
    event = SimpleNamespace(
        pk=None, theme=theme, theme_data={'years': '1941 – 2026'}, name='A very long celebration name for the family ' * 2,
        date=datetime.date(2027, 3, 6), start_time=datetime.time(14, 0), venue_name='Eko Hotel', venue_address='',
        owner=SimpleNamespace(profile=None),
    )
    guest = SimpleNamespace(event=event, name='Ọláolúwa Adébáyọ̀', table_number='4', seat_number='', tag='VIP', party_size=3, qr_code='')
    card = cards.render_card(guest, show_watermark=True)
    assert card.size == (cards.CARD_WIDTH, cards.CARD_HEIGHT)


def test_names_keep_their_letters_and_lose_only_unprintable_marks():
    assert cards.printable('Adébáyọ̀ Ṣọlá') == 'Adébáyo Solá'
    assert cards.printable('  Chloé  ') == 'Chloé'


def test_e_invite_uses_the_themed_card(event):
    invitation = add_guests(event, 'Bisi')[0]
    invitation.refresh_from_db()
    image = Image.open(invitation.e_invite_image)
    assert image.width == cards.SHARE_WIDTH
    assert image.getpixel((5, 5)) != (26, 26, 46)  # not the old dark card


@pytest.mark.parametrize('layout, pages', [('a5', 5), ('a4', 2)])
def test_pdf_has_one_page_per_card_or_per_four(layout, pages):
    blank = Image.new('RGB', (cards.CARD_WIDTH, cards.CARD_HEIGHT), 'white')
    out = BytesIO()
    assert card_pdf.write_pdf(out, [blank] * 5, layout) == 5
    data = out.getvalue()
    assert data.startswith(b'%PDF-1.4') and data.rstrip().endswith(b'%%EOF')
    assert f'/Count {pages}'.encode() in data
    assert data.count(b'/Type /Page ') == pages


# ── the API ───────────────────────────────────────────────────────────────


def test_host_makes_and_downloads_a_pdf(host, event, make):
    add_guests(event, 'Bisi', 'Kemi', 'Tolu')
    response = make(event, layout='a4')
    assert response.data['status'] == 'done'
    assert response.data['card_count'] == 3

    download = host.get(response.data['download_url'])
    assert download.status_code == 200
    assert download['Content-Type'] == 'application/pdf'
    assert 'adaeze-tunde-cards-a4.pdf' in download['Content-Disposition']
    assert download['Cache-Control'] == 'private, no-store'
    assert b''.join(download.streaming_content).startswith(b'%PDF')


def test_pdf_is_not_in_public_media(event, make, settings, tmp_path):
    add_guests(event, 'Bisi')
    job = CardPrint.objects.get(pk=make(event, layout='a5').data['id'])
    assert (tmp_path / 'private' / job.file.name).exists()
    assert not list((tmp_path / 'media').rglob('*.pdf'))


def test_tag_filter_prints_only_that_family(host, event, make):
    add_guests(event, 'Bisi', 'Kemi', tag="Bride's family")
    add_guests(event, 'Tolu')
    listing = host.get(url(event)).data
    assert listing['tags'] == ["Bride's family"]
    assert listing['guest_count'] == 3

    response = make(event, layout='a5', tag="Bride's family")
    assert response.data['card_count'] == 2
    assert 'brides-family' in host.get(response.data['download_url'])['Content-Disposition']


def test_nothing_to_print_is_refused(host, event):
    assert host.post(url(event), {'layout': 'a5'}, format='json').status_code == 400
    add_guests(event, 'Bisi')
    assert host.post(url(event), {'layout': 'a5', 'tag': 'Nobody'}, format='json').status_code == 400
    assert host.post(url(event), {'layout': 'a3'}, format='json').status_code == 400


def test_one_pdf_at_a_time(host, event, user):
    add_guests(event, 'Bisi')
    CardPrint.objects.create(event=event, requested_by=user, status=CardPrint.Status.RUNNING)
    response = host.post(url(event), {'layout': 'a5'}, format='json')
    assert response.status_code == 409
    assert response.data['print']['status'] == 'running'


def test_a_stuck_job_does_not_block(host, event, user):
    add_guests(event, 'Bisi')
    stuck = CardPrint.objects.create(event=event, requested_by=user, status=CardPrint.Status.RUNNING)
    CardPrint.objects.filter(pk=stuck.pk).update(created_at=stuck.created_at - datetime.timedelta(hours=1))
    assert host.get(url(event)).data['prints'][0]['status'] == 'failed'
    assert host.post(url(event), {'layout': 'a5'}, format='json').status_code == 202


def test_old_pdfs_are_deleted(host, event, make):
    add_guests(event, 'Bisi')
    made = [make(event, layout='a5').data['id'] for _ in range(5)]
    kept = list(CardPrint.objects.filter(event=event).values_list('id', flat=True))
    assert len(kept) == 3
    assert {str(i) for i in kept} == set(made[-3:])


def test_only_people_running_the_event_can_print(event, other_user):
    add_guests(event, 'Bisi')
    stranger = APIClient()
    stranger.force_authenticate(user=other_user)
    assert stranger.get(url(event)).status_code == 404

    usher = User.objects.create_user('usher@example.test', 'usher@example.test', 'x')
    EventMember.objects.create(event=event, user=usher, role='usher')
    client = APIClient()
    client.force_authenticate(user=usher)
    assert client.post(url(event), {'layout': 'a5'}, format='json').status_code == 403
    assert APIClient().get(url(event)).status_code == 401


def test_download_needs_a_finished_pdf(host, event, user):
    job = CardPrint.objects.create(event=event, requested_by=user, status=CardPrint.Status.QUEUED)
    assert host.get(url(event, f'{job.id}/')).data['download_url'] is None
    assert host.get(url(event, f'{job.id}/download/')).status_code == 404


# ── cards follow the event ────────────────────────────────────────────────


def test_changing_the_template_redraws_the_cards(host, event, django_capture_on_commit_callbacks):
    invitation = add_guests(event, 'Bisi')[0]
    invitation.refresh_from_db()
    before = Image.open(invitation.e_invite_image).getpixel((400, 20))

    with django_capture_on_commit_callbacks(execute=True):
        assert host.patch(f'/api/events/{event.id}/', {'theme': 'owambe'}, format='json').status_code == 200
    invitation.refresh_from_db()
    after = Image.open(invitation.e_invite_image).getpixel((400, 20))
    assert after != before
