/* =================================================================
   Crumbwise — Home Baker Order Kit
   script.js

   ┌───────────────────────────────────────────────────────────────┐
   │  CONFIG: edit these values to update the whole site.          │
   │  Price, currency and links are applied everywhere they appear │
   │  (hero, pricing card, FAQ, final CTA, nav button, footer).    │
   └───────────────────────────────────────────────────────────────┘
   ================================================================= */
const CONFIG = {
  productName: "Home Baker Order Kit",
  brandName: "Crumbwise",

  // Price as a number. The currency code is an ISO 4217 code (BDT, USD, GBP, EUR…).
  price: 650,
  currency: "BDT",
  // Locale controls number formatting: "en-BD" → ৳650, "en-US" → $5.99
  locale: "en-BD",
  // Decimal places for all amounts (price + calculator): 0 for taka, 2 for dollars.
  decimals: 0,

  // How "Get the Kit" buttons work:
  //   "manual-bkash" → opens a window with bKash payment steps (no payment gateway needed)
  //   "link"         → sends buyers to checkoutUrl (use once you have a payment gateway link)
  checkoutMode: "manual-bkash",

  // Manual bKash ordering. ⚠️ PLACEHOLDER: replace with your bKash number.
  bkashNumber: "01308310049",
  // "Send Money" for a personal bKash account, "Make Payment" for a merchant account.
  bkashMethod: "Send Money",
  // Shown to buyers as "usually within …". Keep it in line with the Terms (24 hours).
  deliveryTime: "24 hours",

  // ⚠️ PLACEHOLDERS: replace with your real links before launch.
  // Checkout link (only used when checkoutMode is "link"): your payment gateway page.
  checkoutUrl: "https://YOUR-CHECKOUT-LINK.example.com/home-baker-order-kit",
  // Free sample: e.g. a Google Sheets "make a copy" link or a file link.
  sampleDownloadUrl: "https://YOUR-SAMPLE-LINK.example.com/order-tracker-sample",
  // Contact email shown in the FAQ and footer.
  contactEmail: "crumbwise.business@gmail.com",

  // Open checkout / sample links in a new tab?
  openLinksInNewTab: false,
};


/* =================================================================
   Helpers
   ================================================================= */
const $  = (sel, ctx = document) => ctx.querySelector(sel);
const $$ = (sel, ctx = document) => Array.from(ctx.querySelectorAll(sel));

const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** A URL counts as a placeholder if it's empty or still contains "YOUR-" / "example.com". */
function isPlaceholder(url) {
  return !url || /YOUR-|example\.com/i.test(url);
}

/** Format a number as money using CONFIG.locale and CONFIG.currency. */
function formatMoney(value, opts = {}) {
  const digits = Number.isInteger(CONFIG.decimals) ? CONFIG.decimals : 2;
  const base = {
    style: "currency",
    currency: CONFIG.currency,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
    ...opts,
  };
  try {
    // "narrowSymbol" gives $ / ৳ / £ rather than "US$" / "BDT"
    return new Intl.NumberFormat(CONFIG.locale, { ...base, currencyDisplay: "narrowSymbol" }).format(value);
  } catch (err) { /* older browsers: fall through to the default display */ }
  try {
    return new Intl.NumberFormat(CONFIG.locale, base).format(value);
  } catch (err) {
    // Invalid locale/currency: fall back to a plain number
    return `${CONFIG.currency} ${Number(value).toFixed(digits)}`;
  }
}

/** Just the currency symbol for the current config, e.g. "$" or "BDT". */
function currencySymbol() {
  try {
    const part = new Intl.NumberFormat(CONFIG.locale, { style: "currency", currency: CONFIG.currency, currencyDisplay: "narrowSymbol" })
      .formatToParts(0)
      .find((p) => p.type === "currency");
    return part ? part.value : CONFIG.currency;
  } catch (err) {
    return CONFIG.currency;
  }
}


/* =================================================================
   1. Apply CONFIG to the page
   ================================================================= */
