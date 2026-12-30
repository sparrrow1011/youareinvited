"""Celebrations (roadmap 2.1): grouped events with one guest list and one team."""

import pytest
from django.contrib.auth.models import User
from django.core.cache import cache
from rest_framework.test import APIClient

from invitations import access, gate
from invitations.models import (
    FREE_GUEST_LIMIT, Celebration, CelebrationGuest, CelebrationMember, Event, EventInvite, Invitation,
)

CONSENTED = '2026-01-01T00:00:00Z'

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def no_images(monkeypatch, settings):
    cache.clear()  # anonymous requests are throttled across tests
    monkeypatch.setattr(Invitation, 'generate_qr_code', lambda self: None)
    monkeypatch.setattr(Invitation, 'generate_e_invite', lambda self, **kwargs: None)
    settings.FRONTEND_URL = 'https://app.example.test'


def make_user(email):
    return User.objects.create_user(username=email, email=email, password='testpassword123')


def client_for(user):
    client = APIClient()
    client.force_authenticate(user=user)
    return client


@pytest.fixture
def owner_client(user):
    return client_for(user)


@pytest.fixture
def celebration(user):
    return Celebration.objects.create(owner=user, name='Ada & Tolu', guest_consent_at=CONSENTED)


@pytest.fixture
def events(user, celebration):
    trad = Event.objects.create(owner=user, name='Trad', date='2026-12-03', celebration=celebration)
    church = Event.objects.create(owner=user, name='Church', date='2026-12-05', celebration=celebration)
    return trad, church


def url(celebration, suffix=''):
    return f'/api/celebrations/{celebration.id}/{suffix}'


# ── celebration and its events ─────────────────────────────────────────────


def test_create_list_and_retrieve(owner_client, user):
    response = owner_client.post('/api/celebrations/', {'name': '  Ada & Tolu  '}, format='json')
    assert response.status_code == 201
    assert response.data['name'] == 'Ada & Tolu'
    assert response.data['my_role'] == 'owner'

    listed = owner_client.get('/api/celebrations/')
    assert [c['name'] for c in listed.data] == ['Ada & Tolu']

    stranger = client_for(make_user('stranger@example.com'))
    assert stranger.get(f"/api/celebrations/{response.data['id']}/").status_code == 404
    assert stranger.get('/api/celebrations/').data == []


def test_retrieve_has_event_numbers(owner_client, celebration, events):
    trad, church = events
    Invitation.objects.create(event=trad, name='Bisi', rsvp_attending=True, rsvp_responded_at='2026-11-01T00:00:00Z')
    Invitation.objects.create(event=trad, name='Kunle', arrived_count=2)
    data = owner_client.get(url(celebration)).data
    assert [e['name'] for e in data['events']] == ['Trad', 'Church']  # by date
    assert (data['events'][0]['invited'], data['events'][0]['rsvp_yes'], data['events'][0]['arrived']) == (2, 1, 2)
    assert data['events'][1]['invited'] == 0


def test_add_and_remove_events(owner_client, user, celebration):
    event = Event.objects.create(owner=user, name='Reception', date='2026-12-05')
    response = owner_client.post(url(celebration, 'events/'), {'event_id': str(event.id)}, format='json')
    assert response.status_code == 200
    event.refresh_from_db()
    assert event.celebration == celebration
    assert owner_client.get(f'/api/events/{event.id}/').data['celebration'] == {
        'id': str(celebration.id), 'name': 'Ada & Tolu',
    }

    guest = CelebrationGuest.objects.create(celebration=celebration, name='Bisi')
    invitation = Invitation.objects.create(event=event, name='Bisi', celebration_guest=guest)
    response = owner_client.delete(url(celebration, f'events/{event.id}/'))
    assert response.status_code == 200
    event.refresh_from_db()
    invitation.refresh_from_db()
    assert event.celebration is None
    assert invitation.celebration_guest is None  # stays on the event's own list


