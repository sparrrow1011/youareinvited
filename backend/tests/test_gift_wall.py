"""The live gift wall (workplan C2): who appears on the screen, and who decides."""

import pytest
from django.core.cache import cache
from django.utils import timezone
from rest_framework.test import APIClient

from invitations.models import Event, Gift, GiftPage

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def fresh_limits():
    cache.clear()
    yield
    cache.clear()


@pytest.fixture
def event(user):
    return Event.objects.create(owner=user, name='Ada & Tolu', date='2027-02-14')


@pytest.fixture
def host(user):
    client = APIClient()
    client.force_authenticate(user)
    return client


@pytest.fixture
def page(event, host):
    page = GiftPage.objects.create(event=event)
    assert host.patch(f'/api/gift-pages/{page.id}/wall/', {'on': True}, format='json').status_code == 200
    page.refresh_from_db()
    return page


def give(page, **extra):
    response = APIClient().post(f'/api/gift-shop/{page.id}/gifts/', {
        'giver_name': 'Bisi Adeyemi', 'giver_phone': '08031234567', 'message': 'Congratulations!',
        'amount_kobo': 5000000, 'consent': True, **extra}, format='json')
    assert response.status_code == 201, response.data
    return Gift.objects.get(pk=response.data['id'])


def receive(host, gift):
    response = host.patch(f'/api/gift-pages/{gift.gift_page_id}/gifts/{gift.id}/', {'status': 'received'}, format='json')
    assert response.status_code == 200


def wall(page):
    return APIClient().get(f'/api/gift-wall/{page.wall_key}/')


def test_gift_shows_once_agreed_and_received(host, page):
    gift = give(page, wall=True)
    assert wall(page).data['gifts'] == []  # the money hasn't arrived
    receive(host, gift)
    data = wall(page).data
    assert data['count'] == 1
    shown = data['gifts'][0]
    assert (shown['name'], shown['message'], shown['amount_kobo']) == ('Bisi Adeyemi', 'Congratulations!', None)
    # Nothing that opens the receipt or reaches the sender.
    assert str(gift.id) not in str(wall(page).content)
    assert '8031234567' not in str(wall(page).content)


def test_amount_shows_only_when_asked(host, page):
    receive(host, give(page, wall=True, wall_amount=True))
    assert wall(page).data['gifts'][0]['amount_kobo'] == 5000000


def test_without_a_yes_a_gift_never_shows(host, page):
    gift = give(page, wall_amount=True)
    receive(host, gift)
    assert gift.wall_show_amount is False
    # The hosts can't put it there either.
    host.patch(f'/api/gift-pages/{page.id}/gifts/{gift.id}/', {'wall_state': 'shown'}, format='json')
    assert wall(page).data['gifts'] == []


def test_cash_added_by_the_host_never_shows(host, page):
    host.post(f'/api/gift-pages/{page.id}/gifts/', {'giver_name': 'Uncle', 'amount_kobo': 100000}, format='json')
    assert wall(page).data['gifts'] == []


def test_host_can_hide_a_gift(host, page):
    gift = give(page, wall=True)
    receive(host, gift)
    url = f'/api/gift-pages/{page.id}/gifts/{gift.id}/'
    assert host.patch(url, {'wall_state': 'hidden'}, format='json').data['wall']['state'] == 'hidden'
    assert wall(page).data['gifts'] == []
    assert host.patch(url, {'wall_state': 'nope'}, format='json').status_code == 400


def test_review_first_waits_for_the_host(host, page):
    host.patch(f'/api/gift-pages/{page.id}/wall/', {'review': True}, format='json')
    gift = give(page, wall=True)
    receive(host, gift)
    assert wall(page).data['gifts'] == []
    assert host.get(f'/api/gift-pages/{page.id}/').data['wall']['waiting'] == 1
    host.patch(f'/api/gift-pages/{page.id}/gifts/{gift.id}/', {'wall_state': 'shown'}, format='json')
    assert wall(page).data['count'] == 1


def test_sender_changes_their_mind(host, page):
    gift = give(page, wall=True, wall_amount=True)
    receive(host, gift)
    url = f'/api/gifts/{gift.id}/wall/'
    assert APIClient().post(url, {'show': False}, format='json').data['wall']['show'] is False
    assert wall(page).data['gifts'] == []
    assert APIClient().post(url, {'show': True}, format='json').status_code == 200
    assert wall(page).data['gifts'][0]['amount_kobo'] is None


def test_removing_details_takes_the_gift_off_the_wall(host, page):
    gift = give(page, wall=True)
    receive(host, gift)
    APIClient().post(f'/api/gifts/{gift.id}/remove-my-details/')
    assert wall(page).data['gifts'] == []


def test_wall_off_or_new_link_ends_the_old_link(host, page):
    old = page.wall_key
    host.patch(f'/api/gift-pages/{page.id}/wall/', {'new_link': True}, format='json')
    page.refresh_from_db()
    assert page.wall_key != old
    assert APIClient().get(f'/api/gift-wall/{old}/').status_code == 404
    assert wall(page).status_code == 200
    host.patch(f'/api/gift-pages/{page.id}/wall/', {'on': False}, format='json')
    assert wall(page).status_code == 404


def test_wall_choice_is_ignored_when_the_wall_is_off(event):
    page = GiftPage.objects.create(event=event)
    gift = give(page, wall=True)
    assert gift.wall_consent_at is None
    assert APIClient().get(f'/api/gift-shop/{page.id}/').data['wall_on'] is False
    assert APIClient().post(f'/api/gifts/{gift.id}/wall/', {'show': True}, format='json').status_code == 400


def test_no_wall_for_a_celebration_of_life(event, host):
    page = GiftPage.objects.create(event=event)
    event.occasion = 'remembrance'
    event.save()
    response = host.patch(f'/api/gift-pages/{page.id}/wall/', {'on': True}, format='json')
    assert response.status_code == 400
    # An event that becomes one later loses the wall too.
    GiftPage.objects.filter(pk=page.pk).update(wall_on=True, wall_key='k' * 24)
    page.refresh_from_db()
    assert wall(page).status_code == 404


def test_only_the_team_controls_the_wall(page, other_user):
    outsider = APIClient()
    outsider.force_authenticate(other_user)
    assert outsider.patch(f'/api/gift-pages/{page.id}/wall/', {'on': False}, format='json').status_code == 404
    assert APIClient().patch(f'/api/gift-pages/{page.id}/wall/', {'on': False}, format='json').status_code == 401


def test_a_page_with_no_key_has_no_wall(event):
    GiftPage.objects.create(event=event, wall_on=True)
    assert APIClient().get('/api/gift-wall/ /').status_code == 404


def test_old_gifts_leave_the_wall(host, page, event):
    from datetime import timedelta

    from invitations.retention import erase_old_guest_details

    receive(host, give(page, wall=True))
    Event.objects.filter(pk=event.pk).update(date=timezone.localdate() - timedelta(days=800))
    erase_old_guest_details(months=12)
    assert wall(page).data['gifts'] == []
