/**
 * Crumbwise Worker
 *
 * Serves the static website (index.html, styles.css, ...) and adds the
 * members' area API under /api/*. Data lives in a Cloudflare D1 database
 * bound as env.DB.
 *
 * Settings (wrangler.jsonc "vars", or secrets in the Cloudflare dashboard):
 *   PRICE_BDT      monthly price after the free month (650)
 *   TRIAL_DAYS     length of the free month (30)
 *   TEST_MODE      "true" shows a pretend "Pay" button instead of a real gateway
 *   MAIL_FROM      sender address for emails (crumbwise.business@gmail.com)
 *   MAIL_FROM_NAME sender name ("Crumbwise")
 *   BREVO_API_KEY  secret: Brevo API key. Without it, emails aren't sent, and
 *                  in test mode the link is shown on screen instead.
 */

const DAY = 24 * 60 * 60 * 1000;
const SESSION_DAYS = 30;
const PBKDF2_ITERATIONS = 100000;
const STATUS_COUNT = 6;
const BOOKED_FROM = 2; // statuses 2-5 (Confirmed..Delivered) book a day

const DEFAULT_SETTINGS = {
  bakeryName: "",
  advancePercent: 50,
  dailyLimit: 3,
  statuses: ["Enquiry", "Quoted", "Confirmed", "Baking", "Ready", "Delivered"],
  channels: ["Facebook", "Instagram", "WhatsApp", "Phone call", "Walk-in", "Order form"],
  occasions: ["Birthday", "Wedding", "Anniversary", "Engagement", "Eid", "Corporate", "Other"],
  form: {
    enabled: true,
    intro: "Tell us about the cake you'd like and we'll reply with a price within 24 hours.",
    noticeDays: 3,
    sizes: ["1 lb", "2 lb", "3 lb", "4 lb", "5 lb or more"],
    flavours: ["Chocolate", "Vanilla", "Red velvet", "Black forest", "Strawberry", "Coffee"],
    finishes: ["Whipped cream", "Buttercream", "Chocolate ganache", "Fondant", "Not sure, please suggest"],
    deliveryAreas: ["Pickup", "Delivery inside my area", "Delivery outside my area"],
    thankYou: "Thank you! We've received your cake request and will reply with a price soon.",
  },
  // Pricing Calculator
  pricing: {
    hourlyRate: 150,
    overhead: 200,
    markupPercent: 25,
    roundTo: 50,
    delivery: [
      { name: "Pickup", charge: 0 },
      { name: "Inside my area", charge: 100 },
      { name: "Outside my area", charge: 200 },
    ],
  },
  // Message templates: the baker's details used to fill them in, plus their
  // edits to the built-in templates (by id) and templates they added.
  messages: { bkashNumber: "", bkashMethod: "Send Money", reviewLink: "", lang: "en" },
  templateEdits: {},
  customTemplates: [],
  // Setup guide: steps the baker ticked off themselves, and whether they hid
  // the "Getting started" card on the dashboard.
  guide: { done: [], hidden: false },
  // Sample prices: members replace them with what they pay
  ingredients: [
    { name: "Flour", packSize: 1000, unit: "g", packPrice: 80 },
    { name: "Sugar", packSize: 1000, unit: "g", packPrice: 140 },
    { name: "Icing sugar", packSize: 500, unit: "g", packPrice: 120 },
    { name: "Butter", packSize: 200, unit: "g", packPrice: 300 },
    { name: "Eggs", packSize: 30, unit: "pcs", packPrice: 420 },
    { name: "Milk", packSize: 1000, unit: "ml", packPrice: 100 },
    { name: "Oil", packSize: 1000, unit: "ml", packPrice: 200 },
    { name: "Cocoa powder", packSize: 200, unit: "g", packPrice: 360 },
    { name: "Dark chocolate", packSize: 500, unit: "g", packPrice: 500 },
    { name: "Whipping cream", packSize: 1000, unit: "ml", packPrice: 600 },
    { name: "Baking powder", packSize: 100, unit: "g", packPrice: 60 },
    { name: "Vanilla essence", packSize: 30, unit: "ml", packPrice: 90 },
    { name: "Food colour", packSize: 20, unit: "ml", packPrice: 80 },
  ],
};
const MAX_INGREDIENTS = 200;
const MAX_RECIPES = 300;

// ------------------------------------------------------------------ entry
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      if (url.pathname.startsWith("/api/")) return await api(request, env, url);
      if (url.pathname.startsWith("/order/")) {
        // Every baker's public form uses the same page; the slug is read by JS.
        return env.ASSETS.fetch(new Request(new URL("/order", url), request));
      }
      return env.ASSETS.fetch(request);
    } catch (err) {
      console.error(err && err.stack || err);
      if (err instanceof HttpError) return json({ error: err.message }, err.status);
      return json({ error: "Something went wrong. Please try again." }, 500);
    }
  },
};

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const fail = (status, message) => { throw new HttpError(status, message); };

// ------------------------------------------------------------------ router
async function api(request, env, url) {
  const method = request.method;
  const path = url.pathname.replace(/\/+$/, "");

  if (method !== "GET" && method !== "HEAD") checkSameOrigin(request, url);

  const routes = [
    ["POST", "/api/subscribe", subscribe],
    ["GET", "/api/signup/check", signupCheck],
    ["POST", "/api/signup", signup],
    ["POST", "/api/login", login],
    ["POST", "/api/logout", logout],
    ["POST", "/api/password/forgot", passwordForgot],
    ["POST", "/api/password/reset", passwordReset],
    ["GET", "/api/me", me],
    ["POST", "/api/billing/test-pay", testPay],
    ["GET", "/api/billing/payments", listPayments],
    ["GET", "/api/billing/bkash", bkashStatus],
    ["POST", "/api/billing/bkash", submitClaim],
    ["GET", "/api/settings", getSettings],
    ["PUT", "/api/settings", putSettings],
    ["GET", "/api/orders", listOrders],
    ["GET", "/api/orders/new-count", newRequestCount],
    ["POST", "/api/orders", createOrder],
    ["POST", "/api/account/delete", deleteAccount],
    ["GET", "/api/recipes", listRecipes],
    ["POST", "/api/recipes", createRecipe],
    ["GET", "/api/admin/overview", adminOverview],
    ["GET", "/api/admin/users", adminUsers],
    ["GET", "/api/admin/payments", adminPayments],
    ["GET", "/api/admin/claims", adminClaims],
    ["GET", "/api/admin/config", adminGetConfig],
    ["PUT", "/api/admin/config", adminPutConfig],
  ];
  for (const [m, p, handler] of routes) {
    if (m === method && p === path) return handler(request, env, url);
  }
  let m;
  if ((m = path.match(/^\/api\/orders\/(\d+)$/))) {
    if (method === "PUT") return updateOrder(request, env, Number(m[1]));
    if (method === "DELETE") return deleteOrder(request, env, Number(m[1]));
  }
  if ((m = path.match(/^\/api\/orders\/(\d+)\/photos\/(\d+)$/)) && method === "GET") {
    return orderPhoto(request, env, Number(m[1]), Number(m[2]));
  }
  if ((m = path.match(/^\/api\/recipes\/(\d+)$/))) {
    if (method === "PUT") return updateRecipe(request, env, Number(m[1]));
    if (method === "DELETE") return deleteRecipe(request, env, Number(m[1]));
  }
  if ((m = path.match(/^\/api\/admin\/users\/(\d+)(?:\/([a-z-]+))?$/))) {
    const id = Number(m[1]);
    const action = m[2] || "";
    if (method === "GET" && !action) return adminUser(request, env, id);
    if (method === "POST" && ADMIN_ACTIONS[action]) return ADMIN_ACTIONS[action](request, env, id, url);
  }
  if ((m = path.match(/^\/api\/admin\/claims\/(\d+)\/(confirm|reject)$/)) && method === "POST") {
    return (m[2] === "confirm" ? confirmClaim : rejectClaim)(request, env, Number(m[1]));
  }
  if ((m = path.match(/^\/api\/public\/form\/([a-z0-9-]{3,60})$/))) {
    if (method === "GET") return publicForm(env, m[1]);
    if (method === "POST") return publicSubmit(request, env, m[1]);
  }
  return json({ error: "Not found" }, 404);
}

// ------------------------------------------------------------------ helpers
function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...headers,
    },
  });
}

