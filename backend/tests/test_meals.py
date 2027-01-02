"""The meal menu: the host's dishes, guests' choices and the counts for the caterer."""

import csv
import io
from datetime import timedelta

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from invitations.models import Event, EventMember, Invitation
from invitations.retention import erase_old_guest_details

pytestmark = pytest.mark.django_db


@pytest.fixture
def event(user):
    return Event.objects.create(owner=user, name='Ada & Tolu', date=timezone.localdate() + timedelta(days=40))


@pytest.fixture
def host(user):
    client = APIClient()
    client.force_authenticate(user)
    return client


@pytest.fixture
def menu(event, host):
    """Saves two dishes and returns their ids."""
    data = save_menu(host, event, [
        {'name': 'Jollof rice', 'description': 'With chicken'}, {'name': 'Pounded yam'},
    ]).data['meal_menu']
    event.refresh_from_db()
    return [dish['id'] for dish in data]


def save_menu(host, event, dishes):
    return host.patch(f'/api/events/{event.id}/', {'meal_menu': dishes}, format='json')


def invite(event, name='Bisi', party_size=3, **extra):
    return Invitation.objects.create(event=event, name=name, seat_number='', party_size=party_size, **extra)


def rsvp(invitation, **data):
    return APIClient().post(f'/api/invitations/{invitation.id}/rsvp/', {'attending': True, **data}, format='json')


def meals(host, event):
    response = host.get(f'/api/events/{event.id}/meals/')
    assert response.status_code == 200
    return response.data


# The menu -------------------------------------------------------------------------


def test_events_start_without_a_menu(host, event):
    assert host.get(f'/api/events/{event.id}/').data['meal_menu'] == []
    invitation = invite(event)
    response = rsvp(invitation, meal_preference='Vegetarian')
    assert (response.data['event_meal_menu'], response.data['meal_choices']) == ([], {})
    assert response.data['meal_preference'] == 'Vegetarian'


def test_new_event_can_have_a_menu(host):
    response = host.post('/api/events/', {
        'name': 'Dinner', 'date': '2027-06-01', 'meal_menu': [{'name': 'Suya'}]}, format='json')
    assert response.status_code == 201, response.data
    assert response.data['meal_menu'][0]['name'] == 'Suya'


def test_renamed_and_moved_dishes_keep_their_choices(host, event, menu):
    invitation = invite(event)
    rsvp(invitation, guest_count=3, meal_choices={menu[0]: 2, menu[1]: 1})
    saved = save_menu(host, event, [
        {'id': menu[1], 'name': 'Pounded yam'}, {'id': menu[0], 'name': 'Party jollof'},
    ]).data['meal_menu']
    assert [dish['id'] for dish in saved] == [menu[1], menu[0]]
    assert [(d['name'], d['count']) for d in meals(host, event)['dishes']] == [('Pounded yam', 1), ('Party jollof', 2)]


def test_made_up_and_repeated_ids_get_new_ones(host, event, menu):
    saved = save_menu(host, event, [
        {'id': 'mine', 'name': 'A'}, {'id': menu[0], 'name': 'B'}, {'id': menu[0], 'name': 'C'},
    ]).data['meal_menu']
    ids = [dish['id'] for dish in saved]
    assert ids[1] == menu[0] and 'mine' not in ids and len(set(ids)) == 3


@pytest.mark.parametrize('dishes', [
    [{'name': '  '}],
    [{'name': 'Rice'}, {'name': 'rice '}],
    [{'name': 'x' * 81}],
    [{'name': f'Dish {n}'} for n in range(21)],
    'Rice',
    ['Rice'],
    {'name': 'Rice'},
])
def test_bad_menus_are_refused(host, event, dishes):
    assert save_menu(host, event, dishes).status_code == 400
    event.refresh_from_db()
    assert event.meal_menu is None


def test_saving_other_details_leaves_the_menu(host, event, menu):
    host.patch(f'/api/events/{event.id}/', {'venue_name': 'Civic Centre'}, format='json')
    event.refresh_from_db()
    assert [dish['id'] for dish in event.meal_menu] == menu


# Guests choosing ------------------------------------------------------------------


def test_guest_chooses_for_their_party(event, menu):
    invitation = invite(event)
    response = rsvp(invitation, guest_count=3, meal_choices={menu[0]: 2, menu[1]: 0})
    assert response.status_code == 200
    assert response.data['meal_choices'] == {menu[0]: 2}
    assert [dish['name'] for dish in response.data['event_meal_menu']] == ['Jollof rice', 'Pounded yam']


def test_no_more_meals_than_people(event, menu):
    invitation = invite(event)
    response = rsvp(invitation, guest_count=2, meal_choices={menu[0]: 2, menu[1]: 1})
    assert response.status_code == 400 and 'up to 2 meals' in str(response.data['meal_choices'])
    invitation.refresh_from_db()
    assert invitation.rsvp_responded_at is None


def test_dish_from_another_event_or_a_changed_menu_is_refused(event, menu):
    response = rsvp(invite(event), meal_choices={'gone': 1})
    assert response.status_code == 400 and 'choose again' in str(response.data['meal_choices'])


@pytest.mark.parametrize('choices', [{'x': -1}, {'x': 'many'}, ['x'], {'x': 51}])
def test_odd_choices_are_refused(event, menu, choices):
    assert rsvp(invite(event), meal_choices=choices).status_code == 400


