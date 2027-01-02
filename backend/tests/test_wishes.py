"""The wishes guestbook on the guest page."""
import csv
import io

import pytest
from django.core.cache import cache
from rest_framework.test import APIClient

from invitations import wishes as wishes_logic
from invitations.models import Celebration, CelebrationGuest, Event, EventMember, Invitation, Wish


@pytest.fixture(autouse=True)
def no_images(monkeypatch):
    cache.clear()  # rate limits
    monkeypatch.setattr(Invitation, 'generate_qr_code', lambda self: None)
    monkeypatch.setattr(Invitation, 'generate_e_invite', lambda self, **kwargs: None)


@pytest.fixture
def event(user):
    return Event.objects.create(owner=user, name='Ada & Tolu', date='2027-02-14')


@pytest.fixture
def bisi(event):
    return Invitation.objects.create(event=event, name='Bisi')


@pytest.fixture
def kemi(event):
    return Invitation.objects.create(event=event, name='Kemi')


@pytest.fixture
def host(user):
    client = APIClient()
    client.force_authenticate(user)
    return client


def url(invitation):
    return f'/api/invitations/{invitation.id}/wishes/'


def write(client, invitation, message='Congratulations!'):
    return client.put(url(invitation), {'message': message}, format='json')


def read(client, invitation):
    response = client.get(url(invitation))
    assert response.status_code == 200
    return response.data


def set_mode(event, mode):
    event.wishes_mode = mode
    event.save(update_fields=['wishes_mode'])


# ── Guests ─────────────────────────────────────────────────

@pytest.mark.django_db
def test_a_wish_is_signed_by_the_invitation_and_others_can_read_it(api_client, bisi, kemi):
    response = api_client.put(url(bisi), {'message': '  Long life!  ', 'name': 'The President'}, format='json')
    assert response.status_code == 201
    assert response.data['name'] == 'Bisi' and response.data['message'] == 'Long life!'
    assert response.data['showing'] is True

    seen = read(api_client, kemi)
    assert [(w['name'], w['message']) for w in seen['results']] == [('Bisi', 'Long life!')]
    assert seen['mine'] is None and seen['count'] == 1
    # Your own wish has its own place, not the list.
    own = read(api_client, bisi)
    assert own['mine']['message'] == 'Long life!' and own['results'] == [] and own['count'] == 1


@pytest.mark.django_db
def test_guests_never_get_each_others_invitation_ids(api_client, bisi, kemi):
    write(api_client, bisi)
    assert str(bisi.id) not in str(api_client.get(url(kemi)).content)


@pytest.mark.django_db
def test_one_wish_each_which_can_be_changed_and_deleted(api_client, bisi, kemi):
    write(api_client, kemi, 'From Kemi')
    write(api_client, bisi, 'First')
    assert write(api_client, bisi, 'Second').status_code == 200
    assert Wish.objects.get(invitation=bisi).message == 'Second'
    assert api_client.delete(url(bisi)).status_code == 204
    assert list(Wish.objects.values_list('message', flat=True)) == ['From Kemi']


@pytest.mark.django_db
@pytest.mark.parametrize('message', ['', '   ', 'x' * 601, 'null\x00byte', None])
def test_bad_messages_are_refused(api_client, bisi, message):
    assert write(api_client, bisi, message).status_code == 400
    assert not Wish.objects.exists()


@pytest.mark.django_db
def test_works_after_the_event_and_for_guests_who_cannot_come(api_client, bisi, event):
    event.date = '2020-01-01'
    event.save()
    api_client.post(f'/api/invitations/{bisi.id}/rsvp/', {'attending': False}, format='json')
    assert write(api_client, bisi).status_code == 201


@pytest.mark.django_db
def test_unknown_invitation(api_client, event):
    assert api_client.get(f'/api/invitations/{event.id}/wishes/').status_code == 404
    assert api_client.get('/api/invitations/nonsense/wishes/').status_code == 404


@pytest.mark.django_db
def test_wishes_stay_inside_their_event(api_client, user, bisi):
    write(api_client, bisi)
    other = Event.objects.create(owner=user, name='Other', date='2027-03-01')
    guest = Invitation.objects.create(event=other, name='Sade')
    assert read(api_client, guest)['results'] == []


@pytest.mark.django_db
def test_pages(api_client, event, bisi, monkeypatch):
    monkeypatch.setattr(wishes_logic, 'PAGE_SIZE', 2)
    for n in range(3):
        write(api_client, Invitation.objects.create(event=event, name=f'G{n}'), f'Wish {n}')
    first = read(api_client, bisi)
    assert [w['name'] for w in first['results']] == ['G2', 'G1'] and first['older']
    write(api_client, Invitation.objects.create(event=event, name='Late'), 'Just now')  # must not shift the next page
    last = api_client.get(url(bisi), {'before': first['older']}).data
    assert [w['name'] for w in last['results']] == ['G0'] and last['older'] is None
    assert api_client.get(url(bisi), {'before': 'junk'}).status_code == 200
    assert api_client.get(url(bisi), {'before': '9' * 40}).status_code == 200


# ── What the host allows ───────────────────────────────────

@pytest.mark.django_db
def test_off_closes_the_guestbook_but_a_guest_can_still_delete(api_client, event, bisi, kemi):
    write(api_client, bisi)
    set_mode(event, 'off')
    assert write(api_client, kemi).status_code == 403
    assert read(api_client, kemi)['results'] == [] and read(api_client, kemi)['count'] == 0
    assert api_client.delete(url(bisi)).status_code == 204