// Blocks cross-site form posts: API writes must be same-origin JSON requests.
// DELETE has no body; browsers never send a cross-site DELETE without a CORS
// preflight (which this API doesn't allow), and the Origin check still applies.
function checkSameOrigin(request, url) {
  const type = request.headers.get("Content-Type") || "";
  if (request.method !== "DELETE" && !type.startsWith("application/json")) fail(415, "Expected JSON.");
  const origin = request.headers.get("Origin");
  if (origin && origin !== url.origin) fail(403, "Cross-site request blocked.");
}

async function body(request) {
  try {
    const data = await request.json();
    if (data && typeof data === "object" && !Array.isArray(data)) return data;
  } catch (_) { /* fall through */ }
  fail(400, "Invalid request.");
}

function str(v, max = 200) {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

function money(v) {
  if (v === "" || v === null || v === undefined) return null;
  const n = Math.round(Number(v));
  if (!Number.isFinite(n) || n < 0 || n > 10000000) fail(400, "Amounts must be numbers of 0 or more.");
  return n;
}

function cleanEmail(v) {
  const email = str(v, 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, "Please enter a valid email address.");
  return email;
}

function checkPassword(pw) {
  if (typeof pw !== "string" || pw.length < 8) fail(400, "Your password needs at least 8 characters.");
  if (pw.length > 200) fail(400, "That password is too long.");
  return pw;
}

const isDate = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(Date.parse(v));

const b64url = (bytes) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

function randomToken(bytes = 32) {
  return b64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

async function sha256(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function hashPassword(password, salt = crypto.getRandomValues(new Uint8Array(16)), iterations = PBKDF2_ITERATIONS) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, 256);
  return `pbkdf2$${iterations}$${b64url(salt)}$${b64url(new Uint8Array(bits))}`;
}

async function verifyPassword(password, stored) {
  const [scheme, iter, saltB64, hashB64] = String(stored).split("$");
  if (scheme !== "pbkdf2") return false;
  const salt = Uint8Array.from(atob(saltB64.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
  const candidate = (await hashPassword(password, salt, Number(iter))).split("$")[3];
  if (candidate.length !== hashB64.length) return false;
  let diff = 0;
  for (let i = 0; i < candidate.length; i++) diff |= candidate.charCodeAt(i) ^ hashB64.charCodeAt(i);
  return diff === 0;
}

// Simple fixed-window rate limit stored in D1.
async function rateLimit(env, request, name, max, windowMs) {
  const ip = request.headers.get("CF-Connecting-IP") || "local";
  const key = `${name}:${(await sha256(ip)).slice(0, 32)}`; // never store the raw IP
  const now = Date.now();
  // Housekeeping now and then: drop expired limits, tokens and sessions.
  if (Math.random() < 0.05) {
    await env.DB.batch([
      env.DB.prepare("DELETE FROM rate_limits WHERE reset_at <= ?").bind(now),
      env.DB.prepare("DELETE FROM tokens WHERE expires_at <= ?").bind(now),
      env.DB.prepare("DELETE FROM sessions WHERE expires_at <= ?").bind(now),
    ]);
  }
  const row = await env.DB.prepare("SELECT count, reset_at FROM rate_limits WHERE key = ?").bind(key).first();
  if (!row || row.reset_at <= now) {
    await env.DB.prepare("INSERT OR REPLACE INTO rate_limits (key, count, reset_at) VALUES (?, 1, ?)").bind(key, now + windowMs).run();
    return;
  }
  if (row.count >= max) fail(429, "Too many attempts. Please wait a while and try again.");
  await env.DB.prepare("UPDATE rate_limits SET count = count + 1 WHERE key = ?").bind(key).run();
}

const testMode = (env) => String(env.TEST_MODE).toLowerCase() === "true";
const price = (env) => Number(env.PRICE_BDT || 650);
const trialDays = (env) => Number(env.TRIAL_DAYS || 30);

// state: "trial" | "active" | "due" | "suspended" | "admin"
// "checking": their paid time has run out, but a bKash payment they sent is
// waiting for the admin to check it, so they keep access until grace_until.
function billing(user, env) {
  const now = Date.now();
  const accessUntil = Math.max(user.trial_ends_at, user.paid_until || 0);
  const graceUntil = user.grace_until && user.grace_until > now ? user.grace_until : null;
  const isAdmin = user.role === "admin";
  const suspended = !isAdmin && Boolean(user.suspended_at);
  const active = isAdmin || (!suspended && (now < accessUntil || Boolean(graceUntil)));
  let state = "trial";
  if (isAdmin) state = "admin";
  else if (suspended) state = "suspended";
  else if (now >= accessUntil) state = graceUntil ? "checking" : "due";
  else if (user.paid_until && user.paid_until > user.trial_ends_at) state = "active";
  return {
    state,
    active,
    trialEndsAt: user.trial_ends_at,
    noFreeMonth: user.trial_ends_at <= user.created_at, // this email had its free month before
    paidUntil: user.paid_until,
    accessUntil,
    graceUntil,
    priceBdt: price(env),
    testMode: testMode(env),
  };
}

function publicUser(user, env) {
  return {
    name: user.name,
    email: user.email,
    slug: user.slug,
    role: user.role,
    createdAt: user.created_at,
    billing: billing(user, env),
  };
}

// ------------------------------------------------------------------ sessions
function sessionCookie(value, maxAge) {
  return `cw_session=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}

async function startSession(env, userId) {
  const token = randomToken();
  const now = Date.now();
  await env.DB.prepare("INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)")
    .bind(await sha256(token), userId, now + SESSION_DAYS * DAY, now).run();
  return sessionCookie(token, SESSION_DAYS * 24 * 60 * 60);
}

function readCookie(request, name) {
  const header = request.headers.get("Cookie") || "";
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=");
  }
  return null;
}

async function currentUser(request, env) {
  const token = readCookie(request, "cw_session");
  if (!token) return null;
  return env.DB.prepare(
    "SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ? AND u.suspended_at IS NULL"
  ).bind(await sha256(token), Date.now()).first();
}

async function requireUser(request, env) {
  const user = await currentUser(request, env);
  if (!user) fail(401, "Please log in.");
  return user;
}

// Signed in AND subscription paid up (or still in the free month)
async function requireMember(request, env) {
  const user = await requireUser(request, env);
  if (!billing(user, env).active) fail(402, "Your subscription is due. Renew it to keep using your account.");
  return user;
}

async function requireAdmin(request, env) {
  const user = await requireUser(request, env);
  if (user.role !== "admin") fail(403, "This page is for the Crumbwise admin only.");
  return user;
}

const SUSPENDED_MESSAGE = "Your account has been suspended. Please contact crumbwise.business@gmail.com.";

// ------------------------------------------------------------------ email
async function sendEmail(env, to, subject, text, html) {
  if (!env.BREVO_API_KEY) return false;
  const res = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "api-key": env.BREVO_API_KEY, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      sender: { email: env.MAIL_FROM, name: env.MAIL_FROM_NAME || "Crumbwise" },
      to: [{ email: to }],
      subject,
      textContent: text,
      htmlContent: html,
    }),
  });
  if (!res.ok) {
    console.error("Brevo error", res.status, await res.text());
    fail(502, "We couldn't send the email just now. Please try again in a few minutes.");
  }
  return true;
}

function emailHtml(heading, paragraphs, buttonText, link) {
  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  return `<div style="font-family:Arial,sans-serif;max-width:520px;margin:0 auto;color:#2B1C16;line-height:1.5">
<p style="font-size:20px;font-weight:bold;color:#4A3128">Crumbwise</p>
<h1 style="font-size:22px;color:#2B1C16">${esc(heading)}</h1>
${paragraphs.map((p) => `<p>${esc(p)}</p>`).join("")}
<p style="margin:28px 0"><a href="${esc(link)}" style="background:#4A3128;color:#fff;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:bold">${esc(buttonText)}</a></p>
<p style="font-size:13px;color:#6B5A50">Or paste this link into your browser:<br>${esc(link)}</p>
<p style="font-size:13px;color:#6B5A50">If you didn't ask for this, you can ignore this email.</p>
</div>`;
}

// Creates a one-time link and emails it. In test mode without an email key,
// the link is returned so the flow can be tried without email.
const LINK_HOURS = { signup: 48, reset: 1 };

async function createLink(env, url, email, purpose) {
  const token = randomToken();
  await env.DB.prepare("INSERT INTO tokens (token_hash, email, purpose, expires_at) VALUES (?, ?, ?, ?)")
    .bind(await sha256(token), email, purpose, Date.now() + LINK_HOURS[purpose] * 60 * 60 * 1000).run();
  const page = purpose === "signup" ? "/create-account" : "/reset-password";
  return `${url.origin}${page}?token=${token}`;
}

const isLocal = (url) => ["localhost", "127.0.0.1"].includes(url.hostname);

async function issueLink(env, url, email, purpose) {
  const hours = LINK_HOURS[purpose];
  const link = await createLink(env, url, email, purpose);
  const mail = purpose === "signup"
    ? {
        subject: "Create your Crumbwise account",
        heading: "Your free month is ready",
        paras: [
          `Thanks for subscribing to the Home Baker Order Kit. Use the button below to create your account. Your first ${trialDays(env)} days are free, then it's ৳${price(env)} a month.`,
          `This link works once and expires in ${hours} hours.`,
        ],
        button: "Create my account",
      }
    : {
        subject: "Reset your Crumbwise password",
        heading: "Reset your password",
        paras: [`Use the button below to choose a new password. This link works once and expires in ${hours} hour.`],
        button: "Choose a new password",
      };
  const text = `${mail.heading}\n\n${mail.paras.join("\n\n")}\n\n${link}\n\nIf you didn't ask for this, you can ignore this email.`;
  const sent = await sendEmail(env, email, mail.subject, text, emailHtml(mail.heading, mail.paras, mail.button, link));
  if (sent) return null;
  // Test mode without email: a NEW sign-up link may be shown on screen. A
  // password-reset link never is (except when testing on this computer),
  // because then anyone who knows an email address could take over that account.
  if (testMode(env) && (purpose === "signup" || isLocal(url))) return link;
  if (testMode(env)) return null;
  fail(503, "We couldn't send the email just now. Please try again later or contact us.");
}

async function useToken(env, token, purpose) {
  if (typeof token !== "string" || token.length < 20) fail(400, "This link isn't valid. Please ask for a new one.");
  const row = await env.DB.prepare("SELECT * FROM tokens WHERE token_hash = ? AND purpose = ?")
    .bind(await sha256(token), purpose).first();
  if (!row || row.used_at || row.expires_at < Date.now()) {
    fail(400, "This link has expired or was already used. Please ask for a new one.");
  }
  return row;
}

// ------------------------------------------------------------------ auth handlers
async function subscribe(request, env, url) {
  const data = await body(request);
  const email = cleanEmail(data.email);
  if (data.agree !== true) fail(400, "Please agree to the Terms and Privacy Policy.");
  await rateLimit(env, request, "subscribe", 5, 60 * 60 * 1000);
  const existing = await env.DB.prepare("SELECT id FROM users WHERE email = ?").bind(email).first();
  // An existing member gets a password-reset link instead, so the reply never
  // reveals whether an email address already has an account.
  const devLink = await issueLink(env, url, email, existing ? "reset" : "signup");
  return json({ ok: true, devLink });
}

// One free month per email address, even after the account is deleted.
// used_trials keeps a one-way fingerprint of the email, not the email itself.
const trialKey = (email) => sha256("crumbwise-free-month:" + String(email).trim().toLowerCase());
async function trialUsed(env, email) {
  return Boolean(await env.DB.prepare("SELECT 1 FROM used_trials WHERE email_hash = ?").bind(await trialKey(email)).first());
}
async function markTrialUsed(env, email, now) {
  return env.DB.prepare("INSERT OR IGNORE INTO used_trials (email_hash, created_at) VALUES (?, ?)").bind(await trialKey(email), now);
}

async function signupCheck(request, env, url) {
  const row = await useToken(env, url.searchParams.get("token"), "signup");
  return json({ email: row.email, trialDays: trialDays(env), priceBdt: price(env), trialUsed: await trialUsed(env, row.email) });
}

function slugify(text) {
  const base = text.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
  return `${base || "bakery"}-${randomToken(4).toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 4) || "cake"}`;
}

async function signup(request, env) {
  const data = await body(request);
  const row = await useToken(env, data.token, "signup");
  const name = str(data.name, 80);
  const bakeryName = str(data.bakeryName, 80);
  if (!name) fail(400, "Please enter your name.");
  if (!bakeryName) fail(400, "Please enter your bakery's name.");
  checkPassword(data.password);
  if (await env.DB.prepare("SELECT id FROM users WHERE email = ?").bind(row.email).first()) {
    fail(400, "An account already exists for this email. Please log in.");
  }
  const now = Date.now();
  // An email that already had a free month starts with it used up: they go
  // straight to the Subscription page to pay.
  const trialEndsAt = (await trialUsed(env, row.email)) ? now : now + trialDays(env) * DAY;
  const settings = { ...DEFAULT_SETTINGS, bakeryName, form: { ...DEFAULT_SETTINGS.form } };
  const passwordHash = await hashPassword(data.password);
  let user;
  for (let attempt = 0; attempt < 3 && !user; attempt++) {
    try {
      user = await env.DB.prepare(
        "INSERT INTO users (email, name, password_hash, slug, trial_ends_at, created_at, last_login_at) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING *"
      ).bind(row.email, name, passwordHash, slugify(bakeryName), trialEndsAt, now, now).first();
    } catch (err) {
      if (!String(err).includes("UNIQUE") || String(err).includes("email")) throw err;
    }
  }
  await env.DB.batch([
    env.DB.prepare("UPDATE tokens SET used_at = ? WHERE token_hash = ?").bind(now, row.token_hash),
    env.DB.prepare("INSERT INTO settings (user_id, data) VALUES (?, ?)").bind(user.id, JSON.stringify(settings)),
    await markTrialUsed(env, row.email, now),
  ]);
  const cookie = await startSession(env, user.id);
  return json({ user: publicUser(user, env) }, 200, { "Set-Cookie": cookie });
}

async function login(request, env) {
  const data = await body(request);
  await rateLimit(env, request, "login", 10, 15 * 60 * 1000);
  const email = str(data.email, 254).toLowerCase();
  const user = email && await env.DB.prepare("SELECT * FROM users WHERE email = ?").bind(email).first();
  const ok = user && typeof data.password === "string" && await verifyPassword(data.password, user.password_hash);
  if (!ok) fail(401, "That email and password don't match. Please try again.");
  if (user.suspended_at && user.role !== "admin") fail(403, SUSPENDED_MESSAGE);
  await env.DB.prepare("UPDATE users SET last_login_at = ? WHERE id = ?").bind(Date.now(), user.id).run();
  const cookie = await startSession(env, user.id);
  return json({ user: publicUser(user, env) }, 200, { "Set-Cookie": cookie });
}

async function logout(request, env) {
  const token = readCookie(request, "cw_session");
  if (token) await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(await sha256(token)).run();
  return json({ ok: true }, 200, { "Set-Cookie": sessionCookie("", 0) });
}

async function passwordForgot(request, env, url) {
  const data = await body(request);
  const email = cleanEmail(data.email);
  await rateLimit(env, request, "forgot", 5, 60 * 60 * 1000);
  const user = await env.DB.prepare("SELECT id FROM users WHERE email = ?").bind(email).first();
  const devLink = user ? await issueLink(env, url, email, "reset") : null;
  return json({ ok: true, devLink });
}

async function passwordReset(request, env) {
  const data = await body(request);
  const row = await useToken(env, data.token, "reset");
  checkPassword(data.password);
  const user = await env.DB.prepare("SELECT * FROM users WHERE email = ?").bind(row.email).first();
  if (!user) fail(400, "There's no account for this email any more.");
  if (user.suspended_at && user.role !== "admin") fail(403, SUSPENDED_MESSAGE);
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare("UPDATE users SET password_hash = ?, last_login_at = ? WHERE id = ?").bind(await hashPassword(data.password), now, user.id),
    env.DB.prepare("UPDATE tokens SET used_at = ? WHERE token_hash = ?").bind(now, row.token_hash),
    env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(user.id), // log out everywhere
  ]);
  const cookie = await startSession(env, user.id);
  return json({ user: publicUser(user, env) }, 200, { "Set-Cookie": cookie });
}

