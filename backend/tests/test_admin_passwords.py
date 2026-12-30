"""The code is public, so no account may start with a password written in it."""

from importlib import import_module
from io import StringIO

import pytest
from django.apps import apps
from django.contrib.auth.models import User
from django.core.management import call_command

from invitations.models import Invitation

pytestmark = pytest.mark.django_db

ADMIN = 'admin@youareinvited.com'
backfill = import_module('invitations.migrations.0006_backfill_default_event').create_default_event_and_backfill


@pytest.fixture(autouse=True)
def clean(monkeypatch, settings):
    settings.DEBUG, settings.IS_PRODUCTION = True, False  # seed only runs in development
    for name in ('SEED_ADMIN_EMAIL', 'SEED_ADMIN_PASSWORD', 'SEED_ORGANIZER_PASSWORD'):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setattr(Invitation, 'generate_qr_code', lambda self: None)
    monkeypatch.setattr(Invitation, 'generate_e_invite', lambda self, **kwargs: None)
    User.objects.filter(email=ADMIN).delete()  # the migration made one


def seed():
    out = StringIO()
    call_command('seed', stdout=out)
    return out.getvalue()


def test_migration_admin_cannot_sign_in_without_a_chosen_password():
    backfill(apps, None)
    admin = User.objects.get(email=ADMIN)
    assert admin.is_superuser and not admin.has_usable_password()


def test_migration_uses_the_chosen_password(monkeypatch):
    monkeypatch.setenv('SEED_ADMIN_PASSWORD', 'chosen-for-test')
    backfill(apps, None)
    assert User.objects.get(email=ADMIN).check_password('chosen-for-test')


@pytest.mark.parametrize('migrated', [True, False])
def test_seed_makes_random_passwords_and_prints_them(migrated):
    if migrated:
        backfill(apps, None)  # a fresh install: the admin exists but has no password
    out = seed()
    password = out.split('Password: ')[1].split()[0]
    assert User.objects.get(email=ADMIN).check_password(password)
    organizer_password = out.split('new ones: ')[1].split('):')[0]
    assert User.objects.get(email='sara@example.com').check_password(organizer_password)
    assert password != organizer_password


def test_seed_leaves_an_existing_admin_password_alone(monkeypatch):
    User.objects.create_superuser(ADMIN, ADMIN, 'already-set')
    assert '(unchanged)' in seed()
    assert User.objects.get(email=ADMIN).check_password('already-set')

    monkeypatch.setenv('SEED_ADMIN_PASSWORD', 'chosen-for-test')
    seed()
    assert User.objects.get(email=ADMIN).check_password('chosen-for-test')
