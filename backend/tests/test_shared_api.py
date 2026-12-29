"""Roadmap 3.1: one API for the website and the phone apps."""

from datetime import timedelta

import pytest
from django.core.cache import cache
from django.urls import Resolver404, resolve
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import AccessToken, RefreshToken

from invitations.api_docs import StaffOrDebug
from invitations.api_errors import normalize_error

PASSWORD = 'testpassword123'


@pytest.fixture(autouse=True)
def fresh_throttle():
    cache.clear()
    yield
    cache.clear()


def login(http, user, prefix="/api", **extra):
    response = http.post(f"{prefix}/auth/login/", {"email": user.email, "password": PASSWORD, **extra}, format="json")
    assert response.status_code == 200, response.content
    return response.json()


def bearer(access):
    client = APIClient()
    client.credentials(HTTP_AUTHORIZATION=f'Bearer {access}')
    return client


def lifetime_days(refresh):
    token = RefreshToken(refresh, verify=False)
    return round((token['exp'] - token['iat']) / 86400)


# Versioning

@pytest.mark.django_db
def test_v1_and_api_serve_the_same_views(api_client, user):
    tokens = login(api_client, user, prefix='/api/v1')
    client = bearer(tokens['access'])
    old = client.get('/api/events/')
    new = client.get('/api/v1/events/')
    assert old.status_code == new.status_code == 200
    assert old.json() == new.json()
    assert client.get('/api/v1/auth/me/').json()['email'] == user.email


@pytest.mark.django_db
def test_superadmin_routes_stay_off_v1(api_client, user):
    user.is_staff = user.is_superuser = True
    user.save()
    client = bearer(login(api_client, user)['access'])
    assert client.get('/api/superadmin/stats/').status_code == 200
    with pytest.raises(Resolver404):
        resolve('/api/v1/superadmin/stats/')


# Sessions

@pytest.mark.django_db
def test_website_sign_in_lasts_14_days_and_app_60(api_client, user):
    web = login(api_client, user)
    app = login(api_client, user, client='app')
    assert lifetime_days(web['refresh']) == 14
    assert lifetime_days(app['refresh']) == 60

    header = APIClient().post(
        '/api/v1/auth/login/', {'email': user.email, 'password': PASSWORD}, format='json',
        HTTP_X_BIDDEN_CLIENT='app',
    ).json()
    assert lifetime_days(header['refresh']) == 60
    assert AccessToken(app['access'])['client'] == 'app'


@pytest.mark.django_db
def test_refresh_rotates_and_retires_the_old_token(api_client, user):
    first = login(api_client, user)['refresh']
    response = api_client.post('/api/auth/refresh/', {'refresh': first}, format='json')
    assert response.status_code == 200
    second = response.json()
    assert second['refresh'] != first
    assert bearer(second['access']).get('/api/auth/me/').status_code == 200

    reused = api_client.post('/api/auth/refresh/', {'refresh': first}, format='json')
    assert reused.status_code == 401
    assert api_client.post('/api/auth/refresh/', {'refresh': second['refresh']}, format='json').status_code == 200


@pytest.mark.django_db
def test_app_refresh_keeps_its_60_days(api_client, user):
    app = login(api_client, user, prefix='/api/v1', client='app')
    rotated = api_client.post('/api/v1/auth/refresh/', {'refresh': app['refresh']}, format='json').json()
    assert lifetime_days(rotated['refresh']) == 60
    web = login(api_client, user)
    rotated_web = api_client.post('/api/auth/refresh/', {'refresh': web['refresh']}, format='json').json()
    assert lifetime_days(rotated_web['refresh']) == 14


