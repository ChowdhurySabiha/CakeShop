# Crumbwise — Home Baker Order Kit

Storefront website for **Home Baker Order Kit**, a digital toolkit for home bakers
(order tracker, cake pricing calculator, custom cake order form, customer message
templates and a beginner setup guide).

It is a plain static site: **HTML + CSS + vanilla JavaScript**. There is no build step,
no framework, no backend and no database, and it collects no customer data.

```
/
├── index.html      # The whole landing page (all sections)
├── styles.css      # Design tokens at the top, then components and sections
├── script.js       # CONFIG (price, links, email) + all interactions
├── privacy.html    # Placeholder: replace with your real policy
├── terms.html      # Placeholder: replace with your real terms
├── 404.html        # Shown by Cloudflare for unknown URLs
├── _headers        # Security and caching headers (applied by Cloudflare)
├── wrangler.jsonc  # Cloudflare Workers config: serve this folder as a static site
├── .assetsignore   # Files Cloudflare should not publish
└── assets/
    ├── favicon.svg
    └── og-image.png   # 1200×630 image used when the link is shared
```

---

## 1. Change the price, links and email (one place)

Open `script.js`. The `CONFIG` object at the top controls everything:

```js
const CONFIG = {
  productName: "Home Baker Order Kit",
  brandName: "Crumbwise",
  price: 650,
  currency: "BDT",          // ISO code: BDT, USD, GBP, EUR…
  locale: "en-BD",          // number formatting ("en-US" for dollars)
  decimals: 0,              // 0 for taka (৳650), 2 for dollars ($5.99)
  checkoutMode: "manual-bkash", // or "link" once you have a payment gateway
  bkashNumber: "01XXXXXXXXX",   // your bKash number
  bkashMethod: "Send Money",    // "Make Payment" for a merchant account
  deliveryTime: "24 hours",
  checkoutUrl: "https://YOUR-CHECKOUT-LINK.example.com/home-baker-order-kit",
  sampleDownloadUrl: "https://YOUR-SAMPLE-LINK.example.com/order-tracker-sample",
  contactEmail: "crumbwise.business@gmail.com",
  openLinksInNewTab: false,
};
```

- **Price** updates the hero, pricing card, FAQ and final CTA automatically.
  It also sets the currency used in the cost-calculator demo. To sell in dollars instead, use
  `price: 5.99, currency: "USD", locale: "en-US", decimals: 2`.
- The amounts inside the product previews (sample orders) are written in taka directly in
  `index.html`. Change them there if you switch currency.
- **Ordering (manual bKash, current setup):** with `checkoutMode: "manual-bkash"`, every
  "Get the Kit" button opens an order window: send the price to `bkashNumber` by bKash, then tap
  "Email your TrxID", which opens a pre-filled email to `contactEmail`. You check the payment
  and email the kit. The site itself collects nothing. A yellow note appears in the window
  while `bkashNumber` is still the placeholder.
- **checkoutUrl** (used when `checkoutMode` is `"link"`): paste your product link from a digital-product platform
  (for example Gumroad, Lemon Squeezy or Payhip; pick one that supports your country
  and payout method). Every "Get the Kit" button uses it.
- **sampleDownloadUrl**: paste a link to your free sample (for example a Google Sheets
  "make a copy" link, `https://docs.google.com/spreadsheets/d/FILE_ID/copy`).
- While a link still contains `YOUR-` or `example.com`, clicking the button shows a small
  notice instead of going anywhere, so you can't accidentally publish a broken link.

> The page also contains `৳650` written in the HTML as a no-JavaScript fallback. JavaScript
> overwrites it with your CONFIG value, so you don't need to edit it.

## 2. Before you publish: checklist

- [x] `contactEmail` set in `script.js`.
- [x] `bkashNumber` set in `script.js` (personal account, Send Money).
- [ ] Set `sampleDownloadUrl` in `script.js`.
- [x] Live at https://purple-wood-5303.chowdhurysabihaoyshe.workers.dev/ (set in the `<head>` of `index.html`: canonical, `og:url`,
      `og:image`, `twitter:image`). Update all four if you move to a custom domain.
- [ ] Replace the placeholder text in `privacy.html` and `terms.html`.
- [ ] Update the product previews once the real templates are final (they're HTML/CSS
      mockups in `index.html` inside the `#preview` section).

## 3. Run it locally

You only need a browser. Either double-click `index.html`, or (better, so links
behave like a real server) run a tiny local server from the project folder:

```bash
python3 -m http.server 8080
```

Then open http://localhost:8080. If you have Node.js instead of Python:

```bash
npx serve .
```

## 4. Deploy for free on Cloudflare

Cloudflare's dashboard now creates a **Worker** for Git-connected sites. `wrangler.jsonc`
tells it to serve this folder as a static website (with `404.html` for unknown pages), and
`.assetsignore` keeps `README.md`, config and git files from being published.

**Live site:** https://purple-wood-5303.chowdhurysabihaoyshe.workers.dev (Worker `purple-wood-5303`).

**Auto-deploy from GitHub (every merge to `main` goes live)**

1. On GitHub, make sure the **Cloudflare Workers and Pages** app is installed on the
   `ChowdhurySabiha` account with access to `CakeShop` (https://github.com/settings/installations).
2. Cloudflare dashboard → **Workers & Pages** → open `purple-wood-5303` → **Settings → Build** →
   connect the Git repository `ChowdhurySabiha/CakeShop`, branch `main`.
3. Build settings:
   - **Build command:** leave empty
   - **Deploy command:** `npx wrangler deploy` (the default)
   - **Root directory:** `/`
4. The Worker name must match `"name"` in `wrangler.jsonc` (currently `purple-wood-5303`).
   If you rename the Worker or create a new one, change it there too.

**Without Git:** **Create application → Upload your static files**, then drag in the project
folder (with `index.html` at the top level). Updates mean uploading again.

**Command line:**

```bash
npx wrangler deploy
```

`_headers` (security and caching headers) is applied automatically.

## 5. Planning a Bangladesh edition and an international edition

The site is written so a second edition is mostly a copy-and-edit job:

- Price, currency and locale are in `CONFIG` (e.g. `price: 650, currency: "BDT", locale: "en-BD"`).
  The cost-calculator demo uses the same currency automatically.
- Easiest approach: copy `index.html` → `bd/index.html`, adjust wording and examples
  (bKash/Nagad payment reminders, local occasions, sample prices in the mockups), and give
  that page its own small `CONFIG` override, or a copy of `script.js` with different values.
- Mockup amounts inside the previews are written as plain text in `index.html`,
  so you can localise them per edition.

## 6. Design system quick reference (`styles.css`)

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
