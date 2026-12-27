"""Event members and roles: invite links, what each role can do, and the team endpoints."""

import pytest
from django.contrib.auth.models import User
from django.core import signing
from django.core.cache import cache
from django.utils import timezone
from rest_framework.test import APIClient

from invitations import access
from invitations.models import Event, EventInvite, EventMember, EventRole, Invitation

# Hosts confirm guest-data consent once per event (NDPA); these tests are about other things.
CONSENTED = '2026-01-01T00:00:00Z'

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def no_images(monkeypatch, settings):
    cache.clear()  # anonymous requests are throttled to 10/min across tests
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
def event(user):
    return Event.objects.create(guest_consent_at=CONSENTED, owner=user, name='Ada & Tolu', date='2026-12-01')


@pytest.fixture
def guest(event):
    return Invitation.objects.create(event=event, name='Bisi Ade', table_number='4')


@pytest.fixture
def team(event, user):
    """Owner plus one member of each role, with a client for each."""
    people = {'owner': user}
    for role in ('co_host', 'planner', 'usher'):
        member = make_user(f'{role}@example.com')
        EventMember.objects.create(event=event, user=member, role=role, added_by=user)
        people[role] = member
    people['stranger'] = make_user('stranger@example.com')
    return {name: client_for(person) for name, person in people.items()} | {'users': people}


# ── access helpers ───────────────────────────────────────────────────────────

def test_role_for_each_person(event, team):
    users = team['users']
    assert access.role_for(event, users['owner']) == 'owner'
    assert access.role_for(event, users['co_host']) == 'co_host'
    assert access.role_for(event, users['usher']) == 'usher'
    assert access.role_for(event, users['stranger']) is None


def test_managed_events_excludes_usher_events(event, team):
    users = team['users']
    assert list(access.managed_events(users['planner'])) == [event]
    assert list(access.managed_events(users['usher'])) == []
    assert list(access.events_for(users['usher'])) == [event]


def test_events_for_has_no_duplicates(event, user):
    # An owner who is also (wrongly) a member row must still see the event once.
    EventMember.objects.create(event=event, user=user, role='co_host')
    assert access.events_for(user).count() == 1


def test_with_roles_avoids_a_query_per_event(event, team, django_assert_num_queries):
    users = team['users']
    other = Event.objects.create(guest_consent_at=CONSENTED, owner=users['stranger'], name='Other', date='2026-12-02')
    EventMember.objects.create(event=other, user=users['co_host'], role='planner')
    events = list(access.with_roles(access.events_for(users['co_host']), users['co_host']))
    with django_assert_num_queries(0):
        roles = {e.name: access.role_for(e, users['co_host']) for e in events}
    assert roles == {'Ada & Tolu': 'co_host', 'Other': 'planner'}


# ── event endpoints by role ──────────────────────────────────────────────────

def test_event_list_includes_shared_events_with_role(event, team):
    for name, expected in [('owner', 'owner'), ('planner', 'planner'), ('usher', 'usher')]:
        response = team[name].get('/api/events/')
        assert response.status_code == 200
        assert [(e['name'], e['my_role']) for e in response.data] == [('Ada & Tolu', expected)]
    assert team['stranger'].get('/api/events/').data == []


def test_event_detail_shows_owner_name(event, team):
    response = team['usher'].get(f'/api/events/{event.id}/')
    assert response.status_code == 200
    assert response.data['owner_name'] == 'testuser@example.com'


def test_stranger_gets_404_for_event(event, team):
    assert team['stranger'].get(f'/api/events/{event.id}/').status_code == 404


@pytest.mark.parametrize('name, expected', [('co_host', 200), ('planner', 200), ('usher', 403)])
def test_who_can_edit_event(event, team, name, expected):
    response = team[name].patch(f'/api/events/{event.id}/', {'name': 'Renamed'}, format='json')
    assert response.status_code == expected


@pytest.mark.parametrize('name', ['co_host', 'planner', 'usher'])
def test_only_owner_deletes_event(event, team, name):
    assert team[name].delete(f'/api/events/{event.id}/').status_code == 403
    assert Event.objects.filter(pk=event.id).exists()
    assert team['owner'].delete(f'/api/events/{event.id}/').status_code == 204


@pytest.mark.parametrize('name, expected', [('co_host', 200), ('usher', 403)])
def test_who_can_set_security_pin(event, team, name, expected):
    response = team[name].post(f'/api/events/{event.id}/set_security_pin/', {'pin': '4321'}, format='json')
    assert response.status_code == expected


def test_co_host_can_see_plans_for_shared_event(event, team):
    response = team['co_host'].get(f'/api/plans/?event={event.id}')
    assert response.status_code == 200
    assert team['usher'].get(f'/api/plans/?event={event.id}').status_code == 404


# ── guests by role ───────────────────────────────────────────────────────────

def test_co_host_manages_guests(event, guest, team):
    client = team['co_host']
    listed = client.get(f'/api/invitations/?event={event.id}')
    assert [g['name'] for g in listed.data] == ['Bisi Ade']
    created = client.post('/api/invitations/', {'name': 'New Guest', 'event': str(event.id)}, format='json')
    assert created.status_code == 201
    assert client.patch(f'/api/invitations/{guest.id}/', {'name': 'Bisi A.'}, format='json').status_code == 200