def test_cannot_add_someone_elses_or_taken_event(owner_client, user, celebration):
    other = make_user('other@example.com')
    theirs = Event.objects.create(owner=other, name='Theirs', date='2026-12-01')
    response = owner_client.post(url(celebration, 'events/'), {'event_id': str(theirs.id)}, format='json')
    assert response.data['code'] == 'not_your_event'

    elsewhere = Celebration.objects.create(owner=user, name='Birthday')
    taken = Event.objects.create(owner=user, name='Party', date='2026-12-01', celebration=elsewhere)
    response = owner_client.post(url(celebration, 'events/'), {'event_id': str(taken.id)}, format='json')
    assert response.data['code'] == 'in_other_celebration'


def test_delete_keeps_events_and_their_guests(owner_client, celebration, events):
    trad, _ = events
    guest = CelebrationGuest.objects.create(celebration=celebration, name='Bisi')
    invitation = Invitation.objects.create(event=trad, name='Bisi', celebration_guest=guest)
    assert owner_client.delete(url(celebration)).status_code == 204
    trad.refresh_from_db()
    invitation.refresh_from_db()
    assert trad.celebration is None
    assert invitation.celebration_guest is None


def test_only_owner_deletes_or_adds_events(user, celebration, events):
    planner = make_user('planner@example.com')
    CelebrationMember.objects.create(celebration=celebration, user=planner, role='planner')
    client = client_for(planner)
    assert client.delete(url(celebration)).status_code == 403
    event = Event.objects.create(owner=user, name='After party', date='2026-12-06')
    assert client.post(url(celebration, 'events/'), {'event_id': str(event.id)}, format='json').status_code == 403


# ── guest list ─────────────────────────────────────────────────────────────


def test_adding_guests_needs_consent(owner_client, user):
    celebration = Celebration.objects.create(owner=user, name='No consent yet')
    response = owner_client.post(url(celebration, 'guests/'), {'name': 'Bisi'}, format='json')
    assert response.data['code'] == 'guest_consent_required'
    assert owner_client.post(url(celebration, 'guest-consent/')).status_code == 200
    assert owner_client.post(url(celebration, 'guests/'), {'name': 'Bisi'}, format='json').status_code == 201


def test_add_guest_ticked_for_events(owner_client, celebration, events):
    trad, church = events
    response = owner_client.post(url(celebration, 'guests/'), {
        'name': 'Bisi Ade', 'phone_number': '0803 123 4567', 'party_size': 2, 'events': [str(trad.id)],
    }, format='json')
    assert response.status_code == 201
    assert response.data['phone_number'] == '+2348031234567'
    assert list(response.data['events']) == [str(trad.id)]

    invitation = Invitation.objects.get(event=trad)
    assert (invitation.name, invitation.phone_number, invitation.party_size) == ('Bisi Ade', '+2348031234567', 2)
    assert str(invitation.celebration_guest_id) == response.data['id']
    trad.refresh_from_db()
    assert trad.guest_consent_at is not None  # the celebration's consent covers its events
    assert not Invitation.objects.filter(event=church).exists()


def test_tick_and_untick_events(owner_client, celebration, events):
    trad, church = events
    guest = owner_client.post(url(celebration, 'guests/'), {'name': 'Bisi', 'events': [str(trad.id)]}, format='json').data
    response = owner_client.patch(url(celebration, f"guests/{guest['id']}/"), {'events': [str(church.id)]}, format='json')
    assert response.status_code == 200
    assert list(response.data['events']) == [str(church.id)]
    assert not Invitation.objects.filter(event=trad).exists()
    assert Invitation.objects.filter(event=church, celebration_guest_id=guest['id']).exists()


def test_cannot_untick_or_remove_an_arrived_guest(owner_client, celebration, events):
    trad, _ = events
    guest = owner_client.post(url(celebration, 'guests/'), {'name': 'Bisi', 'events': [str(trad.id)]}, format='json').data
    Invitation.objects.filter(event=trad).update(arrived_count=1)
    response = owner_client.patch(url(celebration, f"guests/{guest['id']}/"), {'events': []}, format='json')
    assert response.data['code'] == 'guest_already_arrived'
    response = owner_client.delete(url(celebration, f"guests/{guest['id']}/"))
    assert response.data['code'] == 'guest_already_arrived'
    assert Invitation.objects.filter(event=trad).exists()


