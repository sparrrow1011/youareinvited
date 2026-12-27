"""Gate check-in: party sizes, arrival counts, offline sync, gates and usher names."""

import io
import uuid
from datetime import timedelta

import pytest
from django.contrib.auth.models import User
from django.core.cache import cache
from django.utils import timezone
from rest_framework.test import APIClient

from invitations.gate import make_gate_token
from invitations.models import CheckIn, Event, EventMember, Gate, Invitation, PlanTier

# Hosts confirm guest-data consent once per event (NDPA); these tests are about other things.
CONSENTED = '2026-01-01T00:00:00Z'


@pytest.fixture(autouse=True)
def setup(monkeypatch):
    cache.clear()
    monkeypatch.setattr(Invitation, 'generate_qr_code', lambda self: None)
    monkeypatch.setattr(Invitation, 'generate_e_invite', lambda self, **kwargs: None)


@pytest.fixture
def event(user):
    return Event.objects.create(guest_consent_at=CONSENTED, owner=user, name='Ada & Tolu', date='2027-02-14')


@pytest.fixture
def paid_event(event):
    event.plan_tier = PlanTier.objects.get(code='grand')
    event.save()
    return event


def guest(event, name='Ada', party_size=1, **extra):
    invitation = Invitation(event=event, name=name, party_size=party_size, **extra)
    invitation._skip_image_generation = True
    invitation.save()
    return invitation


def pin_client(event):
    """The shared PIN link: a gate token with no user."""
    client = APIClient()
    client.credentials(HTTP_X_SECURITY_TOKEN=make_gate_token(event))
    return client


def check_in(event, invitation, count=1, gate=None, usher='Bayo', client_id=None, scanned_at=None):
    return {
        'client_id': str(client_id or uuid.uuid4()),
        'invitation_id': str(invitation.id),
        'count': count,
        'gate_id': gate.id if gate else None,
        'usher_name': usher,
        'scanned_at': (scanned_at or timezone.now()).isoformat(),
    }


def sync(client, event, *items):
    return client.post(f'/api/events/{event.id}/gate/check-ins/', {'check_ins': list(items)}, format='json')


# ── party size ───────────────────────────────────────────────────────────────

@pytest.mark.django_db
def test_host_sets_party_size(auth_client, event):
    created = auth_client.post(
        '/api/invitations/', {'name': 'The Okafors', 'event': str(event.id), 'party_size': 4}, format='json',
    )
    assert created.status_code == 201
    invitation = Invitation.objects.get(name='The Okafors')
    assert invitation.party_size == 4

    edited = auth_client.patch(f'/api/invitations/{invitation.id}/', {'party_size': 2}, format='json')
    assert edited.data['party_size'] == 2
    too_big = auth_client.patch(f'/api/invitations/{invitation.id}/', {'party_size': 51}, format='json')
    assert too_big.status_code == 400


@pytest.mark.django_db
def test_arrivals_cannot_be_edited_directly(auth_client, event):
    ada = guest(event)
    auth_client.patch(f'/api/invitations/{ada.id}/', {'arrived_count': 3, 'checked_in': True}, format='json')
    ada.refresh_from_db()
    assert (ada.arrived_count, ada.checked_in) == (0, False)


@pytest.mark.django_db
def test_rsvp_cannot_exceed_party_size(event):
    family = guest(event, 'The Okafors', party_size=3)
    client = APIClient()
    too_many = client.post(f'/api/invitations/{family.id}/rsvp/', {'attending': True, 'guest_count': 4}, format='json')
    assert too_many.status_code == 400
    assert 'admits 3 people' in str(too_many.data)
    ok = client.post(f'/api/invitations/{family.id}/rsvp/', {'attending': True, 'guest_count': 3}, format='json')
    assert ok.status_code == 200
    declined = client.post(f'/api/invitations/{family.id}/rsvp/', {'attending': False, 'guest_count': 9}, format='json')
    assert declined.status_code == 200


@pytest.mark.django_db
def test_csv_party_size_column(auth_client, event):
    csv = 'name,seat_number,tag,party_size\nOkafors,,,4\nAda,,,\nTolu,,,lots\n'
    upload = io.BytesIO(csv.encode())
    upload.name = 'guests.csv'
    response = auth_client.post(
        '/api/invitations/bulk_import/', {'event': str(event.id), 'file': upload}, format='multipart',
    )
    assert response.status_code == 201
    sizes = dict(Invitation.objects.filter(event=event).values_list('name', 'party_size'))
    assert sizes == {'Okafors': 4, 'Ada': 1, 'Tolu': 1}
    assert len(response.data['warnings']) == 1
    assert 'Tolu' in response.data['warnings'][0]