async function me(request, env) {
  const user = await requireUser(request, env);
  return json({ user: publicUser(user, env) });
}

async function deleteAccount(request, env) {
  const user = await requireUser(request, env);
  const data = await body(request);
  if (typeof data.password !== "string" || !(await verifyPassword(data.password, user.password_hash))) {
    fail(401, "That password isn't right.");
  }
  await env.DB.batch([
    await markTrialUsed(env, user.email, Date.now()), // accounts made before used_trials existed
    env.DB.prepare("DELETE FROM users WHERE id = ?").bind(user.id), // cascades to all their data
  ]);
  return json({ ok: true }, 200, { "Set-Cookie": sessionCookie("", 0) });
}

// ------------------------------------------------------------------ billing
async function testPay(request, env) {
  if (!testMode(env)) fail(404, "Not found");
  const user = await requireUser(request, env);
  if ((await getConfig(env)).bkashEnabled) fail(400, "Test payments are off now that bKash payments are switched on.");
  const now = Date.now();
  const start = Math.max(now, user.trial_ends_at, user.paid_until || 0);
  const end = start + 30 * DAY;
  const updated = await env.DB.prepare("UPDATE users SET paid_until = ? WHERE id = ? RETURNING *").bind(end, user.id).first();
  await env.DB.prepare(
    "INSERT INTO payments (user_id, email, amount, method, reference, period_start, period_end, created_at) VALUES (?, ?, ?, 'test', ?, ?, ?, ?)"
  ).bind(user.id, user.email, price(env), `TEST-${randomToken(6)}`, start, end, now).run();
  return json({ user: publicUser(updated, env) });
}