@pytest.mark.django_db
def test_sign_out_everywhere_ends_every_token(api_client, user):
    phone = login(api_client, user, client='app')
    laptop = login(api_client, user)

    response = bearer(laptop['access']).post('/api/auth/logout/', {'everywhere': True}, format='json')
    assert response.status_code == 200

    for tokens in (phone, laptop):
        assert bearer(tokens['access']).get('/api/auth/me/').status_code == 401
        assert api_client.post('/api/auth/refresh/', {'refresh': tokens['refresh']}, format='json').status_code == 401

    again = login(api_client, user)
    assert bearer(again['access']).get('/api/auth/me/').status_code == 200


@pytest.mark.django_db
def test_password_change_signs_out_other_devices_and_returns_new_tokens(api_client, user):
    phone = login(api_client, user, client='app')
    laptop = login(api_client, user)

    response = bearer(laptop['access']).patch('/api/auth/settings/', {
        'current_password': PASSWORD,
        'new_password': 'NewPass#12345',
    }, format='json')
    assert response.status_code == 200
    fresh = response.json()['tokens']

    assert bearer(phone['access']).get('/api/auth/me/').status_code == 401
    assert api_client.post('/api/auth/refresh/', {'refresh': phone['refresh']}, format='json').status_code == 401
    assert bearer(laptop['access']).get('/api/auth/me/').status_code == 401
    assert bearer(fresh['access']).get('/api/auth/me/').status_code == 200
    assert lifetime_days(fresh['refresh']) == 14


@pytest.mark.django_db
def test_settings_change_without_password_keeps_sessions(api_client, user):
    tokens = login(api_client, user)
    response = bearer(tokens['access']).patch('/api/auth/settings/', {'brand_name': 'Studio'}, format='json')
    assert response.status_code == 200
    assert 'tokens' not in response.json()
    assert bearer(tokens['access']).get('/api/auth/me/').status_code == 200


@pytest.mark.django_db
def test_tokens_from_before_session_versions_still_work(user):
    legacy = RefreshToken.for_user(user)  # no `sv` claim, as issued before 3.1
    assert bearer(str(legacy.access_token)).get('/api/auth/me/').status_code == 200


@pytest.mark.django_db
def test_logout_ignores_someone_elses_refresh_token(api_client, user, other_user):
    mine = login(api_client, user)
    theirs = login(api_client, other_user)
    bearer(mine['access']).post('/api/auth/logout/', {'refresh': theirs['refresh']}, format='json')
    assert api_client.post('/api/auth/refresh/', {'refresh': theirs['refresh']}, format='json').status_code == 200


@pytest.mark.django_db
def test_refresh_refused_for_deactivated_account(api_client, user):
    tokens = login(api_client, user)
    user.is_active = False
    user.save()
    response = api_client.post('/api/v1/auth/refresh/', {'refresh': tokens['refresh']}, format='json')
    assert response.status_code == 401
    assert response.json()['code'] == 'user_inactive'


# Error format

@pytest.mark.django_db
def test_v1_errors_share_one_shape(api_client, user):
    unauthenticated = api_client.get('/api/v1/events/')
    assert unauthenticated.status_code == 401
    assert unauthenticated.json() == {
        'detail': 'Authentication credentials were not provided.',
        'code': 'not_authenticated',
    }

    bad_login = api_client.post('/api/v1/auth/login/', {'email': user.email, 'password': 'wrong'}, format='json')
    assert bad_login.status_code == 401
    assert bad_login.json() == {'detail': 'Invalid email or password.', 'code': 'not_authenticated'}

    client = bearer(login(api_client, user)['access'])
    missing = client.get('/api/v1/events/00000000-0000-0000-0000-000000000000/')
    assert missing.status_code == 404
    assert missing.json()['code'] == 'not_found'

    form = client.post('/api/v1/events/', {}, format='json')
    assert form.status_code == 400
    body = form.json()
    assert body['code'] == 'invalid'
    assert 'title' in body['fields'] or body['fields']
    assert isinstance(body['detail'], str)


@pytest.mark.django_db
def test_website_errors_are_unchanged(api_client):
    response = api_client.get('/api/events/')
    assert response.status_code == 401
    assert response.json() == {'detail': 'Authentication credentials were not provided.'}


