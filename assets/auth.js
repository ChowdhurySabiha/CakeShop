/* Crumbwise account pages: subscribe, create account, log in, reset password. */
(function () {
  "use strict";

  const page = document.body.dataset.page;
  const form = document.querySelector("form");
  const errorBox = document.querySelector("[data-error]");
  const params = new URLSearchParams(location.search);
  const token = params.get("token");

  async function api(path, data) {
    const res = await fetch(path, {
      method: data ? "POST" : "GET",
      headers: data ? { "Content-Type": "application/json" } : {},
      body: data ? JSON.stringify(data) : undefined,
      credentials: "same-origin",
    });
    let out = {};
    try { out = await res.json(); } catch (_) { /* empty */ }
    if (!res.ok) throw new Error(out.error || "Something went wrong. Please try again.");
    return out;
  }

  function showError(msg) {
    errorBox.textContent = msg;
    errorBox.hidden = !msg;
    if (msg) errorBox.scrollIntoView({ block: "nearest" });
  }

  function step(name) {
    document.querySelectorAll("[data-step]").forEach((el) => { el.hidden = el.dataset.step !== name; });
  }

  function values() {
    const data = {};
    new FormData(form).forEach((v, k) => { data[k] = typeof v === "string" ? v.trim() : v; });
    return data;
  }

  function showDevLink(link) {
    const box = document.querySelector("[data-dev]");
    if (!box || !link) return;
    box.querySelector("[data-dev-link]").href = link;
    box.hidden = false;
  }

  function submit(handler) {
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      showError("");
      const button = form.querySelector('[type="submit"]');
      button.disabled = true;
      try { await handler(values()); }
      catch (err) { showError(err.message); }
      finally { button.disabled = false; }
    });
  }

  function matchPasswords(d) {
    if (!d.password || d.password.length < 8) throw new Error("Your password needs at least 8 characters.");
    if (d.password !== d.password2) throw new Error("The two passwords don't match.");
  }

  const handlers = {
    subscribe() {
      submit(async (d) => {
        if (!d.email) throw new Error("Please enter your email address.");
        if (!form.agree.checked) throw new Error("Please agree to the Terms and Privacy Policy.");
        const out = await api("/api/subscribe", { email: d.email, agree: true });
        document.querySelector("[data-sent-to]").textContent = d.email;
        step("done");
        showDevLink(out.devLink);
      });
    },

    async "create-account"() {
      try {
        const info = await api("/api/signup/check?token=" + encodeURIComponent(token || ""));
        document.querySelector("[data-email]").textContent = info.email;
        if (info.trialUsed) {
          document.querySelector("[data-trial-msg]").textContent =
            `This email has already had its free month, so your subscription starts when you pay (৳${Number(info.priceBdt).toLocaleString("en-US")} a month).`;
        }
        step("form");
      } catch (err) {
        document.querySelector("[data-bad-msg]").textContent = err.message;
        step("bad");
        return;
      }
      submit(async (d) => {
        matchPasswords(d);
        await api("/api/signup", { token, name: d.name, bakeryName: d.bakeryName, password: d.password });
        location.href = "/app/";
      });
    },

    login() {
      fetch("/api/me", { credentials: "same-origin" }).then((r) => { if (r.ok) location.href = "/app/"; });
      submit(async (d) => {
        const out = await api("/api/login", { email: d.email, password: d.password });
        location.href = out.user.role === "admin" ? "/admin/" : "/app/";
      });
    },

    "forgot-password"() {
      submit(async (d) => {
        if (!d.email) throw new Error("Please enter your email address.");
        const out = await api("/api/password/forgot", { email: d.email });
        document.querySelector("[data-sent-to]").textContent = d.email;
        step("done");
        showDevLink(out.devLink);
      });
    },

    "reset-password"() {
      if (!token) showError("This link isn't complete. Please ask for a new one from the Forgot password page.");
      submit(async (d) => {
        matchPasswords(d);
        await api("/api/password/reset", { token, password: d.password });
        location.href = "/app/";
      });
    },
  };

  if (handlers[page]) handlers[page]();
})();
