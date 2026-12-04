// Keeps every open tab of the members' and admin areas in step with the login.
// - Logging out in one tab logs out all the others straight away
//   (BroadcastChannel, with a localStorage event for older browsers).
// - A tab that comes back into view checks it's still logged in, which covers
//   logging out on another device, a password reset or an expired session.
// A tab that's logged out hides its page at once, so nothing stays on screen.
(function () {
  const KEY = "cw-logged-out";
  const channel = "BroadcastChannel" in window ? new BroadcastChannel("crumbwise-session") : null;
  let leaving = false;

  function leave() {
    if (leaving) return;
    leaving = true;
    document.documentElement.style.visibility = "hidden";
    location.replace("/login");
  }

  if (channel) channel.addEventListener("message", (e) => { if (e.data === "logout") leave(); });
  window.addEventListener("storage", (e) => { if (e.key === KEY) leave(); });

  let lastCheck = 0;
  async function check() {
    if (leaving || document.visibilityState !== "visible" || Date.now() - lastCheck < 5000) return;
    lastCheck = Date.now();
    try {
      const res = await fetch("/api/me", { credentials: "same-origin" });
      if (res.status === 401) leave();
    } catch (_) { /* offline: check again next time */ }
  }
  document.addEventListener("visibilitychange", check);
  window.addEventListener("focus", check);

  window.crumbwiseLogout = async function () {
    leaving = true;
    try {
      await fetch("/api/logout", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}", credentials: "same-origin" });
    } catch (_) { /* still tell the other tabs and leave */ }
    if (channel) channel.postMessage("logout");
    try { localStorage.setItem(KEY, String(Date.now())); } catch (_) { /* storage blocked */ }
    location.replace("/login");
  };
})();