async function listPayments(request, env) {
  const user = await requireUser(request, env);
  const { results } = await env.DB.prepare(
    "SELECT amount, method, reference, period_start AS periodStart, period_end AS periodEnd, created_at AS createdAt FROM payments WHERE user_id = ? ORDER BY created_at DESC LIMIT 50"
  ).bind(user.id).all();
  return json({ payments: results });
}

// ------------------------------------------------------------------ settings
async function loadSettings(env, userId) {
  const row = await env.DB.prepare("SELECT data FROM settings WHERE user_id = ?").bind(userId).first();
  const saved = row ? JSON.parse(row.data) : {};
  return {
    ...DEFAULT_SETTINGS,
    ...saved,
    form: { ...DEFAULT_SETTINGS.form, ...(saved.form || {}) },
    pricing: { ...DEFAULT_SETTINGS.pricing, ...(saved.pricing || {}) },
    messages: { ...DEFAULT_SETTINGS.messages, ...(saved.messages || {}) },
    guide: { ...DEFAULT_SETTINGS.guide, ...(saved.guide || {}) },
    ingredients: Array.isArray(saved.ingredients) ? saved.ingredients : DEFAULT_SETTINGS.ingredients,
  };
}

function cleanList(list, maxItems = 30, maxLen = 60) {
  if (!Array.isArray(list)) return null;
  const out = [...new Set(list.map((v) => str(v, maxLen)).filter(Boolean))].slice(0, maxItems);
  return out;
}

async function getSettings(request, env) {
  const user = await requireMember(request, env);
  return json({ settings: await loadSettings(env, user.id) });
}

async function putSettings(request, env) {
  const user = await requireMember(request, env);
  const data = await body(request);
  const s = await loadSettings(env, user.id);
  const num = (v, min, max, fallback) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
  };
  if ("bakeryName" in data) s.bakeryName = str(data.bakeryName, 80) || s.bakeryName;
  if ("advancePercent" in data) s.advancePercent = num(data.advancePercent, 0, 100, s.advancePercent);
  if ("dailyLimit" in data) s.dailyLimit = num(data.dailyLimit, 1, 99, s.dailyLimit);
  if ("statuses" in data) {
    const list = Array.isArray(data.statuses) ? data.statuses.map((v) => str(v, 30)) : [];
    if (list.length !== STATUS_COUNT || list.some((v) => !v)) fail(400, "Please give all six statuses a name.");
    s.statuses = list;
  }
  for (const key of ["channels", "occasions"]) {
    if (key in data) s[key] = cleanList(data[key]) || s[key];
  }
  if (data.form && typeof data.form === "object") {
    const f = data.form;
    if ("enabled" in f) s.form.enabled = f.enabled === true;
    if ("intro" in f) s.form.intro = str(f.intro, 600);
    if ("thankYou" in f) s.form.thankYou = str(f.thankYou, 600);
    if ("noticeDays" in f) s.form.noticeDays = num(f.noticeDays, 0, 60, s.form.noticeDays);
    for (const key of ["sizes", "flavours", "finishes", "deliveryAreas"]) {
      if (key in f) {
        const list = cleanList(f[key]);
        if (!list || !list.length) fail(400, "Each order form list needs at least one option.");
        s.form[key] = list;
      }
    }
  }
  if (data.pricing && typeof data.pricing === "object") {
    const p = data.pricing;
    if ("hourlyRate" in p) s.pricing.hourlyRate = num(p.hourlyRate, 0, 100000, s.pricing.hourlyRate);
    if ("overhead" in p) s.pricing.overhead = num(p.overhead, 0, 100000, s.pricing.overhead);
    if ("markupPercent" in p) s.pricing.markupPercent = num(p.markupPercent, 0, 500, s.pricing.markupPercent);
    if ("roundTo" in p) s.pricing.roundTo = num(p.roundTo, 1, 1000, s.pricing.roundTo);
    if ("delivery" in p) {
      if (!Array.isArray(p.delivery)) fail(400, "Invalid delivery charges.");
      const seen = new Set();
      s.pricing.delivery = p.delivery.slice(0, 20).map((d) => ({ name: str(d && d.name, 60), charge: money(d && d.charge) || 0 }))
        .filter((d) => d.name && !seen.has(d.name.toLowerCase()) && seen.add(d.name.toLowerCase()));
    }
  }
  if ("ingredients" in data) s.ingredients = cleanIngredients(data.ingredients);
  if (data.messages && typeof data.messages === "object") {
    const m = data.messages;
    if ("bkashNumber" in m) s.messages.bkashNumber = str(m.bkashNumber, 30);
    if ("bkashMethod" in m) s.messages.bkashMethod = str(m.bkashMethod, 30);
    if ("reviewLink" in m) {
      const link = str(m.reviewLink, 300);
      if (link && !/^https?:\/\/\S+$/i.test(link)) fail(400, "The review link should start with https://");
      s.messages.reviewLink = link;
    }
    if ("lang" in m) s.messages.lang = m.lang === "bn" ? "bn" : "en";
  }
  if ("templateEdits" in data) s.templateEdits = cleanTemplateEdits(data.templateEdits);
  if ("customTemplates" in data) s.customTemplates = cleanCustomTemplates(data.customTemplates);
  if (data.guide && typeof data.guide === "object") {
    const g = data.guide;
    if ("done" in g) {
      if (!Array.isArray(g.done)) fail(400, "Invalid guide steps.");
      s.guide.done = [...new Set(g.done.filter((id) => typeof id === "string" && /^[a-z-]{1,30}$/.test(id)))].slice(0, 30);
    }
    if ("hidden" in g) s.guide.hidden = g.hidden === true;
  }
  await env.DB.prepare("INSERT OR REPLACE INTO settings (user_id, data) VALUES (?, ?)").bind(user.id, JSON.stringify(s)).run();
  if ("name" in data && str(data.name, 80)) {
    await env.DB.prepare("UPDATE users SET name = ? WHERE id = ?").bind(str(data.name, 80), user.id).run();
  }
  return json({ settings: s });
}

function amount(v, max = 1000000) {
  if (v === "" || v === null || v === undefined) return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > max) fail(400, "Amounts must be numbers of 0 or more.");
  return Math.round(n * 100) / 100;
}

function cleanIngredients(list) {
  if (!Array.isArray(list)) fail(400, "Invalid ingredients list.");
  if (list.length > MAX_INGREDIENTS) fail(400, `You can save up to ${MAX_INGREDIENTS} ingredients.`);
  const seen = new Set();
  return list.map((i) => {
    const name = str(i && i.name, 60);
    if (!name) fail(400, "Every ingredient needs a name.");
    if (seen.has(name.toLowerCase())) fail(400, `"${name}" is in your list twice.`);
    seen.add(name.toLowerCase());
    const packSize = amount(i.packSize);
    if (!packSize) fail(400, `Please enter the pack size for ${name}.`);
    const packPrice = money(i.packPrice);
    if (packPrice === null) fail(400, `Please enter the pack price for ${name}.`);
    return { name, packSize, unit: str(i.unit, 10) || "g", packPrice };
  });
}

// ------------------------------------------------------------------ message templates
function templateText(t, label) {
  const title = str(t && t.title, 80);
  const text = typeof (t && t.body) === "string" ? t.body.replace(/\r\n/g, "\n").trim().slice(0, 3000) : "";
  if (!title) fail(400, `Please give ${label} a name.`);
  if (!text) fail(400, `${title} needs some text.`);
  return { title, body: text };
}

