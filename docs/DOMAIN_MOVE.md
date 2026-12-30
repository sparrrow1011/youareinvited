# Moving to bidden.live

The code works on both domains. Until step 4, it still prints the old one.

Status on 2026-12-29: steps 1 and 2 are done, except forwarding support@bidden.live. `api.bidden.live` answers "Bad Request (400)" until this code is deployed.

| | Old (keep running) | New |
|---|---|---|
| Web app | www.youare-invited.com | bidden.live (www redirects to it) |
| Backend | backend.v0.youare-invited.com | api.bidden.live |
| Admin | admin.v0proc.youare-invited.com | admin.bidden.live |
| Email | support@ / noreply@youare-invited.com | support@ / noreply@bidden.live |

Keep youare-invited.com renewed. Sent invitations and QR codes point to it.

## 1. DNS (Namecheap)

- Vercel web project: add `bidden.live` and `www.bidden.live`. Vercel admin project: add `admin.bidden.live`. Copy the records Vercel shows into Namecheap.
- Add an A record: `api` → `178.128.164.135`.
- Forward `support@bidden.live` to your inbox.
- Turn on auto-renew for both domains.

## 2. Backend certificate (droplet)

Wait until `dig +short api.bidden.live` prints the droplet's address, then run this on the droplet. It leaves the old domain's config alone.

```bash
cp /app/youareinvited/nginx/backend-bidden.conf /etc/nginx/sites-available/bidden-backend
ln -sf /etc/nginx/sites-available/bidden-backend /etc/nginx/sites-enabled/bidden-backend
nginx -t && systemctl reload nginx
certbot --nginx -d api.bidden.live --redirect
```

## 3. Google sign-in

In Google Cloud, add `https://bidden.live` and `https://www.bidden.live` to the OAuth client's authorised JavaScript origins. Keep the old ones.

Now test on bidden.live: sign up, sign in, Google sign-in, open an invite, scan a QR code.

## 4. Switch (not on an event day)

Everyone signs in again on the new domain, and gate phones lose their saved offline data.

1. Vercel web project, production variables, then redeploy:
   - `NEXT_PUBLIC_SITE_URL=https://bidden.live`
   - `NEXT_PUBLIC_SUPPORT_EMAIL=support@bidden.live`
   - `BACKEND_URL=https://api.bidden.live`
   - `NEXT_PUBLIC_API_URL=https://api.bidden.live/api`
2. Vercel admin project, then redeploy: `BACKEND_URL=https://api.bidden.live`
3. Droplet `/app/youareinvited/.env`, then `docker compose -f docker-compose.prod.yml up -d`:
   - `FRONTEND_URL=https://bidden.live` (new invite links, QR codes, payment returns)
   - `BACKEND_URL=https://api.bidden.live`
   - `DEFAULT_FROM_EMAIL=noreply@bidden.live` (verify bidden.live in Resend first)
   - `SUPER_ADMIN_ORIGIN=https://admin.bidden.live`, if it is set today
4. Vercel web project: make `bidden.live` the main domain. Set `www.bidden.live`, `youare-invited.com` and `www.youare-invited.com` to redirect (308) to it.
5. Open an old invite link and scan an old QR code. Both should land on the same page on bidden.live.
6. Add bidden.live to Google Search Console and submit `https://bidden.live/sitemap.xml`.

New Paystack, Termii and Meta webhooks should use `https://api.bidden.live`.

## Undo

Remove the redirects in 4.4, put the old values back in 4.1 to 4.3, and redeploy.