def test_usher_cannot_manage_guests(event, guest, team):
    client = team['usher']
    assert client.get(f'/api/invitations/?event={event.id}').data == []
    created = client.post('/api/invitations/', {'name': 'Gatecrasher', 'event': str(event.id)}, format='json')
    assert created.status_code == 400
    assert client.delete(f'/api/invitations/{guest.id}/').status_code == 404


def test_stranger_cannot_add_guests_to_someone_elses_event(event, team):
    """Before roles, any signed-in user could add guests to any event by ID."""
    response = team['stranger'].post(
        '/api/invitations/', {'name': 'Gatecrasher', 'event': str(event.id)}, format='json',
    )
    assert response.status_code == 400
    assert not Invitation.objects.filter(name='Gatecrasher').exists()


def test_planner_sees_shared_event_in_analytics(event, guest, team):
    response = team['planner'].get('/api/invitations/stats/')
    assert response.data['total_invitations'] == 1
    assert team['usher'].get('/api/invitations/stats/').data['total_invitations'] == 0


# ── gate check-in ────────────────────────────────────────────────────────────

def test_signed_in_usher_sees_gate_list_and_checks_in(event, guest, team):
    client = team['usher']
    listed = client.get(f'/api/events/{event.id}/security-guests/')
    assert listed.status_code == 200
    assert [g['name'] for g in listed.data['results']] == ['Bisi Ade']

    checked = client.post(f'/api/invitations/{guest.id}/check_in/')
    assert checked.status_code == 200
    guest.refresh_from_db()
    assert guest.checked_in


def test_any_role_gets_a_gate_token_that_checks_in(event, guest, team):
    response = team['usher'].post(f'/api/events/{event.id}/gate_token/')
    assert response.status_code == 200
    token = response.data['token']
    checked = APIClient().post(f'/api/invitations/{guest.id}/check_in/', HTTP_X_SECURITY_TOKEN=token)
    assert checked.status_code == 200
    assert signing.loads(token, salt='security-checkin')['user_id'] == team['users']['usher'].id
    assert team['stranger'].post(f'/api/events/{event.id}/gate_token/').status_code == 404


def test_stranger_cannot_use_gate(event, guest, team):
    assert team['stranger'].get(f'/api/events/{event.id}/security-guests/').status_code == 403
    assert team['stranger'].post(f'/api/invitations/{guest.id}/check_in/').status_code == 403


def test_pin_link_still_works_without_an_account(event, guest):
    token = signing.dumps({'event_id': str(event.id), 'organizer_id': event.owner_id}, salt='security-checkin')
    client = APIClient()
    listed = client.get(f'/api/events/{event.id}/security-guests/', HTTP_X_SECURITY_TOKEN=token)
    assert listed.status_code == 200
    assert client.post(f'/api/invitations/{guest.id}/check_in/', HTTP_X_SECURITY_TOKEN=token).status_code == 200


def test_gate_list_needs_pin_or_sign_in(event):
    assert APIClient().get(f'/api/events/{event.id}/security-guests/').status_code == 401


# ── team endpoints ───────────────────────────────────────────────────────────

def test_owner_creates_invite_link(event, auth_client):
    response = auth_client.post(
        f'/api/events/{event.id}/invites/', {'role': 'co_host', 'label': 'Aunty Bisi'}, format='json',
    )
    assert response.status_code == 201
    invite = EventInvite.objects.get(pk=response.data['id'])
    assert response.data['url'] == f'https://app.example.test/join/{invite.token}'
    assert response.data['status'] == 'pending'
    assert invite.label == 'Aunty Bisi'


def test_owner_cannot_invite_another_owner(event, auth_client):
    response = auth_client.post(f'/api/events/{event.id}/invites/', {'role': 'owner'}, format='json')
    assert response.status_code == 400


@pytest.mark.parametrize('name', ['co_host', 'planner', 'usher'])
def test_only_owner_creates_invites(event, team, name):
    response = team[name].post(f'/api/events/{event.id}/invites/', {'role': 'usher'}, format='json')
    assert response.status_code == 403


def test_pending_invite_limit(event, user, auth_client):
    for _ in range(20):
        EventInvite.objects.create(event=event, role='usher', created_by=user)
    response = auth_client.post(f'/api/events/{event.id}/invites/', {'role': 'usher'}, format='json')
    assert response.status_code == 400


def test_team_view(event, user, team):
    EventInvite.objects.create(event=event, role='usher', created_by=user, label='Gate 2')
    owner_view = team['owner'].get(f'/api/events/{event.id}/members/')
    assert owner_view.status_code == 200
    assert owner_view.data['owner']['role'] == 'owner'
    assert sorted(m['role'] for m in owner_view.data['members']) == ['co_host', 'planner', 'usher']
    assert [i['label'] for i in owner_view.data['invites']] == ['Gate 2']
    assert owner_view.data['can_manage_team'] is True

    co_host_view = team['co_host'].get(f'/api/events/{event.id}/members/')
    assert co_host_view.status_code == 200
    assert co_host_view.data['invites'] == []  # invite links are the owner's to share
    assert co_host_view.data['can_manage_team'] is False

    assert team['usher'].get(f'/api/events/{event.id}/members/').status_code == 403


