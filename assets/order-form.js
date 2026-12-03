/* Public cake order form: /order/<bakery-slug> */
(function () {
  "use strict";
  const slug = location.pathname.split("/").filter(Boolean)[1] || "";
  const $ = (s) => document.querySelector(s);
  const form = $("[data-order-form]");
  const errorBox = $("[data-error]");
  let uid = 0;

  function choices(container, name, options, type = "radio") {
    container.innerHTML = "";
    options.forEach((opt) => {
      const id = `c${++uid}`;
      const label = document.createElement("label");
      label.className = "choice";
      label.htmlFor = id;
      const input = Object.assign(document.createElement("input"), { type, name, value: opt, id });
      const span = document.createElement("span");
      span.textContent = opt;
      label.append(input, span);
      container.appendChild(label);
    });
  }

  function unavailable(msg) {
    $("[data-loading]").hidden = true;
    $("[data-unavailable-msg]").textContent = msg;
    $("[data-unavailable]").hidden = false;
  }

  async function load() {
    if (!/^[a-z0-9-]{3,60}$/.test(slug)) return unavailable("This order form link isn't complete. Please check it with the bakery.");
    let data;
    try {
      const res = await fetch(`/api/public/form/${slug}`);
      data = await res.json();
      if (!res.ok) return unavailable(data.error || "This order form isn't available right now.");
    } catch (_) { return unavailable("We couldn't load the form. Please check your connection and try again."); }

    const f = data.form;
    document.title = `Cake order: ${data.bakeryName}`;
    $("[data-bakery]").textContent = data.bakeryName;
    $("[data-intro]").textContent = [f.intro, f.noticeDays ? `Please order at least ${f.noticeDays} day${f.noticeDays === 1 ? "" : "s"} before you need the cake.` : ""].filter(Boolean).join("\n");
    const occ = $("#occasion");
    occ.innerHTML = '<option value="">Choose…</option>';
    data.occasions.forEach((o) => occ.add(new Option(o, o)));
    const min = new Date(); min.setDate(min.getDate() + (f.noticeDays || 0));
    const pad = (n) => String(n).padStart(2, "0");
    $("#date").min = `${min.getFullYear()}-${pad(min.getMonth() + 1)}-${pad(min.getDate())}`;
    $("[data-notice]").textContent = f.noticeDays ? `At least ${f.noticeDays} day${f.noticeDays === 1 ? "" : "s"} from today.` : "";
    const lists = { delivery: f.deliveryAreas, size: f.sizes, flavour: f.flavours, finish: f.finishes };
    document.querySelectorAll("[data-choices]").forEach((el) => {
      const name = el.dataset.choices;
      choices(el, name, lists[name] || JSON.parse(el.dataset.options));
    });
    document.querySelectorAll("[data-checks]").forEach((el) => choices(el, el.dataset.checks, JSON.parse(el.dataset.options), "checkbox"));
    $("[data-loading]").hidden = true;
    $("[data-ready]").hidden = false;
  }

  function radio(name) {
    const el = form.querySelector(`input[name="${name}"]:checked`);
    return el ? el.value : "";
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    errorBox.hidden = true;
    const v = (n) => (form.elements[n] ? form.elements[n].value.trim() : "");
    const data = {
      website: v("website"),
      name: v("name"), phone: v("phone"), contactBy: radio("contactBy"), social: v("social"),
      occasion: v("occasion"), date: v("date"), preferredTime: radio("preferredTime"), delivery: radio("delivery"), address: v("address"),
      size: radio("size"), flavour: v("flavourOther") || radio("flavour"), finish: radio("finish"), tiers: radio("tiers"),
      design: v("design"), colours: v("colours"), message: v("message"),
      dietary: [...form.querySelectorAll('input[name="dietary"]:checked')].map((i) => i.value).join(", "),
      budget: v("budget"), extra: v("extra"), agree: form.agree.checked,
    };
    const missing = [
      [!data.name, "your name"], [!data.phone, "your phone number"], [!data.occasion, "the occasion"], [!data.date, "the date"],
      [!data.delivery, "pickup or delivery"], [!data.size, "a size"], [!data.flavour, "a flavour"], [!data.finish, "a frosting or finish"],
      [!data.design, "the design"],
    ].filter(([m]) => m).map(([, l]) => l);
    const show = (msg) => { errorBox.textContent = msg; errorBox.hidden = false; errorBox.scrollIntoView({ behavior: "smooth", block: "center" }); };
    if (missing.length) return show(`Please add ${missing.join(", ")}.`);
    if (!data.agree) return show("Please tick the box at the end to confirm you understand how ordering works.");
    const btn = form.querySelector('[type="submit"]');
    btn.disabled = true;
    try {
      const res = await fetch(`/api/public/form/${slug}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(out.error || "Something went wrong. Please try again.");
      form.hidden = true;
      $("[data-thanks-msg]").textContent = out.thankYou || "Thank you! We'll be in touch soon.";
      $("[data-thanks]").hidden = false;
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) { show(err.message); }
    finally { btn.disabled = false; }
  });

  load();
})();
