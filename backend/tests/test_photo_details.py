import io

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from PIL import Image, ImageCms, ImageOps, PngImagePlugin

from invitations.models import Event, EventPhoto, Invitation
from invitations.photo_details import UnreadablePhoto, without_details

GPS, SECRET = 0x8825, b'SecretPhone'


def photo(kind, turn=6, **options):
    """A noisy photo that says where it was taken and on what."""
    picture = Image.effect_noise((64, 48), 80).convert('RGB')
    exif = Image.Exif()
    exif[0x0110] = SECRET.decode()
    if turn:
        exif[0x0112] = turn
    exif.get_ifd(GPS)[1] = 'N'
    exif.get_ifd(GPS)[2] = (6.0, 27.0, 0.0)
    if kind == 'PNG':
        text = PngImagePlugin.PngInfo()
        text.add_text('Comment', SECRET.decode())
        options['pnginfo'] = text
    if kind == 'WEBP':
        options['xmp'] = b'<x>' + SECRET + b'</x>'
    out = io.BytesIO()
    picture.save(out, kind, exif=exif, **options)
    return out.getvalue()


@pytest.mark.parametrize('kind', ['JPEG', 'PNG', 'WEBP'])
@pytest.mark.parametrize('turn', [None, 1, 6])
def test_only_the_picture_is_left(kind, turn):
    before = photo(kind, turn)
    assert SECRET in before
    after = without_details(before)

    assert SECRET not in after
    with Image.open(io.BytesIO(before)) as old, Image.open(io.BytesIO(after)) as new:
        assert new.format == kind
        assert dict(new.getexif()) == ({0x0112: 6} if turn == 6 else {})
        assert not new.getexif().get_ifd(GPS)
        # Same pixels, the same way up.
        assert ImageOps.exif_transpose(new).tobytes() == ImageOps.exif_transpose(old).tobytes()
    assert without_details(after) == after


def test_progressive_photo_keeps_its_colours():
    profile = ImageCms.ImageCmsProfile(ImageCms.createProfile('sRGB')).tobytes()
    after = without_details(photo('JPEG', progressive=True, icc_profile=profile, comment=SECRET))
    assert SECRET not in after
    with Image.open(io.BytesIO(after)) as new:
        new.load()
        assert new.info['icc_profile'] == profile


def test_extra_pictures_after_the_photo_go():
    """Phones add a second picture at the end, with its own location."""
    plain = photo('JPEG')
    assert without_details(plain + photo('JPEG')) == without_details(plain)


@pytest.mark.parametrize('data', [b'', b'\xff\xd8', b'GIF89a', b'\xff\xd8\xff\xe1\xff\xff', b'RIFF\x04\x00\x00\x00WEBP'])
def test_anything_else_is_refused(data):
    with pytest.raises(UnreadablePhoto):
        without_details(data)


@pytest.mark.django_db
def test_an_uploaded_photo_does_not_say_where_it_was_taken(api_client, user, monkeypatch):
    monkeypatch.setattr(Invitation, 'generate_qr_code', lambda self: None)
    monkeypatch.setattr(Invitation, 'generate_e_invite', lambda self, **kwargs: None)
    event = Event.objects.create(owner=user, name='Party', date='2026-09-01', features={'gallery': True})
    guest = Invitation.objects.create(name='Ada', event=event, checked_in=True)
    response = api_client.post(
        f'/api/events/{event.id}/photos/?invitation={guest.id}',
        {'image': SimpleUploadedFile('p.jpg', photo('JPEG'), content_type='image/jpeg')}, format='multipart',
    )
    assert response.status_code == 201
    with EventPhoto.objects.get().image.open('rb') as saved:
        data = saved.read()
    assert SECRET not in data
    with Image.open(io.BytesIO(data)) as picture:
        assert dict(picture.getexif()) == {0x0112: 6}
