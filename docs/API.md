# bidden API

The website and the phone apps use the same API. This page covers what an app
developer needs to know beyond the endpoint list.

## Two addresses, one API

| Address | Used by | Notes |
|---|---|---|
| `https://backend.v0.youare-invited.com/api/v1/` | phone apps | versioned; one error shape; documented |
| `https://backend.v0.youare-invited.com/api/` | the website | same views; error bodies left as each view returns them |

New apps always use `/api/v1/`. If a change ever has to break v1, it goes into
`/api/v2/` and v1 keeps working until old app builds are gone.

The admin panel's `/api/superadmin/` endpoints are not part of v1.

## Endpoint list

The full schema (OpenAPI 3) is at `/api/v1/schema/`, and a browsable version
is at `/api/v1/docs/`.

- In production both are for bidden staff. Sign in at `/admin/` first, or send a staff user's bearer token.
- On a local server (`DEBUG=True`) both are open.

## Signing in

```
POST /api/v1/auth/login/
X-Bidden-Client: app
{"email": "...", "password": "..."}

→ 200 {"access": "...", "refresh": "...", "is_staff": false}
```

`register`, `google` and `verify-email` return the same `access` and `refresh`
pair. Send `X-Bidden-Client: app` (or `"client": "app"` in the body) on every
sign-in so the session gets the app's longer lifetime.

| Token | Lasts | Use |
|---|---|---|
| access | 1 hour | `Authorization: Bearer <access>` on every call |
| refresh (app) | 60 days from its last use | swap for a new pair |
| refresh (website) | 14 days from its last use | the same |

### Renewing

```
POST /api/v1/auth/refresh/
{"refresh": "..."}

→ 200 {"access": "...", "refresh": "..."}
```

- **Every refresh returns a new refresh token, and the old one stops working.** Save the new one before anything else.
- If two requests on the same device both need to renew, let one renew and have the other wait for its result. Sending the same refresh token twice signs the device out.
- Renew a little before the access token's `exp` claim runs out. Also renew once when a call returns `401`, then retry that call.
- If the refresh call itself returns `401`, the session is over. Show the sign-in screen.

A session stays alive as long as the app is opened at least once every 60 days.

### Signing out

```
POST /api/v1/auth/logout/   {"refresh": "..."}         this device only
POST /api/v1/auth/logout/   {"everywhere": true}       every device
```

Changing the password (`PATCH /api/v1/auth/settings/` with `current_password`
and `new_password`) also signs out every device. The response carries a fresh
pair under `tokens` for the device that made the change.

When a session has been ended elsewhere, calls return `401` with code
`session_ended`.

## Errors

Every `/api/v1/` error (any 4xx or 5xx status) has the same shape:

```json
{
  "detail": "Readable message to show the user",
  "code": "machine_code",
  "fields": {"title": ["This field is required."]}
}
```

- `detail` is always a string that is safe to show.
- `code` is stable. Branch on it, not on `detail`.
- `fields` only appears on `400` form errors. It maps each field to its messages.
- Some errors add their own keys, such as a limit or an upgrade link. They sit next to `detail`.

Common codes:

| Status | code |
|---|---|
| 400 | `invalid` |
| 401 | `not_authenticated`, `token_not_valid`, `session_ended`, `user_inactive` |
| 402 | `payment_required` |
| 403 | `permission_denied` |
| 404 | `not_found` |
| 409 | `conflict` |
| 429 | `throttled` |
| 5xx | `server_error` |

## App config

```
GET /api/v1/app/config/        (no sign-in needed)

→ {
  "api_version": 1,
  "min_app_version": "1.0.0",
  "latest_app_version": "1.0.0",
  "store_urls": {"android": "...", "ios": "..."},
  "features": {"payments": true, "host_payments_online": false}
}
```

Call it on launch:

- If the app is older than `min_app_version`, block use and link to the store.
- If it is older than `latest_app_version`, suggest updating.

Server settings: `APP_MIN_VERSION`, `APP_LATEST_VERSION`,
`APP_ANDROID_STORE_URL`, `APP_IOS_STORE_URL`.

## Rate limits

Calls without a sign-in (logins, sign-ups, guest pages) are limited to 10 a
minute per IP address. Ushers on one venue Wi-Fi share an IP address, so stagger
their sign-ins or sign them in before the event. `app/config/` is not limited.