function cleanTemplateEdits(edits) {
  if (!edits || typeof edits !== "object" || Array.isArray(edits)) fail(400, "Invalid template changes.");
  const out = {};
  const keys = Object.keys(edits).slice(0, 100);
  for (const id of keys) {
    if (!/^[a-z0-9-]{1,40}$/.test(id)) fail(400, "Invalid template.");
    out[id] = templateText(edits[id], "the template");
  }
  return out;
}

function cleanCustomTemplates(list) {
  if (!Array.isArray(list)) fail(400, "Invalid templates.");
  if (list.length > 50) fail(400, "You can add up to 50 of your own templates.");
  const seen = new Set();
  return list.map((t) => {
    const id = str(t && t.id, 24);
    if (!/^c-[a-z0-9]{4,20}$/.test(id) || seen.has(id)) fail(400, "Invalid template.");
    seen.add(id);
    const status = t.status === null || t.status === undefined || t.status === "" ? null : Number(t.status);
    if (status !== null && !(Number.isInteger(status) && status >= 0 && status < STATUS_COUNT)) fail(400, "Invalid order status.");
    return { id, lang: t.lang === "bn" ? "bn" : "en", status, ...templateText(t, "your template") };
  });
}

// ------------------------------------------------------------------ pricing calculator: saved cakes
function readRecipe(data) {
  const name = str(data.name, 100);
  if (!name) fail(400, "Please give this cake a name.");
  const d = data.data && typeof data.data === "object" ? data.data : {};
  const rows = (v, max) => (Array.isArray(v) ? v.slice(0, max) : []);
  const recipe = {
    ingredients: rows(d.ingredients, 60).map((r) => ({ name: str(r && r.name, 60), amount: amount(r && r.amount) }))
      .filter((r) => r.name),
    ingredientsTotal: money(d.ingredientsTotal),
    decorations: rows(d.decorations, 30).map((r) => ({ name: str(r && r.name, 80), cost: money(r && r.cost) }))
      .filter((r) => r.name || r.cost),
    hours: amount(d.hours, 500),
    overhead: money(d.overhead),
    markupPercent: amount(d.markupPercent, 500),
    delivery: str(d.delivery, 60),
  };
  return { name, json: JSON.stringify(recipe) };
}

const parseRecipe = (r) => ({ id: r.id, name: r.name, data: JSON.parse(r.data), updatedAt: r.updated_at });

async function listRecipes(request, env) {
  const user = await requireMember(request, env);
  const { results } = await env.DB.prepare("SELECT * FROM recipes WHERE user_id = ? ORDER BY name COLLATE NOCASE LIMIT ?")
    .bind(user.id, MAX_RECIPES).all();
  return json({ recipes: results.map(parseRecipe) });
}

async function createRecipe(request, env) {
  const user = await requireMember(request, env);
  const r = readRecipe(await body(request));
  const count = await env.DB.prepare("SELECT COUNT(*) AS n FROM recipes WHERE user_id = ?").bind(user.id).first();
  if (count.n >= MAX_RECIPES) fail(400, `You can save up to ${MAX_RECIPES} cakes. Please delete some you don't use.`);
  const now = Date.now();
  const row = await env.DB.prepare("INSERT INTO recipes (user_id, name, data, created_at, updated_at) VALUES (?, ?, ?, ?, ?) RETURNING *")
    .bind(user.id, r.name, r.json, now, now).first();
  return json({ recipe: parseRecipe(row) }, 201);
}

async function updateRecipe(request, env, id) {
  const user = await requireMember(request, env);
  const r = readRecipe(await body(request));
  const row = await env.DB.prepare("UPDATE recipes SET name = ?, data = ?, updated_at = ? WHERE id = ? AND user_id = ? RETURNING *")
    .bind(r.name, r.json, Date.now(), id, user.id).first();
  if (!row) fail(404, "That saved cake wasn't found.");
  return json({ recipe: parseRecipe(row) });
}

async function deleteRecipe(request, env, id) {
  const user = await requireMember(request, env);
  const res = await env.DB.prepare("DELETE FROM recipes WHERE id = ? AND user_id = ?").bind(id, user.id).run();
  if (!res.meta.changes) fail(404, "That saved cake wasn't found.");
  return json({ ok: true });
}

// ------------------------------------------------------------------ orders
const ORDER_COLUMNS =
  "id, number, customer, phone, channel, cake, occasion, delivery_date AS deliveryDate, delivery_time AS deliveryTime, total, advance_paid AS advancePaid, status, notes, source, details, created_at AS createdAt, updated_at AS updatedAt";

function readOrder(data) {
  const o = {
    customer: str(data.customer, 120),
    phone: str(data.phone, 40),
    channel: str(data.channel, 60),
    cake: str(data.cake, 300),
    occasion: str(data.occasion, 60),
    deliveryDate: data.deliveryDate ? String(data.deliveryDate) : null,
    deliveryTime: str(data.deliveryTime, 60),
    total: money(data.total),
    advancePaid: money(data.advancePaid) || 0,
    status: Number(data.status ?? 0),
    notes: str(data.notes, 2000),
  };
  if (!o.customer) fail(400, "Please enter the customer's name.");
  if (o.deliveryDate && !isDate(o.deliveryDate)) fail(400, "Please enter a valid delivery date.");
  if (!Number.isInteger(o.status) || o.status < 0 || o.status >= STATUS_COUNT) fail(400, "Please pick a status.");
  return o;
}

const parseOrder = (row) => ({ ...row, details: row.details ? JSON.parse(row.details) : null });

async function listOrders(request, env) {
  const user = await requireMember(request, env);
  const { results } = await env.DB.prepare(
    `SELECT ${ORDER_COLUMNS} FROM orders WHERE user_id = ? ORDER BY (delivery_date IS NULL), delivery_date, number LIMIT 5000`
  ).bind(user.id).all();
  return json({ orders: results.map(parseOrder) });
}

// A small check the members' area makes every few minutes, so the browser tab
// can show how many order form requests are waiting for a quote.
async function newRequestCount(request, env) {
  const user = await requireMember(request, env);
  const row = await env.DB.prepare(
    "SELECT COUNT(*) AS count, COALESCE(MAX(id), 0) AS latest FROM orders WHERE user_id = ? AND status = 0 AND source = 'form'"
  ).bind(user.id).first();
  return json({ count: row.count, latest: row.latest });
}

async function insertOrder(env, userId, o, source = "manual", details = null) {
  const now = Date.now();
  const counter = await env.DB.prepare(
    "UPDATE users SET next_order_no = next_order_no + 1 WHERE id = ? RETURNING next_order_no - 1 AS number"
  ).bind(userId).first();
  return env.DB.prepare(
    `INSERT INTO orders (user_id, number, customer, phone, channel, cake, occasion, delivery_date, delivery_time, total, advance_paid, status, notes, source, details, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING ${ORDER_COLUMNS}`
  ).bind(userId, counter.number, o.customer, o.phone, o.channel, o.cake, o.occasion, o.deliveryDate, o.deliveryTime,
    o.total, o.advancePaid, o.status, o.notes, source, details ? JSON.stringify(details) : null, now, now).first();
}

async function createOrder(request, env) {
  const user = await requireMember(request, env);
  const count = await env.DB.prepare("SELECT COUNT(*) AS n FROM orders WHERE user_id = ?").bind(user.id).first();
  if (count.n >= 5000) fail(400, "You've reached the limit of 5,000 orders. Please delete some old ones.");
  const row = await insertOrder(env, user.id, readOrder(await body(request)));
  return json({ order: parseOrder(row) }, 201);
}

async function updateOrder(request, env, id) {
  const user = await requireMember(request, env);
  const o = readOrder(await body(request));
  const row = await env.DB.prepare(
    `UPDATE orders SET customer = ?, phone = ?, channel = ?, cake = ?, occasion = ?, delivery_date = ?, delivery_time = ?, total = ?, advance_paid = ?, status = ?, notes = ?, updated_at = ?
     WHERE id = ? AND user_id = ? RETURNING ${ORDER_COLUMNS}`
  ).bind(o.customer, o.phone, o.channel, o.cake, o.occasion, o.deliveryDate, o.deliveryTime, o.total, o.advancePaid,
    o.status, o.notes, Date.now(), id, user.id).first();
  if (!row) fail(404, "That order wasn't found.");
  return json({ order: parseOrder(row) });
}

