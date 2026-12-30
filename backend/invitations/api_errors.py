"""
One error shape for /api/v1/ (roadmap 3.1).

Every /api/v1/ response with a 4xx or 5xx status is rendered as

    {"detail": "Readable message", "code": "machine_code", "fields": {"name": ["..."]}}

`fields` is only present for form errors (400). Any other keys a view returned
(for example `limit` or `upgrade_url`) are kept alongside. The website's /api/
responses are left exactly as the views return them.
"""

from __future__ import annotations

from rest_framework.renderers import JSONRenderer

V1_PREFIX = '/api/v1/'

DEFAULT_CODES = {
    400: 'invalid',
    401: 'not_authenticated',
    402: 'payment_required',
    403: 'permission_denied',
    404: 'not_found',
    405: 'method_not_allowed',
    409: 'conflict',
    413: 'too_large',
    415: 'unsupported_media_type',
    429: 'throttled',
}

DEFAULT_MESSAGES = {
    400: 'Please check the details and try again.',
    401: 'Please sign in.',
    402: 'This needs a paid plan.',
    403: 'You do not have permission to do this.',
    404: 'Not found.',
    409: 'This conflicts with the current state. Refresh and try again.',
    429: 'Too many requests. Please wait a moment.',
}

MESSAGE_KEYS = ('detail', 'error', 'message')
RESERVED_KEYS = (*MESSAGE_KEYS, 'code', 'non_field_errors')


def _first_text(value):
    if isinstance(value, (list, tuple)):
        return _first_text(value[0]) if value else None
    if isinstance(value, dict):
        return _first_text(next(iter(value.values()), None))
    return None if value is None else value


def _messages(value) -> list[str]:
    if isinstance(value, (list, tuple)):
        out = []
        for item in value:
            out.extend(_messages(item))
        return out
    if isinstance(value, dict):
        return _messages(list(value.values()))
    return [str(value)]


def default_code(status: int) -> str:
    if status >= 500:
        return 'server_error'
    return DEFAULT_CODES.get(status, 'error')


def normalize_error(data, status: int) -> dict:
    detail = None
    code = None
    fields: dict[str, list[str]] = {}
    extra: dict = {}

    if isinstance(data, dict):
        for key in MESSAGE_KEYS:
            if data.get(key) not in (None, '', [], {}):
                detail = _first_text(data[key])
                break
        if detail is None and data.get('non_field_errors'):
            detail = _first_text(data['non_field_errors'])
        code = data.get('code')
        for key, value in data.items():
            if key in RESERVED_KEYS:
                continue
            if status == 400 and isinstance(value, (str, list, tuple, dict)):
                fields[key] = _messages(value)
            else:
                extra[key] = value
    elif isinstance(data, (list, tuple)):
        detail = _first_text(data)
    elif data not in (None, ''):
        detail = data

    if code is None:
        code = getattr(detail, 'code', None)  # DRF's ErrorDetail carries one
    # A form error's own code ("required", "blank") describes one field, not the request.
    if code is None or (fields and detail is None):
        code = default_code(status)
    if detail is None and fields:
        name, messages = next(iter(fields.items()))
        detail = f'{name}: {messages[0]}' if messages else DEFAULT_MESSAGES[400]
    if detail is None:
        detail = DEFAULT_MESSAGES.get(status, 'Something went wrong.' if status >= 500 else 'Request failed.')

    body = {**extra, 'detail': str(detail), 'code': str(code)}
    if fields:
        body['fields'] = fields
    return body


def is_v1(request) -> bool:
    return bool(request is not None and request.path.startswith(V1_PREFIX))


class BiddenJSONRenderer(JSONRenderer):
    def render(self, data, accepted_media_type=None, renderer_context=None):
        context = renderer_context or {}
        response = context.get('response')
        if response is not None and response.status_code >= 400 and is_v1(context.get('request')):
            data = normalize_error(data, response.status_code)
        return super().render(data, accepted_media_type, renderer_context)
