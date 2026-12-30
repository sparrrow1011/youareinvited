"""The seed command must never touch the live database."""

import pytest
from django.contrib.auth.models import User
from django.core.management import CommandError, call_command

from invitations.models import Event, Invitation

pytestmark = pytest.mark.django_db


@pytest.fixture
def customer(user, monkeypatch):
    monkeypatch.setattr(Invitation, 'generate_qr_code', lambda self: None)
    monkeypatch.setattr(Invitation, 'generate_e_invite', lambda self, **kwargs: None)
    event = Event.objects.create(owner=user, name='Real wedding', date='2027-01-01')
    Invitation.objects.create(event=event, name='Real guest')
    return user


@pytest.mark.parametrize('flush', [True, False])
@pytest.mark.parametrize(('debug', 'production'), [(False, True), (True, True), (False, False)])
def test_refuses_and_changes_nothing(settings, customer, debug, production, flush):
    settings.DEBUG, settings.IS_PRODUCTION = debug, production

    def everything():
        return [sorted(model.objects.values_list('pk', flat=True)) for model in (User, Event, Invitation)]

    before = everything()
    with pytest.raises(CommandError, match='development only'):
        call_command('seed', flush=flush)
    assert everything() == before
    assert customer.pk in before[0] and before[1] and before[2]


def test_still_works_in_development(settings, customer):
    settings.DEBUG, settings.IS_PRODUCTION = True, False
    call_command('seed', flush=True)
    assert not Event.objects.filter(name='Real wedding').exists()
    assert User.objects.filter(email='sara@example.com').exists()