# ── snapshot ─────────────────────────────────────────────────────────────────

@pytest.mark.django_db
def test_snapshot_has_what_an_offline_phone_needs(event):
    guest(event, 'Ada', party_size=2, table_number='4', phone_number='+2348060681740')
    response = pin_client(event).get(f'/api/events/{event.id}/gate/')
    assert response.status_code == 200
    [ada] = response.data['guests']
    assert ada['name'] == 'Ada'
    assert ada['party_size'] == 2
    assert ada['arrived_count'] == 0
    assert 'phone_number' not in ada  # not needed at the gate
    assert response.data['gates'] == []
    assert response.data['multiple_gates'] is False
    assert response.data['totals']['expected_people'] == 2
    assert response.data['usher_name'] is None


@pytest.mark.django_db
def test_snapshot_needs_a_gate_token_or_role(event, other_user):
    assert APIClient().get(f'/api/events/{event.id}/gate/').status_code == 401
    stranger = APIClient()
    stranger.force_authenticate(other_user)
    assert stranger.get(f'/api/events/{event.id}/gate/').status_code == 403
    other_event = Event.objects.create(guest_consent_at=CONSENTED, owner=other_user, name='Other', date='2027-01-01')
    assert pin_client(other_event).get(f'/api/events/{event.id}/gate/').status_code == 403
    bad = APIClient()
    bad.credentials(HTTP_X_SECURITY_TOKEN='nonsense')
    assert bad.get(f'/api/events/{event.id}/gate/').status_code == 401


# ── checking in ──────────────────────────────────────────────────────────────

@pytest.mark.django_db
def test_party_arrives_in_parts(event):
    family = guest(event, 'The Okafors', party_size=4)
    client = pin_client(event)

    first = sync(client, event, check_in(event, family, count=2))
    assert first.status_code == 200
    [result] = first.data['results']
    assert result['status'] == 'ok'
    assert result['guest']['arrived_count'] == 2
    assert result['guest']['over_by'] == 0

    sync(client, event, check_in(event, family, count=2))
    family.refresh_from_db()
    assert family.arrived_count == 4
    assert family.checked_in is True
    assert family.check_ins.count() == 2


@pytest.mark.django_db
def test_resending_a_batch_is_harmless(event):
    ada = guest(event, party_size=2)
    item = check_in(event, ada, count=2)
    client = pin_client(event)
    sync(client, event, item)
    again = sync(client, event, item)
    assert again.data['results'][0]['status'] == 'duplicate'
    ada.refresh_from_db()
    assert ada.arrived_count == 2
    assert CheckIn.objects.count() == 1


@pytest.mark.django_db
def test_two_offline_gates_over_count_is_kept_and_flagged(paid_event):
    family = guest(paid_event, 'The Okafors', party_size=2)
    main = Gate.objects.create(event=paid_event, name='Main')
    back = Gate.objects.create(event=paid_event, name='Back')
    earlier = timezone.now() - timedelta(minutes=20)

    sync(pin_client(paid_event), paid_event, check_in(paid_event, family, 2, main, 'Bayo', scanned_at=earlier))
    response = sync(pin_client(paid_event), paid_event, check_in(paid_event, family, 1, back, 'Kemi'))

    guest_state = response.data['results'][0]['guest']
    assert guest_state['arrived_count'] == 3
    assert guest_state['over_by'] == 1
    totals = response.data['totals']
    assert totals['arrived_people'] == 3
    assert totals['parties_over'] == 1
    assert {row['name']: row['people'] for row in totals['by_gate']} == {'Main': 2, 'Back': 1}
    family.refresh_from_db()
    assert abs((family.checked_in_at - earlier).total_seconds()) < 1  # first arrival, not the last sync


