"""Guest page: event hashtag, and tracking hosts who sign up from a guest's invitation."""

from datetime import timedelta

import pytest
from django.contrib.auth.models import User
from django.core.cache import cache
from django.utils import timezone
from rest_framework.test import APIClient

from invitations.models import Event, Invitation, SignupPromptCount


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


# "Host your own" prompts (workplan C1): two wordings, counted without
# recording which guest saw them.


@pytest.mark.django_db
@pytest.mark.parametrize('place', ['guest_reply', 'guest_thanks'])
def test_signup_from_a_prompt_records_the_wording(event, place):
    assert register(signup_source=place, signup_wording='b', signup_event=str(event.id)).status_code == 201
    profile = User.objects.get(email='newhost@example.com').profile
    assert (profile.signup_source, profile.signup_wording, profile.signup_event) == (place, 'b', event)


@pytest.mark.django_db
@pytest.mark.parametrize('extra', [
    {'signup_source': 'guest_reply', 'signup_wording': 'zzz'},
    {'signup_source': 'guest_page', 'signup_wording': 'a'},  # the footer has one wording
])
def test_unknown_wording_is_dropped(extra):
    assert register(**extra).status_code == 201
    profile = User.objects.get(email='newhost@example.com').profile
    assert profile.signup_source == extra['signup_source']
    assert profile.signup_wording == ''


@pytest.mark.django_db
def test_google_signup_from_a_guest_page_is_recorded(event, settings, monkeypatch):
    settings.GOOGLE_CLIENT_ID = 'test-client'
    monkeypatch.setattr('invitations.auth_views.id_token.verify_oauth2_token',
                        lambda *args: {'email': 'viagoogle@example.com', 'name': 'Ada Obi'})
    body = {'id_token': 'x', 'signup_source': 'guest_reply', 'signup_wording': 'a', 'signup_event': str(event.id)}
    assert APIClient().post('/api/auth/google/', body, format='json').status_code == 200
    profile = User.objects.get(email='viagoogle@example.com').profile
    assert (profile.signup_source, profile.signup_wording, profile.signup_event) == ('guest_reply', 'a', event)

    # Signing in again from another link doesn't rewrite where they came from.
    body = {'id_token': 'x', 'signup_source': 'guest_thanks', 'signup_wording': 'b'}
    APIClient().post('/api/auth/google/', body, format='json')
    profile.refresh_from_db()
    assert profile.signup_source == 'guest_reply'


def prompt(**body):
    return APIClient().post('/api/signup-prompts/', body, format='json')


@pytest.mark.django_db
def test_prompt_views_and_taps_are_daily_totals():
    for action in ('shown', 'shown', 'shown', 'tapped'):
        assert prompt(place='guest_reply', wording='a', action=action).status_code == 204
    row = SignupPromptCount.objects.get()
    assert (row.shown, row.tapped) == (3, 1)


@pytest.mark.django_db
@pytest.mark.parametrize('body', [
    {}, {'place': 'guest_page', 'wording': 'a', 'action': 'shown'},
    {'place': 'guest_reply', 'wording': 'c', 'action': 'shown'},
    {'place': 'guest_reply', 'wording': 'a', 'action': 'id'},
])
def test_unknown_prompts_are_refused(body):
    assert prompt(**body).status_code == 400
    assert not SignupPromptCount.objects.exists()


@pytest.mark.django_db
def test_signup_sources_report(event, user, other_user):
    for _ in range(4):
        prompt(place='guest_reply', wording='b', action='shown')
    register(signup_source='guest_reply', signup_wording='b', signup_event=str(event.id))
    APIClient().post('/api/auth/register/', {
        'email': 'footer@example.com', 'password': 'a-Strong-pass-123', 'signup_source': 'guest_page'}, format='json')
    # An old signup is outside the 30 days.
    old = User.objects.create_user('old@example.com', 'old@example.com', 'x')
    old.profile.signup_source = 'guest_thanks'
    old.profile.save()
    User.objects.filter(pk=old.pk).update(date_joined=timezone.now() - timedelta(days=60))

    client = APIClient()
    client.force_authenticate(user)
    assert client.get('/api/superadmin/signup-sources/').status_code == 403
    user.is_staff = True
    user.save()
    data = client.get('/api/superadmin/signup-sources/').data
    # other_user and the two signups; staff aren't counted.
    assert (data['new_hosts'], data['from_guest_pages'], data['share_percent']) == (3, 2, 66.7)
    places = {p['place']: p for p in data['places']}
    assert {k: p['signups'] for k, p in places.items()} == {'guest_page': 1, 'guest_reply': 1, 'guest_thanks': 0, 'guest_gift': 0}
    assert places['guest_reply']['wordings'][1] == {
        'wording': 'b', 'shown': 4, 'tapped': 0, 'signups': 1, 'signup_rate': 25.0}
    assert client.get('/api/superadmin/stats/').data['guest_page_signups'] == 3
