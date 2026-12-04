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

  // ---------------------------------------------------------------- design photos
  // Each photo is resized in the browser (longest side 1600px) and saved as a
  // JPEG. That keeps uploads small on mobile data and drops hidden details
  // such as the location a photo was taken.
  const MAX_PHOTOS = 3;
  const photos = []; // data URLs
  const photoList = $("[data-photo-list]");
  const photoInput = $("[data-photo-input]");
  const photoMsg = $("[data-photo-msg]");

  function loadImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error(`We couldn't open ${file.name}. Please choose a JPG or PNG photo.`)); };
      img.src = url;
    });
  }

  async function shrink(file) {
    const okType = /^image\/(jpeg|png)$/.test(file.type) || (!file.type && /\.(jpe?g|png)$/i.test(file.name));
    if (!okType) throw new Error(`${file.name} isn't a JPG or PNG photo.`);
    if (file.size > 25 * 1024 * 1024) throw new Error(`${file.name} is too large. Please choose a photo under 25 MB.`);
    const img = await loadImage(file);
    const scale = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff"; // transparent PNGs get a white background
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    let quality = 0.82;
    let url = canvas.toDataURL("image/jpeg", quality);
    while (url.length * 0.75 > 900000 && quality > 0.4) { quality -= 0.14; url = canvas.toDataURL("image/jpeg", quality); }
    if (url.length * 0.75 > 950000) throw new Error(`${file.name} is too large. Please choose a smaller photo.`);
    return url;
  }

  function drawPhotos() {
    photoList.innerHTML = "";
    photos.forEach((src, i) => {
      const item = document.createElement("div");
      item.className = "photo-item";
      const img = Object.assign(document.createElement("img"), { src, alt: `Design photo ${i + 1}` });
      const rm = Object.assign(document.createElement("button"), { type: "button", className: "photo-remove", textContent: "×" });
      rm.setAttribute("aria-label", `Remove photo ${i + 1}`);
      rm.addEventListener("click", () => { photos.splice(i, 1); drawPhotos(); photoMsg.textContent = "Photo removed."; });
      item.append(img, rm);
      photoList.appendChild(item);
    });
    $("[data-photo-add]").hidden = photos.length >= MAX_PHOTOS;
  }

  photoInput.addEventListener("change", async () => {
    const files = [...photoInput.files];
    photoInput.value = "";
    if (!files.length) return;
    const room = MAX_PHOTOS - photos.length;
    const problems = [];
    if (files.length > room) problems.push(`You can add up to ${MAX_PHOTOS} photos, so we added the first ${room}.`);
    photoMsg.textContent = "Adding photos…";
    for (const file of files.slice(0, room)) {
      try { photos.push(await shrink(file)); }
      catch (err) { problems.push(err.message); }
    }
    drawPhotos();
    photoMsg.textContent = problems.join(" ") || `${photos.length} photo${photos.length === 1 ? "" : "s"} added.`;
  });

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
      photos: photos.slice(),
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
    const label = btn.textContent;
    btn.disabled = true;
    if (photos.length) btn.textContent = "Sending your request and photos…";
    try {
      const res = await fetch(`/api/public/form/${slug}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(out.error || "Something went wrong. Please try again.");
      form.hidden = true;
      $("[data-thanks-msg]").textContent = out.thankYou || "Thank you! We'll be in touch soon.";
      $("[data-thanks]").hidden = false;
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) { show(err.message); }
    finally { btn.disabled = false; btn.textContent = label; }
  });

  load();
})();