@pytest.mark.django_db
def test_bad_items_do_not_block_the_rest(event):
    ada = guest(event)
    deleted = guest(event, 'Gone')
    deleted_item = check_in(event, deleted)
    deleted.delete()
    response = sync(
        pin_client(event), event,
        {'client_id': 'nope', 'invitation_id': str(ada.id)},
        check_in(event, ada, count=0),
        deleted_item,
        check_in(event, ada),
    )
    statuses = [r['status'] for r in response.data['results']]
    assert statuses == ['error', 'error', 'not_found', 'ok']


@pytest.mark.django_db
def test_cannot_check_in_a_guest_of_another_event(event, other_user):
    other_event = Event.objects.create(guest_consent_at=CONSENTED, owner=other_user, name='Other', date='2027-01-01')
    outsider = guest(other_event, 'Outsider')
    response = sync(pin_client(event), event, check_in(event, outsider))
    assert response.data['results'][0]['status'] == 'not_found'
    outsider.refresh_from_db()
    assert outsider.arrived_count == 0


@pytest.mark.django_db
def test_future_device_clock_is_corrected(event):
    ada = guest(event)
    sync(pin_client(event), event, check_in(event, ada, scanned_at=timezone.now() + timedelta(days=2)))
    assert CheckIn.objects.get().scanned_at <= timezone.now()


@pytest.mark.django_db
def test_batch_size_is_limited(event):
    ada = guest(event)
    response = sync(pin_client(event), event, *[check_in(event, ada) for _ in range(201)])
    assert response.status_code == 400


# ── usher names ──────────────────────────────────────────────────────────────

@pytest.mark.django_db
def test_pin_link_usher_types_their_name(event):
    ada = guest(event)
    sync(pin_client(event), event, check_in(event, ada, usher='Bayo'))
    assert CheckIn.objects.get().usher_name == 'Bayo'
    assert CheckIn.objects.get().user is None


@pytest.mark.django_db
def test_signed_in_usher_is_named_from_their_account(event, user):
    usher = User.objects.create_user(
        username='usher@example.com', email='usher@example.com', password='x-pass-123',
        first_name='Kemi', last_name='Ade',
    )
    EventMember.objects.create(event=event, user=usher, role='usher', added_by=user)
    client = APIClient()
    client.credentials(HTTP_X_SECURITY_TOKEN=make_gate_token(event, usher))
    snapshot = client.get(f'/api/events/{event.id}/gate/')
    assert snapshot.data['usher_name'] == 'Kemi Ade'

    sync(client, event, check_in(event, guest(event), usher='Somebody else'))
    record = CheckIn.objects.get()
    assert record.usher_name == 'Kemi Ade'
    assert record.user == usher


@pytest.mark.django_db
def test_removed_usher_loses_gate_access(event, user):
    usher = User.objects.create_user(username='u2@example.com', email='u2@example.com', password='x-pass-123')
    member = EventMember.objects.create(event=event, user=usher, role='usher', added_by=user)
    token = make_gate_token(event, usher)
    member.delete()
    client = APIClient()
    client.credentials(HTTP_X_SECURITY_TOKEN=token)
    assert client.get(f'/api/events/{event.id}/gate/').status_code == 403


# ── undo ─────────────────────────────────────────────────────────────────────

@pytest.mark.django_db
def test_usher_undoes_a_mis_tap(event):
    family = guest(event, party_size=4)
    first, second = check_in(event, family, 2), check_in(event, family, 1)
    client = pin_client(event)
    sync(client, event, first, second)

    response = client.post(f'/api/events/{event.id}/gate/check-ins/{second["client_id"]}/undo/')
    assert response.status_code == 200
    assert response.data['guest']['arrived_count'] == 2
    gone = client.post(f'/api/events/{event.id}/gate/check-ins/{second["client_id"]}/undo/')
    assert gone.status_code == 404

    client.post(f'/api/events/{event.id}/gate/check-ins/{first["client_id"]}/undo/')
    family.refresh_from_db()
    assert (family.arrived_count, family.checked_in, family.checked_in_at) == (0, False, None)


@pytest.mark.django_db
def test_staff_undo_clears_all_arrivals(event, user):
    family = guest(event, party_size=3)
    sync(pin_client(event), event, check_in(event, family, 2), check_in(event, family, 1))
    user.is_staff = True
    user.save()
    client = APIClient()
    client.force_authenticate(user)
    response = client.post(f'/api/invitations/{family.id}/admin_undo_check_in/')
    assert response.status_code == 200
    family.refresh_from_db()
    assert (family.arrived_count, family.checked_in) == (0, False)
    assert family.check_ins.count() == 0


