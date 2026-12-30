"""Erasing guests' details once their event is long past."""
from datetime import date, timedelta
from io import StringIO

import pytest
from django.core.management import call_command
from django.core.management.base import CommandError
from django.utils import timezone

from invitations.models import (
    AsoEbi, AsoEbiOrder, Celebration, CelebrationGuest, Event, Gift, GiftPage, Invitation, MessageLog,
)
from invitations.retention import erase_old_guest_details, months_before

PHONE = '+2348060681740'


@pytest.fixture(autouse=True)
def no_images(monkeypatch):
    monkeypatch.setattr(Invitation, 'generate_qr_code', lambda self: None)
    monkeypatch.setattr(Invitation, 'generate_e_invite', lambda self, **kwargs: None)


def make_event(user, days_ago, **extra):
    return Event.objects.create(
        owner=user, name='Party', date=timezone.localdate() - timedelta(days=days_ago), **extra,
    )


def add_guest(event, **extra):
    guest = Invitation.objects.create(
        event=event, name='Bisi', phone_number=PHONE, meal_preference='Jollof', allergies='Peanuts',
        allergies_consent_at=timezone.now(), rsvp_note='Hi', needs_parking=True, rsvp_attending=True, **extra,
    )
    MessageLog.objects.create(event=event, invitation=guest, channel='sms', provider='termii', to=PHONE)
    return guest


def test_months_before():
    assert months_before(date(2026, 12, 29), 6) == date(2026, 6, 29)
    assert months_before(date(2026, 8, 31), 6) == date(2026, 2, 28)
    assert months_before(date(2026, 3, 15), 15) == date(2024, 12, 15)


@pytest.mark.django_db
def test_erases_only_old_events(user):
    old, recent = add_guest(make_event(user, 200)), add_guest(make_event(user, 100))
    counts = erase_old_guest_details(6)
    assert counts['invitations'] == 1 and counts['messages'] == 1
    old.refresh_from_db()
    recent.refresh_from_db()
    assert old.phone_number is None and old.allergies_consent_at is None
    assert (old.meal_preference, old.allergies, old.rsvp_note, old.needs_parking) == ('', '', '', False)
    assert (old.name, old.rsvp_attending) == ('Bisi', True)
    assert MessageLog.objects.get(invitation=old).to == ''
    assert (recent.phone_number, recent.allergies) == (PHONE, 'Peanuts')
    assert sum(erase_old_guest_details(6).values()) == 0  # nothing left to do


@pytest.mark.django_db
def test_celebration_waits_for_its_last_event(user):
    celebration = Celebration.objects.create(owner=user, name='Wedding')
    Celebration.objects.filter(pk=celebration.pk).update(created_at=timezone.now() - timedelta(days=400))
    shared = CelebrationGuest.objects.create(celebration=celebration, name='Bisi', phone_number=PHONE)
    first = add_guest(make_event(user, 300, celebration=celebration), celebration_guest=shared)
    last = make_event(user, 100, celebration=celebration)
    erase_old_guest_details(6)
    first.refresh_from_db()
    shared.refresh_from_db()
    assert first.phone_number == shared.phone_number == PHONE

    Event.objects.filter(pk=last.pk).update(date=timezone.localdate() - timedelta(days=250))
    erase_old_guest_details(6)
    first.refresh_from_db()
    shared.refresh_from_db()
    assert first.phone_number is None and shared.phone_number == ''


@pytest.mark.django_db
def test_gift_and_order_contacts_go_but_the_money_record_stays(user):
    event = make_event(user, 200)
    gift = Gift.objects.create(
        gift_page=GiftPage.objects.create(event=event), giver_name='Bisi', giver_phone=PHONE,
        giver_email='b@example.com', message='Congrats', amount_kobo=500000,
    )
    order = AsoEbiOrder.objects.create(
        aso_ebi=AsoEbi.objects.create(event=event), buyer_name='Bisi', buyer_phone=PHONE, note='Size 12',
        subtotal_kobo=100000,
    )
    erase_old_guest_details(6)
    gift.refresh_from_db()
    order.refresh_from_db()
    assert (gift.giver_phone, gift.giver_email) == ('', '')
    assert (gift.giver_name, gift.message, gift.amount_kobo) == ('Bisi', 'Congrats', 500000)
    assert (order.buyer_phone, order.note, order.buyer_name) == ('', '', 'Bisi')


@pytest.mark.django_db
def test_off_unless_set_and_scheduler_runs_it(user, settings):
    guest = add_guest(make_event(user, 400))
    call_command('send_due_reminders', stdout=StringIO())
    guest.refresh_from_db()
    assert guest.phone_number == PHONE

    settings.GUEST_DATA_RETENTION_MONTHS = 6
    call_command('send_due_reminders', stdout=StringIO())
    guest.refresh_from_db()
    assert guest.phone_number is None


@pytest.mark.django_db
def test_dry_run_changes_nothing(user):
    guest = add_guest(make_event(user, 400))
    out = StringIO()
    call_command('erase_old_guest_details', '--months', '6', '--dry-run', stdout=out)
    assert 'Would erase' in out.getvalue() and '1 invitations' in out.getvalue()
    guest.refresh_from_db()
    assert guest.phone_number == PHONE
    with pytest.raises(CommandError):
        call_command('erase_old_guest_details')