def test_remove_guest_removes_their_invitations(owner_client, celebration, events):
    trad, church = events
    guest = owner_client.post(url(celebration, 'guests/'), {
        'name': 'Bisi', 'events': [str(trad.id), str(church.id)],
    }, format='json').data
    assert owner_client.delete(url(celebration, f"guests/{guest['id']}/")).status_code == 204
    assert not Invitation.objects.exists()
    assert not CelebrationGuest.objects.exists()


def test_edits_reach_every_invitation(owner_client, celebration, events):
    trad, church = events
    guest = owner_client.post(url(celebration, 'guests/'), {
        'name': 'Bisi', 'events': [str(trad.id), str(church.id)],
    }, format='json').data
    owner_client.patch(url(celebration, f"guests/{guest['id']}/"), {
        'name': 'Bisi Ade', 'phone_number': '08031234567', 'party_size': 3,
    }, format='json')
    for invitation in Invitation.objects.all():
        assert (invitation.name, invitation.phone_number, invitation.party_size) == ('Bisi Ade', '+2348031234567', 3)


def test_guest_limit_per_event(owner_client, celebration, events):
    trad, _ = events
    Invitation.objects.bulk_create([Invitation(event=trad, name=f'G{i}') for i in range(FREE_GUEST_LIMIT)])
    response = owner_client.post(url(celebration, 'guests/'), {'name': 'One more', 'events': [str(trad.id)]}, format='json')
    assert response.status_code == 402
    assert response.data['code'] == 'guest_limit_reached'
    assert response.data['event_id'] == str(trad.id)
    assert not CelebrationGuest.objects.exists()  # nothing half-added


def test_import_event_guests_merges_people(owner_client, celebration, events):
    trad, church = events
    Invitation.objects.create(event=trad, name='Bisi Ade', phone_number='+2348031234567')
    Invitation.objects.create(event=trad, name='Kunle')
    Invitation.objects.create(event=church, name='Aunty Bisi', phone_number='+2348031234567')  # same phone
    Invitation.objects.create(event=church, name='kunle ')  # same name, no phone
    Invitation.objects.create(event=church, name='Femi')

    assert owner_client.post(url(celebration, 'guests/import/'), {'event_id': str(trad.id)}, format='json').data == {
        'created': 2, 'linked': 0,
    }
    assert owner_client.post(url(celebration, 'guests/import/'), {'event_id': str(church.id)}, format='json').data == {
        'created': 1, 'linked': 2,
    }
    guests = owner_client.get(url(celebration, 'guests/')).data
    assert sorted((g['name'], len(g['events'])) for g in guests) == [('Bisi Ade', 2), ('Femi', 1), ('Kunle', 2)]


# ── team ───────────────────────────────────────────────────────────────────


def test_celebration_member_has_role_on_every_event(user, celebration, events):
    trad, church = events
    planner = make_user('planner@example.com')
    CelebrationMember.objects.create(celebration=celebration, user=planner, role='planner')
    assert access.role_for(trad, planner) == 'planner'
    assert access.can_manage(church, planner)
    listed = client_for(planner).get('/api/events/').data
    names = sorted(e['name'] for e in (listed['results'] if isinstance(listed, dict) else listed))
    assert names == ['Church', 'Trad']
    lonely = Event.objects.create(owner=user, name='Not in it', date='2026-12-09')
    assert access.role_for(lonely, planner) is None


def test_stronger_role_wins(user, celebration, events):
    trad, _ = events
    from invitations.models import EventMember

    person = make_user('helper@example.com')
    CelebrationMember.objects.create(celebration=celebration, user=person, role='usher')
    EventMember.objects.create(event=trad, user=person, role='co_host')
    assert access.role_for(trad, person) == 'co_host'
    trad_annotated = access.with_roles(Event.objects.filter(pk=trad.pk), person).get()
    assert access.role_for(trad_annotated, person) == 'co_host'


