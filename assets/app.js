/* =================================================================
   Crumbwise members' area (single page, hash routes)
   #dashboard  #orders  #calendar  #pricing  #ingredients  #messages  #form  #settings  #billing  #guide
   ================================================================= */
(function () {
  "use strict";

  const view = document.getElementById("view");
  const dialog = document.getElementById("order-dialog");
  const state = { user: null, settings: null, orders: [], payments: [], month: null, filter: "open", search: "" };

  // ---------------------------------------------------------------- helpers
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  const moneyFmt = new Intl.NumberFormat("en-BD", { style: "currency", currency: "BDT", currencyDisplay: "narrowSymbol", maximumFractionDigits: 0 });
  const money = (n) => (n === null || n === undefined || n === "" ? "–" : moneyFmt.format(n));

  const pad = (n) => String(n).padStart(2, "0");
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const today = () => ymd(new Date());
  const addDays = (s, n) => { const d = new Date(s + "T00:00:00"); d.setDate(d.getDate() + n); return ymd(d); };
  const fmtDate = (s, opts = { weekday: "short", day: "numeric", month: "short", year: "numeric" }) =>
    s ? new Date(s + "T00:00:00").toLocaleDateString("en-GB", opts) : "No date";
  const fmtStamp = (ms) => new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

  async function api(path, method = "GET", data) {
    if (data === undefined && method !== "GET") data = {};
    const res = await fetch(path, {
      method,
      headers: data !== undefined ? { "Content-Type": "application/json" } : {},
      body: data !== undefined ? JSON.stringify(data) : undefined,
      credentials: "same-origin",
    });
    let out = {};
    try { out = await res.json(); } catch (_) { /* empty */ }
    if (res.status === 401) { location.href = "/login"; throw new Error("Please log in."); }
    if (res.status === 402) { if (await refreshMe()) route(); throw new Error(out.error); }
    if (!res.ok) throw new Error(out.error || "Something went wrong. Please try again.");
    return out;
  }

  let toastTimer;
  function toast(msg) {
    const el = document.querySelector("[data-toast]");
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 2600);
  }

  async function copy(text) {
    try { await navigator.clipboard.writeText(text); }
    catch (_) {
      const ta = Object.assign(document.createElement("textarea"), { value: text });
      document.body.appendChild(ta); ta.select(); document.execCommand("copy"); ta.remove();
    }
    toast("Copied");
  }

  const SUPPORT_EMAIL = "crumbwise.business@gmail.com";
  const lines = (text) => String(text || "").split("\n").map((s) => s.trim()).filter(Boolean);

  // ---------------------------------------------------------------- order maths
  const statusName = (i) => state.settings.statuses[i] || "";
  const chip = (i) => `<span class="chip chip--${i}">${esc(statusName(i))}</span>`;
  const advanceDue = (o) => (o.total == null ? null : Math.ceil(o.total * state.settings.advancePercent / 100));
  const balance = (o) => (o.total == null ? null : o.total - (o.advancePaid || 0));
  const isOpen = (o) => o.status < 5;
  const isLate = (o) => o.deliveryDate && o.deliveryDate < today() && isOpen(o);
  const isOwed = (o) => o.status >= 4 && balance(o) > 0;
  const byDate = (a, b) => (a.deliveryDate || "9999").localeCompare(b.deliveryDate || "9999") || a.number - b.number;

  // ---------------------------------------------------------------- account
  async function refreshMe() {
    const res = await fetch("/api/me", { credentials: "same-origin" });
    if (!res.ok) { location.href = "/login"; return false; }
    state.user = (await res.json()).user;
    if (state.user.role === "admin") { location.replace("/admin/"); return false; }
    document.querySelector("[data-user-name]").textContent = state.user.name;
    document.querySelector("[data-user-email]").textContent = state.user.email;
    return true;
  }

  function renderBanner() {
    const b = state.user.billing;
    const el = document.querySelector("[data-banner]");
    let html = "";
    if (b.state === "trial" && b.active) {
      const days = Math.max(0, Math.ceil((b.trialEndsAt - Date.now()) / 86400000));
      html = `<div class="alert alert--info"><span><strong>Free month:</strong> ${days} day${days === 1 ? "" : "s"} left (until ${esc(fmtStamp(b.trialEndsAt))}). Then ${esc(money(b.priceBdt))} a month.</span><a class="btn btn--ghost btn--sm" href="#billing">Subscription</a></div>`;
    }
    if (b.state === "checking") {
      html = `<div class="alert alert--info"><span><strong>We're checking your bKash payment.</strong> Your account stays open until ${esc(fmtStamp(b.graceUntil))} while we do.</span><a class="btn btn--ghost btn--sm" href="#billing">Subscription</a></div>`;
    }
    el.innerHTML = html;
    el.hidden = !html;
  }

  async function loadData() {
    const [s, o] = await Promise.all([api("/api/settings"), api("/api/orders")]);
    state.settings = s.settings;
    state.orders = o.orders;
    document.querySelector("[data-bakery-name]").textContent = state.settings.bakeryName || "My bakery";
    updateTitle();
  }

  // ---------------------------------------------------------------- tab title
  // "(2) Mitu's Cakes | Crumbwise" while 2 order form requests wait for a quote.
  const newRequests = () => state.orders.filter((o) => o.status === 0 && o.source === "form");
  function updateTitle() {
    if (!state.settings) return;
    const n = newRequests().length;
    document.title = `${n ? `(${n}) ` : ""}${state.settings.bakeryName || "My bakery"} | Crumbwise`;
  }

  // Every few minutes, check for new requests so the title stays current even
  // when the tab is in the background. If something changed, reload the orders
  // and redraw the page, unless the baker is in the middle of typing.
  const CHECK_EVERY = 3 * 60 * 1000;
  let lastCheck = Date.now();
  async function checkNewRequests() {
    if (!state.settings || !state.user.billing.active || Date.now() - lastCheck < 30000) return;
    lastCheck = Date.now();
    let out;
    try {
      const res = await fetch("/api/orders/new-count", { credentials: "same-origin" });
      if (!res.ok) return;
      out = await res.json();
    } catch (_) { return; } // offline: try again next time
    const mine = newRequests();
    const latest = mine.reduce((m, o) => Math.max(m, o.id), 0);
    if (out.count === mine.length && out.latest === latest) return;
    try { state.orders = (await api("/api/orders")).orders; } catch (_) { return; }
    updateTitle();
    const busy = document.querySelector("dialog[open]") || (document.activeElement && view.contains(document.activeElement) && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName));
    const name = location.hash.slice(1) || "dashboard";
    if (!busy && ["dashboard", "orders", "calendar"].includes(name)) route();
    if (out.latest > latest) toast(out.count === 1 ? "New order request from your form" : `${out.count} order requests waiting for a quote`);
  }
  setInterval(checkNewRequests, CHECK_EVERY);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") checkNewRequests(); });

  // ---------------------------------------------------------------- router
  const routes = { dashboard: renderDashboard, orders: renderOrders, calendar: renderCalendar, pricing: renderPricing, ingredients: renderIngredients, messages: renderMessages, form: renderFormSettings, settings: renderSettings, billing: renderBilling, guide: renderGuide };
  const navFor = { ingredients: "pricing" };

  async function route() {
    if (!state.user) return; // logged out or session ended; the page is already redirecting
    const active = state.user.billing.active;
    document.querySelector("[data-nav]").hidden = !active;
    renderBanner();
    if (!active) return renderLocked();
    if (!state.settings) {
      try { await loadData(); } catch (err) { view.innerHTML = `<div class="alert alert--error">${esc(err.message)}</div>`; return; }
    }
    let name = location.hash.slice(1) || "dashboard";
    if (!routes[name]) name = "dashboard";
    document.querySelectorAll("[data-nav] a").forEach((a) => {
      if (a.getAttribute("href") === "#" + (navFor[name] || name)) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    });
    routes[name]();
    updateTitle();
  }
  window.addEventListener("hashchange", () => { route(); view.focus({ preventScroll: true }); window.scrollTo(0, 0); });

  // ---------------------------------------------------------------- dashboard
  function renderDashboard() {
    const t = today();
    const week = addDays(t, 7);
    const month = t.slice(0, 7);
    const open = state.orders.filter(isOpen);
    const kpis = [
      ["Due today", open.filter((o) => o.deliveryDate === t).length],
      ["Due in the next 7 days", open.filter((o) => o.deliveryDate >= t && o.deliveryDate < week).length],
      ["Waiting for advance", state.orders.filter((o) => o.status === 1).length],
      ["Balance to collect", money(state.orders.filter((o) => o.status >= 2 && o.status <= 4).reduce((s, o) => s + Math.max(0, balance(o) || 0), 0))],
      ["Delivered this month", money(state.orders.filter((o) => o.status === 5 && (o.deliveryDate || "").startsWith(month)).reduce((s, o) => s + (o.total || 0), 0))],
    ];
    const upcoming = open.filter((o) => o.deliveryDate && o.deliveryDate >= t).sort(byDate).slice(0, 10);
    const late = open.filter(isLate).sort(byDate);
    const newFromForm = state.orders.filter((o) => o.status === 0 && o.source === "form").length;

    view.innerHTML = `
      <div class="page-head">
        <div><h1>${esc(state.settings.bakeryName || "Your bakery")}</h1><p>${esc(fmtDate(t, { weekday: "long", day: "numeric", month: "long", year: "numeric" }))}</p></div>
        <button class="btn btn--primary" type="button" data-new>+ New order</button>
      </div>
      ${newFromForm ? `<div class="alert alert--info"><strong>${newFromForm} new request${newFromForm === 1 ? "" : "s"}</strong> from your order form ${newFromForm === 1 ? "is" : "are"} waiting for a quote. <a href="#orders" data-filter-enquiry>See them</a></div>` : ""}
      <div data-guide-slot></div>
      ${late.length ? `<div class="alert alert--error"><strong>${late.length} order${late.length === 1 ? "" : "s"}</strong> past the delivery date ${late.length === 1 ? "isn't" : "aren't"} marked ${esc(statusName(5))}. <a href="#orders" data-filter-late>Check them</a></div>` : ""}
      <div class="kpis">${kpis.map(([l, v]) => `<div class="kpi"><div class="kpi__label">${esc(l)}</div><div class="kpi__value">${esc(v)}</div></div>`).join("")}</div>
      <div class="grid-2">
        <section class="card">
          <h2>Coming up</h2>
          ${upcoming.length ? orderTable(upcoming, true) : `<p class="empty">No upcoming orders yet. Add one with <strong>New order</strong>, or share your order form.</p>`}
        </section>
        <section class="card">
          <h2>Orders by status</h2>
          <div class="status-list">
            ${state.settings.statuses.map((_, i) => {
              const list = state.orders.filter((o) => o.status === i);
              return `<div class="status-row">${chip(i)}<span>${list.length} · ${esc(money(list.reduce((s, o) => s + (o.total || 0), 0)))}</span></div>`;
            }).join("")}
          </div>
        </section>
      </div>`;
    view.querySelector("[data-new]").addEventListener("click", () => openOrder());
    renderGuideCard(view.querySelector("[data-guide-slot]"));
    const fe = view.querySelector("[data-filter-enquiry]");
    if (fe) fe.addEventListener("click", () => { state.filter = "0"; });
    const fl = view.querySelector("[data-filter-late]");
    if (fl) fl.addEventListener("click", () => { state.filter = "late"; });
    bindRows();
  }

  function orderTable(list, compact) {
    return `<div class="table-wrap"><table class="table">
      <thead><tr><th>#</th><th>Delivery</th><th>Customer</th><th>Cake</th>${compact ? "" : "<th class=num>Total</th><th class=num>Paid</th>"}<th class="num">Balance</th><th>Status</th></tr></thead>
      <tbody>${list.map((o) => `
        <tr data-id="${o.id}" tabindex="0">
          <td>${o.number}</td>
          <td class="${isLate(o) ? "late" : ""}">${esc(fmtDate(o.deliveryDate, { day: "numeric", month: "short" }))}${o.deliveryTime ? `<div class="muted">${esc(o.deliveryTime)}</div>` : ""}</td>
          <td>${esc(o.customer)}${o.source === "form" ? '<span class="tag">Form</span>' : ""}${o.phone ? `<div class="muted">${esc(o.phone)}</div>` : ""}</td>
          <td>${esc(o.cake)}</td>
          ${compact ? "" : `<td class="num">${esc(money(o.total))}</td><td class="num">${esc(money(o.advancePaid))}</td>`}
          <td class="num ${isOwed(o) ? "owed" : ""}">${esc(money(balance(o)))}</td>
          <td>${chip(o.status)}</td>
        </tr>`).join("")}</tbody></table></div>`;
  }

  function bindRows() {
    view.querySelectorAll("tr[data-id]").forEach((tr) => {
      const open = () => openOrder(state.orders.find((o) => o.id === Number(tr.dataset.id)));
      tr.addEventListener("click", open);
      tr.addEventListener("keydown", (e) => { if (e.key === "Enter") open(); });
    });
  }

  // ---------------------------------------------------------------- orders list
  function renderOrders() {
    view.innerHTML = `
      <div class="page-head">
        <div><h1>Orders</h1><p>Every order, from first enquiry to delivered. Click a row to edit it.</p></div>
        <button class="btn btn--primary" type="button" data-new>+ New order</button>
      </div>
      <div class="toolbar">
        <input class="input" type="search" placeholder="Search name, phone or cake" aria-label="Search orders" data-search value="${esc(state.search)}">
        <select class="select" aria-label="Filter by status" data-filter>
          <option value="open">Not yet ${esc(statusName(5)).toLowerCase()}</option>
          <option value="all">All orders</option>
          <option value="late">Past date, not ${esc(statusName(5)).toLowerCase()}</option>
          ${state.settings.statuses.map((s, i) => `<option value="${i}">${esc(s)}</option>`).join("")}
        </select>
      </div>
      <div data-list></div>`;
    const select = view.querySelector("[data-filter]");
    select.value = state.filter;
    const draw = () => {
      const q = state.search.toLowerCase();
      let list = state.orders.slice().sort(byDate);
      if (state.filter === "open") list = list.filter(isOpen);
      else if (state.filter === "late") list = list.filter(isLate);
      else if (state.filter !== "all") list = list.filter((o) => o.status === Number(state.filter));
      if (q) list = list.filter((o) => [o.customer, o.phone, o.cake, o.notes, String(o.number)].join(" ").toLowerCase().includes(q));
      view.querySelector("[data-list]").innerHTML = list.length ? orderTable(list, false) : `<p class="empty card">No orders here yet.</p>`;
      bindRows();
    };
    select.addEventListener("change", () => { state.filter = select.value; draw(); });
    view.querySelector("[data-search]").addEventListener("input", (e) => { state.search = e.target.value; draw(); });
    view.querySelector("[data-new]").addEventListener("click", () => openOrder());
    draw();
  }

  // ---------------------------------------------------------------- order dialog
  let editing = null;
  const dform = dialog.querySelector("form");
  const dError = dialog.querySelector("[data-dialog-error]");

  function fillSelect(select, options, current) {
    const opts = options.slice();
    if (current && !opts.includes(current)) opts.unshift(current);
    select.innerHTML = `<option value="">Choose…</option>` + opts.map((o) => `<option>${esc(o)}</option>`).join("");
    select.value = current || "";
  }

  function updateAdvanceHint() {
    const total = dform.total.value === "" ? null : Number(dform.total.value);
    dialog.querySelector("[data-advance-due]").textContent =
      total == null ? "" : `Advance due (${state.settings.advancePercent}%): ${money(Math.ceil(total * state.settings.advancePercent / 100))}`;
  }
  dform.total.addEventListener("input", updateAdvanceHint);

  function openOrder(order, prefill) {
    editing = order || null;
    dError.hidden = true;
    dialog.querySelector("#order-dialog-title").textContent = order ? `Order #${order.number}` : "New order";
    const o = order || { status: 0, advancePaid: 0, ...(prefill || {}) };
    dform.customer.value = o.customer || "";
    dform.phone.value = o.phone || "";
    fillSelect(dform.channel, state.settings.channels, o.channel);
    fillSelect(dform.occasion, state.settings.occasions, o.occasion);
    dform.cake.value = o.cake || "";
    dform.deliveryDate.value = o.deliveryDate || "";
    dform.deliveryTime.value = o.deliveryTime || "";
    dform.total.value = o.total ?? "";
    dform.advancePaid.value = o.advancePaid || "";
    dform.status.innerHTML = state.settings.statuses.map((s, i) => `<option value="${i}">${esc(s)}</option>`).join("");
    dform.status.value = String(o.status);
    dform.notes.value = o.notes || "";
    const det = dialog.querySelector("[data-form-details]");
    if (o.details) {
      const d = o.details;
      const rows = [
        ["Contact by", d.contactBy], ["Facebook / Instagram", d.social], ["Pickup or delivery", d.delivery], ["Address", d.address],
        ["Size", d.size], ["Flavour", d.flavour], ["Finish", d.finish], ["Tiers", d.tiers], ["Design", d.design],
        ["Colours", d.colours], ["Message on cake", d.message], ["Dietary", d.dietary], ["Budget", d.budget], ["Anything else", d.extra],
      ].filter(([, v]) => v);
      dialog.querySelector("[data-details-text]").textContent = rows.map(([k, v]) => `${k}: ${v}`).join("\n");
      const ph = Array.isArray(d.photos) ? d.photos.filter((id) => Number.isInteger(id)) : [];
      const box = dialog.querySelector("[data-details-photos]");
      box.innerHTML = ph.length ? `<p class="field__label" style="margin-top:12px">Design photos <span class="muted">(tap to open full size)</span></p><div class="photo-list">${ph.map((id, i) =>
        `<a class="photo-item" href="/api/orders/${o.id}/photos/${id}" target="_blank" rel="noopener"><img src="/api/orders/${o.id}/photos/${id}" alt="Design photo ${i + 1}" loading="lazy"></a>`).join("")}</div>` : "";
      det.hidden = false;
    } else det.hidden = true;
    dialog.querySelector("[data-delete]").hidden = !order;
    dialog.querySelector("[data-price-it]").hidden = !order;
    dialog.querySelector("[data-msg]").hidden = !order;
    updateAdvanceHint();
    dialog.showModal();
    document.body.classList.add("dialog-open");
    dform.customer.focus();
  }

  dialog.addEventListener("close", () => document.body.classList.remove("dialog-open"));
  dialog.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", () => dialog.close()));
  dialog.addEventListener("click", (e) => { if (e.target === dialog) dialog.close(); });

  dform.addEventListener("submit", async (e) => {
    e.preventDefault();
    const data = {
      customer: dform.customer.value, phone: dform.phone.value, channel: dform.channel.value, occasion: dform.occasion.value,
      cake: dform.cake.value, deliveryDate: dform.deliveryDate.value || null, deliveryTime: dform.deliveryTime.value,
      total: dform.total.value === "" ? null : Number(dform.total.value),
      advancePaid: dform.advancePaid.value === "" ? 0 : Number(dform.advancePaid.value),
      status: Number(dform.status.value), notes: dform.notes.value,
    };
    if (!data.customer.trim()) { dError.textContent = "Please enter the customer's name."; dError.hidden = false; return; }
    const btn = dform.querySelector('[type="submit"]');
    btn.disabled = true;
    try {
      if (editing) {
        const { order } = await api(`/api/orders/${editing.id}`, "PUT", data);
        state.orders = state.orders.map((o) => (o.id === order.id ? order : o));
        toast(`Order #${order.number} saved`);
      } else {
        const { order } = await api("/api/orders", "POST", data);
        state.orders.push(order);
        toast(`Order #${order.number} added`);
      }
      dialog.close();
      route();
    } catch (err) { dError.textContent = err.message; dError.hidden = false; }
    finally { btn.disabled = false; }
  });

  dialog.querySelector("[data-delete]").addEventListener("click", async () => {
    if (!editing || !confirm(`Delete order #${editing.number} for ${editing.customer}? This can't be undone.`)) return;
    try {
      await api(`/api/orders/${editing.id}`, "DELETE");
      state.orders = state.orders.filter((o) => o.id !== editing.id);
      dialog.close();
      toast("Order deleted");
      route();
    } catch (err) { dError.textContent = err.message; dError.hidden = false; }
  });

  dialog.querySelector("[data-msg]").addEventListener("click", () => {
    if (!editing) return;
    const order = editing;
    dialog.close();
    openMessage(order);
  });

  dialog.querySelector("[data-price-it]").addEventListener("click", () => {
    if (!editing) return;
    const order = editing;
    dialog.close();
    startPricingFor(order);
  });

  // ---------------------------------------------------------------- calendar
  function renderCalendar() {
    if (!state.month) state.month = today().slice(0, 7) + "-01";
    const first = new Date(state.month + "T00:00:00");
    const start = new Date(first);
    start.setDate(1 - ((first.getDay() + 6) % 7)); // back to Monday
    const t = today();
    const booked = state.orders.filter((o) => o.status >= 2 && o.deliveryDate);
    const cells = [];
    for (let i = 0; i < 42; i++) {
      const d = new Date(start); d.setDate(start.getDate() + i);
      const key = ymd(d);
      const list = booked.filter((o) => o.deliveryDate === key);
      const cls = ["cal__day", d.getMonth() !== first.getMonth() && "is-out", key === t && "is-today", list.length >= state.settings.dailyLimit && "is-busy"].filter(Boolean).join(" ");
      cells.push(`<div class="${cls}">
        <div class="cal__date">${d.getDate()}</div>
        ${list.length ? `<div class="cal__count">${list.length} order${list.length === 1 ? "" : "s"}</div>` : ""}
        ${list.map((o) => `<button type="button" class="cal__item chip--${o.status}" data-id="${o.id}" title="${esc(o.customer + ": " + o.cake)}">${esc(o.cake || o.customer)}</button>`).join("")}
      </div>`);
    }
    view.innerHTML = `
      <div class="cal-head">
        <h2>${esc(first.toLocaleDateString("en-GB", { month: "long", year: "numeric" }))}</h2>
        <button class="btn btn--ghost btn--sm" type="button" data-move="-1" aria-label="Previous month">‹ Prev</button>
        <button class="btn btn--ghost btn--sm" type="button" data-move="0">Today</button>
        <button class="btn btn--ghost btn--sm" type="button" data-move="1" aria-label="Next month">Next ›</button>
      </div>
      <div class="cal">${["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => `<div class="cal__dow">${d}</div>`).join("")}${cells.join("")}</div>
      <p class="cal-legend">Shows ${esc(state.settings.statuses.slice(2).join(", "))} orders: an enquiry or quote doesn't book a day. Pink = today. Red = busy day (${state.settings.dailyLimit} or more orders; change this in Settings).</p>`;
    view.querySelectorAll("[data-move]").forEach((b) => b.addEventListener("click", () => {
      const step = Number(b.dataset.move);
      if (step === 0) state.month = today().slice(0, 7) + "-01";
      else { const d = new Date(state.month + "T00:00:00"); d.setMonth(d.getMonth() + step); state.month = ymd(d); }
      renderCalendar();
    }));
    view.querySelectorAll(".cal__item").forEach((b) => b.addEventListener("click", () => openOrder(state.orders.find((o) => o.id === Number(b.dataset.id)))));
  }

  // ---------------------------------------------------------------- pricing calculator
  const UNITS = ["g", "kg", "ml", "l", "pcs"];
  const num = (v) => (v === "" || v === null || v === undefined || isNaN(Number(v)) ? null : Number(v));
  const money2 = (n) => (n > 0 && n < 10 && n % 1 ? `৳${n.toFixed(2)}` : money(Math.round(n)));

  function blankCake() {
    return { ingredients: [{ name: "", amount: null }], ingredientsTotal: null, decorations: [{ name: "", cost: null }], hours: null, overhead: null, markupPercent: null, delivery: "" };
  }
  function exampleCake() {
    return {
      ingredients: [["Flour", 250], ["Sugar", 250], ["Butter", 100], ["Eggs", 4], ["Milk", 250], ["Oil", 100], ["Cocoa powder", 60],
        ["Baking powder", 10], ["Vanilla essence", 10], ["Whipping cream", 500], ["Dark chocolate", 150]].map(([name, amount]) => ({ name, amount })),
      ingredientsTotal: null,
      decorations: [{ name: "Printed topper", cost: 100 }, { name: "Sprinkles and pearls", cost: 50 }],
      hours: 4, overhead: null, markupPercent: null, delivery: "Inside my area",
    };
  }
  const newCalc = (data = blankCake(), name = "", id = null) => ({ id, name, data: JSON.parse(JSON.stringify(data)), dirty: false });

  function compute(d) {
    const p = state.settings.pricing;
    const byName = new Map(state.settings.ingredients.map((i) => [i.name.toLowerCase(), i]));
    const rows = d.ingredients.map((r) => {
      const ing = r.name ? byName.get(r.name.toLowerCase()) : null;
      return { ing, missing: Boolean(r.name && !ing), cost: ing && r.amount ? (r.amount * ing.packPrice) / ing.packSize : 0 };
    });
    const ingSubtotal = rows.reduce((s, r) => s + r.cost, 0);
    const ingredients = d.ingredientsTotal ?? ingSubtotal;
    const decorations = d.decorations.reduce((s, r) => s + (r.cost || 0), 0);
    const hours = d.hours || 0;
    const time = hours * p.hourlyRate;
    const overhead = d.overhead ?? p.overhead;
    const markupPercent = d.markupPercent ?? p.markupPercent;
    const totalCost = ingredients + decorations + time + overhead;
    const markup = (totalCost * markupPercent) / 100;
    const suggested = totalCost + markup;
    const rounded = suggested > 0 ? Math.ceil(suggested / p.roundTo - 1e-9) * p.roundTo : 0;
    const area = p.delivery.find((a) => a.name === d.delivery);
    const delivery = area ? area.charge : 0;
    const quote = rounded + delivery;
    const advance = Math.ceil((quote * state.settings.advancePercent) / 100);
    const earn = time + markup + (rounded - suggested);
    return { rows, ingSubtotal, ingredients, decorations, hours, time, overhead, markupPercent, totalCost, markup, suggested, rounded, delivery, quote, advance, balance: quote - advance, earn, perHour: hours > 0 ? earn / hours : null };
  }

  function startPricingFor(order) {
    state.pricingFor = order;
    if (!state.calc || !state.calc.dirty) state.calc = newCalc(blankCake(), order.cake || `Order #${order.number}`);
    if (location.hash === "#pricing") route(); else location.hash = "#pricing";
  }

  async function loadRecipes() {
    if (!state.recipes) state.recipes = (await api("/api/recipes")).recipes;
    return state.recipes;
  }

  function renderPricing() {
    if (!state.calc) state.calc = newCalc();
    const c = state.calc;
    const s = state.settings;
    const p = s.pricing;
    const pf = state.pricingFor;
    view.innerHTML = `
      <div class="page-head">
        <div><h1>Pricing calculator</h1><p>Work out a fair price from your real costs, your time and your profit.</p></div>
        <a class="btn btn--ghost" href="#ingredients">Ingredients &amp; rates</a>
      </div>
      ${pf ? `<div class="alert alert--info"><span>Pricing <strong>order #${pf.number}</strong> for ${esc(pf.customer)}${pf.cake ? `: ${esc(pf.cake)}` : ""}.</span><button class="btn btn--ghost btn--sm" type="button" data-cancel-for>Stop</button></div>` : ""}
      ${s.ingredients.length ? "" : `<div class="alert alert--error">Your ingredient list is empty. <a href="#ingredients">Add your ingredients and prices</a> first.</div>`}
      <section class="card saved-bar">
        <div class="field"><label class="field__label" for="c-saved">Saved cakes</label>
          <select class="select" id="c-saved" data-saved><option value="">Loading…</option></select></div>
        <div class="saved-bar__btns">
          <button class="btn btn--ghost btn--sm" type="button" data-blank>New cake</button>
          <button class="btn btn--ghost btn--sm" type="button" data-example>Try an example</button>
          <button class="btn btn--ghost btn--sm" type="button" data-del-recipe ${c.id ? "" : "hidden"}>Delete saved cake</button>
        </div>
      </section>
      <div class="calc">
        <form class="calc__main" data-calc novalidate>
          <section class="card">
            <div class="field"><label class="field__label" for="c-name">Cake name</label>
              <input class="input" id="c-name" name="name" maxlength="100" placeholder="e.g. 2 lb chocolate birthday cake, pink drip" value="${esc(c.name)}"></div>
          </section>
          <section class="card">
            <h2>1. Ingredients</h2>
            <p class="card__sub">Pick each ingredient and how much this cake uses, in the same unit as your ingredient list.</p>
            <div data-ing-rows></div>
            <button class="btn btn--ghost btn--sm" type="button" data-add-ing>+ Add ingredient</button>
            <div class="calc-line"><span>Ingredients subtotal</span><strong data-out="ingSubtotal"></strong></div>
            <div class="field calc-override"><label class="field__label" for="c-ingtotal">Or type the ingredients total instead (optional)</label>
              <input class="input" id="c-ingtotal" name="ingredientsTotal" type="number" min="0" step="1" inputmode="decimal" value="${esc(c.data.ingredientsTotal ?? "")}"></div>
          </section>
          <section class="card">
            <h2>2. Decorations and extras</h2>
            <p class="card__sub">Toppers, flowers, cake board, special box: anything just for this cake.</p>
            <div data-dec-rows></div>
            <button class="btn btn--ghost btn--sm" type="button" data-add-dec>+ Add item</button>
          </section>
          <section class="card">
            <h2>3. Time, overhead and profit</h2>
            <div class="form-row">
              <div class="field"><label class="field__label" for="c-hours">Hours for this cake</label>
                <input class="input" id="c-hours" name="hours" type="number" min="0" step="0.5" inputmode="decimal" value="${esc(c.data.hours ?? "")}">
                <span class="field__hint">Baking, cooling, decorating and clean-up, at ${esc(money(p.hourlyRate))}/hour.</span></div>
              <div class="field"><label class="field__label" for="c-overhead">Overhead (৳)</label>
                <input class="input" id="c-overhead" name="overhead" type="number" min="0" step="1" inputmode="numeric" placeholder="${esc(p.overhead)}" value="${esc(c.data.overhead ?? "")}">
                <span class="field__hint">Gas, electricity, foil, box. Leave empty to use ${esc(money(p.overhead))}.</span></div>
              <div class="field"><label class="field__label" for="c-markup">Markup (%)</label>
                <input class="input" id="c-markup" name="markupPercent" type="number" min="0" max="500" step="1" inputmode="numeric" placeholder="${esc(p.markupPercent)}" value="${esc(c.data.markupPercent ?? "")}">
                <span class="field__hint">Profit on top of costs. Leave empty to use ${esc(p.markupPercent)}%.</span></div>
            </div>
          </section>
          <section class="card">
            <h2>4. Delivery</h2>
            <div class="field" style="max-width:360px"><label class="field__label" for="c-delivery">Pickup or delivery</label>
              <select class="select" id="c-delivery" name="delivery">
                <option value="">No delivery charge</option>
                ${p.delivery.map((a) => `<option value="${esc(a.name)}">${esc(a.name)} (${esc(money(a.charge))})</option>`).join("")}
                ${c.data.delivery && !p.delivery.some((a) => a.name === c.data.delivery) ? `<option value="${esc(c.data.delivery)}">${esc(c.data.delivery)} (not in your list)</option>` : ""}
              </select></div>
          </section>
        </form>
        <aside class="calc__side">
          <section class="card summary">
            <h2>Price summary</h2>
            <dl class="sum">
              <div><dt>Ingredients</dt><dd data-out="ingredients"></dd></div>
              <div><dt>Decorations and extras</dt><dd data-out="decorations"></dd></div>
              <div><dt>Your time</dt><dd data-out="time"></dd></div>
              <div><dt>Overhead</dt><dd data-out="overhead"></dd></div>
              <div class="sum__total"><dt>Total cost</dt><dd data-out="totalCost"></dd></div>
              <div><dt data-out-label="markup">Markup</dt><dd data-out="markup"></dd></div>
              <div><dt>Suggested price</dt><dd data-out="suggested"></dd></div>
              <div><dt>Rounded up to the nearest ${esc(money(p.roundTo))}</dt><dd data-out="rounded"></dd></div>
              <div><dt>Delivery</dt><dd data-out="delivery"></dd></div>
              <div class="sum__quote"><dt>Price to quote</dt><dd data-out="quote"></dd></div>
              <div><dt>Advance to ask for (${esc(s.advancePercent)}%)</dt><dd data-out="advance"></dd></div>
              <div><dt>Balance on delivery</dt><dd data-out="balance"></dd></div>
              <div class="sum__earn"><dt>You earn from this cake</dt><dd data-out="earn"></dd></div>
              <div><dt>That's per hour</dt><dd data-out="perHour"></dd></div>
            </dl>
            <p class="field__hint">“You earn” is your time plus your profit: what's left after ingredients, decorations and overhead.</p>
            <div class="summary__btns">
              <button class="btn btn--primary btn--sm" type="button" data-save>Save cake</button>
              <button class="btn btn--ghost btn--sm" type="button" data-save-new ${c.id ? "" : "hidden"}>Save as a new cake</button>
              <button class="btn btn--ghost btn--sm" type="button" data-copy-msg>Copy price message</button>
              ${pf ? `<button class="btn btn--primary btn--sm" type="button" data-use-for>Use this price for order #${pf.number}</button>`
                   : `<button class="btn btn--ghost btn--sm" type="button" data-new-order>New order with this price</button>`}
            </div>
          </section>
        </aside>
      </div>
      <button class="calc-peek" type="button" data-peek><span>Price to quote</span><strong data-out-peek></strong><span class="calc-peek__more">See summary ↓</span></button>`;

    const form = view.querySelector("[data-calc]");
    view.querySelector("[data-peek]").addEventListener("click", () => view.querySelector(".summary").scrollIntoView({ behavior: "smooth", block: "start" }));
    form.delivery.value = c.data.delivery || "";
    drawCalcRows();
    updateCalc();

    form.addEventListener("input", () => { readCalc(); c.dirty = true; updateCalc(); });
    form.addEventListener("change", () => { readCalc(); updateCalc(); });
    form.addEventListener("submit", (e) => e.preventDefault());
    view.querySelector("[data-add-ing]").addEventListener("click", () => { readCalc(); c.data.ingredients.push({ name: "", amount: null }); drawCalcRows(); updateCalc(); });
    view.querySelector("[data-add-dec]").addEventListener("click", () => { readCalc(); c.data.decorations.push({ name: "", cost: null }); drawCalcRows(); updateCalc(); });
    form.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-remove]");
      if (!btn) return;
      readCalc();
      const [kind, i] = btn.dataset.remove.split(":");
      c.data[kind].splice(Number(i), 1);
      c.dirty = true;
      drawCalcRows();
      updateCalc();
    });

    const leave = () => !c.dirty || confirm("You have changes that aren't saved. Continue without saving them?");
    view.querySelector("[data-blank]").addEventListener("click", () => { if (leave()) { state.calc = newCalc(blankCake(), pf ? c.name : ""); renderPricing(); } });
    view.querySelector("[data-example]").addEventListener("click", () => {
      if (leave()) { state.calc = newCalc(exampleCake(), "Example: 2 lb chocolate cake"); state.calc.dirty = true; renderPricing(); }
    });
    const cf = view.querySelector("[data-cancel-for]");
    if (cf) cf.addEventListener("click", () => { state.pricingFor = null; renderPricing(); });

    const saved = view.querySelector("[data-saved]");
    loadRecipes().then((list) => {
      saved.innerHTML = `<option value="">${list.length ? `Choose a saved cake (${list.length})` : "No saved cakes yet"}</option>` +
        list.map((r) => `<option value="${r.id}">${esc(r.name)}</option>`).join("");
      saved.value = c.id ? String(c.id) : "";
    }).catch((err) => { saved.innerHTML = `<option value="">${esc(err.message)}</option>`; });
    saved.addEventListener("change", () => {
      const r = state.recipes.find((x) => x.id === Number(saved.value));
      if (!r) return;
      if (!leave()) { saved.value = c.id ? String(c.id) : ""; return; }
      state.calc = newCalc({ ...blankCake(), ...r.data }, r.name, r.id);
      renderPricing();
    });

    const doSave = async (asNew) => {
      readCalc();
      if (!c.name.trim()) { toast("Please give this cake a name first"); form.name.focus(); return; }
      const payload = { name: c.name, data: c.data };
      try {
        if (c.id && !asNew) {
          const { recipe } = await api(`/api/recipes/${c.id}`, "PUT", payload);
          state.recipes = state.recipes.map((r) => (r.id === recipe.id ? recipe : r));
        } else {
          await loadRecipes();
          const { recipe } = await api("/api/recipes", "POST", payload);
          state.recipes.push(recipe);
          state.recipes.sort((a, b) => a.name.localeCompare(b.name));
          c.id = recipe.id;
        }
        c.dirty = false;
        toast("Cake saved");
        renderPricing();
      } catch (err) { toast(err.message); }
    };
    view.querySelector("[data-save]").addEventListener("click", () => doSave(false));
    view.querySelector("[data-save-new]").addEventListener("click", () => doSave(true));
    view.querySelector("[data-del-recipe]").addEventListener("click", async () => {
      if (!c.id || !confirm(`Delete the saved cake “${c.name}”? This can't be undone.`)) return;
      try {
        await api(`/api/recipes/${c.id}`, "DELETE");
        state.recipes = state.recipes.filter((r) => r.id !== c.id);
        state.calc = newCalc();
        toast("Saved cake deleted");
        renderPricing();
      } catch (err) { toast(err.message); }
    });

    view.querySelector("[data-copy-msg]").addEventListener("click", () => {
      readCalc();
      const r = compute(c.data);
      if (!r.quote) { toast("Add some costs first"); return; }
      const name = c.name.trim() || "Your cake";
      const msg = `${name}: ${money(r.quote)}${r.delivery ? ` including delivery (${money(r.delivery)})` : ""}.\n` +
        (r.advance ? `To confirm your order, please send an advance of ${money(r.advance)}. The balance of ${money(r.balance)} is due on ${r.delivery ? "delivery" : "pickup"}.` : "");
      copy(msg.trim());
    });
    const no = view.querySelector("[data-new-order]");
    if (no) no.addEventListener("click", () => {
      readCalc();
      const r = compute(c.data);
      openOrder(null, { cake: c.name.trim(), total: r.quote || null });
    });
    const uf = view.querySelector("[data-use-for]");
    if (uf) uf.addEventListener("click", async () => {
      readCalc();
      const r = compute(c.data);
      if (!r.quote) { toast("Add some costs first"); return; }
      const order = state.orders.find((o) => o.id === pf.id) || pf;
      if (!confirm(`Set the total of order #${order.number} (${order.customer}) to ${money(r.quote)}?`)) return;
      uf.disabled = true;
      try {
        const { order: updated } = await api(`/api/orders/${order.id}`, "PUT", { ...order, total: r.quote });
        state.orders = state.orders.map((o) => (o.id === updated.id ? updated : o));
        state.pricingFor = null;
        toast(`Order #${updated.number}: total set to ${money(r.quote)}`);
        openOrder(updated);
        renderPricing();
      } catch (err) { toast(err.message); uf.disabled = false; }
    });
  }

  function drawCalcRows() {
    const c = state.calc;
    const ings = state.settings.ingredients;
    view.querySelector("[data-ing-rows]").innerHTML = `
      <div class="calc-rows">
        <div class="calc-row calc-row--head" aria-hidden="true"><span>Ingredient</span><span>Amount used</span><span class="num">Cost</span><span></span></div>
        ${c.data.ingredients.map((r, i) => {
          const known = ings.some((x) => x.name.toLowerCase() === (r.name || "").toLowerCase());
          return `<div class="calc-row" data-ing-row>
            <select class="select" aria-label="Ingredient ${i + 1}" data-f="name">
              <option value="">Choose…</option>
              ${ings.map((x) => `<option ${x.name.toLowerCase() === (r.name || "").toLowerCase() ? "selected" : ""}>${esc(x.name)}</option>`).join("")}
              ${r.name && !known ? `<option selected value="${esc(r.name)}">${esc(r.name)} (not in your list)</option>` : ""}
            </select>
            <span class="calc-amount"><input class="input" type="number" min="0" step="any" inputmode="decimal" aria-label="Amount of ingredient ${i + 1}" placeholder="Amount" data-f="amount" value="${esc(r.amount ?? "")}"><span class="unit" data-unit></span></span>
            <span class="num calc-cost" data-cost></span>
            <button class="icon-btn" type="button" data-remove="ingredients:${i}" aria-label="Remove ingredient ${i + 1}">&times;</button>
          </div>`;
        }).join("")}
      </div>`;
    view.querySelector("[data-dec-rows]").innerHTML = `
      <div class="calc-rows">
        ${c.data.decorations.map((r, i) => `<div class="calc-row calc-row--dec" data-dec-row>
            <input class="input" maxlength="80" placeholder="e.g. Printed topper" aria-label="Item ${i + 1}" data-f="name" value="${esc(r.name)}">
            <input class="input" type="number" min="0" step="1" inputmode="numeric" placeholder="৳" aria-label="Cost of item ${i + 1}" data-f="cost" value="${esc(r.cost ?? "")}">
            <button class="icon-btn" type="button" data-remove="decorations:${i}" aria-label="Remove item ${i + 1}">&times;</button>
          </div>`).join("")}
      </div>`;
  }

  function readCalc() {
    const form = view.querySelector("[data-calc]");
    if (!form) return;
    const d = state.calc.data;
    state.calc.name = form.name.value;
    d.ingredients = [...form.querySelectorAll("[data-ing-row]")].map((row) => ({
      name: row.querySelector('[data-f="name"]').value, amount: num(row.querySelector('[data-f="amount"]').value),
    }));
    d.decorations = [...form.querySelectorAll("[data-dec-row]")].map((row) => ({
      name: row.querySelector('[data-f="name"]').value, cost: num(row.querySelector('[data-f="cost"]').value),
    }));
    d.ingredientsTotal = num(form.ingredientsTotal.value);
    d.hours = num(form.hours.value);
    d.overhead = num(form.overhead.value);
    d.markupPercent = num(form.markupPercent.value);
    d.delivery = form.delivery.value;
  }

  function updateCalc() {
    const r = compute(state.calc.data);
    view.querySelectorAll("[data-ing-row]").forEach((row, i) => {
      const x = r.rows[i];
      row.querySelector("[data-unit]").textContent = x && x.ing ? x.ing.unit : "";
      row.querySelector("[data-cost]").textContent = x && x.cost ? money2(x.cost) : x && x.missing ? "Not in list" : "–";
      row.classList.toggle("is-missing", Boolean(x && x.missing));
    });
    const set = (k, v) => { const el = view.querySelector(`[data-out="${k}"]`); if (el) el.textContent = v; };
    for (const k of ["ingSubtotal", "ingredients", "decorations", "time", "overhead", "totalCost", "markup", "suggested", "rounded", "delivery", "quote", "advance", "balance", "earn"]) {
      set(k, money(Math.round(r[k])));
    }
    set("perHour", r.perHour === null ? "Add your hours" : money(Math.round(r.perHour)));
    const peek = view.querySelector("[data-out-peek]");
    if (peek) peek.textContent = money(Math.round(r.quote));
    const ml = view.querySelector('[data-out-label="markup"]');
    if (ml) ml.textContent = `Markup (${r.markupPercent}%)`;
    const ingOverride = state.calc.data.ingredientsTotal != null;
    view.querySelector('[data-out="ingSubtotal"]').closest(".calc-line").classList.toggle("is-replaced", ingOverride);
  }

  // ---------------------------------------------------------------- ingredients & rates
  function renderIngredients() {
    const s = state.settings;
    const p = s.pricing;
    view.innerHTML = `
      <a class="text-link back-link" href="#pricing">← Pricing calculator</a>
      <div class="page-head"><div><h1>Ingredients &amp; rates</h1><p>Set these once. The calculator uses them for every cake.</p></div></div>
      <form data-form novalidate>
        <div class="alert alert--error" role="alert" data-err hidden></div>
        <section class="card">
          <h2>Your rates</h2>
          <div class="form-row">
            <div class="field"><label class="field__label" for="r-rate">Your hourly rate (৳)</label><input class="input" id="r-rate" name="hourlyRate" type="number" min="0" step="1" value="${esc(p.hourlyRate)}"><span class="field__hint">What you pay yourself per hour of work.</span></div>
            <div class="field"><label class="field__label" for="r-over">Overhead per cake (৳)</label><input class="input" id="r-over" name="overhead" type="number" min="0" step="1" value="${esc(p.overhead)}"><span class="field__hint">Gas, electricity, foil, cake board, box.</span></div>
            <div class="field"><label class="field__label" for="r-markup">Markup (%)</label><input class="input" id="r-markup" name="markupPercent" type="number" min="0" max="500" step="1" value="${esc(p.markupPercent)}"><span class="field__hint">Profit added on top of all your costs.</span></div>
            <div class="field"><label class="field__label" for="r-round">Round prices up to (৳)</label><input class="input" id="r-round" name="roundTo" type="number" min="1" max="1000" step="1" value="${esc(p.roundTo)}"><span class="field__hint">Quotes round up to the nearest step, so they come out as tidy numbers.</span></div>
          </div>
          <p class="field__hint" style="margin-top:10px">The advance (${esc(s.advancePercent)}%) comes from <a class="text-link" href="#settings">Settings</a>.</p>
          <h2 style="margin-top:24px">Delivery charges</h2>
          <div data-del-rows class="calc-rows"></div>
          <button class="btn btn--ghost btn--sm" type="button" data-add-del>+ Add delivery option</button>
        </section>
        <section class="card">
          <h2>Ingredients</h2>
          <p class="card__sub">Enter each ingredient at the pack size and price you actually pay. The cost per unit works itself out. Renaming one removes it from saved cakes that use the old name.</p>
          <div data-ing-list></div>
          <button class="btn btn--ghost btn--sm" type="button" data-add-ingredient>+ Add ingredient</button>
        </section>
        <div class="sticky-save"><button class="btn btn--primary" type="submit">Save ingredients &amp; rates</button></div>
      </form>`;

    const form = view.querySelector("[data-form]");
    let deliveries = p.delivery.map((d) => ({ ...d }));
    let ingredients = s.ingredients.map((i) => ({ ...i }));

    const readLists = () => {
      deliveries = [...form.querySelectorAll("[data-del-row]")].map((row) => ({
        name: row.querySelector('[data-f="name"]').value.trim(), charge: num(row.querySelector('[data-f="charge"]').value),
      }));
      ingredients = [...form.querySelectorAll("[data-ingredient-row]")].map((row) => ({
        name: row.querySelector('[data-f="name"]').value.trim(), packSize: num(row.querySelector('[data-f="packSize"]').value),
        unit: row.querySelector('[data-f="unit"]').value, packPrice: num(row.querySelector('[data-f="packPrice"]').value),
      }));
    };
    const perUnit = (i) => (i.packSize && i.packPrice != null ? `${money2(i.packPrice / i.packSize)} per ${i.unit}` : "–");
    const draw = () => {
      form.querySelector("[data-del-rows]").innerHTML = deliveries.map((d, i) => `<div class="calc-row calc-row--dec" data-del-row>
          <input class="input" maxlength="60" placeholder="e.g. Inside Dhanmondi" aria-label="Delivery option ${i + 1}" data-f="name" value="${esc(d.name)}">
          <input class="input" type="number" min="0" step="1" inputmode="numeric" placeholder="৳" aria-label="Charge for delivery option ${i + 1}" data-f="charge" value="${esc(d.charge ?? "")}">
          <button class="icon-btn" type="button" data-rm="del:${i}" aria-label="Remove delivery option ${i + 1}">&times;</button>
        </div>`).join("");
      form.querySelector("[data-ing-list]").innerHTML = `<div class="calc-rows">
        <div class="ing-row ing-row--head" aria-hidden="true"><span>Ingredient</span><span>Pack size</span><span>Unit</span><span>Pack price (৳)</span><span class="num">Cost per unit</span><span></span></div>
        ${ingredients.map((x, i) => `<div class="ing-row" data-ingredient-row>
          <input class="input" maxlength="60" aria-label="Ingredient ${i + 1} name" placeholder="Ingredient" data-f="name" value="${esc(x.name)}">
          <input class="input" type="number" min="0" step="any" inputmode="decimal" aria-label="${esc(x.name || "Ingredient " + (i + 1))} pack size" placeholder="Pack size" data-f="packSize" value="${esc(x.packSize ?? "")}">
          <select class="select" aria-label="${esc(x.name || "Ingredient " + (i + 1))} unit" data-f="unit">${UNITS.concat(UNITS.includes(x.unit) ? [] : [x.unit]).map((u) => `<option ${u === x.unit ? "selected" : ""}>${esc(u)}</option>`).join("")}</select>
          <input class="input" type="number" min="0" step="1" inputmode="numeric" aria-label="${esc(x.name || "Ingredient " + (i + 1))} pack price" placeholder="Pack price ৳" data-f="packPrice" value="${esc(x.packPrice ?? "")}">
          <span class="num muted" data-per-unit>${esc(perUnit(x))}</span>
          <button class="icon-btn" type="button" data-rm="ing:${i}" aria-label="Remove ${esc(x.name || "ingredient " + (i + 1))}">&times;</button>
        </div>`).join("")}</div>`;
    };
    draw();
    form.addEventListener("input", (e) => {
      const row = e.target.closest("[data-ingredient-row]");
      if (!row) return;
      readLists();
      const i = [...form.querySelectorAll("[data-ingredient-row]")].indexOf(row);
      row.querySelector("[data-per-unit]").textContent = perUnit(ingredients[i]);
    });
    form.addEventListener("click", (e) => {
      const b = e.target.closest("[data-rm]");
      if (!b) return;
      readLists();
      const [kind, i] = b.dataset.rm.split(":");
      (kind === "del" ? deliveries : ingredients).splice(Number(i), 1);
      draw();
    });
    form.querySelector("[data-add-del]").addEventListener("click", () => { readLists(); deliveries.push({ name: "", charge: null }); draw(); });
    form.querySelector("[data-add-ingredient]").addEventListener("click", () => {
      readLists();
      ingredients.push({ name: "", packSize: null, unit: "g", packPrice: null });
      draw();
      const rows = form.querySelectorAll("[data-ingredient-row]");
      rows[rows.length - 1].querySelector("input").focus();
    });
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      readLists();
      saveSettings(form, {
        pricing: {
          hourlyRate: num(form.hourlyRate.value) ?? 0, overhead: num(form.overhead.value) ?? 0,
          markupPercent: num(form.markupPercent.value) ?? 0, roundTo: num(form.roundTo.value) || 1,
          delivery: deliveries.filter((d) => d.name),
        },
        ingredients: ingredients.filter((i) => i.name || i.packSize || i.packPrice),
      });
    });
  }

  // ---------------------------------------------------------------- message templates
  const BUILT_IN = window.CRUMBWISE_TEMPLATES || [];
  const TOKENS = window.CRUMBWISE_TOKENS || [];
  const LANG_NAME = { en: "English", bn: "বাংলা" };

  // Built-in templates with the baker's edits applied, then their own.
  function allTemplates() {
    const edits = state.settings.templateEdits || {};
    return BUILT_IN.map((t) => (edits[t.id] ? { ...t, ...edits[t.id], edited: true, builtIn: true } : { ...t, builtIn: true }))
      .concat((state.settings.customTemplates || []).map((t) => ({ ...t, custom: true })));
  }

  const formLink = () => `${location.origin}/order/${state.user.slug}`;

  function tokenValues(order, lang) {
    const s = state.settings;
    const m = s.messages || {};
    const v = {
      bakery: s.bakeryName,
      formLink: formLink(),
      noticeDays: String(s.form.noticeDays),
      bkash: m.bkashNumber,
      bkashMethod: m.bkashMethod,
      reviewLink: m.reviewLink,
    };
    if (!order) return v;
    const d = order.details || {};
    const total = order.total;
    const paid = order.advancePaid || 0;
    const ask = total == null ? null : Math.ceil((total * s.advancePercent) / 100);
    Object.assign(v, {
      name: order.customer,
      cake: order.cake,
      orderNo: String(order.number),
      time: order.deliveryTime,
      message: d.message,
      place: [d.delivery, d.address].filter(Boolean).join(": "),
      date: order.deliveryDate
        ? new Date(order.deliveryDate + "T00:00:00").toLocaleDateString(lang === "bn" ? "bn-BD" : "en-GB", { weekday: "long", day: "numeric", month: "long" })
        : "",
      total: total == null ? "" : money(total),
      advance: ask == null ? "" : money(ask),
      balanceAfterAdvance: ask == null ? "" : money(total - ask),
      paid: paid ? money(paid) : "",
      balance: total == null ? "" : money(Math.max(0, total - paid)),
    });
    return v;
  }

  // Swap {tokens} for values; anything unknown becomes a [blank] to fill in.
  function fillTemplate(body, values, lang) {
    return body.replace(/\{(\w+)\}/g, (all, key) => {
      const tok = TOKENS.find((t) => t.token === key);
      if (!tok) return all;
      const val = values[key];
      return val ? String(val) : tok[lang === "bn" ? "bn" : "en"];
    });
  }

  // Bangladeshi mobile number -> WhatsApp link, or null if it doesn't look like one.
  function whatsappLink(phone, text) {
    let digits = String(phone || "").replace(/[^\d]/g, "");
    if (/^01[3-9]\d{8}$/.test(digits)) digits = "88" + digits;
    if (!/^8801[3-9]\d{8}$/.test(digits)) return null;
    return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
  }

  const blanksLeft = (text) => (text.match(/\[[^\]\n]{1,60}\]/g) || []).length;

  // ------------------------------------------------ messages page
  function renderMessages() {
    const list = allTemplates();
    const m = state.settings.messages;
    const lang = state.msgLang || m.lang || "en";
    const statuses = state.settings.statuses;
    const group = (title, items) => items.length ? `<h2 class="tpl-group">${esc(title)}</h2><div class="tpl-grid">${items.map(card).join("")}</div>` : "";
    const card = (t) => {
      const preview = fillTemplate(t.body, tokenValues(null, t.lang), t.lang);
      return `<article class="card tpl" data-tpl="${esc(t.id)}">
        <div class="tpl__head">
          <h3>${esc(t.title)}</h3>
          ${t.status !== null && t.status !== undefined ? `<span class="chip chip--${t.status}">${esc(statuses[t.status])}</span>` : `<span class="tag">Any time</span>`}
        </div>
        <p class="tpl__meta">${t.shortcut ? `Quick reply: <code>${esc(t.shortcut)}</code>` : ""}${t.edited ? ' <span class="tag">Edited</span>' : ""}${t.custom ? ' <span class="tag">Yours</span>' : ""}</p>
        <div class="tpl__body">${esc(preview)}</div>
        <div class="tpl__btns">
          <button class="btn btn--primary btn--sm" type="button" data-copy-tpl>Copy</button>
          <button class="btn btn--ghost btn--sm" type="button" data-edit-tpl>Edit</button>
        </div>
      </article>`;
    };
    const shown = list.filter((t) => t.lang === lang);
    const byStage = shown.filter((t) => t.status !== null && t.status !== undefined && !t.custom).sort((a, b) => a.status - b.status);
    const other = shown.filter((t) => (t.status === null || t.status === undefined) && !t.custom);
    const mine = shown.filter((t) => t.custom);

    view.innerHTML = `
      <div class="page-head">
        <div><h1>Messages</h1><p>Ready-made replies for every step of an order. Open an order and click <strong>Message customer</strong> to get one filled in with that order's details.</p></div>
        <button class="btn btn--primary" type="button" data-new-tpl>+ New template</button>
      </div>
      <form class="card" data-form novalidate>
        <h2>Your details for messages</h2>
        <p class="card__sub">Used to fill in your templates. Leave anything blank to fill it in yourself each time.</p>
        <div class="alert alert--error" role="alert" data-err hidden></div>
        <div class="form-row">
          <div class="field"><label class="field__label" for="m-bkash">bKash number</label><input class="input" id="m-bkash" name="bkashNumber" maxlength="30" inputmode="tel" placeholder="01XXXXXXXXX" value="${esc(m.bkashNumber)}"></div>
          <div class="field"><label class="field__label" for="m-method">bKash method</label><select class="select" id="m-method" name="bkashMethod">
            ${["Send Money", "Payment"].concat(["Send Money", "Payment"].includes(m.bkashMethod) ? [] : [m.bkashMethod]).map((x) => `<option ${x === m.bkashMethod ? "selected" : ""}>${esc(x)}</option>`).join("")}
          </select><span class="field__hint">“Payment” if you have a bKash merchant account.</span></div>
          <div class="field"><label class="field__label" for="m-review">Review link (optional)</label><input class="input" id="m-review" name="reviewLink" maxlength="300" inputmode="url" placeholder="https://facebook.com/yourpage/reviews" value="${esc(m.reviewLink)}"></div>
          <div class="field"><label class="field__label" for="m-lang">Language to suggest first</label><select class="select" id="m-lang" name="lang"><option value="en">English</option><option value="bn" ${m.lang === "bn" ? "selected" : ""}>বাংলা (Bangla)</option></select></div>
        </div>
        <button class="btn btn--primary" type="submit" style="margin-top:16px">Save details</button>
      </form>
      <div class="toolbar" style="margin-top:22px">
        <div class="seg-toggle" role="group" aria-label="Language">
          ${["en", "bn"].map((l) => `<button type="button" class="seg-toggle__btn" data-lang="${l}" aria-pressed="${l === lang}">${LANG_NAME[l]}</button>`).join("")}
        </div>
      </div>
      ${group("For each step of an order", byStage)}
      ${group("For trickier moments", other)}
      ${group("Your own templates", mine)}
      ${shown.length ? "" : `<p class="empty card">No templates in this language yet. Add one with <strong>New template</strong>.</p>`}
      <section class="card tips">
        <h2>Save them as quick replies</h2>
        <ul class="plain-list">
          <li><strong>WhatsApp Business:</strong> Settings → Business tools → Quick replies. Use the shortcut shown on each template, then type it in any chat.</li>
          <li><strong>Facebook Page inbox (Meta Business Suite):</strong> Inbox → saved replies → create a reply.</li>
          <li>Always check the date and amount before you send. A wrong date in a confirmation is the most common mix-up.</li>
        </ul>
      </section>`;

    const form = view.querySelector("[data-form]");
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      saveSettings(form, { messages: { bkashNumber: form.bkashNumber.value, bkashMethod: form.bkashMethod.value, reviewLink: form.reviewLink.value.trim(), lang: form.lang.value } });
    });
    view.querySelectorAll("[data-lang]").forEach((b) => b.addEventListener("click", () => { state.msgLang = b.dataset.lang; renderMessages(); }));
    view.querySelector("[data-new-tpl]").addEventListener("click", () => openTemplate(null, lang));
    view.querySelectorAll("[data-tpl]").forEach((el) => {
      const t = list.find((x) => x.id === el.dataset.tpl);
      el.querySelector("[data-copy-tpl]").addEventListener("click", () => copy(el.querySelector(".tpl__body").textContent));
      el.querySelector("[data-edit-tpl]").addEventListener("click", () => openTemplate(t));
    });
  }

  // ------------------------------------------------ template editor
  const tplDialog = document.getElementById("tpl-dialog");
  const tform = tplDialog.querySelector("form");
  const tError = tplDialog.querySelector("[data-dialog-error]");
  let tplEditing = null;

  tplDialog.querySelector("[data-tokens]").innerHTML = TOKENS.map((t) =>
    `<button type="button" class="token" data-token="${esc(t.token)}" title="${esc(t.label)}">${esc(t.label)}</button>`).join("");
  tplDialog.querySelectorAll("[data-token]").forEach((b) => b.addEventListener("click", () => {
    const ta = tform.body;
    const ins = `{${b.dataset.token}}`;
    const start = ta.selectionStart ?? ta.value.length;
    ta.value = ta.value.slice(0, start) + ins + ta.value.slice(ta.selectionEnd ?? start);
    ta.focus();
    ta.selectionStart = ta.selectionEnd = start + ins.length;
  }));
  tplDialog.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", () => tplDialog.close()));

  function openTemplate(t, lang) {
    tplEditing = t;
    tError.hidden = true;
    tplDialog.querySelector("#tpl-dialog-title").textContent = t ? "Edit template" : "New template";
    tform.title.value = t ? t.title : "";
    tform.body.value = t ? t.body : "Hi {name}! ";
    tform.lang.value = t ? t.lang : lang || "en";
    tform.status.innerHTML = `<option value="">Any time</option>` + state.settings.statuses.map((s, i) => `<option value="${i}">${esc(s)}</option>`).join("");
    tform.status.value = t && t.status !== null && t.status !== undefined ? String(t.status) : "";
    // Built-in templates keep their language and step; only the words change.
    tform.lang.disabled = tform.status.disabled = Boolean(t && t.builtIn);
    tplDialog.querySelector("[data-tpl-reset]").hidden = !(t && t.edited);
    tplDialog.querySelector("[data-tpl-delete]").hidden = !(t && t.custom);
    tplDialog.showModal();
    tform.title.focus();
  }

  async function saveTemplates(patch, done) {
    try {
      const out = await api("/api/settings", "PUT", patch);
      state.settings = out.settings;
      tplDialog.close();
      toast(done);
      route();
    } catch (err) { tError.textContent = err.message; tError.hidden = false; }
  }

  tform.addEventListener("submit", (e) => {
    e.preventDefault();
    const t = tplEditing;
    const fields = { title: tform.title.value.trim(), body: tform.body.value.trim() };
    if (!fields.title || !fields.body) { tError.textContent = "Please give the template a name and some text."; tError.hidden = false; return; }
    if (t && t.builtIn) {
      saveTemplates({ templateEdits: { ...state.settings.templateEdits, [t.id]: fields } }, "Template saved");
    } else {
      const item = { ...fields, lang: tform.lang.value, status: tform.status.value === "" ? null : Number(tform.status.value) };
      const list = (state.settings.customTemplates || []).slice();
      if (t) list[list.findIndex((x) => x.id === t.id)] = { ...item, id: t.id };
      else list.push({ ...item, id: "c-" + Math.random().toString(36).slice(2, 10).replace(/[^a-z0-9]/g, "x").padEnd(6, "x") });
      saveTemplates({ customTemplates: list }, "Template saved");
    }
  });
  tplDialog.querySelector("[data-tpl-reset]").addEventListener("click", () => {
    if (!tplEditing || !confirm("Go back to the original wording? Your changes to this template will be lost.")) return;
    const edits = { ...state.settings.templateEdits };
    delete edits[tplEditing.id];
    saveTemplates({ templateEdits: edits }, "Template reset");
  });
  tplDialog.querySelector("[data-tpl-delete]").addEventListener("click", () => {
    if (!tplEditing || !confirm(`Delete the template “${tplEditing.title}”?`)) return;
    saveTemplates({ customTemplates: state.settings.customTemplates.filter((x) => x.id !== tplEditing.id) }, "Template deleted");
  });

  // ------------------------------------------------ message a customer about an order
  const msgDialog = document.getElementById("msg-dialog");
  const msgSelect = msgDialog.querySelector("[data-msg-template]");
  const msgText = msgDialog.querySelector("[data-msg-text]");
  const msgWa = msgDialog.querySelector("[data-msg-wa]");
  const msgStatus = msgDialog.querySelector("[data-msg-status]");
  let msgOrder = null;
  msgDialog.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", () => msgDialog.close()));

  function refreshMsgActions() {
    const text = msgText.value;
    const n = blanksLeft(text);
    const hint = msgDialog.querySelector("[data-msg-hint]");
    const t = allTemplates().find((x) => x.id === msgSelect.value);
    const needsPaid = t && /\{paid\}/.test(t.body) && !msgOrder.advancePaid;
    hint.textContent = (needsPaid ? "Record the advance on the order first (Advance paid), so the amount and balance are right. " : "") +
      (n ? `Fill in the ${n} part${n === 1 ? "" : "s"} in [square brackets] before sending, or delete the lines you don't need.` : "Check the date and amounts, then send.");
    hint.classList.toggle("hint--warn", n > 0 || needsPaid);
    const wa = whatsappLink(msgOrder.phone, text);
    msgWa.hidden = !wa;
    if (wa) msgWa.href = wa;
  }

  function fillMsg() {
    const t = allTemplates().find((x) => x.id === msgSelect.value);
    if (!t) return;
    msgText.value = fillTemplate(t.body, tokenValues(msgOrder, t.lang), t.lang);
    const next = t.status;
    const showStatus = next !== null && next !== undefined && next !== msgOrder.status;
    msgStatus.hidden = !showStatus;
    if (showStatus) { msgStatus.textContent = `Mark order as ${state.settings.statuses[next]}`; msgStatus.dataset.status = String(next); }
    refreshMsgActions();
  }

  function openMessage(order) {
    msgOrder = order;
    const list = allTemplates();
    const lang = state.settings.messages.lang || "en";
    const statuses = state.settings.statuses;
    const suggested = list.filter((t) => t.status === order.status);
    const pick = suggested.find((t) => t.lang === lang) || suggested[0] || list.find((t) => t.lang === lang) || list[0];
    const opt = (t) => `<option value="${esc(t.id)}">${esc(t.title)}${t.lang !== "en" ? ` (${LANG_NAME[t.lang]})` : ""}</option>`;
    msgSelect.innerHTML =
      (suggested.length ? `<optgroup label="Suggested for ${esc(statuses[order.status])}">${suggested.map(opt).join("")}</optgroup>` : "") +
      ["en", "bn"].map((l) => {
        const rest = list.filter((t) => t.lang === l && t.status !== order.status);
        return rest.length ? `<optgroup label="${l === "en" ? "All templates" : "বাংলা"}">${rest.map(opt).join("")}</optgroup>` : "";
      }).join("");
    msgSelect.value = pick ? pick.id : "";
    msgDialog.querySelector("[data-msg-who]").textContent =
      `Order #${order.number} · ${order.customer}${order.phone ? ` · ${order.phone}` : ""}`;
    fillMsg();
    msgDialog.showModal();
  }

  msgSelect.addEventListener("change", fillMsg);
  msgText.addEventListener("input", refreshMsgActions);
  msgDialog.querySelector("[data-msg-copy]").addEventListener("click", () => copy(msgText.value));
  msgStatus.addEventListener("click", async () => {
    const status = Number(msgStatus.dataset.status);
    msgStatus.disabled = true;
    try {
      const { order } = await api(`/api/orders/${msgOrder.id}`, "PUT", { ...msgOrder, status });
      state.orders = state.orders.map((o) => (o.id === order.id ? order : o));
      msgOrder = order;
      msgStatus.hidden = true;
      toast(`Order #${order.number} is now ${state.settings.statuses[status]}`);
      route();
    } catch (err) { toast(err.message); }
    msgStatus.disabled = false;
  });

  // ---------------------------------------------------------------- setup guide
  // Steps tick themselves off when we can tell from the baker's data;
  // the rest they tick off themselves (saved in settings.guide.done).
  const GUIDE_STEPS = [
    { id: "account", title: "Create your account", text: "Done. Welcome to Crumbwise!", auto: () => true },
    { id: "bakery", title: "Check your bakery details", href: "#settings", cta: "Open Settings",
      text: "Check your bakery name, the advance you ask for to confirm an order, and the most orders you can take in a day. You can also rename the order steps to the words you use." },
    { id: "ingredients", title: "Put in what you pay for ingredients", href: "#ingredients", cta: "Open ingredient prices",
      text: "The calculator starts with sample prices. Change them to what you actually pay, and set your hourly rate, monthly running costs and markup." },
    { id: "price", title: "Price a cake you make often", href: "#pricing", cta: "Open the calculator",
      text: "Add the ingredients and amounts for one cake, check the suggested price, and press Save cake so you can reuse it next time.",
      auto: () => (state.recipes || []).length > 0 },
    { id: "form", title: "Set up your order form and share the link", href: "#form", cta: "Open your order form",
      text: "Choose your sizes, flavours and delivery options, then put the link in your Facebook page, Instagram bio and WhatsApp Business greeting." },
    { id: "bkash", title: "Add your bKash number to your messages", href: "#messages", cta: "Open Messages",
      text: "Your number, payment method and review link are then filled into your quotes and thank-you messages.",
      auto: () => !!state.settings.messages.bkashNumber },
    { id: "order", title: "Add your first order", new: true, cta: "+ New order",
      text: "Add an order you already have, or wait for the first request from your order form.",
      auto: () => state.orders.length > 0 },
    { id: "message", title: "Send your first message to a customer", href: "#orders", cta: "Open Orders",
      text: "Open an order and press Message customer. Check the details, then copy the message or open it in WhatsApp." },
    { id: "phone", title: "Put Crumbwise on your phone's home screen", phone: true, cta: "Show me how",
      text: "Then it opens like an app, straight to your orders." },
  ];

  function guideSteps() {
    const done = new Set(state.settings.guide.done);
    return GUIDE_STEPS.map((s) => {
      const auto = s.auto ? s.auto() : false;
      return { ...s, isAuto: auto, done: auto || done.has(s.id) };
    });
  }

  async function saveGuide(guide) {
    const out = await api("/api/settings", "PUT", { guide: { ...state.settings.guide, ...guide } });
    state.settings = out.settings;
  }

  const tplName = (id) => (allTemplates().find((t) => t.id === id) || {}).title || id;

  // "Getting started" card on the dashboard, until every step is done or it's hidden.
  async function renderGuideCard(slot) {
    if (state.settings.guide.hidden) return;
    try { await loadRecipes(); } catch (_) { /* recipes only tick one step */ }
    const steps = guideSteps();
    const n = steps.filter((s) => s.done).length;
    if (n === steps.length || !slot.isConnected) return;
    const next = steps.find((s) => !s.done);
    slot.innerHTML = `
      <section class="card guide-card">
        <div class="guide-card__top">
          <div>
            <h2>Getting started</h2>
            <p class="card__sub">${n} of ${steps.length} steps done. Next: <strong>${esc(next.title)}</strong></p>
          </div>
          <div class="guide-card__btns">
            <a class="btn btn--primary btn--sm" href="#guide">Open the setup guide</a>
            <button class="btn btn--ghost btn--sm" type="button" data-hide-guide>Hide</button>
          </div>
        </div>
        <div class="progress" role="progressbar" aria-label="Setup progress" aria-valuemin="0" aria-valuemax="${steps.length}" aria-valuenow="${n}"><span style="width:${Math.round((n / steps.length) * 100)}%"></span></div>
      </section>`;
    slot.querySelector("[data-hide-guide]").addEventListener("click", async () => {
      try { await saveGuide({ hidden: true }); slot.innerHTML = ""; toast("Hidden. You can find the guide under Guide in the menu."); }
      catch (e) { toast(e.message); }
    });
  }

  async function renderGuide() {
    try { await loadRecipes(); } catch (_) { /* recipes only tick one step */ }
    if (location.hash !== "#guide") return;
    const steps = guideSteps();
    const n = steps.filter((s) => s.done).length;
    const st = (i) => `<strong>${esc(statusName(i))}</strong>`;
    const tp = (id) => `<strong>${esc(tplName(id))}</strong>`;
    const tool = (title, body) => `<details class="guide-tool"><summary>${title}</summary><div class="guide-tool__body">${body}</div></details>`;

    view.innerHTML = `
      <div class="page-head"><div><h1>Setup guide</h1><p>Everything you need to get your bakery running on Crumbwise, one step at a time. No technical knowledge needed.</p></div></div>

      <section class="card">
        <h2>1. Set up your bakery</h2>
        <p class="card__sub">${n} of ${steps.length} done. Steps tick themselves off where we can tell; tick the others yourself.</p>
        <div class="progress" role="progressbar" aria-label="Setup progress" aria-valuemin="0" aria-valuemax="${steps.length}" aria-valuenow="${n}"><span style="width:${Math.round((n / steps.length) * 100)}%"></span></div>
        <ol class="guide-steps">
          ${steps.map((s) => `
            <li class="guide-step ${s.done ? "is-done" : ""}" data-step="${s.id}">
              <span class="guide-step__mark" aria-hidden="true"></span>
              <div class="guide-step__main">
                <h3>${esc(s.title)}<span class="visually-hidden">${s.done ? " (done)" : ""}</span></h3>
                <p>${esc(s.text)}</p>
                <div class="guide-step__btns">
                  ${s.id === "account" ? "" : s.href ? `<a class="btn btn--ghost btn--sm" href="${s.href}">${esc(s.cta)}</a>`
                    : `<button class="btn btn--ghost btn--sm" type="button" data-step-go="${s.id}">${esc(s.cta)}</button>`}
                  ${s.isAuto ? "" : `<button class="btn btn--ghost btn--sm guide-step__tick" type="button" data-step-toggle="${s.id}">${s.done ? "Not done yet" : "Mark as done"}</button>`}
                </div>
              </div>
            </li>`).join("")}
        </ol>
        ${state.settings.guide.hidden ? `<p class="field__hint">The Getting started card is hidden from your dashboard. <button class="link-btn" type="button" data-show-card>Show it again</button></p>` : ""}
      </section>

      <section class="card">
        <h2>2. One order, start to finish</h2>
        <p class="card__sub">This is how a typical order moves through Crumbwise. Your customers never need an account.</p>
        <ol class="guide-flow">
          <li><h3>A customer asks about a cake</h3><p>When someone messages you on Facebook, Instagram or WhatsApp, reply with the ${tp("en-hello")} message from <a href="#messages">Messages</a>. It includes the link to your order form, so they can send you every detail at once.</p></li>
          <li><h3>Their request lands in your Orders</h3><p>It shows as ${st(0)} with a <span class="tag">Form</span> tag, and your Dashboard tells you it's waiting. If a customer would rather tell you in the chat, press <strong>+ New order</strong> and type it in yourself.</p></li>
          <li><h3>Work out the price</h3><p>Open the order and press <strong>Price this cake</strong>. Load a saved cake or add the ingredients, then press <strong>Use this price for order</strong>. The total is put on the order for you.</p></li>
          <li><h3>Send the quote</h3><p>Press <strong>Message customer</strong>. The ${tp("en-quote")} message already has the price, the advance and your bKash number. Fill in anything in [square brackets], then copy it or open it in WhatsApp. Move the order to ${st(1)}.</p></li>
          <li><h3>The advance arrives: confirm the order</h3><p>Open the order, type the amount in <strong>Advance paid</strong> and save. Then send the ${tp("en-booked")} message and press <strong>Mark order as ${esc(statusName(2))}</strong>. The day is now booked on your <a href="#calendar">Calendar</a>.</p></li>
          <li><h3>Bake and deliver</h3><p>A day or two before, send the ${tp("en-remind")}. Move the order to ${st(3)}, then ${st(4)}, and send ${tp("en-ready")} or ${tp("en-onway")}.</p></li>
          <li><h3>Collect the balance and say thank you</h3><p>When you're paid in full, change <strong>Advance paid</strong> to the full amount so the balance shows ৳0. Mark the order ${st(5)} and send ${tp("en-thanks")} with your review link.</p></li>
        </ol>
      </section>

      <section class="card">
        <h2>3. How to use each tool</h2>
        ${tool("Dashboard", `<p>Your day at a glance: orders due today and this week, orders waiting for an advance, and the balance still to collect.</p>
          <ul><li>A blue note means new requests from your order form are waiting. While Crumbwise is open, the browser tab also shows how many, for example “(2) ${esc(state.settings.bakeryName || "Your bakery")}”, and it checks for new ones every few minutes.</li><li>A red note means an order's delivery date has passed but it isn't marked ${st(5)}. Usually you just forgot to update it.</li></ul>`)}
        ${tool("Orders", `<ul><li>Press <strong>+ New order</strong> to add one, or click any order to change it.</li>
          <li>Search by name, phone or cake. Use the list on the right to see open orders, a single step, late orders or everything.</li>
          <li><strong>Balance</strong> is the total minus what's been paid. It turns red once the cake is ready and still unpaid.</li>
          <li>Each order has buttons to <strong>Price this cake</strong> and <strong>Message customer</strong>.</li></ul>`)}
        ${tool("Calendar", `<ul><li>Shows confirmed orders on their delivery day. ${st(0)} and ${st(1)} orders don't book a day yet.</li>
          <li>A day turns red when it reaches the most orders you can take (set in <a href="#settings">Settings</a>). Check it before you promise a date.</li></ul>`)}
        ${tool("Pricing calculator", `<ul><li>First set your <a href="#ingredients">ingredient prices and rates</a>: what you pay per pack, your hourly rate, monthly running costs (gas, electricity, packaging) and markup.</li>
          <li>For each cake, add ingredients and amounts, decorations, and the hours it takes. The calculator shows your cost, a suggested price, what you'll earn and what that works out to per hour.</li>
          <li>Save cakes you make often. Next time, load one, change the size or design, and you have a price in a minute.</li>
          <li>When prices go up, update them once in ingredient prices and every saved cake uses the new prices.</li></ul>`)}
        ${tool("Messages", `<ul><li>Ready replies for each step of an order and for trickier moments, in English and Bangla.</li>
          <li>Add your bKash number and review link once at the top of <a href="#messages">Messages</a>.</li>
          <li>From an order, <strong>Message customer</strong> fills in the name, cake, date, price, advance and balance. On a phone, <strong>Open in WhatsApp</strong> opens the chat with the message ready to send.</li>
          <li>Press <strong>Edit</strong> on any template to make it sound like you, or <strong>New template</strong> to write your own.</li></ul>`)}
        ${tool("Order form", `<ul><li>Your own page where customers fill in the size, flavour, finish, date, delivery and message on the cake.</li>
          <li>Every request appears in Orders as ${st(0)}. You still decide the price and whether to take the order.</li>
          <li>Fully booked? Untick <strong>Accept orders through the form</strong> to pause it.</li></ul>`)}
        ${tool("Subscription", `<p>Your first month is free. After that it's ${esc(money(state.user.billing.priceBdt))} a month. If a payment is missed, your account pauses: your orders and settings are kept, and everything comes back when you pay. See <a href="#billing">Subscription</a>.</p>`)}
      </section>

      <section class="card">
        <h2>4. Make it fit your bakery</h2>
        <ul class="guide-list">
          <li><strong>Rename the order steps</strong> in <a href="#settings">Settings</a>, for example “Baking” to “In the oven”.</li>
          <li><strong>Change your channels and occasions</strong> in Settings to the ones your customers use. Occasions also appear on your order form.</li>
          <li><strong>Set your advance</strong> (for example 50%) and <strong>the most orders a day</strong> you can manage.</li>
          <li><strong>Edit your order form</strong>: the welcome message, sizes, flavours, finishes, delivery options and how many days' notice you need.</li>
          <li><strong>Make the messages sound like you.</strong> Edit any template, or choose Bangla as the language to suggest first.</li>
          <li><strong>Set your delivery charges</strong> in ingredient prices and rates, so the calculator adds them to the quote.</li>
        </ul>
      </section>

      <section class="card" id="guide-phone">
        <h2>5. Put Crumbwise on your phone</h2>
        <p class="card__sub">Crumbwise works in your phone's web browser. Add it to your home screen and it opens like an app.</p>
        <div class="grid-2">
          <div><h3 class="guide-h3">Android (Chrome)</h3><ol class="guide-list guide-list--num"><li>Open this page in Chrome and log in.</li><li>Tap the <strong>⋮</strong> menu at the top right.</li><li>Tap <strong>Add to Home screen</strong>, then <strong>Add</strong>.</li></ol></div>
          <div><h3 class="guide-h3">iPhone (Safari)</h3><ol class="guide-list guide-list--num"><li>Open this page in Safari and log in.</li><li>Tap the <strong>Share</strong> button (the square with an arrow).</li><li>Tap <strong>Add to Home Screen</strong>, then <strong>Add</strong>.</li></ol></div>
        </div>
        <p class="field__hint" style="margin-top:12px">You stay logged in for up to 30 days on each device. You can use Crumbwise on your phone and computer at the same time.</p>
      </section>

      <section class="card">
        <h2>Need help?</h2>
        <p class="card__sub" style="margin-bottom:0">Email us at <a class="text-link" href="mailto:${esc(SUPPORT_EMAIL)}">${esc(SUPPORT_EMAIL)}</a> and tell us what you were trying to do.</p>
      </section>`;

    view.querySelectorAll("[data-step-toggle]").forEach((b) => b.addEventListener("click", async () => {
      const id = b.dataset.stepToggle;
      const done = new Set(state.settings.guide.done);
      if (done.has(id)) done.delete(id); else done.add(id);
      b.disabled = true;
      try { await saveGuide({ done: [...done] }); renderGuide(); }
      catch (e) { toast(e.message); b.disabled = false; }
    }));
    view.querySelectorAll("[data-step-go]").forEach((b) => b.addEventListener("click", () => {
      const s = GUIDE_STEPS.find((x) => x.id === b.dataset.stepGo);
      if (s.new) openOrder();
      if (s.phone) view.querySelector("#guide-phone").scrollIntoView({ behavior: "smooth", block: "start" });
    }));
    const show = view.querySelector("[data-show-card]");
    if (show) show.addEventListener("click", async () => {
      try { await saveGuide({ hidden: false }); toast("The Getting started card is back on your dashboard."); renderGuide(); }
      catch (e) { toast(e.message); }
    });
  }

  // ---------------------------------------------------------------- order form settings
  function renderFormSettings() {
    const f = state.settings.form;
    const link = `${location.origin}/order/${state.user.slug}`;
    const listField = (key, label, hint) => `<div class="field list-edit"><label class="field__label" for="f-${key}">${label}</label><textarea class="textarea" id="f-${key}" name="${key}">${esc(f[key].join("\n"))}</textarea><span class="field__hint">${hint}</span></div>`;
    view.innerHTML = `
      <div class="page-head"><div><h1>Order form</h1><p>A page where customers send you all the details of a cake order. Each request appears in Orders as ${esc(statusName(0))}.</p></div></div>
      <section class="card">
        <h2>Your form's link</h2>
        <p class="card__sub">Share it in your Facebook page, Instagram bio and WhatsApp quick replies.</p>
        <div class="link-box"><code data-link>${esc(link)}</code>
          <button class="btn btn--primary btn--sm" type="button" data-copy-link>Copy link</button>
          <a class="btn btn--ghost btn--sm" href="${esc(link)}" target="_blank" rel="noopener">Open form</a>
        </div>
      </section>
      <form class="card" data-form novalidate>
        <h2>Form settings</h2>
        <div class="alert alert--error" role="alert" data-err hidden></div>
        <label class="check"><input type="checkbox" name="enabled" ${f.enabled ? "checked" : ""}><span><strong>Accept orders through the form.</strong> Untick to pause it, for example when you're fully booked.</span></label>
        <div class="field" style="margin-top:16px"><label class="field__label" for="f-intro">Message at the top</label><textarea class="textarea" id="f-intro" name="intro" maxlength="600">${esc(f.intro)}</textarea></div>
        <div class="field"><label class="field__label" for="f-notice">Days of notice you need</label><input class="input" id="f-notice" name="noticeDays" type="number" min="0" max="60" value="${esc(f.noticeDays)}" style="max-width:140px"></div>
        <div class="grid-2" style="margin-top:16px">
          ${listField("sizes", "Sizes", "One per line.")}
          ${listField("flavours", "Flavours", "One per line. Customers can also type their own.")}
          ${listField("finishes", "Frosting or finish", "One per line.")}
          ${listField("deliveryAreas", "Pickup and delivery options", "One per line, for example Pickup, Delivery inside my area.")}
        </div>
        <p class="field__hint" style="margin-top:8px">Occasions come from Settings.</p>
        <div class="field"><label class="field__label" for="f-thanks">Message after sending</label><textarea class="textarea" id="f-thanks" name="thankYou" maxlength="600">${esc(f.thankYou)}</textarea></div>
        <button class="btn btn--primary" type="submit" style="margin-top:18px">Save form settings</button>
      </form>`;
    view.querySelector("[data-copy-link]").addEventListener("click", () => copy(link));
    const form = view.querySelector("[data-form]");
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      saveSettings(form, {
        form: {
          enabled: form.enabled.checked, intro: form.intro.value, thankYou: form.thankYou.value, noticeDays: Number(form.noticeDays.value),
          sizes: lines(form.sizes.value), flavours: lines(form.flavours.value), finishes: lines(form.finishes.value), deliveryAreas: lines(form.deliveryAreas.value),
        },
      });
    });
  }

  async function saveSettings(form, data) {
    const err = form.querySelector("[data-err]");
    const btn = form.querySelector('[type="submit"]');
    err.hidden = true;
    btn.disabled = true;
    try {
      const out = await api("/api/settings", "PUT", data);
      state.settings = out.settings;
      if (data.name) { state.user.name = data.name; document.querySelector("[data-user-name]").textContent = data.name; }
      document.querySelector("[data-bakery-name]").textContent = state.settings.bakeryName;
      toast("Saved");
      route();
    } catch (e) { err.textContent = e.message; err.hidden = false; err.scrollIntoView({ block: "nearest" }); }
    finally { btn.disabled = false; }
  }

  // ---------------------------------------------------------------- settings
  function renderSettings() {
    const s = state.settings;
    view.innerHTML = `
      <div class="page-head"><div><h1>Settings</h1><p>Make the tracker fit your bakery.</p></div></div>
      <form class="card" data-form novalidate>
        <div class="alert alert--error" role="alert" data-err hidden></div>
        <h2>Your bakery</h2>
        <div class="form-row">
          <div class="field"><label class="field__label" for="s-bakery">Bakery name</label><input class="input" id="s-bakery" name="bakeryName" maxlength="80" value="${esc(s.bakeryName)}"></div>
          <div class="field"><label class="field__label" for="s-name">Your name</label><input class="input" id="s-name" name="name" maxlength="80" value="${esc(state.user.name)}"></div>
        </div>
        <div class="form-row" style="margin-top:16px">
          <div class="field"><label class="field__label" for="s-adv">Advance to confirm an order (%)</label><input class="input" id="s-adv" name="advancePercent" type="number" min="0" max="100" value="${esc(s.advancePercent)}"></div>
          <div class="field"><label class="field__label" for="s-limit">Most orders you can take in a day</label><input class="input" id="s-limit" name="dailyLimit" type="number" min="1" max="99" value="${esc(s.dailyLimit)}"><span class="field__hint">Days with this many orders turn red on the Calendar.</span></div>
        </div>
        <h2 style="margin-top:26px">Order statuses</h2>
        <p class="card__sub">Rename them if you like. They stay in this order: the first two don't book a day on the Calendar, and the last one means delivered.</p>
        <div class="form-row">${s.statuses.map((v, i) => `<div class="field"><label class="field__label" for="s-st${i}">Step ${i + 1}</label><input class="input" id="s-st${i}" name="status${i}" maxlength="30" value="${esc(v)}"></div>`).join("")}</div>
        <div class="grid-2" style="margin-top:22px">
          <div class="field list-edit"><label class="field__label" for="s-ch">Order channels</label><textarea class="textarea" id="s-ch" name="channels">${esc(s.channels.join("\n"))}</textarea><span class="field__hint">One per line.</span></div>
          <div class="field list-edit"><label class="field__label" for="s-oc">Occasions</label><textarea class="textarea" id="s-oc" name="occasions">${esc(s.occasions.join("\n"))}</textarea><span class="field__hint">One per line. Also used on your order form.</span></div>
        </div>
        <button class="btn btn--primary" type="submit" style="margin-top:18px">Save settings</button>
      </form>
      <section class="card">
        <h2>Your account</h2>
        <p class="card__sub">Signed in as <strong>${esc(state.user.email)}</strong>. To change your password, log out and use “Forgot your password?”.</p>
        <details>
          <summary class="text-link" style="cursor:pointer">Delete my account</summary>
          <form data-delete-form style="margin-top:14px;max-width:420px" novalidate>
            <div class="alert alert--error" role="alert" data-err hidden></div>
            <p class="field__hint" style="margin-bottom:10px">This permanently deletes your account, all your orders and settings. It can't be undone.</p>
            <div class="field"><label class="field__label" for="del-pw">Your password</label><input class="input" id="del-pw" name="password" type="password" autocomplete="current-password"></div>
            <button class="btn btn--danger btn--sm" type="submit" style="margin-top:12px">Delete everything</button>
          </form>
        </details>
      </section>`;
    const form = view.querySelector("[data-form]");
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      saveSettings(form, {
        bakeryName: form.bakeryName.value, name: form.name.value.trim(), advancePercent: Number(form.advancePercent.value), dailyLimit: Number(form.dailyLimit.value),
        statuses: s.statuses.map((_, i) => form[`status${i}`].value.trim()), channels: lines(form.channels.value), occasions: lines(form.occasions.value),
      });
    });
    const del = view.querySelector("[data-delete-form]");
    del.addEventListener("submit", async (e) => {
      e.preventDefault();
      const err = del.querySelector("[data-err]");
      if (!confirm("Delete your account and all your orders for good?")) return;
      try {
        await api("/api/account/delete", "POST", { password: del.password.value });
        location.href = "/";
      } catch (x) { err.textContent = x.message; err.hidden = false; }
    });
  }

  // ---------------------------------------------------------------- billing
  async function renderBilling() {
    const b = state.user.billing;
    const status = b.state === "trial"
      ? `You're on your <strong>free month</strong> until <strong>${esc(fmtStamp(b.trialEndsAt))}</strong>. After that, it's ${esc(money(b.priceBdt))} a month.`
      : b.state === "checking"
        ? `Your paid time ended on <strong>${esc(fmtStamp(b.accessUntil))}</strong>. We're checking the payment you sent.`
        : `Your subscription is paid until <strong>${esc(fmtStamp(b.accessUntil))}</strong>.`;
    view.innerHTML = `
      <div class="page-head"><div><h1>Subscription</h1><p>Home Baker Order Kit · ${esc(money(b.priceBdt))} a month after your free month.</p></div></div>
      <section class="card">
        <h2>Your plan</h2>
        <p>${status}</p>
        <div data-pay-block><p class="loading">Loading…</p></div>
      </section>
      <section class="card"><h2>Payment history</h2><div data-payments><p class="loading">Loading…</p></div></section>`;
    renderPayBlock(view.querySelector("[data-pay-block]"), true);
    try {
      const { payments } = await api("/api/billing/payments");
      view.querySelector("[data-payments]").innerHTML = payments.length
        ? `<div class="table-wrap"><table class="table"><thead><tr><th>Date</th><th>Covers</th><th>Method</th><th class="num">Amount</th></tr></thead><tbody>${payments.map((p) =>
            `<tr><td>${esc(fmtStamp(p.createdAt))}</td><td>${esc(fmtStamp(p.periodStart))} – ${esc(fmtStamp(p.periodEnd))}</td><td>${p.method === "test" ? "Test payment" : p.method === "bkash" ? `bKash<div class="muted">${esc(p.reference || "")}</div>` : esc(p.method)}</td><td class="num">${esc(money(p.amount))}</td></tr>`).join("")}</tbody></table></div>`
        : `<p class="empty">No payments yet.</p>`;
    } catch (_) { /* shown by api() */ }
  }

  // How to pay: manual bKash when the admin has switched it on, otherwise the
  // pretend test button (test mode) or a note that payments are coming soon.
  async function renderPayBlock(slot, onBillingPage) {
    const b = state.user.billing;
    let info;
    try {
      const res = await fetch("/api/billing/bkash", { credentials: "same-origin" });
      if (!res.ok) throw new Error();
      info = await res.json();
    } catch (_) {
      slot.innerHTML = `<div class="alert alert--error">We couldn't load the payment details. Please refresh the page.</div>`;
      return;
    }
    if (!slot.isConnected) return;
    const pending = info.claims.find((c) => c.status === "pending");
    const last = info.claims[0];
    let html = "";

    if (pending) {
      html += `<div class="alert alert--info pay-status"><span><strong>We're checking your bKash payment</strong> of ${esc(money(pending.amount))} for ${pending.months} month${pending.months === 1 ? "" : "s"} (TrxID ${esc(pending.trxId)}), sent on ${esc(fmtStamp(pending.createdAt))}.
        ${b.graceUntil ? ` Your account stays open until ${esc(fmtStamp(b.graceUntil))} while we check.` : b.active ? "" : " We'll open your account as soon as it's confirmed."}
        If it's taking a while, email us at <a class="text-link" href="mailto:${esc(SUPPORT_EMAIL)}">${esc(SUPPORT_EMAIL)}</a>.</span></div>`;
    } else if (last && last.status === "rejected") {
      html += `<div class="alert alert--error pay-status"><span><strong>We couldn't confirm your payment</strong> with TrxID ${esc(last.trxId)}: ${esc(last.reason.replace(/[.!?]?$/, "."))} Please check the details and send them again below, or email us at <a class="text-link" href="mailto:${esc(SUPPORT_EMAIL)}">${esc(SUPPORT_EMAIL)}</a>.</span></div>`;
    }

    if (info.bkash && !pending) {
      const options = [1, 3, 6, 12].map((m) => `<option value="${m}">${m} month${m === 1 ? "" : "s"}: ${esc(money(m * info.priceBdt))}</option>`).join("");
      html += `
        <form class="bkash-pay" data-bkash-form novalidate>
          <h3>${b.state === "trial" ? "Pay when you're ready" : "Pay with bKash"}</h3>
          <div class="alert alert--error" role="alert" data-err hidden></div>
          <div class="field"><label class="field__label" for="b-months">How many months?</label>
            <select class="select" id="b-months" name="months" style="max-width:280px">${options}</select></div>
          <ol class="bkash-steps">
            <li>Open your bKash app (or dial *247#) and choose <strong>${esc(info.bkash.method)}</strong>.</li>
            <li>Send to <strong class="bkash-num">${esc(info.bkash.number)}</strong> <button class="btn btn--ghost btn--sm" type="button" data-copy="${esc(info.bkash.number)}">Copy number</button></li>
            <li>Amount: <strong data-amount>${esc(money(info.priceBdt))}</strong>. In <strong>Reference</strong>, you can write your email.</li>
            <li>After paying, bKash shows a <strong>Transaction ID (TrxID)</strong>, also sent to you by SMS. Enter it here with the number you paid from.</li>
          </ol>
          <div class="form-row">
            <div class="field"><label class="field__label" for="b-trx">Transaction ID (TrxID)</label><input class="input" id="b-trx" name="trxId" maxlength="20" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="e.g. 9BC4D7E2F1"></div>
            <div class="field"><label class="field__label" for="b-sender">bKash number you paid from</label><input class="input" id="b-sender" name="sender" type="tel" inputmode="tel" maxlength="20" placeholder="01XXXXXXXXX"></div>
          </div>
          <button class="btn btn--primary" type="submit" style="margin-top:14px">Send for checking</button>
          <p class="field__hint" style="margin-top:8px">We check every payment by hand.${info.graceDays ? ` ${b.state === "trial" || b.state === "active" ? "Your new months are added after your current time ends." : `While we check, your account stays open for up to ${info.graceDays} days.`}` : ""}</p>
        </form>`;
    } else if (!info.bkash && b.testMode) {
      html += `<div class="alert alert--info" style="margin-top:16px">Test mode: real payments aren't switched on yet. The button below pretends a payment went through and adds 30 days.</div>
        <button class="btn btn--primary" type="button" data-pay>Pay ${esc(money(b.priceBdt))} (test)</button>`;
    } else if (!info.bkash) {
      html += `<p class="field__hint" style="margin-top:12px">Payment by bKash is coming soon. If you'd like to pay now, email us at <a class="text-link" href="mailto:${esc(SUPPORT_EMAIL)}">${esc(SUPPORT_EMAIL)}</a>.</p>`;
    }
    slot.innerHTML = html;

    slot.querySelectorAll("[data-copy]").forEach((btn) => btn.addEventListener("click", () => copy(btn.dataset.copy)));
    const form = slot.querySelector("[data-bkash-form]");
    if (form) {
      const amount = form.querySelector("[data-amount]");
      form.months.addEventListener("change", () => { amount.textContent = money(Number(form.months.value) * info.priceBdt); });
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const err = form.querySelector("[data-err]");
        const btn = form.querySelector("[type=submit]");
        err.hidden = true;
        btn.disabled = true;
        try {
          const out = await api("/api/billing/bkash", "POST", { months: Number(form.months.value), trxId: form.trxId.value, sender: form.sender.value });
          state.user = out.user;
          toast("Sent. We'll check it soon.");
          if (onBillingPage || location.hash === "#billing" || !state.user.billing.active) route();
          else location.hash = "#billing";
        } catch (x) { err.textContent = x.message; err.hidden = false; btn.disabled = false; }
      });
    }
    const btn = slot.querySelector("[data-pay]");
    if (btn) btn.addEventListener("click", async () => {
      btn.disabled = true;
      try {
        const out = await api("/api/billing/test-pay", "POST", {});
        state.user = out.user;
        toast("Payment recorded (test)");
        if (!location.hash || location.hash === "#billing") route(); else location.hash = "#billing";
      } catch (err) { toast(err.message); btn.disabled = false; }
    });
  }

  function renderLocked() {
    const b = state.user.billing;
    view.innerHTML = `
      <div class="lock"><div class="card">
        <h1>${b.noFreeMonth && !b.paidUntil ? "Start your subscription" : "Your subscription is due"}</h1>
        ${b.noFreeMonth && !b.paidUntil
          ? `<p>This email address has already had its free month, so your subscription starts when you pay. Once your payment is in, your orders, calendar and tools open.</p>`
          : `<p>${b.paidUntil ? "Your last payment covered you until" : "Your free month ended on"} <strong>${esc(fmtStamp(b.accessUntil))}</strong>. Renew to get back to your orders. Everything you've saved is kept safe.</p>`}
        <div class="price-big">${esc(money(b.priceBdt))}</div>
        <p style="margin-bottom:6px">per month</p>
        <div data-pay-block><p class="loading">Loading…</p></div>
      </div></div>`;
    renderPayBlock(view.querySelector("[data-pay-block]"), false);
  }

  // ---------------------------------------------------------------- start
  document.querySelector("[data-logout]").addEventListener("click", async () => {
    await fetch("/api/logout", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}", credentials: "same-origin" });
    location.href = "/login";
  });

  refreshMe().then((ok) => ok && route());
})();
