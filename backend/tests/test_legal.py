"""NDPA follow-ups: a host's full data export, and what an invitation link reveals."""

from datetime import date

import pytest
from django.contrib.auth.models import User
from rest_framework.test import APIClient

from invitations.models import (
    Event, Gift, GiftPage, Invitation, Payment, PlannerClient, PlanTier, Wish,
)

pytestmark = pytest.mark.django_db

CONSENTED = '2026-01-01T00:00:00Z'


@pytest.fixture
def event(user):
    return Event.objects.create(
        owner=user, name='Ada & Tolu', date=date(2027, 6, 1), guest_consent_at=CONSENTED, security_pin='hashed-pin',
    )


@pytest.fixture
def guest(event):
    return Invitation.objects.create(event=event, name='Bisi', phone_number='+2348012345678', tag='VIP')


# ── Export ────────────────────────────────────────────────────


def test_export_includes_payments_gifts_and_clients_but_no_secrets(auth_client, user, event, guest):
    page = GiftPage.objects.create(event=event, wall_key='wall-secret-key')
    Gift.objects.create(gift_page=page, giver_name='Uncle Femi', giver_phone='+2348000000001', amount_kobo=500000)
    Payment.objects.create(
        user=user, event=event, tier=PlanTier.objects.get(code='celebration'), amount_kobo=15_000_00,
        reference='bid_test_export', authorization_url='https://checkout.paystack.test/x',
    )
    PlannerClient.objects.create(planner=user, name='Mrs Okafor')
    Wish.objects.create(event=event, invitation=guest, name='Bisi', message='So happy for you!')

    data = auth_client.get('/api/auth/export/').data

    assert [g['giver_name'] for g in data['gifts']] == ['Uncle Femi']
    assert data['payments'][0]['reference'] == 'bid_test_export'
    assert [c['name'] for c in data['planner_clients']] == ['Mrs Okafor']
    assert data['invitations'][0]['phone_number'] == '+2348012345678'  # the host's own guest list
    assert [w['message'] for w in data['guestbook']] == ['So happy for you!']
    assert 'wall_key' not in data['gift_pages'][0]
    assert 'authorization_url' not in data['payments'][0]
    for section in ('celebrations', 'messages', 'gate_arrivals', 'photos', 'aso_ebi_orders', 'refunds'):
        assert data[section] == []


def test_export_holds_only_the_hosts_own_data(auth_client, event):
    other = User.objects.create_user(username='other@example.com', email='other@example.com', password='x')
    PlannerClient.objects.create(planner=other, name='Not yours')
    assert auth_client.get('/api/auth/export/').data['planner_clients'] == []


# ── Invitation link ───────────────────────────────────────────

HOST_ONLY = {'phone_number', 'view_count', 'first_viewed_at', 'last_viewed_at', 'whatsapp_sent_at'}


def test_invitation_link_hides_the_phone_number_and_host_figures(guest):
    data = APIClient().get(f'/api/invitations/{guest.id}/').data
    assert data['name'] == 'Bisi'
    assert data['tag'] == 'VIP'  # printed on the guest's own entry pass
    assert not HOST_ONLY & set(data)


def test_rsvp_reply_does_not_reveal_the_phone_number(guest):
    response = APIClient().post(f'/api/invitations/{guest.id}/rsvp/', {'attending': True}, format='json')
    assert response.status_code == 200
    assert 'phone_number' not in response.data


def test_hosts_still_see_their_guests_phone_numbers(auth_client, guest):
    data = auth_client.get(f'/api/invitations/{guest.id}/').data
    assert data['phone_number'] == '+2348012345678'
    assert HOST_ONLY <= set(data)


def test_another_signed_in_person_is_treated_as_the_guest(guest):
    stranger = User.objects.create_user(username='s@example.com', email='s@example.com', password='x')
    api = APIClient()
    api.force_authenticate(user=stranger)
    assert 'phone_number' not in api.get(f'/api/invitations/{guest.id}/').data
