import pytest

IMMEDIATE_TASKS = {'default': {'BACKEND': 'django_tasks.backends.immediate.ImmediateBackend'}}
DATABASE_TASKS = {'default': {'BACKEND': 'django_tasks.backends.database.DatabaseBackend'}}


@pytest.fixture(autouse=True)
def run_jobs_inline(settings):
    """Run background jobs inline by default. Tests of the queue itself use DATABASE_TASKS."""
    settings.TASKS = IMMEDIATE_TASKS


@pytest.fixture(autouse=True)
def no_live_whatsapp(settings):
    """Keep a developer's own .env from pointing tests at the real Twilio or Meta."""
    settings.WHATSAPP_PROVIDER = 'termii'

from django.contrib.auth.models import User


@pytest.fixture
def user(db):
    u = User.objects.create_user(
        username='testuser@example.com',
        email='testuser@example.com',
        password='testpassword123'
    )
    return u


@pytest.fixture
def other_user(db):
    u = User.objects.create_user(
        username='other@example.com',
        email='other@example.com',
        password='testpassword123'
    )
    return u


@pytest.fixture
def api_client():
    from rest_framework.test import APIClient
    return APIClient()


@pytest.fixture
def auth_client(api_client, user):
    api_client.force_authenticate(user=user)
    return api_client
