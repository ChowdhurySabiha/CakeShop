# Crumbwise — Home Baker Order Kit

Website and members' area for the **Home Baker Order Kit**, a monthly subscription for home
bakers. The landing page is public. Members subscribe with their email, get a link to create
their account, and then use the tools online:

- **Order Tracker**: orders, dashboard, calendar (busy days), statuses you can rename.
- **Pricing Calculator**: ingredient prices, hourly rate, overhead, markup and delivery charges set
  once; price a cake from its recipe, save cakes to reuse, copy a price message for the customer,
  and turn a price into an order (or set an existing order's total).
- **Order Form**: each baker gets a public link (`/order/<their-bakery>`) that customers fill
  in. Requests land in the baker's orders as "Enquiry". Customers can add up to 3 JPG/PNG design
  photos: resized in the browser (longest side 1600px, JPEG, under 1 MB), checked by their first
  bytes on the server, stored in D1 (`order_photos`) and shown only to the baker who owns the
  order. Photos are deleted with their order; at most 100 a day per bakery.
  While the members' area is open, the browser tab shows how many form requests are waiting
  for a quote, e.g. "(2) Mitu's Cakes | Crumbwise". It checks `/api/orders/new-count` every
  3 minutes (about 480 small requests a day per open tab; the Workers free plan allows 100,000).
- **Message Templates**: replies for each step of an order and for trickier moments, in English
  and Bangla (`assets/message-templates.js`). From an order, "Message customer" fills in the
  customer's name, cake, date, price, advance, balance and the baker's bKash details, then copies
  it or opens WhatsApp. Bakers can edit the built-in templates (and reset them) or write their own.
- **Setup Guide** (`#guide`): a checklist that ticks itself off where it can (saved cake, bKash
  number, first order) with the rest ticked by hand, a walkthrough of one order from enquiry to
  thank-you, how to use each tool, ways to customise, and adding Crumbwise to a phone's home
  screen. A "Getting started" card on the dashboard shows progress until it's done or hidden.

First month free (no payment details needed), then ৳650/month. The free month is once per
email: sign-up and account deletion record a SHA-256 fingerprint of the email in `used_trials`
(never the email itself), and a new account with a fingerprint already there starts with its
free month used, so it opens on the Subscription page. When a payment is due, the
account pauses: the member can log in but only sees the Subscription page, their order form
stops accepting requests, and their data is kept.

Built with **plain HTML/CSS/JS** plus one **Cloudflare Worker** (`src/worker.js`) and a
**Cloudflare D1** database. No framework, no build step. Everything fits in Cloudflare's free plan.

```
/
├── index.html, styles.css, script.js   # Public landing page
├── terms.html, privacy.html, 404.html
├── subscribe.html            # Step 1: email → sign-up link
├── create-account.html       # Step 2: name, bakery, password (from the emailed link)
├── login.html, forgot-password.html, reset-password.html
├── app/index.html            # Members' area (dashboard, orders, calendar, form, settings, subscription)
├── admin/index.html          # Admin area (dashboard, members, payments); see "Admin" below
├── order.html                # Public order form, served at /order/<slug>
├── assets/
│   ├── auth.js               # Logic for the account pages
│   ├── app.js, app.css       # Members' area (app.css also styles the admin area)
│   ├── admin.js              # Admin area
│   └── order-form.js         # Public order form
├── src/worker.js             # API: accounts, sessions, billing, orders, settings, public form
├── migrations/               # Database tables (applied in order on each deploy)
├── wrangler.jsonc            # Worker + D1 + settings (price, trial length, test mode)
├── _headers                  # Security and caching headers
└── .assetsignore             # Files that must not be published (src, migrations, README…)
```

---

## 1. Settings (`wrangler.jsonc` → `vars`)

| Name | Default | Meaning |
| --- | --- | --- |
| `PRICE_BDT` | `"650"` | Monthly price in taka |
| `TRIAL_DAYS` | `"30"` | Length of the free first month |
| `TEST_MODE` | `"true"` | Shows sign-up links on screen when no email key is set, and, **only while bKash payments are off**, a **"Pay ৳650 (test)"** button that extends access 30 days without real money |
| `MAIL_FROM`, `MAIL_FROM_NAME` | `crumbwise.business@gmail.com`, `Crumbwise` | Sender of account emails |

> **Warning:** while `TEST_MODE` is `"true"` and bKash payments are off, anyone can "pay" for
> free with the test button. Switching bKash payments on in the admin area removes that button.
> Keep `TEST_MODE` on until Brevo is set up, or sign-up links can't be delivered.

Secret (set in the dashboard, never in the repo): `BREVO_API_KEY`. See section 4.

The landing page price text is still set in `script.js` (`CONFIG.price`). Keep it the same as
`PRICE_BDT`.

## 2. Run it locally

You need Node.js.

```bash
npx wrangler d1 migrations apply crumbwise-db --local
```

```bash
npx wrangler dev
```

Open http://localhost:8787. With no `BREVO_API_KEY` and `TEST_MODE` on, the subscribe page
shows the sign-up link on screen instead of emailing it.

To test emails locally, put `BREVO_API_KEY=...` in a `.dev.vars` file (it's git-ignored).

## 3. Deploy on Cloudflare (one-time setup)

**Live site:** https://purple-wood-5303.chowdhurysabihaoyshe.workers.dev (Worker `purple-wood-5303`,
auto-deploys from `main` with Workers Builds).

1. **Create the database:** Cloudflare dashboard → **Storage & Databases → D1 → Create** →
   name it `crumbwise-db`. Its **Database ID** goes in `wrangler.jsonc`
   (`database_id`). Done: `3d149b38-60dd-476b-bb57-07afef9b1b19`.
2. **Create the tables automatically on each deploy:** Workers & Pages → `purple-wood-5303` →
   **Settings → Build** → set the **Deploy command** to:

   ```bash
   npx wrangler d1 migrations apply crumbwise-db --remote && npx wrangler deploy
   ```

   (Or paste `migrations/0001_init.sql` into the D1 database's **Console** once.)
3. **Email (optional, see section 4):** Worker → **Settings → Variables and Secrets** →
   add a **Secret** named `BREVO_API_KEY`.
4. Merge to `main`. Workers Builds applies migrations and deploys.

## 4. Sending emails with Brevo (free plan, no domain needed)

1. Create a free account at brevo.com.
2. **Senders, Domains & Dedicated IPs → Senders → Add a sender** →
   `crumbwise.business@gmail.com`, then click the confirmation link Brevo emails you.
3. **SMTP & API → API Keys → Generate a new API key**. Save it as the `BREVO_API_KEY`
   secret (section 3, step 3).

Emails sent from a Gmail address through another service can land in spam. A custom domain
later (with Brevo's domain authentication) fixes this; then change `MAIL_FROM`.

If no key is set and `TEST_MODE` is `"false"`, subscribing shows an error, because there'd be
no way to deliver the link.

## 5. Admin

The admin area is at `/admin/`. It shows members, their subscription status, payments and
earnings. It deliberately can't show members' orders, customers or order form answers.

From a member's page you can:
- **Record a payment** received outside the website (for example bKash Send Money). It adds the
  months paid to their access and counts towards your earnings. Test payments are never counted.
- **Stop access**: logs them out, blocks logging in and closes their order form. Their data is
  kept. **Restore access** undoes it.
- **Make password reset link**: a one-hour link you can send them (for example on WhatsApp),
  useful while emails aren't set up.

**bKash payments (manual):** in **Settings**, add your bKash number, choose Personal (members
use Send Money) or Merchant (members use Payment), and tick **Accept bKash payments**.
Members then see your number on their Subscription page, pay from their bKash app and submit
the Transaction ID (TrxID) and the number they paid from. Each one appears under **Payments →
bKash payments to check** (and on the dashboard). Find the TrxID in your bKash app, then
**Confirm** (you can correct the amount or months) or **Reject** with a reason the member sees.
While you check, the member keeps access for up to 3 days, unless a payment of theirs was
rejected in the last 60 days. A TrxID can only be used once. Automatic bKash checkout (the
bKash payment gateway API) can be added later, once a merchant account with API access is approved.

**Make yourself the admin (one time):**
1. Sign up on the live site (`/subscribe`) with the email you want to use as admin.
   Use a different email from any bakery account.
2. Cloudflare dashboard → **Storage & databases → D1 → crumbwise-db → Console**, run
   (with your email):

   ```sql
   UPDATE users SET role = 'admin' WHERE email = 'you@example.com';
   ```
3. Log out and log in again. You'll go straight to `/admin/`.

Admins don't need a subscription and aren't counted as members.

## 6. Before taking real payments: checklist

- [x] D1 database created and its ID in `wrangler.jsonc`.
- [ ] Deploy command applies migrations.
- [ ] Brevo sender confirmed and `BREVO_API_KEY` set.
- [ ] bKash number added and **Accept bKash payments** switched on in admin Settings
      (this removes the test payment button).
- [ ] `TEST_MODE` set to `"false"` once Brevo is set up.
- [ ] Automatic bKash checkout / Visa — not built yet.
- [ ] Review `terms.html` (refund wording in section 6) and `privacy.html`.

## 7. Planning a Bangladesh edition and an international edition

The site is written so a second edition is mostly a copy-and-edit job:

- Price, currency and locale are in `CONFIG` (e.g. `price: 650, currency: "BDT", locale: "en-BD"`).
  The cost-calculator demo uses the same currency automatically.
- Easiest approach: copy `index.html` → `bd/index.html`, adjust wording and examples
  (bKash/Nagad payment reminders, local occasions, sample prices in the mockups), and give
  that page its own small `CONFIG` override, or a copy of `script.js` with different values.
- Mockup amounts inside the previews are written as plain text in `index.html`,
  so you can localise them per edition.

## 8. Design system quick reference (`styles.css`)

| Token | Use |
| --- | --- |
| `--bg`, `--bg-tint`, `--surface` | Cream page, alternate sections, cards |
| `--ink`, `--ink-2` | Main and secondary text (both pass WCAG AA on all backgrounds) |
| `--cocoa`, `--cocoa-deep` | Primary buttons, dark sections |
| `--blush`, `--rose` | Soft accent background, accent text |
| `.btn--primary / --secondary / --ghost / --light` | Button styles |
| `.chip--enquiry … --delivered` | Order status colours used in all mockups |
| `.section`, `.section--tint`, `.section-head`, `.container` | Layout |

Icons are a small inline SVG sprite from [Lucide](https://lucide.dev) (ISC licence) at the top
of `index.html`, so no icon library is downloaded.
Fonts: Fraunces + DM Sans from Google Fonts (free).