function applyConfig() {
  const priceText = formatMoney(CONFIG.price);

  $$("[data-price]").forEach((el) => { el.textContent = priceText; });
  $$("[data-product-name]").forEach((el) => { el.textContent = CONFIG.productName; });
  $$("[data-currency-code]").forEach((el) => { el.textContent = CONFIG.currency; });
  $$("[data-currency-symbol]").forEach((el) => { el.textContent = currencySymbol(); });
  $$("[data-year]").forEach((el) => { el.textContent = new Date().getFullYear(); });
  $$("[data-email-text]").forEach((el) => { el.textContent = CONFIG.contactEmail; });

  // Links
  const links = {
    checkout: CONFIG.checkoutUrl,
    sample: CONFIG.sampleDownloadUrl,
    email: `mailto:${CONFIG.contactEmail}`,
  };

  $$("[data-link]").forEach((el) => {
    const type = el.dataset.link;
    const url = links[type];
    if (!url) return;

    if (type === "email") {
      el.href = url;
      return;
    }

    if (type === "checkout" && CONFIG.checkoutMode === "manual-bkash" && $("#order-dialog")) {
      el.addEventListener("click", (event) => {
        event.preventDefault();
        openOrderDialog();
      });
      return;
    }

    if (isPlaceholder(url)) {
      // Keep the in-page fallback href, but explain on click (useful while building).
      el.addEventListener("click", (event) => {
        event.preventDefault();
        const key = type === "checkout" ? "checkoutUrl" : "sampleDownloadUrl";
        showToast(
          type === "checkout"
            ? `Checkout isn't connected yet. Set <code>${key}</code> in script.js.`
            : `The free sample link isn't set yet. Set <code>${key}</code> in script.js.`
        );
      });
      return;
    }

    el.href = url;
    if (CONFIG.openLinksInNewTab) {
      el.target = "_blank";
      el.rel = "noopener";
    }
  });

  // Structured data (helps search engines show the price). Home page only.
  if (!document.getElementById("pricing")) return;
  const ld = document.createElement("script");
  ld.type = "application/ld+json";
  ld.textContent = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "Product",
    name: CONFIG.productName,
    brand: { "@type": "Brand", name: CONFIG.brandName },
    description:
      "A digital toolkit for home bakers: order tracker, cake pricing calculator, custom cake order form, customer message templates and a beginner setup guide.",
    offers: {
      "@type": "Offer",
      price: CONFIG.price.toFixed(2),
      priceCurrency: CONFIG.currency,
      availability: "https://schema.org/InStock",
      ...(isPlaceholder(CONFIG.checkoutUrl) ? {} : { url: CONFIG.checkoutUrl }),
    },
  });
  document.head.appendChild(ld);
}


/* =================================================================
   2. Toast message (owner-facing notices for placeholder links)
   ================================================================= */
let toastTimer;
function showToast(html) {
  const toast = $("#toast");
  if (!toast) return;
  toast.innerHTML = html;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, 4500);
}


/* =================================================================
   2b. Manual bKash order window
   Shows payment steps and opens a pre-filled email to you. Nothing is
   sent anywhere by the website itself.
   ================================================================= */