def test_celebration_invite_link(owner_client, celebration, events):
    response = owner_client.post(url(celebration, 'invites/'), {'role': 'co_host', 'label': 'Aunty'}, format='json')
    assert response.status_code == 201
    token = EventInvite.objects.get(pk=response.data['id']).token
    assert response.data['url'] == f'https://app.example.test/join/{token}'

    preview = APIClient().get(f'/api/member-invites/{token}/').data
    assert preview['celebration']['name'] == 'Ada & Tolu'
    assert [e['name'] for e in preview['celebration']['events']] == ['Trad', 'Church']

    joiner = make_user('aunty@example.com')
    accepted = client_for(joiner).post(f'/api/member-invites/{token}/accept/')
    assert accepted.status_code == 201
    assert accepted.data['celebration_id'] == str(celebration.id)
    assert access.role_for(events[1], joiner) == 'co_host'

    late = client_for(make_user('late@example.com')).post(f'/api/member-invites/{token}/accept/')
    assert late.status_code == 410

    team = owner_client.get(url(celebration, 'members/')).data
    assert [m['email'] for m in team['members']] == ['aunty@example.com']


def test_only_owner_creates_team_links(celebration):
    planner = make_user('planner@example.com')
    CelebrationMember.objects.create(celebration=celebration, user=planner, role='planner')
    response = client_for(planner).post(url(celebration, 'invites/'), {'role': 'usher'}, format='json')
    assert response.status_code == 403


# ── guest page and gate ─────────────────────────────────────────────────────────


def test_public_guest_page_lists_their_events(owner_client, celebration, events):
    trad, church = events
    guest = owner_client.post(url(celebration, 'guests/'), {'name': 'Bisi', 'events': [str(church.id)]}, format='json').data
    data = APIClient().get(f"/api/celebration-guests/{guest['id']}/").data
    assert data['celebration']['name'] == 'Ada & Tolu'
    assert [e['name'] for e in data['events']] == ['Church']
    assert data['events'][0]['invitation_id'] == guest['events'][str(church.id)]['invitation_id']
    assert 'phone_number' not in data['guest']


def test_guest_page_look_follows_the_hosts_pick(owner_client, celebration, events):
    trad, church = events
    church.theme = 'wedding'
    church.save(update_fields=['theme'])
    guest = owner_client.post(
        url(celebration, 'guests/'), {'name': 'Bisi', 'events': [str(trad.id), str(church.id)]}, format='json',
    ).data
    invites = guest['events']
    public = f"/api/celebration-guests/{guest['id']}/"

    # Nothing picked: the first of their events with a theme.
    assert APIClient().get(public).data['look_invitation_id'] == invites[str(church.id)]['invitation_id']

    assert owner_client.patch(url(celebration), {'look_event': str(trad.id)}, format='json').status_code == 200
    assert APIClient().get(public).data['look_invitation_id'] == invites[str(trad.id)]['invitation_id']


def test_guest_page_look_never_uses_an_event_they_are_not_invited_to(owner_client, celebration, events):
    trad, church = events
    celebration.look_event = church
    celebration.save(update_fields=['look_event'])
    guest = owner_client.post(url(celebration, 'guests/'), {'name': 'Bisi', 'events': [str(trad.id)]}, format='json').data
    data = APIClient().get(f"/api/celebration-guests/{guest['id']}/").data
    assert data['look_invitation_id'] == guest['events'][str(trad.id)]['invitation_id']


def test_look_event_must_belong_to_the_celebration(owner_client, user, celebration, events):
    other = Event.objects.create(owner=user, name='Birthday', date='2026-10-01')
    response = owner_client.patch(url(celebration), {'look_event': str(other.id)}, format='json')
    assert response.status_code == 400
    assert owner_client.patch(url(celebration), {'look_event': None}, format='json').status_code == 200


def test_celebration_guests_get_their_one_page_link(owner_client, celebration, events):
    trad, _ = events
    guest = owner_client.post(url(celebration, 'guests/'), {'name': 'Bisi', 'events': [str(trad.id)]}, format='json').data
    invitation = Invitation.objects.get(event=trad, celebration_guest_id=guest['id'])
    assert invitation.get_invitation_url() == f"https://app.example.test/c/{guest['id']}?e={trad.id}"
    plain = Invitation.objects.create(event=trad, name='Walk-in')
    assert plain.get_invitation_url() == f'https://app.example.test/invite/{plain.id}'