def test_team_view_hides_used_and_expired_invites(event, user, auth_client):
    EventInvite.objects.create(event=event, role='usher', created_by=user, revoked_at=timezone.now())
    EventInvite.objects.create(
        event=event, role='usher', created_by=user, expires_at=timezone.now() - timezone.timedelta(minutes=1),
    )
    assert auth_client.get(f'/api/events/{event.id}/members/').data['invites'] == []


def test_owner_revokes_invite(event, user, auth_client, team):
    invite = EventInvite.objects.create(event=event, role='usher', created_by=user)
    assert team['co_host'].delete(f'/api/events/{event.id}/invites/{invite.id}/').status_code == 403
    assert auth_client.delete(f'/api/events/{event.id}/invites/{invite.id}/').status_code == 204
    invite.refresh_from_db()
    assert invite.status == 'revoked'


def test_owner_changes_role_and_removes_member(event, team):
    member = EventMember.objects.get(event=event, role='usher')
    changed = team['owner'].patch(
        f'/api/events/{event.id}/members/{member.id}/', {'role': 'co_host'}, format='json',
    )
    assert changed.status_code == 200
    assert changed.data['role'] == 'co_host'
    assert team['owner'].delete(f'/api/events/{event.id}/members/{member.id}/').status_code == 204
    assert not EventMember.objects.filter(pk=member.id).exists()


def test_co_host_cannot_change_or_remove_others(event, team):
    member = EventMember.objects.get(event=event, role='usher')
    url = f'/api/events/{event.id}/members/{member.id}/'
    assert team['co_host'].patch(url, {'role': 'co_host'}, format='json').status_code == 403
    assert team['co_host'].delete(url).status_code == 403
    assert team['planner'].delete(url).status_code == 403


def test_member_can_leave(event, team):
    member = EventMember.objects.get(event=event, role='usher')
    assert team['usher'].delete(f'/api/events/{event.id}/members/{member.id}/').status_code == 204
    assert team['usher'].get(f'/api/events/{event.id}/').status_code == 404


# ── accepting an invite link ─────────────────────────────────────────────────

@pytest.fixture
def invite(event, user):
    return EventInvite.objects.create(event=event, role='planner', created_by=user)


def test_invite_preview_works_signed_out(invite):
    response = APIClient().get(f'/api/member-invites/{invite.token}/')
    assert response.status_code == 200
    assert response.data['event']['name'] == 'Ada & Tolu'
    assert response.data['role'] == 'planner'
    assert response.data['invited_by'] == 'testuser@example.com'
    assert response.data['status'] == 'pending'
    assert 'your_role' not in response.data


def test_invite_preview_unknown_token():
    assert APIClient().get('/api/member-invites/nope/').status_code == 404


def test_accept_invite_joins_event(event, invite):
    newcomer = make_user('newcomer@example.com')
    client = client_for(newcomer)
    response = client.post(f'/api/member-invites/{invite.token}/accept/')
    assert response.status_code == 201
    assert response.data['event_id'] == str(event.id)
    assert access.role_for(event, newcomer) == 'planner'
    invite.refresh_from_db()
    assert invite.status == 'accepted'
    assert invite.accepted_by == newcomer
    assert client.get(f'/api/member-invites/{invite.token}/').data['your_role'] == 'planner'


def test_accept_requires_sign_in(invite):
    assert APIClient().post(f'/api/member-invites/{invite.token}/accept/').status_code == 401


def test_invite_link_is_single_use(invite):
    client_for(make_user('first@example.com')).post(f'/api/member-invites/{invite.token}/accept/')
    response = client_for(make_user('second@example.com')).post(f'/api/member-invites/{invite.token}/accept/')
    assert response.status_code == 410
    assert response.data['code'] == 'invite_accepted'


@pytest.mark.parametrize('field, code', [('revoked_at', 'invite_revoked'), ('expires_at', 'invite_expired')])
def test_dead_invite_links(invite, field, code):
    setattr(invite, field, timezone.now() - timezone.timedelta(minutes=1))
    invite.save()
    response = client_for(make_user('late@example.com')).post(f'/api/member-invites/{invite.token}/accept/')
    assert response.status_code == 410
    assert response.data['code'] == code


def test_owner_opening_own_link_does_not_use_it(invite, auth_client):
    response = auth_client.post(f'/api/member-invites/{invite.token}/accept/')
    assert response.status_code == 200
    assert response.data['code'] == 'already_member'
    invite.refresh_from_db()
    assert invite.status == 'pending'


def test_existing_member_keeps_role(event, invite, team):
    response = team['usher'].post(f'/api/member-invites/{invite.token}/accept/')
    assert response.data['code'] == 'already_member'
    assert access.role_for(event, team['users']['usher']) == EventRole.USHER.value
