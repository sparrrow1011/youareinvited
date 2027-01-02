"""clean_old_photos: photos stored before uploads were cleaned lose their hidden details."""

import io

import pytest
from django.core.files.base import ContentFile
from django.core.management import call_command

from invitations.models import Event, EventPhoto, Invitation
from invitations.photo_details import without_details

from .test_photo_details import SECRET, photo


@pytest.fixture
def memory_storage(settings):
    settings.STORAGES = {
        **settings.STORAGES,
        'default': {'BACKEND': 'django.core.files.storage.InMemoryStorage'},
    }


@pytest.fixture
def stored(user, monkeypatch, memory_storage):
    monkeypatch.setattr(Invitation, 'generate_qr_code', lambda self: None)
    monkeypatch.setattr(Invitation, 'generate_e_invite', lambda self, **kwargs: None)
    event = Event.objects.create(owner=user, name='Summer Party', date='2026-09-01', features={'gallery': True})
    guest = Invitation.objects.create(name='Alice', event=event, checked_in=True)

    def add(data, name='old.jpg'):
        item = EventPhoto(event=event, uploaded_by=guest)
        item.image.save(name, ContentFile(data), save=True)
        return item
    return add


def _read(item):
    item.refresh_from_db()
    with item.image.open('rb') as source:
        return source.read()


def _run(*args):
    out = io.StringIO()
    call_command('clean_old_photos', *args, stdout=out)
    return out.getvalue()


@pytest.mark.django_db
def test_dry_run_counts_and_changes_nothing(stored):
    dirty = stored(photo('JPEG'))
    stored(without_details(photo('JPEG')), name='clean.jpg')

    assert '1 photo(s) still carry' in _run('--dry-run')
    assert SECRET in _read(dirty)


@pytest.mark.django_db
@pytest.mark.parametrize('kind,ext', [('JPEG', 'jpg'), ('PNG', 'png'), ('WEBP', 'webp')])
def test_cleans_stored_photos(stored, kind, ext):
    item = stored(photo(kind), name=f'old.{ext}')

    assert 'Cleaned 1 of 1' in _run()
    after = _read(item)
    assert SECRET not in after
    assert item.image.name.endswith(f'.{ext}')
    assert '0 photo(s) still carry' in _run('--dry-run')


@pytest.mark.django_db
def test_unreadable_files_are_counted_not_touched(stored):
    item = stored(b'not a photo', name='broken.jpg')

    assert '1 could not be read' in _run()
    assert _read(item) == b'not a photo'
