# Product Roadmap — Nigeria Launch

_Last updated: 26 December 2026_

**Goal:** make it easy for Nigerian hosts and planners to run an event from first invite to the last guest through the gate, and get paid for it. Web first; a native app follows once the core is solid.

**Launch market:** Lagos first, then Abuja.

**Strategy in one line:** sell to planners, build for hosts, use every guest page as marketing.

---

## Contents

1. [Who we serve](#1-who-we-serve)
2. [What makes Nigeria different](#2-what-makes-nigeria-different)
3. [Business model](#3-business-model)
4. [Feature audit: keep, change, add](#4-feature-audit-keep-change-add)
5. [Foundations: build these first](#5-foundations-build-these-first)
6. [Phased roadmap](#6-phased-roadmap)
7. [Go to market](#7-go-to-market)
8. [Metrics](#8-metrics)
9. [Risks](#9-risks)
10. [Open questions](#10-open-questions)

---

## 1. Who we serve

| | **Hosts** (couples, parents, families) | **Planners** (event planners, venues, corporate) |
| --- | --- | --- |
| How often | Once or twice a year | Every week |
| Price sensitivity | Low for one big event | Higher, because it's a business cost |
| What they want | Beautiful invites, no stress, no gate crashers | Speed, many events, a team, their own brand |
| How they pay | Per event | Monthly subscription |

**Who else uses the product**

- **Guests.** They never install anything and never log in. They open a link, RSVP, and show a QR code at the gate.
- **Ushers and security.** They scan guests at the gate, often on a weak network.
- **Co-hosts.** Family reps, aso-ebi coordinators and planners who help the host.

---

## 2. What makes Nigeria different

| Reality | What it means for the product |
| --- | --- |
| Large guest lists, often 300–1,000+ | CSV import, fast search, counts per table and per gate |
| Gate crashers ("no IV, no entry") | **QR gate check-in is the main selling point.** Lead the marketing with it |
| Aso-ebi (coordinated fabric) | Track colours, sizes, payments and collection. Nobody does this well today |
| Cash gifts and spraying | Digital gifts collected through the guest page, with a fee for us |
| One wedding = introduction + trad + white wedding + after-party | Group several events under one celebration |
| Planners and family committees run things | Co-hosts with roles from Phase 1, not later |
| WhatsApp is the main channel | WhatsApp first, SMS as backup |
| Cheap Android phones, patchy data | Light guest page; gate scanning that works offline |
| Printed IVs still matter | Printable cards with the guest's QR code |
| Bank transfer is the main way people pay | Paystack (transfer, card, USSD), priced in naira |
| Data protection law (NDPA) | Consent and a privacy notice for guest phone numbers |

---

## 3. Business model

### Pricing (starting guesses to test with real customers)

| Plan | For | What's included |
| --- | --- | --- |
| **Free** | Small birthdays, trying it out | 1 event, about 50 guests, watermarked invites, host sends WhatsApp messages by hand |
| **Per event** (tiers by guest count, e.g. 200 / 500 / 1,000+) | Weddings, big parties | No watermark, automatic WhatsApp/SMS sending, reminders, gate check-in with several gates, photo gallery, co-hosts |
| **Planner** (monthly) | Event planners, venues | Unlimited events, team members, own branding, hand events over to clients |
| **Transaction fees** | Everyone | Small % on digital gifts and aso-ebi collected in the app |

**Principles**

- Charge when value is clear: the paywall appears before invites go out, not at signup.
- Price in naira and review prices every quarter because of inflation.
- Include the cost of every WhatsApp and SMS message in the tier price.
- Transaction fees on gifts and aso-ebi may end up bigger than plan revenue.

### Payment provider

**Paystack** first, with Flutterwave as a fallback.

- Checkout covers transfer, card and USSD.
- Paystack confirms each payment by calling our backend (a webhook), and that call unlocks the event.
- Split payments or dedicated virtual accounts handle money we collect for hosts (gifts, aso-ebi).

---

## 4. Feature audit: keep, change, add

Phase tags: **P1** launch-ready · **P2** Nigerian features · **P3** native app.

### 4.1 Already built: keep as is

| Feature | Notes |
| --- | --- |
| Personal invite image + QR code per guest | Core feature; works |
| Custom invite artwork with QR, name and tag placement (zone editor) | Planners with their own designers love this |
| CSV guest import with downloadable template | Essential for large lists |
| Guest list filters (RSVP, opened, checked in), bulk delete, invite preview | Works |
| RSVP form: attending, party size, meal, allergies, parking, hotel, note | Works |
| Itinerary, venue + Google Maps, parking/hotel/travel notes | Works |
| Analytics (opens, shares, arrivals, tags, event comparison) + CSV export | Works |
| Google sign-in, email verification, account data export and delete | Works; the data controls help with NDPA |
| Brand name and logo on guest pages | Planner selling point |
| Photo gallery: guests upload by scanning a venue QR; organizer downloads all | Works; becomes part of the paid tier |
| Admin panel: platform stats, users, events, plan switching | Keep; add payments in P2 |

### 4.2 Built, but must change

| Today | Problem | Change to | Phase |
| --- | --- | --- | --- |
| Plan stored on the **account** (`UserProfile.plan`); Pro features switched on by hand (`Event.features`) | Hosts pay per event; manual switching doesn't scale | Paid tier stored **on each event** (guest limit, watermark, gallery, auto-send), unlocked automatically by payment | P1 |
| Watermark depends on the account plan | Same problem | Watermark depends on whether that event is paid | P1 |
| "Pro feature — contact us" banner; Billing section in Settings is empty | Customers can't pay | **Upgrade** button → Paystack checkout; purchase history in Settings | P1 |
| **One owner per event** (`Event.owner`), and every permission check assumes it | Planners, family reps and ushers need access | Event members with roles: owner, co-host, planner, usher | P1 |
| Gate check-in: online only, one shared PIN link, yes/no per invite | Venue networks drop; big events have several gates; one invite often covers 3–4 people | Works offline and syncs later; several gates; **arrivals counted per party** ("2 of 4 arrived"); count per table; name per usher | P1 |
| Two guest pages: `/invitation/<id>` (old) and `/invite/<id>` (current) | Confusing; double maintenance | One page, light enough for cheap Android, with the wedding hashtag and a "Create your own" link | P1 |
| Bulk WhatsApp: Pro sends through Twilio (charged in dollars); Free opens wa.me links | Naira cost swings; no backup channel; no reminders | Meta WhatsApp Cloud API or a local provider; **SMS backup through Termii**; scheduled reminders | P1 |
| Phone numbers stored in local format (e.g. `8060681740`) | Breaks automatic sending | Store numbers in international format (`+234…`); convert local entries automatically | P1 |
| Email verification blocks opening and managing existing events | Extra drop-off | Only block **sending invites** until verified | P1 |
| Dashboard repeats the same three numbers in four places | Doesn't help anyone manage an event | **Event home screen with a checklist and next step** | P1 |
| "YouAreInvited" still appears in the app | Brand confusion | Finish the rename to **bidden** before launch | P1 |
| Gift links are external URLs only | Money leaves the platform; no revenue | Keep links, and add in-app gifts through Paystack | P2 |
| Themes: wedding and birthday only | Doesn't match local occasions | Add trad engagement, owambe, naming ceremony, church thanksgiving, remembrance/burial | P2 |
| Each event stands alone | A wedding is 3–4 events | Optional **celebration** that groups events; shared guest pool, separate lists | P2 |

### 4.3 Missing: must add

| Feature | Why | Phase |
| --- | --- | --- |
| **Paystack checkout + payment webhook** | No revenue without it | P1 |
| **Background job system** (e.g. Celery or RQ with Redis) | Reminders, bulk sends, invite image generation and webhooks can't all run inside a web request | P1 |
| **Automatic RSVP reminders** ("38 guests haven't opened") | The biggest "manage it easily" win | P1 |
| **Event home checklist** | Guides the host step by step to a ready event | P1 |
| Track signups that came from guest pages | Measures the cheapest marketing channel | P1 |
| Guest data consent and privacy notice (NDPA) | We store thousands of phone numbers | P1 |
| **Aso-ebi**: colours, sizes, prices, payment status, collection list | A real pain point; fee revenue | P2 |
| **Digital gifts**: guests pay through the guest page; payouts to the host; thank-you list | Big money flow; fee revenue. Needs host identity checks and payout handling | P2 |
| Printable IV cards with QR codes (PDF, print partners later) | Many families still want paper | P2 |
| Planner workspace: many clients, hand events over to the client | Planners are the sales channel | P2 |
| Admin: payments, refunds and payouts view | Needed to run the business | P2 |
| **Usher app (Android first)**: offline scanning, counts synced across gates | Where native clearly beats web | P3 |
| Host/planner app: live arrivals, push alerts for RSVPs and aso-ebi | Event-day confidence | P3 |

---

## 5. Foundations: build these first

Three changes unlock almost everything else. Building them early keeps later features small; skipping them means patching around them forever.

1. **Plans on events, paid through Paystack.** How we make money. Also the base for the per-event guest limits, watermark and feature unlocks.
2. **Event members with roles.** Co-hosts, ushers, aso-ebi coordinators and the planner workspace all depend on it. It touches every permission check that currently filters by `owner=request.user`.
3. **Background job system.** Reminders, SMS, gifts, payment webhooks and offline sync all depend on it.

---

## 6. Phased roadmap

Effort is a rough estimate for one full-stack developer, to be refined once each item is broken into tasks.

### Phase 1 — Launch-ready for Lagos (about 10–11 weeks)

| # | Item | Depends on | Effort |
| --- | --- | --- | --- |
| 1.1 | Background job system | — | 1 week |
| 1.2 | Per-event plans + Paystack checkout + webhook + purchase history | 1.1 | 2 weeks |
| 1.3 | Event members and roles (owner, co-host, planner, usher) | — | 1.5 weeks |
| 1.4 | Phone numbers in international format + WhatsApp provider switch + Termii SMS | 1.1 | 1 week |
| 1.5 | Automatic RSVP reminders | 1.1, 1.4 | 0.5 week |
| 1.6 | Gate check-in: offline mode, party counts, several gates, usher names | 1.3 | 1.5 weeks |
| 1.7 | One light guest page (retire `/invitation/`), hashtag, "Create your own" link, signup tracking | — | 1 week |
| 1.8 | Event home checklist (replaces the current dashboard layout) | 1.2, 1.3 | 1 week |
| 1.9 | Loosen the email verification lock; NDPA consent and privacy notice | — | 0.5 week |
| 1.10 | Finish the bidden rename across the app | — | 0.5 week |

**Done when:** a Lagos host can sign up, pay in naira, invite 500 guests by WhatsApp/SMS, get reminders sent automatically, add a planner and ushers, and run the gate offline.

### Phase 2 — Nigerian features (about 13 weeks)

| # | Item | Depends on | Effort |
| --- | --- | --- | --- |
| 2.1 | Celebrations that group several events | 1.3 | 1.5 weeks |
| 2.2 | Aso-ebi module (options, orders, payments, collection list) | 1.2, 1.3 | 3 weeks |
| 2.3 | Digital gifts (collection, host payouts, thank-you list) | 1.2 | 3 weeks |
| 2.4 | Nigerian themes (trad, owambe, naming, thanksgiving, remembrance) | — | 1.5 weeks |
| 2.5 | Printable IV cards (PDF with QR) | — | 1 week |
| 2.6 | Planner workspace + planner subscription | 1.2, 1.3 | 2 weeks |
| 2.7 | Admin: payments, refunds, payouts | 1.2 | 1 week |

**Done when:** a planner runs several clients' celebrations, and hosts collect aso-ebi and gifts through the product.

### Phase 3 — Native app, Android first (about 10–11 weeks)

| # | Item | Depends on | Effort |
| --- | --- | --- | --- |
| 3.1 | Tidy the API so web and app share it cleanly | Phase 1 | 1.5 weeks |
| 3.2 | Usher app: offline scanning, counts synced across gates | 1.6, 3.1 | 4 weeks |
| 3.3 | Host/planner app: live arrivals, push alerts, quick guest edits | 3.1 | 5 weeks |

Stack: Expo / React Native on the existing Django API. Guests stay on the web link and never need the app.

---

## 7. Go to market

- **Planner partner programme.** Give the first 20–30 Lagos planners free Pro access in exchange for using it at real events and giving feedback.
- **Instagram first.** Show "gate crashers stopped" stories, real check-in footage and planner testimonials.
- **Partnerships** with venues, decorators and aso-ebi sellers who touch many events.
- **One or two well-known weddings** for visibility.
- **Every guest page is an advert:** "Planning an event? Create yours."
- **Referral offer:** invite a friend, get your next event free.

---

## 8. Metrics

| Metric | Definition |
| --- | --- |
| Activation | Events that send at least one invite |
| RSVP rate | RSVPs ÷ invites sent, per event |
| Gate usage | Events that check in at least one guest at the gate |
| Paid conversion | Paid events ÷ events with invites sent |
| Guest-page signups | Signups that came from a guest page |
| Planner retention | Planners still creating events after 3 months |
| Transaction volume | Naira collected through gifts and aso-ebi |

---

## 9. Risks

| Risk | Mitigation |
| --- | --- |
| WhatsApp sending is charged in dollars; the naira weakens | Meta Cloud API or a local provider; message costs built into tier prices |
| SMS blocked by DND rules | Use transactional SMS routes through a local provider (Termii) |
| Heavy dependence on WhatsApp | SMS backup; the guest page works from any link |
| Seasonal demand (wedding season, December) | Planner subscriptions smooth revenue |
| Handling other people's money (gifts, aso-ebi) | Paystack split payments/subaccounts, host identity checks, clear payout terms |
| Venue network failure on event day | Offline gate check-in with later sync |
| Data protection (NDPA) | Consent at collection, privacy notice, export and delete tools |

---

## 10. Open questions

- Which Lagos planners or venues can we bring on as launch partners?
- Final naira prices for each tier. Validate with 10–15 planners before launch.
- Do we take the gift and aso-ebi fee from the host, the guest, or split it?
- Meta WhatsApp Cloud API directly, or a local WhatsApp provider?
- How long do we keep guest data after an event?