async function deleteOrder(request, env, id) {
  const user = await requireMember(request, env);
  const res = await env.DB.prepare("DELETE FROM orders WHERE id = ? AND user_id = ?").bind(id, user.id).run();
  if (!res.meta.changes) fail(404, "That order wasn't found.");
  // Also removed by the foreign key cascade; deleted here too so photos never outlive their order.
  await env.DB.prepare("DELETE FROM order_photos WHERE order_id = ? AND user_id = ?").bind(id, user.id).run();
  return json({ ok: true });
}

// ------------------------------------------------------------------ public order form
async function formOwner(env, slug) {
  const user = await env.DB.prepare("SELECT * FROM users WHERE slug = ?").bind(slug).first();
  if (!user) fail(404, "This order form doesn't exist.");
  const settings = await loadSettings(env, user.id);
  if (!billing(user, env).active || !settings.form.enabled) {
    fail(404, "This bakery isn't taking orders through this form right now. Please contact them directly.");
  }
  return { user, settings };
}

async function publicForm(env, slug) {
  const { settings } = await formOwner(env, slug);
  const { enabled, ...form } = settings.form;
  return json({ bakeryName: settings.bakeryName, occasions: settings.occasions, form });
}

async function publicSubmit(request, env, slug) {
  const data = await body(request);
  if (str(data.website)) return json({ ok: true }); // hidden field: only bots fill it in
  await rateLimit(env, request, `form:${slug}`, 10, 60 * 60 * 1000);
  const { user, settings } = await formOwner(env, slug);
  const f = settings.form;
  const pick = (value, options, label) => {
    const v = str(value, 60);
    if (!v || !options.includes(v)) fail(400, `Please choose ${label}.`);
    return v;
  };
  const name = str(data.name, 120);
  const phone = str(data.phone, 40);
  if (!name) fail(400, "Please enter your name.");
  if (!/^\+?[0-9 -]{10,16}$/.test(phone)) fail(400, "Please enter a phone number using digits, for example 01XXXXXXXXX.");
  const date = String(data.date || "");
  if (!isDate(date)) fail(400, "Please choose the date you need the cake.");
  const today = new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString().slice(0, 10); // Bangladesh time
  if (date < today) fail(400, "That date has already passed.");
  if (data.agree !== true) fail(400, "Please tick the box to confirm you understand how ordering works.");

  const answers = {
    contactBy: str(data.contactBy, 40),
    social: str(data.social, 120),
    occasion: pick(data.occasion, settings.occasions, "an occasion"),
    preferredTime: str(data.preferredTime, 40),
    delivery: pick(data.delivery, f.deliveryAreas, "pickup or delivery"),
    address: str(data.address, 500),
    size: pick(data.size, f.sizes, "a size"),
    flavour: str(data.flavour, 60),
    finish: pick(data.finish, f.finishes, "a frosting or finish"),
    tiers: str(data.tiers, 20),
    design: str(data.design, 1500),
    colours: str(data.colours, 200),
    message: str(data.message, 120),
    dietary: str(data.dietary, 200),
    budget: str(data.budget, 60),
    extra: str(data.extra, 1500),
  };
  if (!answers.flavour) fail(400, "Please choose a flavour.");
  if (!answers.design) fail(400, "Please describe the design.");
  const photos = readPhotos(data.photos);
  if (photos.length) {
    const recent = await env.DB.prepare("SELECT COUNT(*) AS n FROM order_photos WHERE user_id = ? AND created_at > ?")
      .bind(user.id, Date.now() - DAY).first();
    if (recent.n + photos.length > MAX_PHOTOS_PER_DAY) {
      fail(429, "This bakery has received a lot of photos today. Please send your request without photos and share them on WhatsApp or Messenger instead.");
    }
  }

  const notes = [
    answers.design && `Design: ${answers.design}`,
    answers.colours && `Colours: ${answers.colours}`,
    answers.message && `Message on cake: "${answers.message}"`,
    answers.dietary && `Dietary: ${answers.dietary}`,
    `${answers.delivery}${answers.address ? `: ${answers.address}` : ""}`,
    answers.budget && `Budget: ${answers.budget}`,
    answers.extra && `Note: ${answers.extra}`,
  ].filter(Boolean).join("\n");

  const order = await insertOrder(env, user.id, {
    customer: name,
    phone,
    channel: "Order form",
    cake: [answers.size, answers.flavour, answers.finish, answers.tiers].filter(Boolean).join(", "),
    occasion: answers.occasion,
    deliveryDate: date,
    deliveryTime: answers.preferredTime,
    total: null,
    advancePaid: 0,
    status: 0,
    notes,
  }, "form", answers);
  if (photos.length) {
    const now = Date.now();
    const ids = [];
    for (const ph of photos) {
      const row = await env.DB.prepare("INSERT INTO order_photos (order_id, user_id, mime, size, data, created_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING id")
        .bind(order.id, user.id, ph.mime, ph.bytes.length, ph.bytes.buffer, now).first();
      ids.push(row.id);
    }
    await env.DB.prepare("UPDATE orders SET details = ? WHERE id = ?").bind(JSON.stringify({ ...answers, photos: ids }), order.id).run();
  }
  return json({ ok: true, thankYou: f.thankYou });
}

// ------------------------------------------------------------------ admin
// The admin sees account and subscription details only: never a member's
// orders, customers, order form answers or settings (other than the bakery name).

const BD_OFFSET = 6 * 60 * 60 * 1000; // Bangladesh is UTC+6
const PAYMENT_METHODS = { bkash: "bKash", card: "Card", cash: "Cash", other: "Other" };

function monthStartBD(ms = Date.now(), monthsBack = 0) {
  const d = new Date(ms + BD_OFFSET);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - monthsBack, 1) - BD_OFFSET;
}

const MEMBER_SQL = `
  SELECT u.id, u.email, u.name, u.slug, u.role, u.created_at, u.last_login_at, u.trial_ends_at, u.paid_until,
         u.suspended_at, u.suspend_reason, u.grace_until,
         json_extract(s.data, '$.bakeryName') AS bakery_name,
         (SELECT COALESCE(SUM(amount), 0) FROM payments p WHERE p.user_id = u.id AND p.method != 'test') AS paid_total,
         (SELECT COUNT(*) FROM payments p WHERE p.user_id = u.id) AS payment_count
  FROM users u LEFT JOIN settings s ON s.user_id = u.id
  WHERE u.role != 'admin'`;

function adminMember(row, env) {
  const b = billing(row, env);
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    bakeryName: row.bakery_name || "",
    formLink: `/order/${row.slug}`,
    createdAt: row.created_at,
    lastLoginAt: row.last_login_at,
    trialEndsAt: row.trial_ends_at,
    paidUntil: row.paid_until,
    accessUntil: b.accessUntil,
    status: b.state,
    suspendedAt: row.suspended_at,
    suspendReason: row.suspend_reason || "",
    graceUntil: b.graceUntil,
    paidTotal: row.paid_total,
    paymentCount: row.payment_count,
  };
}

const PAYMENT_SQL = `
  SELECT p.id, p.user_id AS userId, COALESCE(u.email, p.email) AS email, u.name, p.amount, p.method, p.reference,
         p.note, p.period_start AS periodStart, p.period_end AS periodEnd, p.created_at AS createdAt
  FROM payments p LEFT JOIN users u ON u.id = p.user_id`;

