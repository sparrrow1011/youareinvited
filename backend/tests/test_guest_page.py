"""Guest page: event hashtag, and tracking hosts who sign up from a guest's invitation."""

import pytest
from django.contrib.auth.models import User
from django.core.cache import cache
from rest_framework.test import APIClient

from invitations.models import Event, Invitation


@pytest.fixture(autouse=True)
def setup(monkeypatch, settings):
    cache.clear()
    monkeypatch.setattr(Invitation, 'generate_qr_code', lambda self: None)
    monkeypatch.setattr(Invitation, 'generate_e_invite', lambda self, **kwargs: None)
    settings.EMAIL_BACKEND = 'django.core.mail.backends.locmem.EmailBackend'


@pytest.fixture
def event(user):
    return Event.objects.create(owner=user, name='Ada & Tolu', date='2027-02-14')


@pytest.mark.django_db
@pytest.mark.parametrize('typed, saved', [
    ('#AdaTolu2027', '#AdaTolu2027'),
    ('AdaTolu2027', '#AdaTolu2027'),
    ('  #Ada Tolu 2027 ', '#AdaTolu2027'),
    ('##ọmọ_Tolu', '#ọmọ_Tolu'),
    ('', ''),
])
def test_hashtag_is_tidied(auth_client, event, typed, saved):
    response = auth_client.patch(f'/api/events/{event.id}/', {'hashtag': typed}, format='json')
    assert response.status_code == 200
    assert response.data['hashtag'] == saved


@pytest.mark.django_db
def test_hashtag_rejects_punctuation(auth_client, event):
    response = auth_client.patch(f'/api/events/{event.id}/', {'hashtag': '#Ada&Tolu!'}, format='json')
    assert response.status_code == 400


@pytest.mark.django_db
def test_guest_sees_the_hashtag(event):
    event.hashtag = '#AdaTolu2027'
    event.save()
    invitation = Invitation(event=event, name='Kemi')
    invitation._skip_image_generation = True
    invitation.save()
    response = APIClient().get(f'/api/invitations/{invitation.id}/')
    assert response.data['event_hashtag'] == '#AdaTolu2027'


def register(**extra):
    return APIClient().post(
        '/api/auth/register/', {'email': 'newhost@example.com', 'password': 'a-Strong-pass-123', **extra}, format='json',
    )


@pytest.mark.django_db
def test_signup_from_a_guest_page_is_recorded(event):
    response = register(signup_source='guest_page', signup_event=str(event.id))
    assert response.status_code == 201
    profile = User.objects.get(email='newhost@example.com').profile
    assert profile.signup_source == 'guest_page'
    assert profile.signup_event == event


@pytest.mark.django_db
def test_plain_signup_has_no_source():
    assert register().status_code == 201
    profile = User.objects.get(email='newhost@example.com').profile
    assert (profile.signup_source, profile.signup_event) == ('', None)


@pytest.mark.django_db
@pytest.mark.parametrize('extra', [
    {'signup_source': 'made_up'},
    {'signup_source': 'guest_page', 'signup_event': 'not-a-uuid'},
    {'signup_source': 'guest_page', 'signup_event': '00000000-0000-4000-8000-000000000000'},
])
def test_bad_signup_source_never_blocks_signup(extra):
    assert register(**extra).status_code == 201
    profile = User.objects.get(email='newhost@example.com').profile
    assert profile.signup_event is None


@pytest.mark.django_db
def test_superadmin_counts_guest_page_signups(event, user):
    register(signup_source='guest_page', signup_event=str(event.id))
    user.is_staff = True
    user.save()
    client = APIClient()
    client.force_authenticate(user)
    assert client.get('/api/superadmin/stats/').data['guest_page_signups'] == 1
