"""Occasions (roadmap 2.4): starting template and invite wording."""

from types import SimpleNamespace

import pytest
from rest_framework.test import APIClient

from invitations import invite_message
from invitations.models import Celebration, Event, GiftPage, Invitation, UserProfile

pytestmark = pytest.mark.django_db


@pytest.fixture
def host(user):
    client = APIClient()
    client.force_authenticate(user=user)
    return client


def create(host, **data):
    return host.post('/api/events/', {'name': 'Baby Adewale', 'date': '2027-02-01', **data}, format='json')


def test_occasion_picks_template_and_wording(host):
    response = create(host, occasion='naming')
    assert response.status_code == 201
    event = Event.objects.get(pk=response.data['id'])
    assert event.occasion == 'naming'
    assert event.theme == 'naming'
    assert '{{event}}' in event.whatsapp_message_template


def test_host_choices_win_over_the_occasion(host, user):
    response = create(host, occasion='owambe', theme='wedding', whatsapp_message_template='Hi {{name}}: {{link}}')
    event = Event.objects.get(pk=response.data['id'])
    assert event.theme == 'wedding'
    assert event.whatsapp_message_template == 'Hi {{name}}: {{link}}'

    profile, _ = UserProfile.objects.get_or_create(user=user)
    profile.default_whatsapp_message_template = 'My usual message {{link}}'
    profile.save()
    host.force_authenticate(user=type(user).objects.get(pk=user.pk))  # reload the saved default
    event = Event.objects.get(pk=create(host, occasion='owambe').data['id'])
    assert event.theme == 'owambe'
    assert event.whatsapp_message_template == 'My usual message {{link}}'


def test_no_occasion_changes_nothing(host):
    event = Event.objects.get(pk=create(host).data['id'])
    assert event.occasion == '' and event.theme == '' and event.whatsapp_message_template == ''


def test_unknown_occasion_is_rejected(host):
    assert create(host, occasion='coronation').status_code == 400


def fake_invitation(**extra):
    return SimpleNamespace(
        name='Bisi', seat_number='A1', tag='Family', event=SimpleNamespace(name='Ada & Tolu'),
        get_invitation_url=lambda: 'https://bidden.test/invite/1', **extra,
    )


def test_message_accepts_both_placeholder_styles():
    invitation = fake_invitation()
    assert invite_message.render('{{name}} / {name} at {{ event }} {{link}}', invitation) == (
        'Bisi / Bisi at Ada & Tolu https://bidden.test/invite/1'
    )
    assert invite_message.render('Seat {{seat_number}} ({tag}) {{unknown}}', invitation) == 'Seat A1 (Family) {{unknown}}'
    assert invite_message.render('', invitation).startswith('Bisi invited you!')


def test_share_link_fills_double_brace_placeholders(user):
    event = Event.objects.create(
        owner=user, name='Ada & Tolu', date='2027-01-01',
        whatsapp_message_template='Dear {{name}}, see {{event}}: {{link}}',
    )
    invitation = Invitation.objects.create(event=event, name='Bisi')
    url = APIClient().get(f'/api/invitations/{invitation.id}/').data['whatsapp_share_url']
    assert 'Dear%20Bisi' in url or 'Dear+Bisi' in url
    assert '%7B%7B' not in url  # no raw {{ left


def test_remembrance_gift_page_is_support_the_family(host, user):
    event = Event.objects.create(owner=user, name='Celebrating Mama', date='2027-01-01', occasion='remembrance')
    response = host.post('/api/gift-pages/', {'event': str(event.id)}, format='json')
    assert response.data['title'] == 'Support the family'
    assert response.data['target']['occasion'] == 'remembrance'

    celebration = Celebration.objects.create(owner=user, name='Ada & Tolu')
    Event.objects.create(owner=user, name='Trad', date='2027-01-01', occasion='trad', celebration=celebration)
    assert host.post('/api/gift-pages/', {'celebration': str(celebration.id)}, format='json').data['title'] == 'Gifts'
    assert GiftPage.objects.count() == 2


def test_guest_invitation_carries_the_occasion(user):
    event = Event.objects.create(owner=user, name='Thanksgiving', date='2027-01-01', occasion='thanksgiving')
    invitation = Invitation.objects.create(event=event, name='Bisi')
    assert APIClient().get(f'/api/invitations/{invitation.id}/').data['event_occasion'] == 'thanksgiving'


def test_celebration_guest_page_flags_a_remembrance_gift_page(user):
    from invitations.models import CelebrationGuest
    celebration = Celebration.objects.create(owner=user, name='Celebrating Mama')
    event = Event.objects.create(owner=user, name='Service', date='2027-01-01', celebration=celebration)
    GiftPage.objects.create(celebration=celebration, title='Support the family')
    guest = CelebrationGuest.objects.create(celebration=celebration, name='Bisi')
    url = f'/api/celebration-guests/{guest.id}/'

    assert APIClient().get(url).data['gift_page']['remembrance'] is False
    event.occasion = 'remembrance'
    event.save(update_fields=['occasion'])
    assert APIClient().get(url).data['gift_page']['remembrance'] is True


def test_introduction_occasion_starts_with_the_introduction_theme(host):
    response = create(host, name="Emeka & Folake's Introduction", occasion='introduction')
    assert response.status_code == 201
    event = Event.objects.get(pk=response.data['id'])
    assert (event.occasion, event.theme) == ('introduction', 'introduction')
    assert 'families' in event.whatsapp_message_template


def test_graduation_occasion_starts_with_the_graduation_theme(host):
    response = create(host, name="Tolu's Graduation", occasion='graduation')
    assert response.status_code == 201
    event = Event.objects.get(pk=response.data['id'])
    assert (event.occasion, event.theme) == ('graduation', 'graduation')
    assert '🎓' in event.whatsapp_message_template
