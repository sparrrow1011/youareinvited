# WhatsApp through Twilio: setup

A stopgap until the direct Meta connection is ready
([META_WHATSAPP_SETUP.md](META_WHATSAPP_SETUP.md)). The code is in
`backend/invitations/messaging.py`. Nothing changes until
`WHATSAPP_PROVIDER=twilio` is set. SMS always goes through Termii, so the
"WhatsApp, then SMS" option also needs `TERMII_API_KEY` and `TERMII_SENDER_ID`.

Twilio adds its own fee per message on top of Meta's, and guests see the name
and number of the Twilio sender.

## 1. In Twilio

1. In the [Twilio Console](https://console.twilio.com), check that the account
   is active, has credit, and lists the WhatsApp sender as online.
2. In the Content Template Builder, create the two templates below. Pick the
   type **Text** and the language **English**, then submit each for WhatsApp
   approval. No Meta developer account is needed.
3. When they are approved, copy each template's SID (it starts with `HX`).

### `guest_invite` (category: Marketing)

> Hi {{1}}, you have been invited to {{2}}.
>
> Your personal invitation is here: {{3}}
>
> Open it to see the details and let your host know if you can make it.

### `guest_reminder` (category: Utility)

> Hi {{1}}, your RSVP for {{2}} is still open.
>
> Please confirm if you will attend: {{3}}
>
> You are getting this message because you are on the guest list.

The numbers must mean guest name, event name and link, in that order. Example
values for the review: `Ada`, `Tolu and Ada's wedding`, and a real invitation
link from the live site. If WhatsApp refuses a template because `{{3}}` is a
whole link, the code needs a small change to send only the end of it.

## 2. On the server

Add these to `/app/youareinvited/.env`:

```
TWILIO_ACCOUNT_SID=
# The account's auth token. Delivery reports are signed with it.
TWILIO_AUTH_TOKEN=
# With the + and country code, no spaces
TWILIO_WHATSAPP_NUMBER=
TWILIO_WHATSAPP_TEMPLATE_SID=
TWILIO_WHATSAPP_REMINDER_TEMPLATE_SID=
# Who to email when the balance is low; separate addresses with commas
ALERT_EMAILS=
# The amount that counts as low, in the account's currency. Default 20
TWILIO_LOW_BALANCE=
```

The scheduler checks the balance every few minutes. One email goes out when it
drops below `TWILIO_LOW_BALANCE`, another when only a quarter of that is left, and
another when it is used up. The last two repeat daily until you top up. Nobody is
told if `ALERT_EMAILS` is empty.

`BACKEND_URL` must be the public https address of the backend
(`https://backend.v0.youare-invited.com`). WhatsApp sending stays off without
it. There is no webhook to set in Twilio: every message carries its own
delivery-report address. Don't change `BACKEND_URL` while messages are going out,
or reports for the ones already sent are refused.

## 3. Test, then switch

1. Set `WHATSAPP_PROVIDER=twilio` and restart, from `/app/youareinvited`:

   ```bash
   docker compose -p youareinvited -f docker-compose.prod.yml up -d
   ```

2. On a paid test event, send an invitation to your own number.
3. Check that it arrives, and that its message log goes from "sent" to
   "delivered". If it stays on "sent", Twilio's error log shows whether its
   delivery reports are being refused.
4. If Termii is set up, send one to a number that isn't on WhatsApp and check
   that the SMS arrives.

To turn it off, set `WHATSAPP_PROVIDER=termii` and restart. To move to Meta, set
`WHATSAPP_PROVIDER=meta` once its setup is done. Delivery reports for messages
already sent through Twilio still arrive if the Twilio values stay in place.

| Error on the message | Meaning |
| --- | --- |
| `Twilio 20003` | The account SID or auth token is wrong |
| `Twilio 63016` | The message didn't use an approved template |
| `Twilio 63024` | The guest's number can't get WhatsApp messages |