async function adminOverview(request, env) {
  await requireAdmin(request, env);
  const now = Date.now();
  const thisMonth = monthStartBD(now);
  const sixMonthsAgo = monthStartBD(now, 5);
  const { results: members } = await env.DB.prepare(MEMBER_SQL + " ORDER BY u.created_at DESC").all();
  const list = members.map((r) => adminMember(r, env));

  const counts = { total: list.length, trial: 0, active: 0, checking: 0, due: 0, suspended: 0 };
  for (const m of list) counts[m.status] = (counts[m.status] || 0) + 1;

  const sums = await env.DB.prepare(`
    SELECT
      COALESCE(SUM(CASE WHEN method != 'test' THEN amount END), 0) AS earned,
      COALESCE(SUM(CASE WHEN method != 'test' AND created_at >= ?1 THEN amount END), 0) AS earnedMonth,
      COUNT(CASE WHEN method != 'test' THEN 1 END) AS paymentCount,
      COALESCE(SUM(CASE WHEN method = 'test' THEN amount END), 0) AS testTotal,
      COUNT(CASE WHEN method = 'test' THEN 1 END) AS testCount
    FROM payments`).bind(thisMonth).first();

  const monthKey = (ms) => new Date(ms + BD_OFFSET).toISOString().slice(0, 7);
  const months = [];
  for (let i = 5; i >= 0; i--) months.push({ month: monthKey(monthStartBD(now, i)), newMembers: 0, earned: 0, test: 0 });
  const byMonth = Object.fromEntries(months.map((m) => [m.month, m]));
  for (const m of list) if (m.createdAt >= sixMonthsAgo && byMonth[monthKey(m.createdAt)]) byMonth[monthKey(m.createdAt)].newMembers++;
  const { results: pays } = await env.DB.prepare("SELECT amount, method, created_at FROM payments WHERE created_at >= ?")
    .bind(sixMonthsAgo).all();
  for (const p of pays) {
    const m = byMonth[monthKey(p.created_at)];
    if (m) m[p.method === "test" ? "test" : "earned"] += p.amount;
  }

  const week = now + 7 * DAY;
  const pending = await env.DB.prepare("SELECT COUNT(*) AS n FROM payment_claims WHERE status = 'pending'").first();
  return json({
    priceBdt: price(env),
    testMode: testMode(env),
    bkash: await getConfig(env),
    pendingClaims: pending.n,
    counts,
    newThisMonth: list.filter((m) => m.createdAt >= thisMonth).length,
    newLast30Days: list.filter((m) => m.createdAt >= now - 30 * DAY).length,
    earnings: sums,
    months,
    recentMembers: list.slice(0, 6),
    endingSoon: list
      .filter((m) => (m.status === "trial" || m.status === "active") && m.accessUntil < week)
      .sort((a, b) => a.accessUntil - b.accessUntil),
  });
}

async function adminUsers(request, env) {
  await requireAdmin(request, env);
  const { results } = await env.DB.prepare(MEMBER_SQL + " ORDER BY u.created_at DESC LIMIT 5000").all();
  return json({ members: results.map((r) => adminMember(r, env)) });
}

async function loadMember(env, id) {
  const row = await env.DB.prepare(MEMBER_SQL + " AND u.id = ?").bind(id).first();
  if (!row) fail(404, "That member wasn't found.");
  return row;
}

async function adminUser(request, env, id) {
  await requireAdmin(request, env);
  const member = adminMember(await loadMember(env, id), env);
  const { results } = await env.DB.prepare(PAYMENT_SQL + " WHERE p.user_id = ? ORDER BY p.created_at DESC LIMIT 200").bind(id).all();
  return json({ member, payments: results });
}

async function adminPayments(request, env) {
  await requireAdmin(request, env);
  const { results } = await env.DB.prepare(PAYMENT_SQL + " ORDER BY p.created_at DESC LIMIT 1000").all();
  return json({ payments: results });
}

async function memberResponse(env, id) {
  return json({ member: adminMember(await loadMember(env, id), env) });
}

const ADMIN_ACTIONS = {
  // Stop access: blocks log in, logs them out everywhere and closes their order form. Data is kept.
  async suspend(request, env, id) {
    await requireAdmin(request, env);
    const data = await body(request);
    await loadMember(env, id);
    await env.DB.batch([
      env.DB.prepare("UPDATE users SET suspended_at = COALESCE(suspended_at, ?), suspend_reason = ? WHERE id = ? AND role != 'admin'")
        .bind(Date.now(), str(data.reason, 300) || null, id),
      env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(id),
    ]);
    return memberResponse(env, id);
  },

  async restore(request, env, id) {
    await requireAdmin(request, env);
    await loadMember(env, id);
    await env.DB.prepare("UPDATE users SET suspended_at = NULL, suspend_reason = NULL WHERE id = ? AND role != 'admin'").bind(id).run();
    return memberResponse(env, id);
  },

  // For payments received outside the website (for example bKash Send Money).
  async payment(request, env, id) {
    await requireAdmin(request, env);
    const data = await body(request);
    const row = await loadMember(env, id);
    const amount = money(data.amount);
    if (!amount) fail(400, "Please enter the amount received.");
    if (!PAYMENT_METHODS[data.method]) fail(400, "Please choose how they paid.");
    const months = Number(data.months);
    if (!Number.isInteger(months) || months < 1 || months > 12) fail(400, "Months must be between 1 and 12.");
    const now = Date.now();
    const start = Math.max(now, row.trial_ends_at, row.paid_until || 0);
    const end = start + months * 30 * DAY;
    await env.DB.batch([
      env.DB.prepare("UPDATE users SET paid_until = ?, grace_until = NULL WHERE id = ?").bind(end, id),
      env.DB.prepare(
        "INSERT INTO payments (user_id, email, amount, method, reference, note, period_start, period_end, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
      ).bind(id, row.email, amount, data.method, str(data.reference, 80) || null, str(data.note, 300) || null, start, end, now),
    ]);
    return memberResponse(env, id);
  },

  // A one-hour password reset link the admin can send the member (for example on WhatsApp).
  async "reset-link"(request, env, id, url) {
    await requireAdmin(request, env);
    const row = await loadMember(env, id);
    if (row.suspended_at) fail(400, "Restore this member's access first.");
    return json({ link: await createLink(env, url, row.email, "reset"), hours: LINK_HOURS.reset });
  },
};

// ------------------------------------------------------------------ manual bKash payments
// Members send money to the admin's bKash number, then submit the Transaction
// ID (TrxID). The admin checks it in their bKash app and confirms or rejects it.
const GRACE_DAYS = 3;
const MAX_CLAIM_MONTHS = 12;
const BKASH_TYPES = { personal: "Send Money", merchant: "Payment" };

async function getConfig(env) {
  const { results } = await env.DB.prepare("SELECT key, value FROM app_config").all();
  const c = Object.fromEntries(results.map((r) => [r.key, r.value]));
  return {
    bkashEnabled: c.bkash_enabled === "true" && Boolean(c.bkash_number),
    bkashNumber: c.bkash_number || "",
    bkashType: BKASH_TYPES[c.bkash_type] ? c.bkash_type : "personal",
    bkashMethod: BKASH_TYPES[c.bkash_type] || BKASH_TYPES.personal,
  };
}

// Bangladesh mobile number -> 01XXXXXXXXX, or "" if it isn't one.
function bdMobile(v) {
  let d = String(v || "").replace(/[\s\-()]/g, "");
  if (d.startsWith("+")) d = d.slice(1);
  if (d.startsWith("880")) d = d.slice(2);
  return /^01[3-9]\d{8}$/.test(d) ? d : "";
}

const CLAIM_SQL = `
  SELECT c.id, c.user_id AS userId, c.months, c.amount, c.trx_id AS trxId, c.sender, c.status, c.reason,
         c.created_at AS createdAt, c.reviewed_at AS reviewedAt`;

function claimOut(c) {
  return { id: c.id, months: c.months, amount: c.amount, trxId: c.trxId, sender: c.sender, status: c.status, reason: c.reason || "", createdAt: c.createdAt, reviewedAt: c.reviewedAt };
}

async function bkashStatus(request, env) {
  const user = await requireUser(request, env);
  const cfg = await getConfig(env);
  const { results } = await env.DB.prepare(CLAIM_SQL + " FROM payment_claims c WHERE c.user_id = ? ORDER BY c.created_at DESC LIMIT 10")
    .bind(user.id).all();
  const recentReject = await env.DB.prepare("SELECT 1 FROM payment_claims WHERE user_id = ? AND status = 'rejected' AND reviewed_at > ?")
    .bind(user.id, Date.now() - 60 * DAY).first();
  return json({
    bkash: cfg.bkashEnabled ? { number: cfg.bkashNumber, method: cfg.bkashMethod } : null,
    priceBdt: price(env),
    graceDays: recentReject ? 0 : GRACE_DAYS,
    claims: results.map(claimOut),
  });
}

