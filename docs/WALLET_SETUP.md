# Wallet passes: setup

Guests can add their entry pass to **Apple Wallet** (iPhone, Apple Watch) or
**Google Wallet** (Android). Each wallet stays switched off until its keys are
in the backend's environment. While a wallet is off, the guest page shows no
button for it and its endpoints answer 404. You can turn on one wallet without
the other.

## What the pass shows

- the event name, date and time (Lagos time)
- the guest's name
- table, seat, and how many people the invitation admits ("Admits 2 people")
- on the back: venue and address, a directions link, a link to the invitation
- a QR code with the same check-in link as the guest page QR, so ushers scan it
  the usual way

Whether the guest has checked in is **not** shown on the pass.

## Live updates

When the host changes the guest's name, table, seat or party size, or the
event's name, date, time or venue, a background job (`refresh_wallet_passes`)
updates every pass that changed:

- **Apple:** we send an empty push to each device holding the pass. The device
  then fetches the new pass from our server.
- **Google:** we update the pass through the Google Wallet API.

If Apple or Google can't be reached, the pass stays marked as pending and the
job tries again after 1, 5, 15, 60 and 180 minutes. The next edit to that
guest or event also retries it. Fields the host clears (a seat, the venue) are
removed from Google passes too.

Edits made through bulk tools that skip model saves (`.update()` querysets)
don't trigger a refresh. Saving the invitation or event again does.

---

## Apple Wallet

You need a paid **Apple Developer Program** membership ($99 a year). Use an
Organization account if you can, because guests see the account's name.

### 1. Create a Pass Type ID

1. Go to <https://developer.apple.com/account/resources/identifiers/list/passTypeId>.
2. Click **+** and choose **Pass Type IDs**.
3. Description: `bidden entry pass`. Identifier: `pass.live.bidden.entry`.
4. Click **Register**.

### 2. Create the pass certificate

1. On a Mac, open **Keychain Access**. From the menu, choose **Certificate
   Assistant → Request a Certificate From a Certificate Authority**. Enter your
   email, choose **Saved to disk**, and save the `.certSigningRequest` file.
2. Back on the Pass Type ID page, open `pass.live.bidden.entry`, click
   **Create Certificate**, upload the request file, and download `pass.cer`.
3. Double-click `pass.cer` to add it to Keychain Access.
4. In Keychain Access → **My Certificates**, right-click
   **Pass Type ID: pass.live.bidden.entry** → **Export…**. Save it as
   `pass.p12` and set a strong password.

The certificate lasts one year. Put a reminder in your calendar to renew it
about two weeks before it expires. Passes stop updating when it expires.

### 3. Download Apple's WWDR certificate

Download **Worldwide Developer Relations - G4** from
<https://www.apple.com/certificateauthority/> (`AppleWWDRCAG4.cer`).

### 4. Find your Team ID

It's on <https://developer.apple.com/account> under **Membership details**:
10 characters, for example `AB12CD34EF`.

### 5. Set the environment variables

```bash
base64 -i pass.p12 | tr -d '\n'          # → APPLE_WALLET_CERT_B64
base64 -i AppleWWDRCAG4.cer | tr -d '\n' # → APPLE_WALLET_WWDR_B64
```

| Variable | Value |
| --- | --- |
| `APPLE_WALLET_PASS_TYPE_ID` | `pass.live.bidden.entry` |
| `APPLE_WALLET_TEAM_ID` | your Team ID |
| `APPLE_WALLET_CERT_B64` | base64 of `pass.p12` |
| `APPLE_WALLET_KEY_PASSWORD` | the `.p12` password |
| `APPLE_WALLET_WWDR_B64` | base64 of `AppleWWDRCAG4.cer` |
| `APPLE_WALLET_KEY_B64` | leave empty when using a `.p12` |

If you'd rather use PEM files: put the certificate PEM in
`APPLE_WALLET_CERT_B64` and the private key PEM in `APPLE_WALLET_KEY_B64`.

**Updates need HTTPS.** Wallet updates go to `WALLET_WEB_SERVICE_URL`, which
defaults to `{BACKEND_URL}/api/wallet/apple`. In production that's
`https://api.bidden.live/api/wallet/apple`. If the URL isn't HTTPS, passes
still work but never update.

Restart the backend **and** the worker (`db_worker`), since the worker sends
the pushes.

### 6. Check it

1. Open a guest's invitation in Safari on an iPhone. **Add to Apple Wallet**
   appears under the entry pass. Tap it, then **Add**.
2. As the host, change that guest's table. Within a minute the pass in Wallet
   shows the new table. Pull down on the pass's back to refresh if needed.

If the pass doesn't open, check the backend logs for
`Apple Wallet keys are set but could not be loaded`, which usually means a
wrong password or a mismatched certificate and key.

---

## Google Wallet

Google Wallet is free.

### 1. Get an issuer account

1. Go to the **Google Pay & Wallet Console**: <https://pay.google.com/business/console>.
2. Sign in with the company Google account and create a business profile.
3. Open **Google Wallet API** and accept the terms. Note your **Issuer ID**
   (a long number).

### 2. Create a service account

1. In **Google Cloud Console** (<https://console.cloud.google.com>), create or
   choose a project and enable the **Google Wallet API**.
2. Go to **IAM & Admin → Service Accounts → Create service account**, for
   example `bidden-wallet`. It needs no project roles.
3. Open the account → **Keys → Add key → Create new key → JSON**. Keep the
   downloaded file safe.
4. Back in the Pay & Wallet Console → **Users**, invite the service account's
   email (`…@….iam.gserviceaccount.com`) with the **Developer** role.

### 3. Set the environment variables

```bash
base64 -i bidden-wallet-key.json | tr -d '\n'  # → GOOGLE_WALLET_SERVICE_ACCOUNT_B64
```

| Variable | Value |
| --- | --- |
| `GOOGLE_WALLET_ISSUER_ID` | your Issuer ID |
| `GOOGLE_WALLET_SERVICE_ACCOUNT_B64` | base64 of the JSON key |

The save link only works from the website's own address (`FRONTEND_URL`, for
example `https://bidden.live`).

### 4. Go live

New issuer accounts start in **demo mode**: only users added as testers in the
console can save passes. When the test pass looks right, click **Request
publishing access** in the console. Google reviews it in a few days.

### 5. Check it

1. Open a guest's invitation in Chrome on Android. **Add to Google Wallet**
   appears under the entry pass. Tap it, then **Save**.
2. Change the guest's seat as the host. The Google Wallet pass updates within
   a minute or so.

---

## Endpoints

| Method and path | Who calls it |
| --- | --- |
| `GET /api/invitations/{id}/wallet/apple/` | guest page: downloads the `.pkpass` |
| `GET /api/invitations/{id}/wallet/google/` | guest page: returns `{url}` to the Save to Google Wallet page |
| `POST/DELETE /api/wallet/apple/v1/devices/{device}/registrations/{passType}/{serial}` | Apple Wallet: register or unregister a device |
| `GET /api/wallet/apple/v1/devices/{device}/registrations/{passType}?passesUpdatedSince=` | Apple Wallet: which passes changed |
| `GET /api/wallet/apple/v1/passes/{passType}/{serial}` | Apple Wallet: fetch the latest pass |
| `POST /api/wallet/apple/v1/log` | Apple Wallet: error reports (written to our logs) |

Apple's calls are authenticated with a per-pass token baked into the pass, so
someone who knows a pass's serial number can't register for its updates.