@pytest.mark.django_db
def test_expired_session_error_has_its_own_code(api_client, user):
    tokens = login(api_client, user)
    bearer(tokens['access']).post('/api/auth/logout/', {'everywhere': True}, format='json')
    response = bearer(tokens['access']).get('/api/v1/auth/me/')
    assert response.status_code == 401
    assert response.json()['code'] == 'session_ended'


def test_normalize_error_cases():
    assert normalize_error({'error': 'Event is full.', 'limit': 5}, 409) == {
        'limit': 5, 'detail': 'Event is full.', 'code': 'conflict',
    }
    assert normalize_error({'name': ['This field is required.']}, 400) == {
        'detail': 'name: This field is required.', 'code': 'invalid',
        'fields': {'name': ['This field is required.']},
    }
    assert normalize_error({'non_field_errors': ['Dates clash.']}, 400) == {
        'detail': 'Dates clash.', 'code': 'invalid',
    }
    assert normalize_error(['Only one.'], 400) == {'detail': 'Only one.', 'code': 'invalid'}
    assert normalize_error(None, 500) == {'detail': 'Something went wrong.', 'code': 'server_error'}
    assert normalize_error({'detail': 'Upgrade.', 'code': 'plan_required'}, 402) == {
        'detail': 'Upgrade.', 'code': 'plan_required',
    }


# Docs and app config

@pytest.mark.django_db
def test_api_docs_are_staff_only_in_production(api_client, user, settings):
    settings.DEBUG = False
    assert api_client.get('/api/v1/schema/').status_code == 401
    client = bearer(login(api_client, user)['access'])
    assert client.get('/api/v1/schema/').status_code == 403
    user.is_staff = True
    user.save()
    assert client.get('/api/v1/schema/').status_code == 200
    # The Swagger page is HTML; its permission is checked here without rendering it.
    assert resolve('/api/v1/docs/').func.view_class.permission_classes == [StaffOrDebug]


@pytest.mark.django_db
def test_api_docs_open_on_a_debug_server(api_client, settings):
    settings.DEBUG = True
    response = api_client.get('/api/v1/schema/', HTTP_ACCEPT='application/vnd.oai.openapi+json')
    assert response.status_code == 200


@pytest.mark.django_db
def test_schema_documents_v1_paths_only(user, settings):
    settings.DEBUG = True
    response = APIClient().get('/api/v1/schema/', HTTP_ACCEPT='application/vnd.oai.openapi+json')
    assert response.status_code == 200
    paths = response.json()['paths']
    assert '/api/v1/events/' in paths
    assert '/api/v1/auth/refresh/' in paths
    assert '/api/v1/app/config/' in paths
    assert all(path.startswith('/api/v1/') for path in paths)
    assert not any(path.startswith(('/api/v1/schema', '/api/v1/docs')) for path in paths)


@pytest.mark.django_db
def test_app_config(api_client, settings):
    settings.APP_MIN_VERSION = '1.2.0'
    settings.APP_LATEST_VERSION = '1.4.0'
    settings.PAYSTACK_SECRET_KEY = ''
    settings.HOST_PAYMENTS_ONLINE = False
    response = api_client.get('/api/v1/app/config/')
    assert response.status_code == 200
    assert response.json() == {
        'api_version': 1,
        'min_app_version': '1.2.0',
        'latest_app_version': '1.4.0',
        'store_urls': {'android': settings.APP_ANDROID_STORE_URL, 'ios': settings.APP_IOS_STORE_URL},
        'features': {'payments': False, 'host_payments_online': False},
    }


def test_refresh_lifetimes_come_from_settings(settings):
    assert settings.SIMPLE_JWT['REFRESH_TOKEN_LIFETIME'] == timedelta(days=14)
    assert settings.APP_REFRESH_TOKEN_LIFETIME == timedelta(days=60)
    assert settings.SIMPLE_JWT['ROTATE_REFRESH_TOKENS'] is True
