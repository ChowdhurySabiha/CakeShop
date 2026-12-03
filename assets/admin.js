/* =================================================================
   Crumbwise admin (single page, hash routes)
   #dashboard  #members  #member/<id>  #payments
   Shows account and subscription details only, never members' orders.
   ================================================================= */
(function () {
  "use strict";

  const view = document.getElementById("view");
  const state = { me: null, filter: "all", search: "", payFilter: "real" };

  // ---------------------------------------------------------------- helpers
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const moneyFmt = new Intl.NumberFormat("en-BD", { style: "currency", currency: "BDT", currencyDisplay: "narrowSymbol", maximumFractionDigits: 0 });
  const money = (n) => (n === null || n === undefined ? "–" : moneyFmt.format(n));
  const fmtDay = (ms) => (ms ? new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "–");
  const fmtMonth = (ym) => new Date(ym + "-01T00:00:00").toLocaleDateString("en-GB", { month: "short", year: "numeric" });
  const daysFromNow = (ms) => Math.ceil((ms - Date.now()) / 86400000);
  const ago = (ms) => {
    if (!ms) return "Never";
    const d = Math.floor((Date.now() - ms) / 86400000);
    return d <= 0 ? "Today" : d === 1 ? "Yesterday" : d < 30 ? `${d} days ago` : fmtDay(ms);
  };
  const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

  const STATUS = {
    trial: "Free month",
    active: "Paid",
    due: "Payment due",
    suspended: "Access stopped",
  };
  const chip = (s) => `<span class="chip chip--${esc(s)}">${esc(STATUS[s] || s)}</span>`;
  const METHODS = { test: "Test", bkash: "bKash", card: "Card", cash: "Cash", other: "Other" };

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

  const showError = (msg) => { view.innerHTML = `<div class="alert alert--error">${esc(msg)}</div>`; };

  // ---------------------------------------------------------------- router
  async function route() {
    const hash = location.hash.slice(1) || "dashboard";
    const [name, arg] = hash.split("/");
    const nav = name === "member" ? "members" : name;
    document.querySelectorAll("[data-nav] a").forEach((a) => {
      if (a.getAttribute("href") === "#" + nav) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    });
    try {
      if (name === "members") await renderMembers();
      else if (name === "member" && /^\d+$/.test(arg || "")) await renderMember(Number(arg));
      else if (name === "payments") await renderPayments();
      else await renderDashboard();
    } catch (err) { showError(err.message); }
  }
  window.addEventListener("hashchange", () => { route(); view.focus({ preventScroll: true }); window.scrollTo(0, 0); });

  function memberRows(list, withPaid = true) {
    return `<div class="table-wrap"><table class="table">
      <thead><tr><th>Member</th><th>Bakery</th><th>Status</th><th>Access until</th><th>Joined</th>${withPaid ? '<th class="num">Paid</th><th>Last log in</th>' : ""}</tr></thead>
      <tbody>${list.map((m) => `
        <tr data-id="${m.id}" tabindex="0">
          <td>${esc(m.name)}<div class="muted">${esc(m.email)}</div></td>
          <td>${esc(m.bakeryName || "–")}</td>
          <td>${chip(m.status)}</td>
          <td>${m.status === "suspended" ? "–" : esc(fmtDay(m.accessUntil))}${m.status === "trial" || m.status === "active" ? `<div class="muted">${esc(plural(Math.max(0, daysFromNow(m.accessUntil)), "day"))} left</div>` : ""}</td>
          <td>${esc(fmtDay(m.createdAt))}</td>
          ${withPaid ? `<td class="num">${esc(money(m.paidTotal))}</td><td>${esc(ago(m.lastLoginAt))}</td>` : ""}
        </tr>`).join("")}</tbody></table></div>`;
  }

  function bindRows() {
    view.querySelectorAll("tr[data-id]").forEach((tr) => {
      const open = () => { location.hash = "#member/" + tr.dataset.id; };
      tr.addEventListener("click", open);
      tr.addEventListener("keydown", (e) => { if (e.key === "Enter") open(); });
    });
  }

  // ---------------------------------------------------------------- dashboard
  async function renderDashboard() {
    const d = await api("/api/admin/overview");
    const c = d.counts;
    const e = d.earnings;
    const kpis = [
      ["Members", c.total, `${plural(d.newThisMonth, "new member")} this month`],
      ["On free month", c.trial, ""],
      ["Paying", c.active, ""],
      ["Payment due", c.due, "Can't use their account"],
      ["Access stopped", c.suspended, "Stopped by you"],
    ];
    const moneyKpis = [
      ["Earned this month", money(e.earnedMonth), ""],
      ["Earned all time", money(e.earned), plural(e.paymentCount, "payment")],
      ["New members, last 30 days", d.newLast30Days, ""],
    ];
    const kpi = ([l, v, sub]) => `<div class="kpi"><div class="kpi__label">${esc(l)}</div><div class="kpi__value">${esc(v)}</div>${sub ? `<div class="kpi__sub">${esc(sub)}</div>` : ""}</div>`;
    const showTest = d.testMode || e.testCount > 0;

    view.innerHTML = `
      <div class="page-head"><div><h1>Dashboard</h1><p>Your members and earnings at a glance.</p></div></div>
      ${showTest ? `<div class="alert alert--info"><span><strong>Test mode:</strong> ${esc(plural(e.testCount, "test payment"))} (${esc(money(e.testTotal))}) ${e.testCount === 1 ? "isn't" : "aren't"} counted as earnings. Members can only pay with the pretend test button until a real payment gateway is connected.</span></div>` : ""}
      <div class="kpis">${kpis.map(kpi).join("")}</div>
      <div class="kpis kpis--money">${moneyKpis.map(kpi).join("")}</div>
      <div class="grid-2">
        <section class="card">
          <h2>Last 6 months</h2>
          <div class="table-wrap"><table class="table table--static">
            <thead><tr><th>Month</th><th class="num">New members</th><th class="num">Earned</th>${showTest ? '<th class="num">Test</th>' : ""}</tr></thead>
            <tbody>${d.months.slice().reverse().map((m) => `<tr><td>${esc(fmtMonth(m.month))}</td><td class="num">${m.newMembers}</td><td class="num">${esc(money(m.earned))}</td>${showTest ? `<td class="num">${esc(money(m.test))}</td>` : ""}</tr>`).join("")}</tbody>
          </table></div>
        </section>
        <section class="card">
          <h2>Ending in the next 7 days</h2>
          <p class="card__sub">Free months and paid periods about to run out.</p>
          ${d.endingSoon.length ? memberRows(d.endingSoon, false) : `<p class="empty">Nobody's access ends this week.</p>`}
        </section>
      </div>
      <section class="card">
        <h2>Newest members</h2>
        ${d.recentMembers.length ? memberRows(d.recentMembers) : `<p class="empty">No members yet. When bakers subscribe, they'll show up here.</p>`}
        ${d.recentMembers.length ? `<p style="margin-top:12px"><a class="text-link" href="#members">See all members</a></p>` : ""}
      </section>`;
    bindRows();
  }

  // ---------------------------------------------------------------- members
  async function renderMembers() {
    const { members } = await api("/api/admin/users");
    view.innerHTML = `
      <div class="page-head"><div><h1>Members</h1><p>Everyone with an account. Click a member to manage their access.</p></div></div>
      <div class="toolbar">
        <input class="input" type="search" placeholder="Search name, email or bakery" aria-label="Search members" data-search value="${esc(state.search)}">
        <select class="select" aria-label="Filter by status" data-filter>
          <option value="all">All (${members.length})</option>
          ${Object.keys(STATUS).map((k) => `<option value="${k}">${esc(STATUS[k])} (${members.filter((m) => m.status === k).length})</option>`).join("")}
        </select>
      </div>
      <div data-list></div>`;
    const filterEl = view.querySelector("[data-filter]");
    filterEl.value = state.filter;
    const draw = () => {
      const q = state.search.toLowerCase();
      const list = members.filter((m) =>
        (state.filter === "all" || m.status === state.filter) &&
        (!q || [m.name, m.email, m.bakeryName].some((v) => String(v).toLowerCase().includes(q))));
      view.querySelector("[data-list]").innerHTML = list.length
        ? memberRows(list)
        : `<p class="empty">${members.length ? "No members match." : "No members yet."}</p>`;
      bindRows();
    };
    view.querySelector("[data-search]").addEventListener("input", (e) => { state.search = e.target.value; draw(); });
    filterEl.addEventListener("change", (e) => { state.filter = e.target.value; draw(); });
    draw();
  }

  // ---------------------------------------------------------------- one member
  async function renderMember(id) {
    const { member: m, payments } = await api(`/api/admin/users/${id}`);
    const suspended = m.status === "suspended";
    const access = suspended
      ? `Stopped on ${fmtDay(m.suspendedAt)}`
      : m.status === "due"
        ? `Ended ${fmtDay(m.accessUntil)}`
        : `${fmtDay(m.accessUntil)} (${plural(Math.max(0, daysFromNow(m.accessUntil)), "day")} left)`;
    view.innerHTML = `
      <a class="text-link back-link" href="#members">← All members</a>
      <div class="page-head"><div><h1>${esc(m.name)}</h1><p>${esc(m.bakeryName || "No bakery name")}</p></div>${chip(m.status)}</div>
      ${suspended ? `<div class="alert alert--error"><span><strong>Access stopped</strong> on ${esc(fmtDay(m.suspendedAt))}.${m.suspendReason ? ` Reason: ${esc(m.suspendReason.replace(/[.!?]?$/, "."))}` : ""} They can't log in and their order form is closed.</span></div>` : ""}
      <section class="card">
        <h2>Account</h2>
        <dl class="facts">
          <div><dt>Email</dt><dd><a class="text-link" href="mailto:${esc(m.email)}">${esc(m.email)}</a></dd></div>
          <div><dt>Joined</dt><dd>${esc(fmtDay(m.createdAt))}</dd></div>
          <div><dt>Last log in</dt><dd>${esc(ago(m.lastLoginAt))}</dd></div>
          <div><dt>Free month ${m.trialEndsAt < Date.now() ? "ended" : "ends"}</dt><dd>${esc(fmtDay(m.trialEndsAt))}</dd></div>
          <div><dt>Access until</dt><dd>${esc(access)}</dd></div>
          <div><dt>Paid in total</dt><dd>${esc(money(m.paidTotal))}</dd></div>
          <div><dt>Order form</dt><dd><a class="text-link" href="${esc(m.formLink)}" target="_blank" rel="noopener">${esc(location.origin + m.formLink)}</a></dd></div>
        </dl>
        <div class="actions">
          <button class="btn btn--primary btn--sm" type="button" data-pay>Record a payment</button>
          ${suspended
            ? `<button class="btn btn--secondary btn--sm" type="button" data-restore>Restore access</button>`
            : `<button class="btn btn--ghost btn--sm" type="button" data-reset>Make password reset link</button>
               <button class="btn btn--danger btn--sm" type="button" data-suspend>Stop access</button>`}
        </div>
        <div data-reset-box></div>
        <p class="privacy-note">For their privacy, you can't see this member's orders, customers or order form answers.</p>
      </section>
      <section class="card">
        <h2>Payments</h2>
        ${paymentTable(payments, false)}
      </section>`;

    view.querySelector("[data-pay]").addEventListener("click", () => openPayDialog(m));
    const sus = view.querySelector("[data-suspend]");
    if (sus) sus.addEventListener("click", () => openSuspendDialog(m));
    const res = view.querySelector("[data-restore]");
    if (res) res.addEventListener("click", async () => {
      if (!confirm(`Restore access for ${m.name}? They'll be able to log in again.`)) return;
      res.disabled = true;
      try { await api(`/api/admin/users/${m.id}/restore`, "POST", {}); toast("Access restored"); route(); }
      catch (err) { toast(err.message); res.disabled = false; }
    });
    const rl = view.querySelector("[data-reset]");
    if (rl) rl.addEventListener("click", async () => {
      rl.disabled = true;
      try {
        const out = await api(`/api/admin/users/${m.id}/reset-link`, "POST", {});
        view.querySelector("[data-reset-box]").innerHTML = `
          <div class="alert alert--info" style="margin-top:14px;display:block">
            Send this link to <strong>${esc(m.name)}</strong> only (for example on WhatsApp). It lets them choose a new password, works once and expires in ${esc(plural(out.hours, "hour"))}.
            <div class="link-box"><input class="input" readonly value="${esc(out.link)}" aria-label="Password reset link"><button class="btn btn--primary btn--sm" type="button" data-copy-link>Copy</button></div>
          </div>`;
        view.querySelector("[data-copy-link]").addEventListener("click", () => copy(out.link));
      } catch (err) { toast(err.message); }
      rl.disabled = false;
    });
  }

  function paymentTable(payments, withMember) {
    if (!payments.length) return `<p class="empty">No payments yet.</p>`;
    const total = payments.filter((p) => p.method !== "test").reduce((s, p) => s + p.amount, 0);
    return `<div class="table-wrap"><table class="table ${withMember ? "" : "table--static"}">
      <thead><tr><th>Date</th>${withMember ? "<th>Member</th>" : ""}<th>Method</th><th>Reference</th><th>Covers</th><th class="num">Amount</th></tr></thead>
      <tbody>${payments.map((p) => `
        <tr ${withMember && p.userId ? `data-id="${p.userId}" tabindex="0"` : ""}>
          <td>${esc(fmtDay(p.createdAt))}</td>
          ${withMember ? `<td>${p.name ? esc(p.name) : '<span class="muted">Deleted account</span>'}<div class="muted">${esc(p.email || "")}</div></td>` : ""}
          <td>${esc(METHODS[p.method] || p.method)}${p.method === "test" ? '<span class="tag">Not real</span>' : ""}</td>
          <td>${esc(p.reference || "–")}${p.note ? `<div class="muted">${esc(p.note)}</div>` : ""}</td>
          <td>${esc(fmtDay(p.periodStart))} – ${esc(fmtDay(p.periodEnd))}</td>
          <td class="num">${esc(money(p.amount))}</td>
        </tr>`).join("")}</tbody>
      <tfoot><tr><td colspan="${withMember ? 5 : 4}">Total earned (excluding test payments)</td><td class="num">${esc(money(total))}</td></tr></tfoot>
      </table></div>`;
  }

  // ---------------------------------------------------------------- all payments
  async function renderPayments() {
    const { payments } = await api("/api/admin/payments");
    view.innerHTML = `
      <div class="page-head"><div><h1>Payments</h1><p>Every subscription payment, newest first.</p></div></div>
      <div class="toolbar">
        <select class="select" aria-label="Which payments" data-pay-filter>
          <option value="real">Real payments</option>
          <option value="test">Test payments</option>
          <option value="all">All</option>
        </select>
      </div>
      <div data-list></div>`;
    const sel = view.querySelector("[data-pay-filter]");
    sel.value = state.payFilter;
    const draw = () => {
      const list = payments.filter((p) => state.payFilter === "all" || (state.payFilter === "test") === (p.method === "test"));
      view.querySelector("[data-list]").innerHTML = paymentTable(list, true);
      bindRows();
    };
    sel.addEventListener("change", (e) => { state.payFilter = e.target.value; draw(); });
    draw();
  }

  // ---------------------------------------------------------------- dialogs
  function setupDialog(dialog, onSubmit) {
    const form = dialog.querySelector("form");
    const err = dialog.querySelector("[data-dialog-error]");
    dialog.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", () => dialog.close()));
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      err.hidden = true;
      const btn = form.querySelector("[type=submit]");
      btn.disabled = true;
      try { if ((await onSubmit(Object.fromEntries(new FormData(form)))) !== false) dialog.close(); }
      catch (ex) { err.textContent = ex.message; err.hidden = false; }
      btn.disabled = false;
    });
    return { form, err };
  }

  const payDialog = document.getElementById("pay-dialog");
  let payMember = null;
  const pay = setupDialog(payDialog, async (d) => {
    const months = Number(d.months);
    if (!confirm(`Record ${money(Number(d.amount))} from ${payMember.name} for ${plural(months, "month")}?`)) return false;
    await api(`/api/admin/users/${payMember.id}/payment`, "POST", { amount: Number(d.amount), months, method: d.method, reference: d.reference, note: d.note });
    toast("Payment recorded");
    route();
  });
  const monthsSel = payDialog.querySelector("#p-months");
  monthsSel.innerHTML = Array.from({ length: 12 }, (_, i) => `<option value="${i + 1}">${plural(i + 1, "month")}</option>`).join("");
  const updatePreview = () => {
    if (!payMember) return;
    const months = Number(monthsSel.value);
    const start = Math.max(Date.now(), payMember.trialEndsAt, payMember.paidUntil || 0);
    payDialog.querySelector("[data-pay-preview]").textContent = `Their access will run until ${fmtDay(start + months * 30 * 86400000)}.`;
  };
  monthsSel.addEventListener("change", () => {
    payDialog.querySelector("#p-amount").value = state.price * Number(monthsSel.value);
    updatePreview();
  });

  function openPayDialog(m) {
    payMember = m;
    pay.form.reset();
    pay.err.hidden = true;
    monthsSel.value = "1";
    payDialog.querySelector("#p-amount").value = state.price;
    payDialog.querySelector("[data-pay-who]").textContent = `For a payment ${m.name} made outside the website, for example by bKash Send Money. It adds the months to their access.`;
    updatePreview();
    payDialog.showModal();
  }

  const suspendDialog = document.getElementById("suspend-dialog");
  let suspendMember = null;
  const sus = setupDialog(suspendDialog, async (d) => {
    await api(`/api/admin/users/${suspendMember.id}/suspend`, "POST", { reason: d.reason });
    toast("Access stopped");
    route();
  });
  function openSuspendDialog(m) {
    suspendMember = m;
    sus.form.reset();
    sus.err.hidden = true;
    suspendDialog.querySelector("[data-suspend-who]").innerHTML = `Stop <strong>${esc(m.name)}</strong> (${esc(m.email)}) from using Crumbwise:`;
    suspendDialog.showModal();
  }

  // ---------------------------------------------------------------- start
  document.querySelector("[data-logout]").addEventListener("click", async () => {
    await fetch("/api/logout", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}", credentials: "same-origin" });
    location.href = "/login";
  });

  (async () => {
    const res = await fetch("/api/me", { credentials: "same-origin" });
    if (!res.ok) { location.href = "/login"; return; }
    state.me = (await res.json()).user;
    if (state.me.role !== "admin") { location.replace("/app/"); return; }
    state.price = state.me.billing.priceBdt;
    document.querySelector("[data-user-name]").textContent = state.me.name;
    document.querySelector("[data-user-email]").textContent = state.me.email;
    document.querySelector("[data-nav]").hidden = false;
    route();
  })();
})();
