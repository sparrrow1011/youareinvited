"""The app answers on bidden.live and on the old domain at the same time."""
import pytest
from django.conf import settings
from django.http.request import validate_host

WEB_ORIGINS = [
    'https://bidden.live',
    'https://www.bidden.live',
    'https://youare-invited.com',
    'https://www.youare-invited.com',
]


@pytest.mark.parametrize('host', ['api.bidden.live', 'backend.v0.youare-invited.com'])
def test_backend_accepts_host(host):
    assert validate_host(host, settings.ALLOWED_HOSTS)


@pytest.mark.parametrize('origin', WEB_ORIGINS)
@pytest.mark.parametrize('host', ['api.bidden.live', 'backend.v0.youare-invited.com'])
def test_browser_calls_allowed_from_web_origin(client, origin, host):
    response = client.options(
        '/api/auth/login/',
        HTTP_HOST=host,
        HTTP_ORIGIN=origin,
        HTTP_ACCESS_CONTROL_REQUEST_METHOD='POST',
        secure=True,
    )
    assert response.status_code == 200
    assert response['Access-Control-Allow-Origin'] == origin
    assert origin in settings.CSRF_TRUSTED_ORIGINS


@pytest.mark.parametrize('origin', ['https://bidden.live.evil.com', 'https://evil-bidden.live', 'http://bidden.live'])
def test_browser_calls_refused_from_lookalike(client, origin):
    response = client.options(
        '/api/auth/login/',
        HTTP_ORIGIN=origin,
        HTTP_ACCESS_CONTROL_REQUEST_METHOD='POST',
        secure=True,
    )
    assert 'Access-Control-Allow-Origin' not in response