async function submitClaim(request, env) {
  const user = await requireUser(request, env);
  if (user.role === "admin") fail(400, "Admins don't pay.");
  const cfg = await getConfig(env);
  if (!cfg.bkashEnabled) fail(400, "bKash payments aren't switched on yet.");
  const data = await body(request);
  const months = Number(data.months);
  if (!Number.isInteger(months) || months < 1 || months > MAX_CLAIM_MONTHS) fail(400, "Please choose how many months you paid for.");
  const trxId = str(data.trxId, 40).toUpperCase().replace(/\s+/g, "");
  if (!/^[A-Z0-9]{8,12}$/.test(trxId)) fail(400, "That doesn't look like a bKash Transaction ID. It's 10 letters and numbers, for example 9BC4D7E2F1, in your bKash app or SMS.");
  const sender = bdMobile(data.sender);
  if (!sender) fail(400, "Please enter the bKash number you paid from, for example 01712345678.");
  await rateLimit(env, request, `claim:${user.id}`, 5, DAY);

  const pending = await env.DB.prepare("SELECT id FROM payment_claims WHERE user_id = ? AND status = 'pending'").bind(user.id).first();
  if (pending) fail(400, "We're still checking your last payment. You can send another once it's confirmed.");
  const used = await env.DB.prepare(
    "SELECT 1 FROM payment_claims WHERE trx_id = ?1 UNION ALL SELECT 1 FROM payments WHERE UPPER(reference) = ?1 LIMIT 1"
  ).bind(trxId).first();
  if (used) fail(400, "This Transaction ID has already been used. Please check it, or contact us if you think this is a mistake.");

  // Keep them using their account while we check, unless a recent payment of theirs was rejected.
  const now = Date.now();
  const recentReject = await env.DB.prepare("SELECT 1 FROM payment_claims WHERE user_id = ? AND status = 'rejected' AND reviewed_at > ?")
    .bind(user.id, now - 60 * DAY).first();
  const grace = recentReject ? null : now + GRACE_DAYS * DAY;
  await env.DB.batch([
    env.DB.prepare("INSERT INTO payment_claims (user_id, months, amount, trx_id, sender, created_at) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(user.id, months, months * price(env), trxId, sender, now),
    env.DB.prepare("UPDATE users SET grace_until = ? WHERE id = ?").bind(grace, user.id),
  ]);
  const updated = await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(user.id).first();
  return json({ user: publicUser(updated, env), grace: Boolean(grace) });
}

async function adminClaims(request, env, url) {
  await requireAdmin(request, env);
  const status = ["pending", "confirmed", "rejected"].includes(url.searchParams.get("status")) ? url.searchParams.get("status") : "pending";
  const { results } = await env.DB.prepare(CLAIM_SQL + `, u.name, u.email, u.trial_ends_at AS trialEndsAt, u.paid_until AS paidUntil,
         json_extract(s.data, '$.bakeryName') AS bakeryName
    FROM payment_claims c JOIN users u ON u.id = c.user_id LEFT JOIN settings s ON s.user_id = u.id
    WHERE c.status = ? ORDER BY c.created_at ${status === "pending" ? "ASC" : "DESC"} LIMIT 500`).bind(status).all();
  return json({ claims: results.map((c) => ({ ...claimOut(c), userId: c.userId, name: c.name, email: c.email, bakeryName: c.bakeryName || "", trialEndsAt: c.trialEndsAt, paidUntil: c.paidUntil })) });
}

async function loadPendingClaim(env, id) {
  const c = await env.DB.prepare("SELECT * FROM payment_claims WHERE id = ?").bind(id).first();
  if (!c) fail(404, "That payment wasn't found.");
  if (c.status !== "pending") fail(400, `This payment was already ${c.status}.`);
  return c;
}

async function confirmClaim(request, env, id) {
  await requireAdmin(request, env);
  const data = await body(request);
  const c = await loadPendingClaim(env, id);
  const row = await loadMember(env, c.user_id);
  // The admin can correct the amount if the member sent a different sum.
  const amount = data.amount === undefined ? c.amount : money(data.amount);
  if (!amount) fail(400, "Please enter the amount you received.");
  const months = data.months === undefined ? c.months : Number(data.months);
  if (!Number.isInteger(months) || months < 1 || months > MAX_CLAIM_MONTHS) fail(400, "Months must be between 1 and 12.");
  const now = Date.now();
  const start = Math.max(now, row.trial_ends_at, row.paid_until || 0);
  const end = start + months * 30 * DAY;
  // Mark it confirmed first, so two clicks can't add the months twice.
  const claimed = await env.DB.prepare("UPDATE payment_claims SET status = 'confirmed', reviewed_at = ?, amount = ?, months = ? WHERE id = ? AND status = 'pending'")
    .bind(now, amount, months, id).run();
  if (!claimed.meta.changes) fail(400, "This payment was already checked.");
  const pay = await env.DB.prepare(
    "INSERT INTO payments (user_id, email, amount, method, reference, note, period_start, period_end, created_at) VALUES (?, ?, ?, 'bkash', ?, ?, ?, ?, ?) RETURNING id"
  ).bind(c.user_id, row.email, amount, c.trx_id, `From ${c.sender}`, start, end, now).first();
  await env.DB.batch([
    env.DB.prepare("UPDATE users SET paid_until = ?, grace_until = NULL WHERE id = ?").bind(end, c.user_id),
    env.DB.prepare("UPDATE payment_claims SET payment_id = ? WHERE id = ?").bind(pay.id, id),
  ]);
  return json({ ok: true, paidUntil: end });
}

async function rejectClaim(request, env, id) {
  await requireAdmin(request, env);
  const data = await body(request);
  const reason = str(data.reason, 300);
  if (!reason) fail(400, "Please tell the member why, so they can fix it.");
  const c = await loadPendingClaim(env, id);
  const now = Date.now();
  const done = await env.DB.prepare("UPDATE payment_claims SET status = 'rejected', reason = ?, reviewed_at = ? WHERE id = ? AND status = 'pending'")
    .bind(reason, now, id).run();
  if (!done.meta.changes) fail(400, "This payment was already checked.");
  await env.DB.prepare("UPDATE users SET grace_until = NULL WHERE id = ?").bind(c.user_id).run();
  return json({ ok: true });
}

async function adminGetConfig(request, env) {
  await requireAdmin(request, env);
  return json({ config: await getConfig(env) });
}

async function adminPutConfig(request, env) {
  await requireAdmin(request, env);
  const data = await body(request);
  const number = bdMobile(data.bkashNumber);
  if (data.bkashNumber && !number) fail(400, "Please enter your bKash number as 11 digits, for example 01712345678.");
  const enabled = data.bkashEnabled === true;
  if (enabled && !number) fail(400, "Add your bKash number before switching bKash payments on.");
  const type = BKASH_TYPES[data.bkashType] ? data.bkashType : "personal";
  const put = (k, v) => env.DB.prepare("INSERT OR REPLACE INTO app_config (key, value) VALUES (?, ?)").bind(k, v);
  await env.DB.batch([put("bkash_number", number), put("bkash_type", type), put("bkash_enabled", String(enabled))]);
  return json({ config: await getConfig(env) });
}

// ------------------------------------------------------------------ order form photos
const MAX_PHOTOS = 3;
const MAX_PHOTO_BYTES = 1000000;  // after resizing in the browser most are far smaller
const MAX_PHOTOS_PER_DAY = 100;   // per bakery, so a form can't be used to fill the database

// Photos arrive as data URLs. Only real JPEG and PNG files are kept, checked by
// their first bytes rather than by what the browser says they are.
function readPhotos(list) {
  if (list === undefined || list === null) return [];
  if (!Array.isArray(list)) fail(400, "Invalid photos.");
  if (list.length > MAX_PHOTOS) fail(400, `You can add up to ${MAX_PHOTOS} photos.`);
  return list.map((p) => {
    const m = typeof p === "string" && p.match(/^data:image\/(?:jpeg|png);base64,([A-Za-z0-9+/]+={0,2})$/);
    if (!m) fail(400, "Photos must be JPG or PNG images.");
    if (m[1].length > Math.ceil(MAX_PHOTO_BYTES / 3) * 4) fail(400, "One of the photos is too large. Please choose a smaller one.");
    const bin = atob(m[1]);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    const png = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
    if (!jpeg && !png) fail(400, "Photos must be JPG or PNG images.");
    return { mime: jpeg ? "image/jpeg" : "image/png", bytes };
  });
}

// Only the baker who owns the order can see its photos.
async function orderPhoto(request, env, orderId, photoId) {
  const user = await requireMember(request, env);
  const row = await env.DB.prepare(
    "SELECT p.mime, p.data, o.number FROM order_photos p JOIN orders o ON o.id = p.order_id WHERE p.id = ? AND p.order_id = ? AND o.user_id = ?"
  ).bind(photoId, orderId, user.id).first();
  if (!row) fail(404, "That photo wasn't found.");
  return new Response(new Uint8Array(row.data), {
    headers: {
      "Content-Type": row.mime,
      "Content-Disposition": `inline; filename="order-${row.number}-photo-${photoId}.${row.mime === "image/png" ? "png" : "jpg"}"`,
      "Cache-Control": "private, max-age=86400",
      "Content-Security-Policy": "default-src 'none'",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