def test_guests_see_each_events_dress_code(owner_client, celebration, events):
    trad, _ = events
    assert owner_client.patch(f'/api/events/{trad.id}/', {'dress_code': 'Aso-ebi: gold and green'}, format='json').status_code == 200
    guest = owner_client.post(url(celebration, 'guests/'), {'name': 'Bisi', 'events': [str(trad.id)]}, format='json').data
    invitation_id = guest['events'][str(trad.id)]['invitation_id']
    assert APIClient().get(f'/api/invitations/{invitation_id}/').data['event_dress_code'] == 'Aso-ebi: gold and green'


def test_guest_page_loads_every_event_in_one_request(owner_client, celebration, events):
    trad, church = events
    guest = owner_client.post(
        url(celebration, 'guests/'), {'name': 'Bisi', 'events': [str(trad.id), str(church.id)]}, format='json',
    ).data
    data = APIClient().get(f"/api/celebration-guests/{guest['id']}/").data
    assert [inv['event_name'] for inv in data['invitations']] == ['Trad', 'Church']
    assert data['invitations'][0]['id'] == guest['events'][str(trad.id)]['invitation_id']


def test_guest_page_counts_a_view_of_one_tab(owner_client, celebration, events):
    trad, church = events
    guest = owner_client.post(
        url(celebration, 'guests/'), {'name': 'Bisi', 'events': [str(trad.id), str(church.id)]}, format='json',
    ).data
    church_invite = guest['events'][str(church.id)]['invitation_id']
    APIClient().get(f"/api/celebration-guests/{guest['id']}/", {'view': church_invite})
    assert Invitation.objects.get(pk=church_invite).view_count == 1
    assert Invitation.objects.get(event=trad).view_count == 0
    # Not one of theirs, or not an id at all: nothing counted, page still loads.
    stranger = Invitation.objects.create(event=trad, name='Walk-in')
    assert APIClient().get(f"/api/celebration-guests/{guest['id']}/", {'view': str(stranger.id)}).status_code == 200
    assert APIClient().get(f"/api/celebration-guests/{guest['id']}/", {'view': 'nope'}).status_code == 200
    assert Invitation.objects.get(pk=stranger.pk).view_count == 0


def test_guest_page_opens_the_linked_event_and_counts_it(owner_client, celebration, events):
    trad, church = events
    guest = owner_client.post(
        url(celebration, 'guests/'), {'name': 'Bisi', 'events': [str(trad.id), str(church.id)]}, format='json',
    ).data
    church_invite = guest['events'][str(church.id)]['invitation_id']
    data = APIClient().get(f"/api/celebration-guests/{guest['id']}/", {'e': str(church.id), 'track_view': '1'}).data
    assert data['open_invitation_id'] == church_invite
    assert Invitation.objects.get(pk=church_invite).view_count == 1
    assert Invitation.objects.get(event=trad).view_count == 0


def test_guest_removes_details_everywhere(owner_client, celebration, events):
    trad, church = events
    guest = owner_client.post(url(celebration, 'guests/'), {
        'name': 'Bisi', 'phone_number': '08031234567', 'events': [str(trad.id), str(church.id)],
    }, format='json').data
    response = APIClient().post(f"/api/celebration-guests/{guest['id']}/remove-my-details/")
    assert response.status_code == 200
    assert response.data['guest']['details_removed_at'] is not None
    assert CelebrationGuest.objects.get().phone_number == ''
    assert all(i.phone_number is None and i.details_removed_at for i in Invitation.objects.all())

    readd = owner_client.patch(url(celebration, f"guests/{guest['id']}/"), {'phone_number': '08031234567'}, format='json')
    assert readd.data['code'] == 'details_removed'


