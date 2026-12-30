# WhatsApp through Meta: setup

How to switch automatic WhatsApp sending to Meta's Cloud API. The code is in
`backend/invitations/messaging.py`. Nothing changes until `WHATSAPP_PROVIDER=meta`
is set. SMS always goes through Termii, so the "WhatsApp, then SMS" option also
needs the `TERMII_API_KEY` and `TERMII_SENDER_ID` values.

## 1. In Meta

1. In [Meta Business Suite](https://business.facebook.com/settings), create or
   open the business portfolio and start **business verification**.
2. In the [App Dashboard](https://developers.facebook.com/apps), create an app
   with the "Connect with customers through WhatsApp" use case.
3. Add a phone number that isn't already used on WhatsApp, with "bidden" as the
   display name. Meta reviews the name.
4. Register the number (step 3 below) if its status isn't already "Connected".
5. Create the two templates below in WhatsApp Manager.
6. In Business Settings > System users, create a system user, give it the app
   and the WhatsApp account with full control, and generate a token that never
   expires with `whatsapp_business_messaging` and `whatsapp_business_management`.
   The token on the API Setup page only lasts a day.
7. Switch the app to **Live**. Some webhooks aren't sent in development mode.

**Sending limit:** a new account can message 250 different people per 24 hours,
across all events. Business verification can raise that to 2,000, and it grows
from there with good quality. Past the limit, guests only get the SMS, and only
if the host picked "WhatsApp, then SMS".

## 2. Templates

Create both with **named** variables and the language **English** (`en`). The
variables must be called `name`, `event` and `link`.

### `guest_invite` (category: Marketing)

> Hi {{name}}, you have been invited to {{event}}.
>
> Your personal invitation is here: {{link}}
>
> Open it to see the details and let your host know if you can make it.

Footer: `Sent by bidden for your host`

Meta's guide lists an invitation to a local celebration as marketing, so submit
it that way. A utility template that reads as marketing gets moved anyway.

### `guest_reminder` (category: Utility)

> Hi {{name}}, your RSVP for {{event}} is still open.
>
> Please confirm if you will attend: {{link}}
>
> You are getting this message because you are on the guest list.

Footer: `Sent by bidden for your host`

Meta may still class this as marketing, which costs more per message.

Example values for the review: `Ada`, `Tolu and Ada's wedding`, and a real
invitation link from the live site.

## 3. On the server

Add these to `/app/youareinvited/.env`, but leave `WHATSAPP_PROVIDER` for last:

```
# System user token
META_WHATSAPP_ACCESS_TOKEN=
# From the API Setup page; not the phone number itself
META_WHATSAPP_PHONE_NUMBER_ID=
META_WHATSAPP_TEMPLATE_NAME=guest_invite
META_WHATSAPP_REMINDER_TEMPLATE_NAME=guest_reminder
META_WHATSAPP_TEMPLATE_LANGUAGE=en
# App settings > Basic
META_APP_SECRET=
# Make one up: openssl rand -hex 24
META_WEBHOOK_VERIFY_TOKEN=
```

Then restart, from `/app/youareinvited`:

```bash
docker compose -p youareinvited -f docker-compose.prod.yml up -d
```

Register the number, if step 1.4 needs it. Choose a 6-digit PIN and keep it safe:

```bash
curl "https://graph.facebook.com/v27.0/$PHONE_NUMBER_ID/register" \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"messaging_product": "whatsapp", "pin": "YOUR_PIN"}'
```

## 4. Webhook

Do this after the server has the verify token, because Meta checks it at once.

1. In the app's WhatsApp > Configuration, set the callback URL to
   `https://backend.v0.youare-invited.com/api/messaging/meta/webhook/` (keep the
   last slash) and enter the verify token.
2. Subscribe to the `messages` field. It carries delivery reports too.
3. Check that the WhatsApp account is linked to the app. Use the WhatsApp
   Business Account ID here, not the phone number ID:

   ```bash
   curl "https://graph.facebook.com/v27.0/$WABA_ID/subscribed_apps" -H "Authorization: Bearer $TOKEN"
   ```

   If `data` is empty, send the same request with `-X POST`. Without this link
   the webhook can look fine and still receive nothing.

## 5. Test, then switch

1. When both templates are approved, set `WHATSAPP_PROVIDER=meta` and restart.
2. On a paid test event, send an invitation to your own number.
3. Check that it arrives, and that its message log goes from "sent" to "delivered".
4. Send one to a number that isn't on WhatsApp and check that the SMS arrives.

To go back, set `WHATSAPP_PROVIDER=termii` and restart.

| Error on the message | Meaning |
| --- | --- |
| `Meta 132001` | Template name or language doesn't match an approved template |
| `Meta 131026` | The guest can't get WhatsApp messages; the SMS goes out instead |
| `Meta 131049` | Meta held back a marketing message to this person |
| `Meta 190` | The access token is wrong, expired or revoked |