def test_choosing_replaces_what_they_typed(event, menu):
    invitation = invite(event, meal_preference='Fish please')
    assert rsvp(invitation).data['meal_preference'] == 'Fish please'
    assert rsvp(invitation, meal_choices={menu[0]: 1}).data['meal_preference'] == ''


def test_reply_without_choices_keeps_them_unless_fewer_people_come(event, menu):
    invitation = invite(event)
    rsvp(invitation, guest_count=2, meal_choices={menu[0]: 2})
    assert rsvp(invitation, guest_count=3).data['meal_choices'] == {menu[0]: 2}
    assert rsvp(invitation, guest_count=1).data['meal_choices'] == {}


def test_guest_can_clear_their_choices(event, menu):
    invitation = invite(event)
    rsvp(invitation, meal_choices={menu[0]: 1})
    assert rsvp(invitation, meal_choices={}).data['meal_choices'] == {}


def test_declining_is_never_blocked_and_is_not_counted(host, event, menu):
    invitation = invite(event)
    rsvp(invitation, guest_count=2, meal_choices={menu[0]: 2})
    assert rsvp(invitation, attending=False, meal_choices={'gone': 9}).status_code == 200
    data = meals(host, event)
    assert (data['people'], data['chosen'], data['waiting']) == (0, 0, [])


# Counts for the host --------------------------------------------------------------


def test_host_sees_totals_and_who_still_has_to_choose(host, event, menu):
    rsvp(invite(event, 'Bisi'), guest_count=3, meal_choices={menu[0]: 2})
    rsvp(invite(event, 'Chidi', meal_preference='No meat'), guest_count=1)
    rsvp(invite(event, 'Dayo'), guest_count=1, meal_choices={menu[1]: 1},
         allergies='Nuts', allergies_consent=True)
    invite(event, 'Efe')
    data = meals(host, event)
    assert [dish['count'] for dish in data['dishes']] == [2, 1]
    assert (data['people'], data['chosen'], data['not_replied']) == (5, 3, 1)
    assert [(w['name'], w['missing'], w['people'], w['wrote']) for w in data['waiting']] == [
        ('Bisi', 1, 3, ''), ('Chidi', 1, 1, 'No meat')]
    assert [(a['name'], a['allergies']) for a in data['allergies']] == [('Dayo', 'Nuts')]


def test_removing_a_dish_sends_its_guests_back_to_choose(host, event, menu):
    invitation = invite(event)
    rsvp(invitation, guest_count=2, meal_choices={menu[0]: 1, menu[1]: 1})
    save_menu(host, event, [{'id': menu[1], 'name': 'Pounded yam'}])
    data = meals(host, event)
    assert (data['chosen'], data['waiting'][0]['missing']) == (1, 1)
    page = APIClient().get(f'/api/invitations/{invitation.id}/').data
    assert page['meal_choices'] == {menu[1]: 1}


def test_download_has_a_column_per_dish_and_totals(host, event, menu):
    save_menu(host, event, [{'id': menu[0], 'name': '=Jollof'}, {'id': menu[1], 'name': 'Pounded yam'}])
    rsvp(invite(event, '+Bisi', table_number='4'), guest_count=3, meal_choices={menu[0]: 2},
         allergies='Nuts', allergies_consent=True)
    rsvp(invite(event, 'Ṣadé'), guest_count=1, meal_choices={menu[1]: 1})
    response = host.get(f'/api/events/{event.id}/meals/export/')
    assert response.status_code == 200 and 'Nuts' not in response.content.decode()
    rows = list(csv.reader(io.StringIO(response.content.decode('utf-8-sig'))))
    assert rows == [
        ['Name', 'Table', 'People', "'=Jollof", 'Pounded yam', 'Not chosen yet'],
        ["'+Bisi", '4', '3', '2', '0', '1'],
        ['Ṣadé', '', '1', '0', '1', '0'],
        ['Total', '', '4', '2', '1', '1'],
    ]


@pytest.mark.parametrize('path', ['meals/', 'meals/export/'])
def test_only_people_running_the_event_see_meals(event, menu, other_user, path):
    url = f'/api/events/{event.id}/{path}'
    assert APIClient().get(url).status_code in (401, 403)
    client = APIClient()
    client.force_authenticate(other_user)
    assert client.get(url).status_code == 404
    member = EventMember.objects.create(event=event, user=other_user, role='usher')
    assert client.get(url).status_code == 403
    member.role = 'co_host'
    member.save()
    assert client.get(url).status_code == 200


def test_counting_takes_the_same_queries_for_any_number_of_guests(host, event, menu, django_assert_max_num_queries):
    for n in range(12):
        rsvp(invite(event, f'Guest {n}'), meal_choices={menu[0]: 1})
    with django_assert_max_num_queries(12):
        meals(host, event)


# Privacy --------------------------------------------------------------------------


def test_removing_details_clears_choices(event, menu):
    invitation = invite(event)
    rsvp(invitation, meal_choices={menu[0]: 1})
    assert APIClient().post(f'/api/invitations/{invitation.id}/remove-my-details/').data['meal_choices'] == {}
    invitation.refresh_from_db()
    assert invitation.meal_choices is None


def test_old_choices_are_erased_once(event, menu):
    invitation = invite(event)
    rsvp(invitation, meal_choices={menu[0]: 1})
    Event.objects.filter(pk=event.pk).update(date=timezone.localdate() - timedelta(days=900))
    assert erase_old_guest_details(months=12)['invitations'] == 1
    invitation.refresh_from_db()
    assert invitation.meal_choices is None
    assert erase_old_guest_details(months=12)['invitations'] == 0