def test_gate_knows_the_celebration_guest(owner_client, celebration, events):
    trad, _ = events
    guest = owner_client.post(url(celebration, 'guests/'), {'name': 'Bisi', 'events': [str(trad.id)]}, format='json').data
    state = gate.guest_state(Invitation.objects.get(event=trad))
    assert state['celebration_guest_id'] == guest['id']
    plain = Invitation.objects.create(event=trad, name='Walk-in')
    assert gate.guest_state(plain)['celebration_guest_id'] is None


def test_removing_details_on_one_invitation_covers_the_whole_guest(owner_client, celebration, events):
    trad, church = events
    guest = owner_client.post(url(celebration, 'guests/'), {
        'name': 'Bisi', 'phone_number': '08031234567', 'events': [str(trad.id)],
    }, format='json').data
    invitation = Invitation.objects.get(celebration_guest_id=guest['id'])

    # The guest removes their details from the single-event invitation page.
    assert APIClient().post(f'/api/invitations/{invitation.id}/remove-my-details/').status_code == 200
    shared = CelebrationGuest.objects.get(pk=guest['id'])
    assert shared.phone_number == ''
    assert shared.details_removed_at is not None

    # The host can't write the number back, and a newly ticked event gets no number.
    response = owner_client.patch(url(celebration, f"guests/{guest['id']}/"), {
        'phone_number': '08031234567', 'events': [str(trad.id), str(church.id)],
    }, format='json')
    assert response.data['code'] == 'details_removed'
    owner_client.patch(url(celebration, f"guests/{guest['id']}/"), {
        'events': [str(trad.id), str(church.id)],
    }, format='json')
    assert not Invitation.objects.filter(celebration_guest_id=guest['id'], phone_number__isnull=False).exists()
    assert Invitation.objects.filter(celebration_guest_id=guest['id']).count() == 2


def test_accept_locks_only_the_invite_row(owner_client, celebration, monkeypatch):
    """PostgreSQL rejects FOR UPDATE on the nullable side of the joins to event/celebration."""
    from invitations.models import EventInvite as Invite
    seen = {}
    original = Invite.objects.select_for_update

    def spy(*args, **kwargs):
        seen.update(kwargs)
        return original(*args, **kwargs)

    monkeypatch.setattr(Invite.objects, 'select_for_update', spy)
    token = owner_client.post(url(celebration, 'invites/'), {'role': 'co_host'}, format='json').data['url'].rsplit('/', 1)[-1]
    response = client_for(make_user('joiner2@example.com')).post(f'/api/member-invites/{token}/accept/')
    assert response.status_code == 201
    assert seen.get('of') == ('self',)


# ── Quick replies from the celebration page ────────────────

@pytest.mark.parametrize('attending', [True, False])
@pytest.mark.parametrize('consented', [CONSENTED, None])  # None: saved before we asked for consent
def test_quick_reply_keeps_saved_details(api_client, events, attending, consented):
    guest = Invitation.objects.create(
        event=events[0], name='Bisi', meal_preference='Jollof', allergies='Peanuts', allergies_consent_at=consented,
        needs_parking=True, needs_hotel_info=True, rsvp_note='Running late',
    )
    guest.refresh_from_db()
    consented = guest.allergies_consent_at
    url = f'/api/invitations/{guest.id}/rsvp/'
    response = api_client.post(url, {'attending': attending, 'guest_count': 1}, format='json')
    assert response.status_code == 200
    guest.refresh_from_db()
    assert guest.rsvp_attending is attending and guest.rsvp_responded_at
    assert (guest.meal_preference, guest.allergies, guest.rsvp_note) == ('Jollof', 'Peanuts', 'Running late')
    assert (guest.needs_parking, guest.needs_hotel_info, guest.allergies_consent_at) == (True, True, consented)

    # The full form sends every detail, so blank still clears it.
    api_client.post(url, {
        'attending': attending, 'guest_count': 1, 'meal_preference': '', 'allergies': '', 'allergies_consent': False,
        'needs_parking': False, 'needs_hotel_info': False, 'note': '',
    }, format='json')
    guest.refresh_from_db()
    assert (guest.meal_preference, guest.allergies, guest.rsvp_note) == ('', '', '')
    assert (guest.needs_parking, guest.needs_hotel_info, guest.allergies_consent_at) == (False, False, None)