@pytest.mark.django_db
def test_review_waits_for_a_host(api_client, host, event, bisi, kemi):
    set_mode(event, 'review')
    response = write(api_client, bisi, 'Hello')
    assert response.data['waiting'] is True and response.data['showing'] is False
    assert read(api_client, kemi)['results'] == []
    assert host.get(f'/api/events/{event.id}/wishes/').data['waiting'] == 1
    assert len(host.get(f'/api/events/{event.id}/wishes/', {'waiting': 1}).data['results']) == 1

    wish = Wish.objects.get()
    assert host.patch(f'/api/events/{event.id}/wishes/{wish.id}/', {'state': 'shown'}, format='json').status_code == 200
    assert len(read(api_client, kemi)['results']) == 1
    assert host.get(f'/api/events/{event.id}/wishes/', {'waiting': 1}).data['results'] == []

    # Saving the same words changes nothing; new words wait again.
    write(api_client, bisi, 'Hello')
    assert len(read(api_client, kemi)['results']) == 1
    assert write(api_client, bisi, 'Something rude').data['waiting'] is True
    assert read(api_client, kemi)['results'] == []


@pytest.mark.django_db
def test_hidden_wishes_stay_hidden_when_changed(api_client, host, event, bisi, kemi):
    write(api_client, bisi, 'Rude')
    wish = Wish.objects.get()
    host.patch(f'/api/events/{event.id}/wishes/{wish.id}/', {'state': 'hidden'}, format='json')
    assert write(api_client, bisi, 'Rude again').data['showing'] is False
    assert read(api_client, kemi)['results'] == []


@pytest.mark.django_db
def test_new_events_have_it_on_and_hosts_can_change_it(host, bisi, api_client):
    event_id = host.post('/api/events/', {'name': 'Naming', 'date': '2027-05-01'}, format='json').data['id']
    assert host.get(f'/api/events/{event_id}/').data['wishes_mode'] == 'open'
    assert host.patch(f'/api/events/{event_id}/', {'wishes_mode': 'review'}, format='json').data['wishes_mode'] == 'review'
    assert host.patch(f'/api/events/{event_id}/', {'wishes_mode': 'maybe'}, format='json').status_code == 400
    assert api_client.get(f'/api/invitations/{bisi.id}/').data['event_wishes_mode'] == 'open'


# ── Hosts ──────────────────────────────────────────────────

@pytest.mark.django_db
def test_host_sees_and_deletes_any_wish(api_client, host, event, bisi):
    write(api_client, bisi)
    data = host.get(f'/api/events/{event.id}/wishes/').data
    assert data['count'] == 1 and data['results'][0]['showing'] is True
    assert host.delete(f"/api/events/{event.id}/wishes/{data['results'][0]['id']}/").status_code == 204
    assert not Wish.objects.exists()


@pytest.mark.django_db
def test_only_hosts_manage_wishes(api_client, user, other_user, event, bisi):
    write(api_client, bisi)
    wish = Wish.objects.get()
    paths = [f'/api/events/{event.id}/wishes/', f'/api/events/{event.id}/wishes/export/']
    assert all(api_client.get(path).status_code == 401 for path in paths)
    client = APIClient()
    client.force_authenticate(other_user)
    assert all(client.get(path).status_code == 404 for path in paths)
    EventMember.objects.create(event=event, user=other_user, role='usher', added_by=user)
    assert all(client.get(path).status_code == 403 for path in paths)
    assert client.delete(f'/api/events/{event.id}/wishes/{wish.id}/').status_code == 403
    assert Wish.objects.exists()


@pytest.mark.django_db
def test_a_host_cannot_touch_another_events_wish(api_client, host, other_user):
    theirs = Event.objects.create(owner=other_user, name='Theirs', date='2027-04-01')
    write(api_client, Invitation.objects.create(event=theirs, name='Sade'))
    mine = host.post('/api/events/', {'name': 'Mine', 'date': '2027-05-01'}, format='json').data['id']
    wish = Wish.objects.get()
    assert host.delete(f'/api/events/{mine}/wishes/{wish.id}/').status_code == 404


@pytest.mark.django_db
def test_export_cannot_run_formulas(api_client, host, event, bisi):
    write(api_client, bisi, '=HYPERLINK("http://bad")')
    response = host.get(f'/api/events/{event.id}/wishes/export/')
    rows = list(csv.reader(io.StringIO(response.content.decode('utf-8-sig'))))
    assert rows[1][0] == 'Bisi' and rows[1][1].startswith("'=") and rows[1][3] == 'Yes'


# ── Privacy ────────────────────────────────────────────────

@pytest.mark.django_db
def test_removing_details_deletes_the_wish(api_client, bisi, kemi):
    write(api_client, bisi)
    write(api_client, kemi)
    api_client.post(f'/api/invitations/{bisi.id}/remove-my-details/')
    assert [w.name for w in Wish.objects.all()] == ['Kemi']


@pytest.mark.django_db
def test_removing_celebration_details_deletes_every_wish(api_client, user):
    party = Celebration.objects.create(owner=user, name='Ada & Tolu')
    guest = CelebrationGuest.objects.create(celebration=party, name='Bisi')
    for name in ('Trad', 'White'):
        day = Event.objects.create(owner=user, name=name, date='2027-02-14', celebration=party)
        write(api_client, Invitation.objects.create(event=day, name='Bisi', celebration_guest=guest))
    assert Wish.objects.count() == 2
    api_client.post(f'/api/celebration-guests/{guest.id}/remove-my-details/')
    assert not Wish.objects.exists()


@pytest.mark.django_db
def test_a_wish_outlives_the_guest_list_entry(api_client, bisi, kemi):
    write(api_client, bisi)
    bisi.name = 'Bisi Ade'
    bisi.save()
    assert read(api_client, kemi)['results'][0]['name'] == 'Bisi Ade'  # corrected spelling
    bisi.delete()
    assert len(read(api_client, kemi)['results']) == 1
