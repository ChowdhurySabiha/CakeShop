/* =================================================================
   Crumbwise members' area (single page, hash routes)
   #dashboard  #orders  #calendar  #form  #settings  #billing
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
    const res = await fetch(path, {
      method,
      headers: data !== undefined ? { "Content-Type": "application/json" } : {},
      body: data !== undefined ? JSON.stringify(data) : undefined,
      credentials: "same-origin",
    });
    let out = {};
    try { out = await res.json(); } catch (_) { /* empty */ }
    if (res.status === 401) { location.href = "/login"; throw new Error("Please log in."); }
    if (res.status === 402) { await refreshMe(); route(); throw new Error(out.error); }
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
    el.innerHTML = html;
    el.hidden = !html;
  }

  async function loadData() {
    const [s, o] = await Promise.all([api("/api/settings"), api("/api/orders")]);
    state.settings = s.settings;
    state.orders = o.orders;
    document.querySelector("[data-bakery-name]").textContent = state.settings.bakeryName || "My bakery";
    document.title = `${state.settings.bakeryName || "My bakery"} | Crumbwise`;
  }

  // ---------------------------------------------------------------- router
  const routes = { dashboard: renderDashboard, orders: renderOrders, calendar: renderCalendar, form: renderFormSettings, settings: renderSettings, billing: renderBilling };

  async function route() {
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
      if (a.getAttribute("href") === "#" + name) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    });
    routes[name]();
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

  function openOrder(order) {
    editing = order || null;
    dError.hidden = true;
    dialog.querySelector("#order-dialog-title").textContent = order ? `Order #${order.number}` : "New order";
    const o = order || { status: 0, advancePaid: 0 };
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
      det.hidden = false;
    } else det.hidden = true;
    dialog.querySelector("[data-delete]").hidden = !order;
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
      : `Your subscription is paid until <strong>${esc(fmtStamp(b.accessUntil))}</strong>.`;
    view.innerHTML = `
      <div class="page-head"><div><h1>Subscription</h1><p>Home Baker Order Kit · ${esc(money(b.priceBdt))} a month after your free month.</p></div></div>
      <section class="card">
        <h2>Your plan</h2>
        <p>${status}</p>
        ${payBlock(b)}
      </section>
      <section class="card"><h2>Payment history</h2><div data-payments><p class="loading">Loading…</p></div></section>`;
    bindPay();
    try {
      const { payments } = await api("/api/billing/payments");
      view.querySelector("[data-payments]").innerHTML = payments.length
        ? `<div class="table-wrap"><table class="table"><thead><tr><th>Date</th><th>Covers</th><th>Method</th><th class="num">Amount</th></tr></thead><tbody>${payments.map((p) =>
            `<tr><td>${esc(fmtStamp(p.createdAt))}</td><td>${esc(fmtStamp(p.periodStart))} – ${esc(fmtStamp(p.periodEnd))}</td><td>${p.method === "test" ? "Test payment" : esc(p.method)}</td><td class="num">${esc(money(p.amount))}</td></tr>`).join("")}</tbody></table></div>`
        : `<p class="empty">No payments yet.</p>`;
    } catch (_) { /* shown by api() */ }
  }

  function payBlock(b) {
    if (!b.testMode) {
      return `<p class="field__hint" style="margin-top:12px">Online payment with bKash and Visa card is coming soon. We'll email you before your free month ends.</p>`;
    }
    return `<div class="alert alert--info" style="margin-top:16px">Test mode: real bKash and Visa card payments aren't connected yet. The button below pretends a payment went through and adds 30 days.</div>
      <button class="btn btn--primary" type="button" data-pay>Pay ${esc(money(b.priceBdt))} (test)</button>`;
  }

  function bindPay() {
    const btn = view.querySelector("[data-pay]");
    if (!btn) return;
    btn.addEventListener("click", async () => {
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
        <h1>Your subscription is due</h1>
        <p>${b.paidUntil ? "Your last payment covered you until" : "Your free month ended on"} <strong>${esc(fmtStamp(b.accessUntil))}</strong>. Renew to get back to your orders. Everything you've saved is kept safe.</p>
        <div class="price-big">${esc(money(b.priceBdt))}</div>
        <p style="margin-bottom:6px">per month</p>
        ${payBlock(b)}
      </div></div>`;
    bindPay();
  }

  // ---------------------------------------------------------------- start
  document.querySelector("[data-logout]").addEventListener("click", async () => {
    await fetch("/api/logout", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}", credentials: "same-origin" });
    location.href = "/login";
  });

  refreshMe().then((ok) => ok && route());
})();