function orderEmailHref() {
  const subject = `Order: ${CONFIG.productName}`;
  const body = [
    `Hi ${CONFIG.brandName},`,
    "",
    `I've sent ${formatMoney(CONFIG.price)} by bKash for the ${CONFIG.productName}.`,
    "",
    "bKash Transaction ID (TrxID): ",
    "bKash number I paid from: ",
    "Email to send the kit to: (this email, or write another)",
    "",
    "Thank you!",
  ].join("\n");
  return `mailto:${CONFIG.contactEmail}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

function openOrderDialog() {
  const dialog = $("#order-dialog");
  if (!dialog) return;
  if (typeof dialog.showModal === "function") {
    dialog.showModal();
  } else {
    dialog.setAttribute("open", "");   // very old browsers
  }
  document.body.classList.add("dialog-open");
}

async function copyText(text, button) {
  let ok = false;
  try {
    await navigator.clipboard.writeText(text);
    ok = true;
  } catch (err) {
    // Fallback for browsers without the Clipboard API
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
    area.remove();
  }
  if (button) {
    const label = button.dataset.label || button.textContent;
    button.dataset.label = label;
    button.textContent = ok ? "Copied" : "Copy failed";
    setTimeout(() => { button.textContent = label; }, 1800);
  }
}

function initOrderDialog() {
  const dialog = $("#order-dialog");
  if (!dialog) return;

  $$("[data-bkash-number]", dialog).forEach((el) => { el.textContent = CONFIG.bkashNumber; });
  $$("[data-bkash-method]", dialog).forEach((el) => { el.textContent = CONFIG.bkashMethod; });
  $$("[data-delivery-time]", dialog).forEach((el) => { el.textContent = CONFIG.deliveryTime; });
  $$("[data-order-email]", dialog).forEach((el) => { el.href = orderEmailHref(); });

  // Owner-facing warning while the bKash number is still a placeholder
  const warning = $("[data-bkash-warning]", dialog);
  if (warning) warning.hidden = !/X/i.test(CONFIG.bkashNumber);

  // Copy buttons
  $$("[data-copy]", dialog).forEach((btn) => {
    btn.addEventListener("click", () => {
      const value = btn.dataset.copy === "bkash" ? CONFIG.bkashNumber : CONFIG.contactEmail;
      copyText(value, btn);
    });
  });

  const close = () => {
    if (typeof dialog.close === "function") dialog.close();
    else dialog.removeAttribute("open");
  };
  $$("[data-close]", dialog).forEach((btn) => btn.addEventListener("click", close));

  // Click on the dimmed backdrop closes the window
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) close();
  });
  dialog.addEventListener("close", () => document.body.classList.remove("dialog-open"));
}


/* =================================================================
   3. Header: shadow on scroll + mobile menu
   ================================================================= */
function initHeader() {
  const header = $("#site-header");
  const toggle = $(".nav__toggle");
  const menu = $("#nav-menu");
  if (!header || !toggle || !menu) return;

  // Shadow once the page is scrolled
  const onScroll = () => header.classList.toggle("is-scrolled", window.scrollY > 8);
  onScroll();
  window.addEventListener("scroll", onScroll, { passive: true });

  const mobileQuery = window.matchMedia("(max-width: 960px)");

  function setOpen(open) {
    toggle.setAttribute("aria-expanded", String(open));
    toggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
    menu.classList.toggle("is-open", open);
    document.body.classList.toggle("menu-open", open);
    if (open) {
      const first = $("a", menu);
      if (first) first.focus();
    }
  }

  toggle.addEventListener("click", () => {
    setOpen(toggle.getAttribute("aria-expanded") !== "true");
  });

  // Close when a link inside the menu is clicked
  menu.addEventListener("click", (event) => {
    if (event.target.closest("a") && mobileQuery.matches) setOpen(false);
  });

  // Close with Escape and return focus to the toggle
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && menu.classList.contains("is-open")) {
      setOpen(false);
      toggle.focus();
    }
  });

  // Close when clicking outside the header
  document.addEventListener("click", (event) => {
    if (menu.classList.contains("is-open") && !header.contains(event.target)) setOpen(false);
  });

  // Reset when resizing up to desktop
  mobileQuery.addEventListener("change", (e) => { if (!e.matches) setOpen(false); });
}


/* =================================================================
   4. Active navigation link based on the section in view
   ================================================================= */
function initActiveNav() {
  const links = $$(".nav__link");
  const map = new Map();
  links.forEach((link) => {
    const id = link.getAttribute("href").slice(1);
    const section = document.getElementById(id);
    if (section) map.set(section, link);
  });
  if (!("IntersectionObserver" in window) || !map.size) return;

  // Sections that aren't in the nav map to the closest nav item
  const aliases = { problems: "home", preview: "included", sample: "pricing" };
  Object.entries(aliases).forEach(([sectionId, navId]) => {
    const section = document.getElementById(sectionId);
    const link = links.find((l) => l.getAttribute("href") === `#${navId}`);
    if (section && link) map.set(section, link);
  });

  const setActive = (link) => {
    links.forEach((l) => {
      const active = l === link;
      l.classList.toggle("is-active", active);
      if (active) l.setAttribute("aria-current", "true");
      else l.removeAttribute("aria-current");
    });
  };

  // A section is "current" when it crosses a line ~35% down the viewport
  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) setActive(map.get(entry.target));
      });
    },
    { rootMargin: "-35% 0px -60% 0px" }
  );
  map.forEach((_, section) => observer.observe(section));

  // Clear the highlight when we reach the final CTA / footer
  const finalCta = $(".final-cta");
  if (finalCta) {
    new IntersectionObserver(
      ([entry]) => { if (entry.isIntersecting) setActive(null); },
      { rootMargin: "-35% 0px -60% 0px" }
    ).observe(finalCta);
  }
}


