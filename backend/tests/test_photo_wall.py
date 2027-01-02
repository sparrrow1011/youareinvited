"""The live photo wall: which photos reach the screen, and who decides."""
import io

import pytest
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from PIL import Image
from rest_framework.test import APIClient

from invitations.models import Event, EventMember, EventPhoto, Invitation

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def setup(monkeypatch, settings, tmp_path):
    cache.clear()
    settings.MEDIA_ROOT = tmp_path
    monkeypatch.setattr(Invitation, 'generate_qr_code', lambda self: None)
    monkeypatch.setattr(Invitation, 'generate_e_invite', lambda self, **kwargs: None)


@pytest.fixture
def event(user):
    return Event.objects.create(owner=user, name='Ada & Tolu', date='2027-02-14', features={'gallery': True})


@pytest.fixture
def guest(event):
    return Invitation.objects.create(event=event, name='Bisi', checked_in=True)


@pytest.fixture
def host(user):
    client = APIClient()
    client.force_authenticate(user)
    return client


def picture(size=(3000, 2000), fmt='JPEG', exif=None, mode='RGB'):
    buf = io.BytesIO()
    Image.new(mode, size, 'red').save(buf, fmt, **({'exif': exif} if exif else {}))
    return SimpleUploadedFile(f'p.{fmt.lower()}', buf.getvalue(), content_type=f'image/{fmt.lower()}')


def add(event, guest, image=None):
    response = APIClient().post(f'/api/events/{event.id}/photos/?invitation={guest.id}', {'image': image or picture()})
    assert response.status_code == 201, response.data
    return EventPhoto.objects.get(pk=response.data['id'])


def settings_url(event):
    return f'/api/events/{event.id}/photo-wall/'


def turn(host, event, **data):
    response = host.patch(settings_url(event), data, format='json')
    assert response.status_code == 200, response.data
    return response.data


def wall(key):
    return APIClient().get(f'/api/photo-wall/{key}/')


def set_state(host, photo, state):
    return host.patch(f'/api/events/{photo.event_id}/photos/{photo.id}/', {'wall_state': state}, format='json')


def test_photos_show_as_they_are_added(host, event, guest):
    key = turn(host, event, on=True)['key']
    assert wall(key).data['photos'] == []
    first, second = add(event, guest), add(event, guest)
    data = wall(key).data
    assert [p['id'] for p in data['photos']] == [str(second.id), str(first.id)]
    assert data['photos'][0]['by'] == 'Bisi' and data['count'] == 2
    assert str(guest.id) not in str(data)  # an invitation id opens the entry pass


def test_the_screen_gets_a_small_upright_copy_without_location(host, event, guest):
    turn(host, event, on=True)
    exif = Image.Exif()
    exif[0x0112] = 6  # taken with the phone on its side
    exif.get_ifd(0x8825)[1] = 'N'  # GPS
    photo = add(event, guest, picture(exif=exif))
    copy = Image.open(photo.screen_image)
    assert copy.size == (1067, 1600) and not copy.getexif()
    assert photo.screen_image.url != photo.image.url


def test_see_through_png(host, event, guest):
    turn(host, event, on=True)
    photo = add(event, guest, picture((50, 50), 'PNG', mode='RGBA'))
    assert Image.open(photo.screen_image).mode == 'RGB'


def test_photos_from_before_it_was_on_get_copies(host, event, guest):
    photo = add(event, guest)
    assert not photo.screen_image
    key = turn(host, event, on=True)['key']
    assert [p['id'] for p in wall(key).data['photos']] == [str(photo.id)]


def test_hiding_and_deleting_take_a_photo_off(host, event, guest):
    key = turn(host, event, on=True)['key']
    hidden, deleted, kept = add(event, guest), add(event, guest), add(event, guest)
    assert set_state(host, hidden, 'hidden').status_code == 200
    copy = deleted.screen_image
    assert host.delete(f'/api/events/{event.id}/photos/{deleted.id}/').status_code == 204
    assert not copy.storage.exists(copy.name)
    assert [p['id'] for p in wall(key).data['photos']] == [str(kept.id)]
    assert set_state(host, kept, 'nonsense').status_code == 400


def test_checking_each_photo_first(host, event, guest):
    key = turn(host, event, on=True, review=True)['key']
    photo = add(event, guest)
    assert wall(key).data['photos'] == []
    assert host.get(settings_url(event)).data['waiting'] == 1
    set_state(host, photo, 'shown')
    assert len(wall(key).data['photos']) == 1
    assert host.get(settings_url(event)).data['waiting'] == 0


def test_off_and_new_links(host, event):
    key = turn(host, event, on=True)['key']
    new = turn(host, event, new_link=True)['key']
    assert new != key and wall(key).status_code == 404 and wall(new).status_code == 200
    assert turn(host, event, on=False)['key'] == ''
    assert wall(new).status_code == 404


def test_needs_the_album(host, event):
    event.features = {}
    event.save()
    assert host.patch(settings_url(event), {'on': True}, format='json').status_code == 403
    assert host.get(settings_url(event)).data['available'] is False


def test_losing_the_album_closes_the_screen(host, event):
    key = turn(host, event, on=True)['key']
    event.refresh_from_db()
    event.features = {}
    event.save()
    assert wall(key).status_code == 404


def test_only_hosts_get_the_key_or_change_it(host, user, other_user, event, guest):
    key = turn(host, event, on=True)['key']
    photo = add(event, guest)
    usher = APIClient()
    usher.force_authenticate(other_user)
    assert usher.get(settings_url(event)).status_code == 404
    EventMember.objects.create(event=event, user=other_user, role='usher', added_by=user)
    assert usher.get(settings_url(event)).status_code == 403
    assert set_state(usher, photo, 'hidden').status_code == 403
    assert set_state(APIClient(), photo, 'hidden').status_code == 401
    assert key not in str(usher.get(f'/api/events/{event.id}/').data)
    listing = APIClient().get(f'/api/events/{event.id}/photos/?invitation={guest.id}').data
    assert 'wall_state' not in listing[0]
    assert host.get(f'/api/events/{event.id}/photos/').data[0]['wall_state'] == ''


def test_guests_are_told(host, event, guest):
    url = f'/api/invitations/{guest.id}/'
    assert APIClient().get(url).data['event_photo_wall_on'] is False
    turn(host, event, on=True)
    assert APIClient().get(url).data['event_photo_wall_on'] is True


def test_removing_details_takes_photos_off_and_deletes_the_copies(
        host, event, guest, django_capture_on_commit_callbacks):
    key = turn(host, event, on=True)['key']
    photo = add(event, guest)
    with django_capture_on_commit_callbacks(execute=True):
        APIClient().post(f'/api/invitations/{guest.id}/remove-my-details/')
    assert wall(key).data['photos'] == []
    assert not photo.screen_image.storage.exists(photo.screen_image.name)
    assert not photo.image.storage.exists(photo.image.name)