# ── the older one-tap endpoint ───────────────────────────────────────────────

@pytest.mark.django_db
def test_old_check_in_endpoint_admits_the_whole_party(event):
    family = guest(event, party_size=3)
    client = pin_client(event)
    response = client.post(f'/api/invitations/{family.id}/check_in/')
    assert response.status_code == 200
    assert response.data['arrived_count'] == 3
    assert client.post(f'/api/invitations/{family.id}/check_in/').status_code == 400


# ── gates (host) ─────────────────────────────────────────────────────────────

@pytest.mark.django_db
def test_free_event_can_name_its_one_gate(auth_client, event):
    first = auth_client.post(f'/api/events/{event.id}/gates/', {'name': 'Main gate'}, format='json')
    assert first.status_code == 201
    assert [g['name'] for g in first.data['gates']] == ['Main gate']
    second = auth_client.post(f'/api/events/{event.id}/gates/', {'name': 'VIP'}, format='json')
    assert second.status_code == 402
    assert second.data['code'] == 'upgrade_required'


@pytest.mark.django_db
def test_paid_event_has_several_gates(auth_client, paid_event):
    for name in ('Main gate', 'VIP', 'Back'):
        assert auth_client.post(f'/api/events/{paid_event.id}/gates/', {'name': name}, format='json').status_code == 201
    duplicate = auth_client.post(f'/api/events/{paid_event.id}/gates/', {'name': 'vip'}, format='json')
    assert duplicate.status_code == 400
    blank = auth_client.post(f'/api/events/{paid_event.id}/gates/', {'name': '  '}, format='json')
    assert blank.status_code == 400


@pytest.mark.django_db
def test_rename_and_delete_keep_arrival_history(auth_client, paid_event):
    family = guest(paid_event, party_size=2)
    gate = Gate.objects.create(event=paid_event, name='Main')
    sync(pin_client(paid_event), paid_event, check_in(paid_event, family, 2, gate))

    renamed = auth_client.patch(f'/api/events/{paid_event.id}/gates/{gate.id}/', {'name': 'Front'}, format='json')
    assert renamed.status_code == 200
    assert renamed.data['totals']['by_gate'] == [{'gate_id': gate.id, 'name': 'Front', 'people': 2}]

    deleted = auth_client.delete(f'/api/events/{paid_event.id}/gates/{gate.id}/')
    assert deleted.data['gates'] == []
    assert deleted.data['totals']['arrived_people'] == 2
    assert deleted.data['totals']['by_gate'] == [{'gate_id': None, 'name': 'Front', 'people': 2}]


@pytest.mark.django_db
def test_check_in_at_a_gate_deleted_while_offline_is_kept(paid_event):
    ada = guest(paid_event)
    gate = Gate.objects.create(event=paid_event, name='Side')
    item = check_in(paid_event, ada, gate=gate)
    gate.delete()
    response = sync(pin_client(paid_event), paid_event, item)
    assert response.data['results'][0]['status'] == 'ok'
    assert CheckIn.objects.get().gate is None


@pytest.mark.django_db
@pytest.mark.parametrize('role, can_manage', [('co_host', True), ('planner', True), ('usher', False)])
def test_who_can_manage_gates(event, user, role, can_manage):
    member = User.objects.create_user(username=f'{role}@example.com', email=f'{role}@example.com', password='x-pass-123')
    EventMember.objects.create(event=event, user=member, role=role, added_by=user)
    client = APIClient()
    client.force_authenticate(member)
    response = client.post(f'/api/events/{event.id}/gates/', {'name': 'Main'}, format='json')
    assert response.status_code == (201 if can_manage else 403)
    # Every role can work the gate.
    assert client.get(f'/api/events/{event.id}/gate/').status_code == 200


@pytest.mark.django_db
def test_counts_per_table(event):
    a = guest(event, 'A', party_size=2, table_number='1')
    guest(event, 'B', party_size=3, table_number='1')
    guest(event, 'C', party_size=1, table_number='2')
    sync(pin_client(event), event, check_in(event, a, 2))
    data = pin_client(event).get(f'/api/events/{event.id}/gate/').data
    assert data['totals']['by_table'] == [
        {'table': '1', 'expected': 5, 'arrived': 2},
        {'table': '2', 'expected': 1, 'arrived': 0},
    ]