/* =================================================================
   5. FAQ accordion
   ================================================================= */
function initAccordion() {
  $$(".accordion__trigger").forEach((trigger) => {
    const panel = document.getElementById(trigger.getAttribute("aria-controls"));
    if (!panel) return;

    trigger.addEventListener("click", () => {
      const open = trigger.getAttribute("aria-expanded") !== "true";
      trigger.setAttribute("aria-expanded", String(open));
      panel.classList.toggle("is-open", open);
    });
  });
}


/* =================================================================
   6. Product preview tabs (WAI-ARIA tabs pattern)
   ================================================================= */
function initTabs() {
  const tablist = $('[role="tablist"]');
  if (!tablist) return;
  const tabs = $$('[role="tab"]', tablist);

  function select(tab, setFocus = true) {
    tabs.forEach((t) => {
      const selected = t === tab;
      t.setAttribute("aria-selected", String(selected));
      t.tabIndex = selected ? 0 : -1;
      const panel = document.getElementById(t.getAttribute("aria-controls"));
      if (panel) panel.hidden = !selected;
    });
    if (setFocus) tab.focus();
    // Keep the active tab visible when the tab bar scrolls (mobile)
    tab.scrollIntoView({ block: "nearest", inline: "nearest", behavior: prefersReducedMotion ? "auto" : "smooth" });
  }

  tabs.forEach((tab, i) => {
    tab.addEventListener("click", () => select(tab, false));
    tab.addEventListener("keydown", (event) => {
      let next;
      if (event.key === "ArrowRight") next = tabs[(i + 1) % tabs.length];
      else if (event.key === "ArrowLeft") next = tabs[(i - 1 + tabs.length) % tabs.length];
      else if (event.key === "Home") next = tabs[0];
      else if (event.key === "End") next = tabs[tabs.length - 1];
      if (next) {
        event.preventDefault();
        select(next);
      }
    });
  });
}


/* =================================================================
   7. Cake cost calculator demo (runs locally — nothing is stored)
   ================================================================= */
function initCalculator() {
  const form = $("#calc-form");
  if (!form) return;

  const num = (name) => {
    const v = parseFloat(form.elements[name].value);
    return Number.isFinite(v) && v > 0 ? v : 0;
  };
  const out = (id, value) => { const el = document.getElementById(id); if (el) el.textContent = formatMoney(value); };

  function update() {
    const ingredients = num("ingredients");
    const packaging = num("packaging");
    const labour = num("hours") * num("rate");
    const extras = num("extras");
    const markup = num("markup");

    const cost = ingredients + packaging + labour + extras;
    const profit = cost * (markup / 100);
    const price = cost + profit;

    out("out-ingredients", ingredients);
    out("out-packaging", packaging);
    out("out-labour", labour);
    out("out-extras", extras);
    out("out-cost", cost);
    out("out-profit", profit);
    out("out-price", price);
    $("#calc-markup-out").textContent = `${markup}%`;
  }

  form.addEventListener("input", update);
  form.addEventListener("submit", (e) => e.preventDefault());
  update();
}


/* =================================================================
   8. Scroll-reveal animations (subtle, respects reduced motion)
   ================================================================= */
function initReveal() {
  const items = $$(".reveal");
  if (prefersReducedMotion || !("IntersectionObserver" in window)) {
    items.forEach((el) => el.classList.add("is-visible"));
    return;
  }

  const observer = new IntersectionObserver(
    (entries, obs) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        // Small stagger for siblings in the same grid
        const siblings = $$(".reveal", entry.target.parentElement);
        const index = Math.max(0, siblings.indexOf(entry.target));
        entry.target.style.transitionDelay = `${Math.min(index, 5) * 60}ms`;
        entry.target.classList.add("is-visible");
        obs.unobserve(entry.target);
      });
    },
    { rootMargin: "0px 0px -8% 0px", threshold: 0.08 }
  );
  items.forEach((el) => observer.observe(el));
}


/* =================================================================
   Init
   ================================================================= */
document.addEventListener("DOMContentLoaded", () => {
  applyConfig();
  initOrderDialog();
  initHeader();
  initActiveNav();
  initAccordion();
  initTabs();
  initCalculator();
  initReveal();
});
