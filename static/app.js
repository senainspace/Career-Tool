"use strict";
/* Kariyer Asistanı arayüzü */

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}
const safeUrl = (u) => (/^https?:\/\//i.test(u || "") ? u : "#");

async function api(path, opts = {}) {
  if (window.CLOUD) return window.CLOUD.api(path, opts);  // telefon/bulut sürümü (GitHub)
  const o = { headers: {}, ...opts };
  if (o.body && !(o.body instanceof FormData)) {
    o.headers["Content-Type"] = "application/json";
    o.body = JSON.stringify(o.body);
  }
  const r = await fetch(path, o);
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.detail || `Hata ${r.status}`);
  return data;
}

/* Arka plan görevini takip eder, log kutusuna yazar */
async function runTask(startPromise, logEl) {
  logEl.classList.remove("hidden");
  logEl.textContent = "Başlatılıyor…";
  const { task } = await startPromise;
  let shown = 0;
  logEl.textContent = "";
  for (;;) {
    await new Promise((r) => setTimeout(r, 1200));
    const t = await api(`/api/tasks/${task}`);
    for (; shown < t.log.length; shown++) logEl.append(h("div", {}, t.log[shown]));
    logEl.scrollTop = logEl.scrollHeight;
    if (t.status === "done") return t.result;
    if (t.status === "error") {
      logEl.append(h("div", { class: "err" }, "⚠ " + t.error));
      throw new Error(t.error);
    }
  }
}

/* ============================== Sekmeler */
const TAB_TITLES = { home: "Ana Sayfa", jobs: "İlanlar", desk: "CV'lerim", profile: "Profil", settings: "Ayarlar" };
function showTab(name) {
  if ($("#tb-title")) $("#tb-title").textContent = TAB_TITLES[name] || "Kariyer";
  $$(".topbar nav button").forEach((b) => b.classList.toggle("active", b.dataset.tab === name));
  $$(".tab").forEach((t) => t.classList.toggle("hidden", t.id !== `tab-${name}`));
  window.scrollTo(0, 0);
  if (name === "jobs" || name === "home") loadJobs();
  if (name === "desk") { refreshDeskJobs(); if (!deskOpenedByCode) { showStudio(false); renderDocs(); } deskOpenedByCode = false; }
}
$$(".topbar nav button").forEach((b) => b.addEventListener("click", () => showTab(b.dataset.tab)));

/* ============================== Ayarlar */
let SETTINGS = {};
async function loadSettings() {
  SETTINGS = await api("/api/settings");
  $$("input[name=prov]").forEach((r) => (r.checked = r.value === SETTINGS.provider));
  $("#g-key").placeholder = SETTINGS.has_gemini_key ? "•••••• (kayıtlı, değiştirmek için yeni anahtar yapıştır)" : "AIza…";
  $("#c-key").placeholder = SETTINGS.has_claude_key ? "•••••• (kayıtlı)" : "sk-ant-…";
  if (SETTINGS.gemini_model && !$(`#g-model option[value="${CSS.escape(SETTINGS.gemini_model)}"]`))
    $("#g-model").append(h("option", { value: SETTINGS.gemini_model }, SETTINGS.gemini_model));
  $("#g-model").value = SETTINGS.gemini_model || "";
  $("#c-model").value = SETTINGS.claude_model || "";
  $("#demo").checked = !!SETTINGS.demo;
  toggleProv();
  const needKey = !SETTINGS.demo && ((SETTINGS.provider === "gemini" && !SETTINGS.has_gemini_key) ||
    (SETTINGS.provider === "claude" && !SETTINGS.has_claude_key));
  const b = $("#banner");
  b.classList.toggle("hidden", !needKey && !SETTINGS.demo);
  b.textContent = SETTINGS.demo
    ? "Demo modu açık: ilanlar ve analizler sahte. Gerçek kullanım için Ayarlar'dan demo modunu kapat."
    : "Başlamak için Ayarlar sekmesine ücretsiz Gemini API anahtarını gir, sonra Profil sekmesinden CV'ni ve Sena.md'yi yükle.";
}
function toggleProv() {
  const p = $("input[name=prov]:checked")?.value || "gemini";
  $("#set-gemini").classList.toggle("hidden", p !== "gemini");
  $("#set-claude").classList.toggle("hidden", p !== "claude");
}
$$("input[name=prov]").forEach((r) => r.addEventListener("change", toggleProv));
$("#set-save").addEventListener("click", async () => {
  const body = {
    provider: $("input[name=prov]:checked")?.value || "gemini",
    gemini_model: $("#g-model").value, claude_model: $("#c-model").value.trim(),
    demo: $("#demo").checked,
  };
  if ($("#g-key").value.trim()) body.gemini_key = $("#g-key").value.trim();
  if ($("#c-key").value.trim()) body.claude_key = $("#c-key").value.trim();
  await api("/api/settings", { method: "PUT", body });
  $("#g-key").value = ""; $("#c-key").value = "";
  $("#set-state").textContent = "Kaydedildi ✓";
  setTimeout(() => ($("#set-state").textContent = ""), 2500);
  loadSettings();
});
$("#g-models").addEventListener("click", async () => {
  try {
    const { models } = await api("/api/models");
    const sel = $("#g-model"), cur = sel.value;
    sel.replaceChildren(h("option", { value: "" }, "Varsayılan (gemini-3.8-flash)"),
      ...models.map((m) => h("option", { value: m }, m)));
    sel.value = cur;
    $("#set-state").textContent = `${models.length} model bulundu`;
  } catch (e) { $("#set-state").textContent = e.message; }
});

/* ============================== Profil (Sena.md) */
let PROFILE = {};
async function loadProfile() {
  PROFILE = await api("/api/profile");
  $("#md").value = PROFILE.md || "";
  if (typeof renderAcct === "function") renderAcct();
}
async function saveProfile() {
  await api("/api/profile", { method: "PUT", body: { md: $("#md").value } });
  PROFILE.md = $("#md").value;
  $("#p-state").textContent = "Kaydedildi ✓";
  setTimeout(() => ($("#p-state").textContent = ""), 2500);
}
$("#p-save").addEventListener("click", saveProfile);
$("#md-load").addEventListener("click", () => {
  const f = $("#md-file").files[0];
  if (!f) { $("#p-state").textContent = "Önce bir .md dosyası seç."; return; }
  const r = new FileReader();
  r.onload = () => { $("#md").value = r.result; saveProfile(); };
  r.readAsText(f, "utf-8");
});
$("#cv-upload").addEventListener("click", async () => {
  const f = $("#cv-file").files[0];
  if (!f) return alertBox($("#cv-log"), "Önce bir dosya seç.");
  const fd = new FormData(); fd.append("file", f);
  $("#cv-upload").disabled = true;
  try {
    await runTask(api("/api/cv/import", { method: "POST", body: fd }), $("#cv-log"));
    $("#cv-log").append(h("div", { class: "done" }, "Ana CV hazır. 'Ana CV'yi düzenle' ile bakabilirsin."));
  } catch (_) { /* log'da */ } finally { $("#cv-upload").disabled = false; }
});
$("#cv-edit").addEventListener("click", () => { deskOpenedByCode = true; showTab("desk"); selectDeskJob("base"); });
function alertBox(el, msg) { el.classList.remove("hidden"); el.replaceChildren(h("div", { class: "err" }, msg)); }

/* ============================== İlanlar */
let JOBS = [];
let VIEW_GONE = false;
const isGone = (j) => !!j.removed_at;
const LIVE = () => JOBS.filter((j) => !isGone(j));
const fmtDay = (t) => new Date(t * 1000).toLocaleDateString("tr-TR", { day: "numeric", month: "long" });
/* filtre durumu (yerelde saklanır) */
const F = { q: [], cat: new Set(), elig: new Set(["uygun", "belirsiz"]), country: new Set(), city: new Set(),
            status: new Set(), mine: new Set(), min: 0, sort: "near" };
try {
  const sv = JSON.parse(localStorage.getItem("kariyerF") || "null");
  if (sv) for (const k of Object.keys(F)) if (k in sv) F[k] = F[k] instanceof Set ? new Set(sv[k]) : sv[k];
} catch (_) {}
function saveF() {
  localStorage.setItem("kariyerF", JSON.stringify(Object.fromEntries(Object.entries(F).map(([k, v]) => [k, v instanceof Set ? [...v] : v]))));
}
const CAT_LABEL = { "iş": "İş", staj: "Staj", erasmus: "Erasmus" };
const STATUSES = ["yeni", "kaydedildi", "başvuruldu", "mülakat", "teklif", "red", "ilgilenmiyorum"];

let OPEN_JOB = new URLSearchParams(location.search).get("job");  // bildirimden gelince o ilanı aç
/* Aynı ilan iki kez gelmişse (aynı başlık + şirket) tekini göster: yüksek puanlı, yoksa yeni olan */
function dedupeJobs(list) {
  const key = (j) => trn(`${j.title}|${j.company}`).replace(/[^a-z0-9|]/g, "");
  const best = new Map();
  for (const j of list) {
    const k = key(j), o = best.get(k);
    if (!o || (scoreOf(j) ?? -1) > (scoreOf(o) ?? -1) || ((scoreOf(j) ?? -1) === (scoreOf(o) ?? -1) && (j.found_at || "") > (o.found_at || ""))) best.set(k, j);
  }
  const keep = new Set(best.values());
  return list.filter((j) => keep.has(j));
}
async function loadJobs() {
  JOBS = dedupeJobs((await api("/api/jobs")).map((j) => {
    if (!j.added_by_me && j.why === "Elle eklendi") j = { ...j, added_by_me: true };  // eski kayıtlar
    return j.keep && j.eligibility === "elendi" ? { ...j, eligibility: "belirsiz", kept: true } : j;
  }));
  renderJobs();
  if (OPEN_JOB) {
    const j = JOBS.find((x) => x.id === OPEN_JOB); OPEN_JOB = null;
    history.replaceState(null, "", location.pathname);
    if (j) openDrawer(j);
  }
}
let BEST_ID = null;
const trn = (x) => (x || "").toLocaleLowerCase("tr").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "i");
const jCountry = (j) => j.place_country || "Bilinmiyor";
function matchJob(j, skip = "") {
  if (isGone(j)) return false;
  if (skip !== "q" && F.q.length) {
    const blob = trn([j.title, j.company, j.location, j.summary, j.requirements, j.why].flat().join(" "));
    if (!F.q.every((t) => blob.includes(trn(t)))) return false;
  }
  if (skip !== "cat" && F.cat.size && !F.cat.has(j.category || "iş")) return false;
  if (F.mine.size) { if (!j.added_by_me) return false; }  // "Benim eklediklerim": elenenler de görünsün
  else if (skip !== "elig" && F.elig.size && !F.elig.has(j.eligibility || "belirsiz")) return false;
  if (skip !== "country" && F.country.size && !F.country.has(jCountry(j))) return false;
  if (skip !== "city" && F.city.size && !F.city.has(j.place_city || "")) return false;
  if (skip !== "status") {
    if (F.status.size) { if (!F.status.has(j.status || "yeni")) return false; }
    else if (j.status === "ilgilenmiyorum") return false;
  }
  if (skip !== "min" && F.min && (scoreOf(j) || 0) < F.min) return false;
  return true;
}
function facet(group, keyOf) {
  const m = new Map();
  JOBS.filter((j) => matchJob(j, group)).forEach((j) => { const k = keyOf(j); if (k) m.set(k, (m.get(k) || 0) + 1); });
  return m;
}
const SIDE_OPEN = JSON.parse(localStorage.getItem("kariyerSide") || "{}");
function renderSide() {
  const side = $("#jside");
  const group = (key, title, items) => {
    const g = h("div", { class: `fs-group${SIDE_OPEN[key] === false ? " closed" : ""}` });
    const t = h("button", { class: "fs-t" }, title);
    t.addEventListener("click", () => { g.classList.toggle("closed"); SIDE_OPEN[key] = !g.classList.contains("closed"); localStorage.setItem("kariyerSide", JSON.stringify(SIDE_OPEN)); });
    g.append(t, h("div", { class: "fs-body" }, ...items));
    return g;
  };
  const checks = (key, entries, limit = 0) => {
    const counts = facet(key, ({ cat: (j) => j.category || "iş", elig: (j) => j.eligibility || "belirsiz", country: jCountry,
      city: (j) => j.place_city, status: (j) => j.status || "yeni", mine: (j) => (j.added_by_me ? "evet" : "") })[key]);
    let list = entries || [...counts.keys()].sort((x, y) => counts.get(y) - counts.get(x) || x.localeCompare(y, "tr")).map((v) => [v, v]);
    F[key].forEach((v) => { if (!list.some(([x]) => x === v)) list.push([v, v]); });
    const rows = list.map(([v, label]) => {
      const inp = h("input", { type: "checkbox" }); inp.checked = F[key].has(v);
      inp.addEventListener("change", () => {
        inp.checked ? F[key].add(v) : F[key].delete(v);
        if (key === "country") F.city.clear();
        renderJobs();
      });
      return h("label", { class: "fcheck" }, inp, h("span", {}, label), h("em", {}, String(counts.get(v) || 0)));
    });
    if (limit && rows.length > limit) {
      const more = h("button", { class: "fs-more" }, `+${rows.length - limit} daha`);
      const hidden = rows.slice(limit);
      hidden.forEach((r) => { if (!r.querySelector("input").checked) r.classList.add("hidden"); });
      more.addEventListener("click", () => { hidden.forEach((r) => r.classList.remove("hidden")); more.remove(); });
      return [...rows, more];
    }
    return rows;
  };
  const rng = h("input", { type: "range", min: "0", max: "90", step: "5", value: String(F.min) });
  const rv = h("b", {}, F.min ? `%${F.min}+` : "hepsi");
  rng.addEventListener("input", () => { rv.textContent = +rng.value ? `%${rng.value}+` : "hepsi"; });
  rng.addEventListener("change", () => { F.min = +rng.value; renderJobs(); });
  const clear = h("button", { class: "fs-clear" }, "Temizle");
  clear.addEventListener("click", () => {
    F.q = []; F.cat.clear(); F.elig = new Set(["uygun", "belirsiz"]); F.country.clear(); F.city.clear(); F.status.clear(); F.mine.clear(); F.min = 0;
    renderJobs();
  });
  side.replaceChildren(
    h("div", { class: "fs-head" }, h("b", {}, "Filtreler"),
      h("div", { class: "row" }, clear, h("button", { class: "fs-x", title: "Filtreleri gizle",
        onclick: () => (isMobile() ? openSide(false) : setSideClosed(true)) }, "✕"))),
    group("mine", "Kaynak", checks("mine", [["evet", "Benim eklediklerim"]])),
    group("cat", "İlan türü", checks("cat", [["iş", "İş"], ["staj", "Staj"], ["erasmus", "Erasmus"]])),
    group("elig", "Uygunluk", checks("elig", [["uygun", "Uygun"], ["belirsiz", "Belirsiz"], ["elendi", "Elenenler"]])),
    group("min", "En az uyum", [h("div", { class: "fs-range" }, rng, rv)]),
    group("country", "Ülke", checks("country", null, 6)),
    group("city", "Şehir", checks("city", null, 6)),
    group("status", "Başvuru durumu", checks("status", STATUSES.map((x) => [x, x[0].toLocaleUpperCase("tr") + x.slice(1)]))));
}
function renderSearchBar() {
  $("#q-chips").replaceChildren(...F.q.map((t) => {
    const x = h("button", { "aria-label": "Kaldır" }, "✕");
    x.addEventListener("click", (e) => { e.preventDefault(); F.q = F.q.filter((y) => y !== t); renderJobs(); });
    return h("span", { class: "q-chip" }, t, x);
  }));
  const cs = facet("country", jCountry);
  const sel = $("#q-country");
  const one = F.country.size === 1 ? [...F.country][0] : "";
  sel.replaceChildren(h("option", { value: "" }, F.country.size > 1 ? `${F.country.size} ülke` : "Tüm ülkeler"),
    ...[...cs.keys()].sort((x, y) => cs.get(y) - cs.get(x)).map((c) => h("option", { value: c }, `${c} (${cs.get(c)})`)));
  sel.value = one;
  $("#q-cat").value = F.cat.size === 1 ? [...F.cat][0] : "";
  $("#j-sort").value = F.sort;
}
function addQuery() {
  const v = $("#q-in").value.trim();
  if (v && !F.q.includes(v)) F.q.push(v);
  $("#q-in").value = "";
  renderJobs();
}
$("#q-in").addEventListener("keydown", (e) => {
  if (e.key === "Enter") { e.preventDefault(); addQuery(); }
  if (e.key === "Backspace" && !e.target.value && F.q.length) { F.q.pop(); renderJobs(); }
});
$("#q-go").addEventListener("click", addQuery);
$("#q-country").addEventListener("change", (e) => { F.country = new Set(e.target.value ? [e.target.value] : []); F.city.clear(); renderJobs(); });
$("#q-cat").addEventListener("change", (e) => { F.cat = new Set(e.target.value ? [e.target.value] : []); renderJobs(); });
$("#j-sort").addEventListener("change", (e) => { F.sort = e.target.value; renderJobs(); });
$("#j-gone").addEventListener("click", () => { VIEW_GONE = !VIEW_GONE; renderJobs(); window.scrollTo(0, 0); });
const isMobile = () => window.matchMedia("(max-width: 900px)").matches;
function openSide(open) { $("#jside").classList.toggle("open", open); $("#jside-bg").classList.toggle("open", open); }
function setSideClosed(closed) {
  $(".jlayout").classList.toggle("side-closed", closed);
  localStorage.setItem("kariyerSideClosed", closed ? "1" : "");
}
setSideClosed(!!localStorage.getItem("kariyerSideClosed"));
$("#jside-open").addEventListener("click", () => {
  if (isMobile()) openSide(true);
  else setSideClosed(!$(".jlayout").classList.contains("side-closed"));
});
$("#jside-bg").addEventListener("click", () => openSide(false));
function renderJobs() {
  const gone = JOBS.filter(isGone).sort((a, b) => (b.removed_at || 0) - (a.removed_at || 0));
  $("#j-gone").classList.toggle("hidden", !gone.length && !VIEW_GONE);
  $("#j-gone-n").textContent = gone.length ? String(gone.length) : "";
  $("#j-gone").classList.toggle("on", VIEW_GONE);
  if (VIEW_GONE) {
    $("#job-count").textContent = gone.length.toLocaleString("tr-TR");
    $("#job-count-l").textContent = "kaldırılmış ilan";
    $("#j-gone").firstChild.textContent = "← Açık ilanlar ";
    $("#job-list").replaceChildren(
      h("p", { class: "gone-intro" }, "Bunlar kaynağında yayından kaldırılmış ilanlar. Silinmedi: hazırladığın CV ve notların duruyor."),
      ...(gone.length ? gone.map(jobCard) : [h("p", { class: "muted" }, "Kaldırılmış ilan yok.")]));
    return;
  }
  $("#job-count-l").textContent = "ilan bulundu";
  $("#j-gone").firstChild.textContent = "Kaldırılanlar ";
  const pool = LIVE().filter((j) => j.eligibility !== "elendi" && scoreOf(j) != null);
  BEST_ID = pool.length ? pool.reduce((a, b) => (scoreOf(b) > scoreOf(a) ? b : a)).id : null;
  let list = JOBS.filter((j) => matchJob(j));
  if (F.sort === "score") list = [...list].sort((a, b) => (scoreOf(b) || 0) - (scoreOf(a) || 0));
  else if (F.sort === "new") list = [...list].sort((a, b) => String(b.posted || b.found_at || "").localeCompare(String(a.posted || a.found_at || "")));
  saveF();
  $("#job-count").textContent = list.length.toLocaleString("tr-TR");
  const nf = F.q.length + F.cat.size + F.country.size + F.city.size + F.status.size + (F.min ? 1 : 0)
    + (F.elig.size === 2 && F.elig.has("uygun") && F.elig.has("belirsiz") ? 0 : 1);
  $("#f-badge").textContent = String(nf); $("#f-badge").classList.toggle("hidden", !nf);
  renderSide();
  renderSearchBar();
  renderOverview();
  $("#job-list").replaceChildren(...(list.length ? list.map(jobCard)
    : [h("p", { class: "muted" }, JOBS.length ? "Bu filtrelere uyan ilan yok. Soldan filtreleri gevşet." : "Burada henüz ilan yok. Agent taradıkça ilanlar buraya düşecek.")]));
}
function setCat(c) { F.cat = new Set(c ? [c] : []); renderJobs(); }
function setElig(v) { F.elig = new Set(v === "hepsi" ? ["uygun", "belirsiz", "elendi"] : v === "aktif" ? ["uygun", "belirsiz"] : [v]); renderJobs(); }
function setCountry(c) { F.country = new Set(c ? [c] : []); F.city.clear(); renderJobs(); }
function jumpToList() { showTab("jobs"); }
$("#a-all").addEventListener("click", () => showTab("jobs"));
function distLabel(j) {
  if (j.remote) return "Uzaktan";
  if (j.distance_km == null) return "konum ?";
  if (j.distance_km < 40) return "İzmir";
  return `~${j.distance_km.toLocaleString("tr-TR")} km`;
}
const ELIG_LABEL = { uygun: "Uygun", elendi: "Elendi", belirsiz: "Belirsiz" };
function initials(name) {
  return (name || "?").replace(/[^\p{L}\p{N} ]/gu, "").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "?";
}
function avatarColor(name) {
  let x = 0; for (const c of name || "") x = (x * 31 + c.charCodeAt(0)) % 360;
  return `hsl(${x} 55% 42%)`;
}
function avatar(j, big = false) {
  const box = h("div", { class: `avatar${big ? " big" : ""}`, style: `background:${avatarColor(j.company)}` }, initials(j.company));
  if (j.id) {
    const src = window.CLOUD ? window.CLOUD.logo(j) : `/api/logo/${encodeURIComponent(j.id)}`;
    if (!src) return box;
    const img = h("img", { src, alt: "", referrerpolicy: "no-referrer" });
    img.addEventListener("load", () => {
      if (img.naturalWidth && img.naturalWidth < 32) return; box.textContent = ""; box.classList.add("has-logo"); box.style.background = ""; box.append(img); });
  }
  return box;
}
function scoreOf(j) { return j.analysis ? j.analysis.match_score : j.quick_match; }
const ICON = {
  pin: '<path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21Z"/><circle cx="12" cy="9.5" r="2.5"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  heart: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10Z"/>',
  hist: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/>',
};
const svg = (name) => { const e = document.createElementNS("http://www.w3.org/2000/svg", "svg"); e.setAttribute("viewBox", "0 0 24 24"); e.innerHTML = ICON[name]; return e; };
const MODE = { remote: "Uzaktan", uzaktan: "Uzaktan", hybrid: "Hibrit", hibrit: "Hibrit", onsite: "Ofiste", ofis: "Ofiste" };
function isToday(j) {
  if (!j.found_at) return false;
  // Gün Türkiye saatine göre
  const day = (t) => new Date(t).toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" });
  return day(+j.found_at * 1000) === day(Date.now());
}
let TOP_VIEW = "best";
let TOP_ALL = false;
/* İlanın bizim taramamızda bulunduğu gün (yayın tarihinden ayrı) */
function foundLabel(j, withTime = false) {
  if (!j.found_at) return "";
  const d = new Date(+j.found_at * 1000), n = new Date();
  const y = new Date(n); y.setDate(n.getDate() - 1);
  const same = (a, b) => a.toDateString() === b.toDateString();
  const hm = withTime ? " " + d.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" }) : "";
  if (same(d, n)) return "Bugün" + hm;
  if (same(d, y)) return "Dün" + hm;
  return d.toLocaleDateString("tr-TR", { day: "numeric", month: "long", ...(d.getFullYear() !== n.getFullYear() ? { year: "numeric" } : {}) }) + hm;
}
function fmtPosted(j) {
  const d = j.posted && /^\d{4}-\d{2}-\d{2}/.test(j.posted) ? new Date(j.posted) : null;
  return d && !isNaN(d) ? d.toLocaleDateString("tr-TR", { day: "numeric", month: "long" }) : "";
}
function fmtDate(j) {
  const d = j.posted && /^\d{4}-\d{2}-\d{2}/.test(j.posted) ? new Date(j.posted) : (j.found_at ? new Date(+j.found_at * 1000) : null);
  return d && !isNaN(d) ? d.toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric" }) : (j.posted || "");
}
async function quickStatus(j, st) {
  const next = j.status === st ? "yeni" : st;
  await api(`/api/jobs/${j.id}`, { method: "PATCH", body: { status: next } });
  j.status = next; renderJobs();
}
function jobCard(j) {
  const score = scoreOf(j);
  const loc = [j.place_city, j.place_country && j.place_country !== "Bilinmiyor" ? j.place_country : ""].filter(Boolean).join(", ") || j.location || "";
  const act = (icon, title, st) => {
    const b = h("button", { title, class: j.status === st ? "on" : "" }, svg(icon));
    b.addEventListener("click", (e) => { e.stopPropagation(); quickStatus(j, st); });
    return b;
  };
  return h("div", { class: `jc ${j.eligibility}${j.id === BEST_ID && !isGone(j) ? " best" : ""}${isGone(j) ? " gone" : ""}`, tabindex: "0", onclick: () => openDrawer(j),
                    onkeydown: (e) => { if (e.key === "Enter") openDrawer(j); } },
    h("div", { class: "jc-top" },
      avatar(j),
      h("div", {}, h("div", { class: "jc-t" }, j.title || "İlan"), h("div", { class: "jc-co" }, j.company || "")),
      score != null ? h("span", { class: `jc-score${score >= 70 ? " hi" : ""}`, title: "Sana uyum" }, `%${score}`) : null),
    h("div", { class: "jc-where" },
    h("div", { class: "jc-loc" }, svg("pin"), loc || (j.remote ? "Her yerden" : "Konum belirtilmemiş")),
    h("div", { class: "jc-meta" },
      ...[CAT_LABEL[j.category] || "İş",
          MODE[(j.work_mode || "").toLowerCase()] || (j.remote ? "Uzaktan" : ""),
          !j.remote && j.distance_km >= 40 ? distLabel(j) : ""].filter(Boolean).map((t) => h("span", {}, t)))),
    j.summary ? h("div", { class: "jc-sum" }, j.summary) : null,
    h("div", { class: "jc-tags" },
      isGone(j) ? h("span", { class: "gone-tag" }, `Kaldırıldı · ${fmtDay(j.removed_at)}`) : null,
      h("span", { class: j.eligibility }, ELIG_LABEL[j.eligibility] || "Belirsiz"),
      j.visa_sponsorship === "var" ? h("span", {}, "Vize sponsorlu") : null,
      j.source ? h("span", {}, j.source.replace(/\s*\(.*\)$/, "")) : null,
      j.status && !["yeni", "kaydedildi", "ilgilenmiyorum"].includes(j.status) ? h("span", {}, j.status) : null),
    h("div", { class: "jc-foot" }, h("span", { class: "jc-dates" },
        j.found_at ? h("b", { class: isToday(j) ? "new-tag" : "found-tag" }, `${foundLabel(j)} bulundu`) : null,
        fmtPosted(j) ? h("span", { class: "posted" }, `Yayın: ${fmtPosted(j)}`) : (!j.found_at ? fmtDate(j) : null)),
      h("div", { class: "jc-act" }, act("x", "İlgilenmiyorum (gizle)", "ilgilenmiyorum"), act("heart", "Kaydet", "kaydedildi"))));
}
function renderOverview() {
  const act = LIVE().filter((j) => j.eligibility !== "elendi");
  const near = act.filter((j) => !j.remote && j.distance_km != null && j.distance_km < 40).length;
  const best = Math.max(0, ...act.map((j) => scoreOf(j) || 0));
  const kpi = (v, l, cls = "", on = null) => h("div", { class: `hk ${cls}`, onclick: on }, h("div", { class: "v" }, v), h("div", { class: "l" }, l));
  const nCat = (c) => act.filter((j) => (j.category || "iş") === c).length;
  const go = (c) => () => { setCat(c); jumpToList(); };
  const nUy = LIVE().filter((j) => j.eligibility === "uygun").length;
  const kpi2 = (ic, v, l, on) => h("div", { class: "hk", onclick: on }, h("span", { class: "ic" }, ic), h("div", { class: "v" }, v), h("div", { class: "l" }, l));
  $("#kpis").replaceChildren(
    kpi2("✓", String(nUy), "sana uygun", () => { setElig("uygun"); jumpToList(); }),
    kpi2("💼", String(nCat("iş")), "iş ilanı", go("iş")),
    kpi2("🎓", String(nCat("staj")), "staj", go("staj")),
    kpi2("✈", String(nCat("erasmus")), "Erasmus", go("erasmus")));
  const bestJob = act.find((j) => scoreOf(j) === best);
  const bc = $("#best-card");
  bc.onclick = () => { if (bestJob) openDrawer(bestJob); };
  bc.replaceChildren(
    h("div", { class: "pre" }, "En yüksek uyum"),
    h("div", { class: "big" }, best ? `%${best}` : "–"),
    bestJob ? h("div", { class: "jt" }, bestJob.title || "İlan") : h("div", { class: "jt" }, "Henüz ilan yok"),
    bestJob ? h("div", { class: "jc2" }, [bestJob.company, distLabel(bestJob)].filter(Boolean).join(" · ")) : null,
    bestJob ? h("span", { class: "go" }, "Detayı gör →") : null);
  const name = ((PROFILE.md || "").match(/^#\s*([^\s#]+)/m) || [])[1] || "";
  const nUygun = LIVE().filter((j) => j.eligibility === "uygun").length;
  $("#hero-h").replaceChildren(`Merhaba${name ? " " + name : ""}`, h("br"),
    nUygun ? `${nUygun} ilan sana uygun.` : "ilanların hazırlanıyor.");
  const byC = new Map();
  act.forEach((j) => { const c = j.place_country || "Bilinmiyor"; byC.set(c, (byC.get(c) || 0) + 1); });
  const order = ["Türkiye", "İtalya", "İsviçre", "Almanya", "Hollanda"];
  const places = [...order.filter((c) => byC.has(c)), ...[...byC.keys()].filter((c) => !order.includes(c) && c !== "Bilinmiyor").sort((x, y) => byC.get(y) - byC.get(x))];
  const maxC = Math.max(1, ...byC.values());
  $("#places-total").textContent = `Toplam ${LIVE().length} ilan`;
  $("#hero-places").replaceChildren(...places.slice(0, 4).map((c) =>
    h("button", { onclick: () => { setCountry(c); jumpToList(); } }, c, h("b", {}, String(byC.get(c))),
      h("span", { class: "bar" }, h("i", { style: `width:${Math.round(byC.get(c) / maxC * 100)}%` })))));
  // Bugün bulunanlar + Sena'nın bugün elle eklediği (elenmiş olsa bile, eklendiği görünsün)
  const today = LIVE().filter((j) => isToday(j) && (j.eligibility !== "elendi" || j.added_by_me))
    .sort((a, b) => (!!b.added_by_me - !!a.added_by_me) || (scoreOf(b) || 0) - (scoreOf(a) || 0));
  $("#today-n").textContent = today.length ? String(today.length) : "";
  const showToday = TOP_VIEW === "today";
  $("#top-pre").textContent = showToday ? "Bugün bulunanlar ve bugün eklediklerin" : "Sana en uyumlu";
  const pool = showToday ? today : [...act].sort((a, b) => (scoreOf(b) || 0) - (scoreOf(a) || 0)).slice(0, 30);
  const top = TOP_ALL ? pool : pool.slice(0, 3);
  if (showToday && !top.length) {
    $("#top-jobs").replaceChildren(h("p", { class: "note" }, "Bugün henüz yeni ilan bulunmadı. Agent taradıkça burada görünecek."));
    return;
  }
  $("#top-jobs").replaceChildren(...(top.length ? top.map((j) => h("div", { class: "line-row", onclick: () => openDrawer(j) },
    avatar(j),
    h("div", {}, h("div", { class: "nm" }, j.title || "İlan"), h("div", { class: "meta" },
      [j.added_by_me ? "Senin eklediğin" : "", j.company, distLabel(j)].filter(Boolean).join(" · "))),
    h("span", { class: `pill ${j.eligibility}` }, j.eligibility === "elendi" ? "Elendi" : scoreOf(j) != null ? `%${scoreOf(j)}` : "?")))
    : [h("p", { class: "note" }, "Henüz ilan yok, agent taradıkça burada görünecek.")]),
    pool.length > 3 ? h("button", { class: "more-btn", onclick: () => { TOP_ALL = !TOP_ALL; renderOverview(); } },
      TOP_ALL ? "Daha az göster" : `Daha fazla göster (${pool.length - 3})`) : "");
}
function section(title, ...kids) {
  const k = kids.filter(Boolean);
  return k.length ? h("div", { class: "d-sec" }, h("div", { class: "d-title" }, title), ...k) : null;
}
function openDrawer(j) {
  const a = j.analysis;
  const statusSel = h("select", {
    onchange: async (e) => { await api(`/api/jobs/${j.id}`, { method: "PATCH", body: { status: e.target.value } }); j.status = e.target.value; renderJobs(); },
  }, ...STATUSES.map((s) => h("option", { value: s, selected: s === j.status }, s)));
  const facts = [
    ["Konum", (j.country && !(j.location || "").includes(j.country)) ? [j.location, j.country].filter(Boolean).join(", ") : (j.location || "")],
    ["Uzaklık", !j.remote && j.distance_km >= 40 ? distLabel(j) : ""],
    ["Çalışma şekli", MODE[(j.work_mode || "").toLowerCase()] || (j.remote ? "Uzaktan" : "")],
    ["Bulunduğu gün", foundLabel(j, true)],
    ["Yayın", fmtPosted(j) || j.posted],
    ["Vize sponsorluğu", j.visa_sponsorship && j.visa_sponsorship !== "bilinmiyor" ? j.visa_sponsorship : ""],
    ["Kaynak", j.source],
    ["Dil", j.language],
    ["Ön uyum", j.quick_match != null ? `%${j.quick_match}` : ""],
    a ? ["Mülakat şansı", `~%${a.acceptance_chance}`] : null,
  ].filter((f) => f && f[1]);
  $("#drawer").replaceChildren(...[
    h("div", { class: "d-head" },
      avatar(j, true),
      h("div", { class: "d-headtext" },
        h("div", { class: "job-co" }, j.company || ""),
        h("h2", {}, j.title || "İlan")),
      h("button", { class: "icon", title: "Kapat", onclick: closeDrawer }, "✕")),
    h("div", { class: "badges" },
      h("span", { class: `badge cat-${j.category || "iş"}` }, CAT_LABEL[j.category] || "İş"),
      h("span", { class: `badge ${j.eligibility}` }, ELIG_LABEL[j.eligibility] || j.eligibility || "?"),
      h("span", { class: `badge ${j.link_status === "doğrulandı" ? "link-ok" : ""}`, title: j.link_note || "" }, `link ${j.link_status || "?"}`)),
    isGone(j) ? h("div", { class: "gone-banner" }, h("b", {}, "Bu ilan kaynağında kaldırılmış"),
      h("span", {}, `${fmtDay(j.removed_at)} tarihinde fark edildi${j.gone_note ? ` (${j.gone_note.toLocaleLowerCase("tr")})` : ""}. Hazırladığın CV ve notların duruyor.`),
      ...(() => { const tw = (x) => trn(x).replace(/\(.*?\)/g, "").replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((w) => w.length > 2);
        const mine = new Set(tw(j.title)); const co = trn(j.company);
        const twin = LIVE().find((x) => trn(x.company) === co && x.id !== j.id && tw(x.title).filter((w) => mine.has(w)).length >= Math.min(2, mine.size));
        return twin ? [h("button", { class: "gone-twin", onclick: () => openDrawer(twin) }, `Aynı ilan yeniden yayında: ${twin.title} →`)] : []; })()) : null,
    h("div", { class: "d-actions" },
      h("a", { href: safeUrl(j.url), target: "_blank", rel: "noopener", class: "btn primary" }, "İlanı aç ↗"),
      h("button", { onclick: () => { closeDrawer(); deskOpenedByCode = true; showTab("desk"); selectDeskJob(j.id); } }, "CV'yi bu ilana uyarla"),
      statusSel),
    section("Neden " + (ELIG_LABEL[j.eligibility] || "").toLowerCase(),
      j.eligibility_reason ? h("p", {}, j.eligibility_reason) : null,
      j.evidence ? h("blockquote", {}, `“${j.evidence}”`) : null,
      j.eligibility === "elendi" ? h("button", { onclick: async (e) => { e.target.disabled = true; await keepJob(j.id); closeDrawer(); } }, "Yine de listeme al") : null,
      j.kept ? h("p", { class: "muted" }, "Elenmişti, sen listene aldın.") : null),
    section("Özet", j.summary ? h("p", {}, j.summary) : null),
    section("Şartlar", j.requirements?.length ? h("ul", {}, ...j.requirements.map((r) => h("li", {}, r))) : null),
    section("Bilgiler", h("dl", { class: "facts" }, ...facts.flatMap(([k, v]) => [h("dt", {}, k), h("dd", {}, v)]))),
    j.why ? h("p", { class: "muted" }, j.why) : null,
    h("div", { class: "d-bottom" },
      h("button", { class: "danger", onclick: async () => {
        if (!confirm("Bu ilan listeden silinsin mi?")) return;
        await api(`/api/jobs/${j.id}`, { method: "DELETE" }); closeDrawer(); loadJobs();
      } }, "Listeden sil"))].filter(Boolean));
  $("#drawer").classList.remove("hidden"); $("#drawer-bg").classList.remove("hidden");
  $("#drawer").scrollTop = 0;
}
function closeDrawer() { $("#drawer").classList.add("hidden"); $("#drawer-bg").classList.add("hidden"); }
$("#drawer-bg").addEventListener("click", closeDrawer);
document.addEventListener("keydown", (e) => { if (e.key === "Escape") { closeDrawer(); openSide(false); } });

/* ---- otomatik tarama durumu */
let autoWasRunning = false;
let autoLogLen = 0;
let autoLastRun = 0;
function fmtTime(ts) {
  if (!ts) return "—";
  const d = new Date(ts * 1000), now = new Date();
  const hm = d.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });
  if (d.toDateString() === now.toDateString()) return `bugün ${hm}`;
  const t = new Date(now); t.setDate(now.getDate() + 1);
  if (d.toDateString() === t.toDateString()) return `yarın ${hm}`;
  return d.toLocaleDateString("tr-TR", { day: "numeric", month: "long" }) + " " + hm;
}
async function pollAuto() {
  let a;
  try { a = await api("/api/auto"); } catch (_) { return; }
  $("#a-reset").textContent = new Date(a.quota_reset * 1000).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });
  $("#a-enabled").checked = a.enabled;
  $("#a-autostart").checked = a.autostart;
  $("#a-run").disabled = a.running;
  $("#a-run").textContent = a.running ? "Taranıyor…" : "Şimdi tara →";
  $("#a-eyebrow").textContent = a.running ? "Agent şu an tarıyor" : (a.enabled ? "Otomatik tarama açık" : "Otomatik tarama kapalı");
  const last = a.log.length ? a.log[a.log.length - 1] : "";
  const next = a.next_run * 1000 <= Date.now() ? "birazdan" : fmtTime(a.next_run);
  $("#a-status").replaceChildren(...[
    a.running ? h("div", { class: "live" }, h("span", { class: "dot" }), "Şu an taranıyor: ", last)
      : h("div", {}, `Son tarama: ${a.last_run ? fmtTime(a.last_run) : "henüz yok"} · Sıradaki: ${a.enabled ? next : "kapalı"}`
        + (a.queue ? ` · ${a.queue} ilan sırada` : "")),
    a.error && !a.running ? h("div", { class: "err" }, a.error) : null].filter(Boolean));
  $("#a-log").replaceChildren(...a.log.map((l) => h("div", {}, l)));
  if ((autoWasRunning && !a.running) || (autoLastRun && a.last_run !== autoLastRun)) loadJobs();
  else if (a.running && a.log.length !== autoLogLen && /incelendi/.test(last)) loadJobs();
  autoLastRun = a.last_run;
  autoLogLen = a.log.length;
  autoWasRunning = a.running;
}
$("#a-run").addEventListener("click", async () => {
  await api("/api/auto/run", { method: "POST" });
  $("#a-logbox").open = true; pollAuto();
});
$("#a-logbtn").addEventListener("click", () => { $("#a-logbox").open = true; $("#a-logbox").scrollIntoView({ behavior: "smooth" }); });
$("#a-enabled").addEventListener("change", (e) => api("/api/auto", { method: "PUT", body: { enabled: e.target.checked } }).then(pollAuto));
$("#a-autostart").addEventListener("change", (e) => api("/api/auto", { method: "PUT", body: { autostart: e.target.checked } })
  .then(pollAuto).catch((err) => { e.target.checked = false; alert(err.message); }));
setInterval(pollAuto, 4000);
pollAuto();
/* Linkle ilan ekleme: sonuç günlükte kaybolmasın, kart olarak görünsün */
function manualResult(kind, title, lines, actions = [], extra = null) {
  const box = $("#m-result");
  box.className = `m-result ${kind}`;
  box.replaceChildren(
    h("div", { class: "mr-title" }, title),
    ...lines.filter(Boolean).map((l) => h("p", {}, l)),
    actions.length ? h("div", { class: "mr-actions" }, ...actions) : "",
    extra || "");
}
/* Elenen ilanın şirketinde bulunan diğer ilanlar */
function companyMoreBox(cm) {
  if (!cm) return null;
  if (!cm.jobs || !cm.jobs.length)
    return h("div", { class: "mr-more" }, h("p", {}, `${cm.company} şirketinde sana uyan başka açık ilan bulamadım.`));
  return h("div", { class: "mr-more" },
    h("div", { class: "mr-sub" }, `Aynı şirkette sana uyanlar (${cm.jobs.length})`),
    ...cm.jobs.map((x) => h("button", { class: "mr-job", onclick: () => openJobById(x.id) },
      h("span", { class: "nm" }, x.title || "İlan"),
      h("span", { class: "meta" }, [x.location, x.unscored ? "henüz puanlanmadı" : ""].filter(Boolean).join(" · ")),
      h("span", { class: `pill ${x.eligibility}` }, ELIG_LABEL[x.eligibility] || "?"))),
    cm.unscored ? h("p", {}, "Gemini şu an yanıt vermediği için bunlar puanlanmadan eklendi.") : "");
}
function openJobById(id) {
  const j = JOBS.find((x) => x.id === id);
  if (j) openDrawer(j); else { OPEN_JOB = id; loadJobs(); }
}
async function keepJob(id) {
  await api(`/api/jobs/${id}`, { method: "PATCH", body: { keep: true } });
  await loadJobs();
}
function manualErrorHelp(msg) {
  const m = msg || "";
  if (/zaman aşımı|timed out|yoğun/i.test(m)) return "Gemini şu an yavaş. Birkaç dakika sonra aynı linki tekrar ekle.";
  if (/kota/i.test(m)) return "Gemini'nin günlük ücretsiz kotası dolmuş. İlan yarın sabah 11:00'den sonra puanlanabilir.";
  if (/Link açılamadı/.test(m)) return "Linki tarayıcıda açıp ilanın hâlâ yayında olduğuna bak, sonra adres çubuğundaki linki yapıştır.";
  if (/anahtar|token|401|GitHub/i.test(m)) return "Ayarlar'dan anahtarını kontrol et.";
  return "Biraz sonra tekrar dene. Sorun sürerse bu mesajı bana gönder.";
}
$("#m-go").addEventListener("click", async () => {
  const url = $("#m-url").value.trim();
  if (!url) return;
  $("#m-go").disabled = true;
  $("#m-result").className = "m-result hidden";
  try {
    const res = (await runTask(api("/api/jobs/manual", { method: "POST", body: { url } }), $("#s-log"))) || {};
    $("#m-url").value = "";
    await loadJobs();
    const b = res.job || {};
    const id = res.existing || (res.added || [])[0] || b.id;
    const name = [b.title, b.company].filter(Boolean).join(" – ") || "İlan";
    const open = id ? h("button", { class: "primary", onclick: () => openJobById(id) }, "İlanı aç") : null;
    const mineBtn = h("button", { onclick: () => { F.mine = new Set(["evet"]); saveF(); showTab("jobs"); } }, "Eklediklerim");
    if (res.existing) {
      manualResult("info", "Bu ilan zaten listende", [name, "Aynı ilan ikinci kez eklenmedi."], [open, mineBtn].filter(Boolean));
    } else if (b.unscored) {
      manualResult("warn", "İlan eklendi, henüz puanlanmadı", [name, b.eligibility_reason], [open, mineBtn].filter(Boolean));
    } else if (b.eligibility === "elendi") {
      manualResult("bad", "İlan eklendi ama sana uygun görünmüyor", [name, b.eligibility_reason && `Neden: ${b.eligibility_reason}`,
        "Elenen ilanlar ana sayfada görünmez. İstersen yine de listene alabilirsin."],
        [open, h("button", { onclick: async (e) => { e.target.disabled = true; await keepJob(id);
          manualResult("good", "Listene alındı", [name], [h("button", { class: "primary", onclick: () => openJobById(id) }, "İlanı aç")]); } },
          "Yine de listeme al")].filter(Boolean), companyMoreBox(res.company_more));
    } else {
      manualResult(b.eligibility === "uygun" ? "good" : "info",
        b.eligibility === "uygun" ? "İlan eklendi, sana uygun" : "İlan eklendi, uygunluğu belirsiz",
        [name, b.eligibility_reason], [open, mineBtn].filter(Boolean));
    }
  } catch (e) {
    manualResult("bad", "İlan eklenemedi", [e.message, manualErrorHelp(e.message)]);
  } finally { $("#m-go").disabled = false; }
});

/* ============================== Masa: CV editörü */
const cv = $("#cv");
let deskKey = "base";
let saveTimer = null;
const BLOCK_SEL = "h1,h2,h3,p,li";

/* Büyük harf dönüşümü için CV dilini tahmin et (İngilizce CV'de "EXPERİENCE" olmasın) */
function setCvLang() {
  const t = cv.textContent || "";
  const tr = (t.match(/[ğışĞİŞ]/g) || []).length;
  cv.lang = tr > Math.max(5, t.length / 400) ? "tr" : "en";
}
function newBid() { return "b" + Math.random().toString(36).slice(2, 8); }
function ensureBids() {
  const seen = new Set();
  $$(BLOCK_SEL, cv).forEach((el) => {
    let id = el.dataset.bid;
    if (!id || seen.has(id)) { id = newBid(); el.dataset.bid = id; }
    seen.add(id);
  });
}
function cleanHtml() {
  const clone = cv.cloneNode(true);
  $$("[data-pending]", clone).forEach((e) => e.removeAttribute("data-pending"));
  $$(".flash,.ghost-add", clone).forEach((e) => e.classList.remove("flash", "ghost-add"));
  $$("[class='']", clone).forEach((e) => e.removeAttribute("class"));
  return clone.innerHTML;
}
function getBlocks() {
  ensureBids();
  return $$(BLOCK_SEL, cv).map((el) => ({
    bid: el.dataset.bid, tag: el.tagName.toLowerCase(),
    cls: (el.className || "").replace(/\b(flash|ghost-add)\b/g, "").trim(), html: el.innerHTML,
  }));
}
function scheduleSave() {
  $("#save-state").textContent = "kaydediliyor…";
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 700);
}
async function saveNow() {
  clearTimeout(saveTimer);
  ensureBids();
  await api(`/api/cv/${deskKey}`, { method: "PUT", body: { html: cleanHtml() } });
  $("#save-state").textContent = "kaydedildi ✓";
}
cv.addEventListener("input", scheduleSave);

/* Model çıktısındaki HTML'i temizler: sadece basit biçimlendirme */
function sanitize(html) {
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, "text/html");
  const root = doc.body.firstChild;
  const ok = new Set(["STRONG", "B", "EM", "I", "A", "SPAN", "U"]);
  (function walk(node) {
    for (const ch of [...node.childNodes]) {
      if (ch.nodeType === 1) {
        if (ch.tagName === "BR") { ch.replaceWith(" "); continue; }
        if (!ok.has(ch.tagName)) { ch.replaceWith(...ch.childNodes); walk(node); return; }
        for (const at of [...ch.attributes]) {
          const keep = (ch.tagName === "A" && at.name === "href" && /^(https?:|mailto:)/i.test(at.value)) ||
            (ch.tagName === "SPAN" && at.name === "class" && /^(meta|r|col)$/.test(at.value));
          if (!keep) ch.removeAttribute(at.name);
        }
        walk(ch);
      } else if (ch.nodeType !== 3) ch.remove();
    }
  })(root);
  return root.innerHTML;
}
const sanitizeDoc = (html) => {
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, "text/html");
  $$("script,style,iframe,object,embed,form,input", doc).forEach((e) => e.remove());
  // sadece CV'ye gömülü fotoğrafa izin ver
  $$("img", doc).forEach((e) => { if (!/^data:image\/(jpeg|png|webp);base64,/i.test(e.getAttribute("src") || "")) e.remove(); });
  $$("*", doc).forEach((el) => [...el.attributes].forEach((a) => {
    if (a.name.startsWith("on") || (a.name === "href" && !/^(https?:|mailto:)/i.test(a.value))) el.removeAttribute(a.name);
    if (a.name === "style") el.removeAttribute(a.name);
  }));
  return doc.body.firstChild.innerHTML;
};

async function loadCv(key) {
  const { html } = await api(`/api/cv/${key}`);
  if (key !== deskKey) return false;  // bu arada başka bir belge seçildiyse eskisini yazma
  cv.innerHTML = sanitizeDoc(html);
  applyDocLook();
  ensureBids();
  setCvLang();
  $("#save-state").textContent = "";
}

$$(".toolbar [data-cmd]").forEach((b) => b.addEventListener("mousedown", (e) => {
  e.preventDefault(); document.execCommand(b.dataset.cmd); scheduleSave();
}));
$$(".toolbar [data-block]").forEach((b) => b.addEventListener("mousedown", (e) => {
  e.preventDefault(); document.execCommand("formatBlock", false, b.dataset.block); ensureBids(); scheduleSave();
}));
/* Belgenin görünümü (yazı tipi, boyut, kenar boşlukları, başlık oranları) belgenin içindeki
   <div class="cv-look" data-…> öğesinde saklanır; böylece her CV kendi orijinal ölçüleriyle görünür. */
const LOOK_VARS = { fs: "--cv-fs", lh: "--cv-lh", pt: "--pt", pl: "--pl", pr: "--pr", h1: "--h1", h2: "--h2", h3: "--h3", li: "--li", mt2: "--mt2", mb2: "--mb2", mt3: "--mt3" };
function lookEl(create = false) {
  let el = cv.querySelector(".cv-look");
  if (!el && create) {
    el = document.createElement("div"); el.className = "cv-look"; el.contentEditable = "false";
    cv.prepend(el);
  }
  return el;
}
function applyDocLook() {
  const d = lookEl()?.dataset || {};
  for (const k of Object.keys(LOOK_VARS)) cv.style.removeProperty(LOOK_VARS[k]);
  cv.style.removeProperty("--cv-font");
  for (const [k, v] of Object.entries(LOOK_VARS)) {
    if (d[k] && /^[0-9.]+$/.test(d[k])) cv.style.setProperty(v, k === "fs" ? d[k] + "pt" : d[k]);
  }
  if (d.font) cv.style.setProperty("--cv-font", d.font);
  cv.dataset.h1c = d.h1c || "1";
  cv.dataset.rule = d.rule || "1";
  const fs = parseFloat(getComputedStyle(cv).fontSize) * 0.75;
  $("#t-size").value = d.fs || fs.toFixed(1);
  const font = d.font || getComputedStyle(cv).getPropertyValue("--cv-font").trim();
  if (font && ![...$("#t-font").options].some((o) => o.value === font)) {
    $("#t-font").append(h("option", { value: font }, font.split(",")[0].replace(/['"]/g, "")));
  }
  if (font) $("#t-font").value = font;
}
function setLook(key, value) {
  const el = lookEl(true);
  el.dataset[key] = value;
  applyDocLook(); scheduleSave();
}
$("#t-size").addEventListener("input", () => setLook("fs", $("#t-size").value));
$("#t-font").addEventListener("change", () => setLook("font", $("#t-font").value));

/* PDF'te tarihler (.r) iş yerinden kopmasın: float yerine aynı satırda flex.
   Float, PDF metin sırasında tarihi satırın başına alıyordu; ATS okuyucuları tarihleri toplu görüyordu.
   Sadece yazdırırken geçici sarmalama yapılır, kaydedilen CV değişmez. */
function cvPrintRows(on) {
  if (on) {
    cv.querySelectorAll(":scope :is(h1,h2,h3,p,li) > .r").forEach((r) => {
      const row = r.parentElement;
      if (row.classList.contains("cv-row") || r !== row.lastElementChild) return;
      const l = document.createElement("span"); l.className = "cv-l";
      while (row.firstChild && row.firstChild !== r) l.append(row.firstChild);
      row.insertBefore(l, r); row.classList.add("cv-row");
    });
  } else {
    cv.querySelectorAll(".cv-row").forEach((row) => {
      const l = row.querySelector(":scope > .cv-l");
      if (l) l.replaceWith(...l.childNodes);
      row.classList.remove("cv-row");
      if (!row.className) row.removeAttribute("class");
    });
  }
}
window.addEventListener("beforeprint", () => cvPrintRows(true));
window.addEventListener("afterprint", () => cvPrintRows(false));
$("#t-pdf").addEventListener("click", async () => {
  await saveNow();
  const j = JOBS.find((x) => x.id === deskKey);
  const name = (PROFILE.name || "CV").trim();
  const old = document.title;
  document.title = j ? `${name} - CV - ${j.company}` : `${name} - CV`;
  window.print();
  document.title = old;
});
$("#t-reset").addEventListener("click", async () => {
  if (deskKey === "base") return alert("Zaten ana CV'desin.");
  if (!confirm("Bu ilan için yaptığın değişiklikler silinip ana CV'ye dönülsün mü?")) return;
  const { html } = await api(`/api/cv/${deskKey}/reset`, { method: "POST" });
  cv.innerHTML = sanitizeDoc(html); applyDocLook(); ensureBids(); $("#d-edits").replaceChildren();
  HIST.runs = []; renderHist(); saveHist();
});

/* ---------- Masa: ilan seçimi ve analiz */
async function refreshDeskJobs() {
  if (!JOBS.length) JOBS = await api("/api/jobs");
  const sel = $("#d-job"), cur = deskKey;
  sel.replaceChildren(h("option", { value: "base" }, "— Ana CV (ilansız) —"),
    ...JOBS.filter((j) => j.eligibility !== "elendi" || j.id === cur)
      .map((j) => h("option", { value: j.id }, `[${CAT_LABEL[j.category] || "İş"}] ${j.title} – ${j.company}`)));
  sel.value = cur;
  if (!cv.innerHTML) await selectDeskJob(cur, false);
}
$("#d-job").addEventListener("change", (e) => selectDeskJob(e.target.value));

async function selectDeskJob(key, open = true) {
  if (open) showStudio(true);
  if (saveTimer) await saveNow();
  deskKey = key;
  if (!JOBS.length) JOBS = await api("/api/jobs");
  if ($("#d-job").value !== key) {
    if (![...$("#d-job").options].some((o) => o.value === key)) await refreshDeskJobs();
    $("#d-job").value = key;
  }
  $("#d-edits").replaceChildren(); $("#d-questions").replaceChildren(); $("#d-log").classList.add("hidden");
  if ((await loadCv(key)) === false || deskKey !== key) return;
  loadHist(key);
  const j = JOBS.find((x) => x.id === key);
  $("#d-analysis-panel").classList.toggle("hidden", !j);
  $("#d-chat").replaceChildren();
  if (!j) { $("#d-jobinfo").replaceChildren("Ana CV'ni düzenliyorsun. Üstten bir ilan seçince CV'nin o ilana uyumu burada görünür."); renderOverviewDesk(); return; }
  $("#d-jobinfo").replaceChildren(`${PROFILE_NAME() ? PROFILE_NAME() + ", " : ""}CV'n `, h("b", {}, j.title), ` – ${j.company} ilanına göre. `,
    h("a", { href: safeUrl(j.url), target: "_blank", rel: "noopener" }, "İlanı aç ↗"));
  renderAnalysis(j.analysis);
  renderOverviewDesk();
}

function meter(label, v) {
  const color = v >= 70 ? "#12805c" : v >= 45 ? "#c98a00" : "#b42318";
  return h("div", { class: "meter" },
    h("div", { class: "ring", style: `background: conic-gradient(${color} ${v * 3.6}deg, #e5e7eb 0)` }, h("span", {}, `%${v}`)),
    h("div", { class: "muted" }, label));
}
function list(title, items, cls = "alist") {
  if (!items?.length) return null;
  return h("div", {}, h("strong", {}, title), h("ul", { class: cls }, ...items.map((x) => h("li", {}, x))));
}
function renderAnalysis(a) {
  const box = $("#d-analysis");
  if (!a) { box.className = "muted"; box.textContent = "Henüz analiz yok. \"Analiz et\"e bas."; return; }
  box.className = "an-short";
  box.replaceChildren(
    h("div", { class: "an-verdict" }, a.verdict || "Analiz hazır."),
    h("button", { class: "small an-open", onclick: () => openAnalysis(a) }, "Analizin tamamını gör →"));
}
function openAnalysis(a) {
  const j = JOBS.find((x) => x.id === deskKey);
  $("#drawer").replaceChildren(
    h("div", { class: "d-head" },
      h("div", { class: "d-headtext" }, h("div", { class: "job-co" }, j ? j.company || "" : ""), h("h2", {}, "Detaylı analiz")),
      h("button", { class: "icon", title: "Kapat", onclick: closeDrawer }, "✕")),
    h("div", { class: "d-sec" }, ...analysisBody(a)));
  $("#drawer").classList.remove("hidden"); $("#drawer-bg").classList.remove("hidden");
}
function analysisBody(a) {
  return [
    h("div", { class: "meters" }, meter("CV uyumu", a.match_score), meter("Mülakat şansı (tahmin)", a.acceptance_chance)),
    h("p", {}, h("strong", {}, a.verdict)),
    h("p", { class: "muted" }, a.acceptance_reasoning),
    a.eligibility_check ? h("p", {}, "🛂 ", a.eligibility_check) : null,
    list("Güçlü yanların", a.strengths), list("Eksikler", a.gaps),
    a.missing_keywords?.length ? h("div", {}, h("strong", {}, "CV'de olmayan anahtar kelimeler"), h("div", {}, ...a.missing_keywords.map((k) => h("span", { class: "kw" }, k)))) : null,
    list("CV önerileri", a.cv_suggestions), list("Kime yazmalısın", a.contact_targets),
    list("Ön yazı / mesaj için noktalar", a.cover_letter_points)].filter(Boolean);
}
$("#d-analyze").addEventListener("click", async () => {
  const j = JOBS.find((x) => x.id === deskKey);
  if (!j) return;
  await saveNow();
  $("#d-analyze").disabled = true;
  try {
    const a = await runTask(api(`/api/jobs/${j.id}/analyze`, { method: "POST" }), $("#d-log"));
    j.analysis = a; renderAnalysis(a); renderOverviewDesk();
  } catch (_) {} finally { $("#d-analyze").disabled = false; }
});

/* ---------- Belgelerim: CV listesi (telefon ve bilgisayar) */
let deskOpenedByCode = false;
let docsFilter = "";
function showStudio(on) {
  $("#dk-studio").classList.toggle("hidden", !on);
  $("#dk-docs").classList.toggle("hidden", on);
  window.scrollTo(0, 0);
}
$("#dk-back").addEventListener("click", async () => { if (saveTimer) await saveNow(); showStudio(false); renderDocs(); });
function miniCv(html) {
  const wrap = h("div", { class: "mini" });
  const pg = h("div", { class: "page cv" });
  pg.innerHTML = sanitizeDoc(html || "");
  pg.removeAttribute("contenteditable");
  const d = pg.querySelector(".cv-look")?.dataset || {};
  for (const [k, v] of Object.entries(LOOK_VARS)) if (d[k] && /^[0-9.]+$/.test(d[k])) pg.style.setProperty(v, k === "fs" ? d[k] + "pt" : d[k]);
  if (d.font) pg.style.setProperty("--cv-font", d.font);
  pg.dataset.h1c = d.h1c || "1"; pg.dataset.rule = d.rule || "1";
  wrap.append(pg);
  return wrap;
}
function ago(ts) {
  const m = Math.round((Date.now() / 1000 - ts) / 60);
  if (m < 2) return "az önce"; if (m < 60) return `${m} dk önce`;
  const hh = Math.round(m / 60); if (hh < 24) return `${hh} saat önce`;
  return `${Math.round(hh / 24)} gün önce`;
}
const CV_HTML = new Map();
async function cvHtml(key) {
  if (!CV_HTML.has(key)) CV_HTML.set(key, api(`/api/cv/${key}`).then((r) => r.html).catch(() => ""));
  return CV_HTML.get(key);
}
async function renderDocs() {
  if (!JOBS.length) { try { JOBS = await api("/api/jobs"); } catch (_) {} }
  let cvs = [];
  try { cvs = await api("/api/cvs"); } catch (_) {}
  CV_HTML.clear();
  const byKey = new Map(cvs.map((c) => [c.key, c]));
  // yeni CV için ilan listesi (henüz CV'si olmayan uygun ilanlar, en uyumlu önce)
  const pick = LIVE().filter((j) => !byKey.has(j.id) && j.eligibility !== "elendi")
    .sort((a, b) => (scoreOf(b) || 0) - (scoreOf(a) || 0));
  $("#docs-newjob").replaceChildren(...(pick.length
    ? pick.map((j) => h("option", { value: j.id }, `${scoreOf(j) != null ? "%" + scoreOf(j) + " · " : ""}${j.title} – ${j.company}`))
    : [h("option", { value: "base" }, "Ana CV'yi düzenle")]));
  const docs = cvs.filter((c) => c.key === "base" || JOBS.some((j) => j.id === c.key));
  if (!byKey.has("base")) docs.unshift({ key: "base", mtime: 0 });
  docs.sort((a, b) => (a.key === "base" ? -1 : b.key === "base" ? 1 : b.mtime - a.mtime));
  const shown = docs.filter((d) => {
    const j = JOBS.find((x) => x.id === d.key);
    if (docsFilter === "base") return d.key === "base";
    if (docsFilter === "job") return !!j;
    if (docsFilter === "applied") return j && ["başvuruldu", "mülakat", "teklif", "red"].includes(j.status);
    return true;
  });
  $("#docs-count").textContent = `${docs.length} belge`;
  $("#docs-list").replaceChildren(...(shown.length ? shown.map((d) => {
    const j = JOBS.find((x) => x.id === d.key);
    const sc = j ? (j.analysis ? j.analysis.match_score : scoreOf(j)) : null;
    const thumb = h("div", { class: "mini" });
    cvHtml(d.key).then((html) => thumb.replaceWith(miniCv(html)));
    const card = h("div", { class: `doc${j ? "" : " base"}`, tabindex: "0" },
      h("div", { class: "doc-body" },
        h("div", { class: "doc-t" }, j ? `CV · ${j.company || "İlan"}` : "Ana CV"),
        h("div", { class: "doc-s" }, j ? j.title : "Tüm ilan CV'lerinin şablonu"),
        h("div", { class: "doc-s" }, d.mtime ? `Düzenlendi: ${ago(d.mtime)}` : "Henüz düzenlenmedi"),
        h("div", { class: "doc-prog" },
          h("div", { class: "doc-bar" }, h("i", { style: `width:${sc ?? (j ? 0 : 100)}%` })),
          h("div", { class: "doc-pl" }, h("span", {}, j ? "İlana uyum:" : "Şablon"), h("b", {}, sc != null ? `%${sc}` : j ? "analiz yok" : "hazır")))),
      thumb);
    const open = () => { selectDeskJob(d.key); };
    card.addEventListener("click", open);
    card.addEventListener("keydown", (e) => { if (e.key === "Enter") open(); });
    return card;
  }) : [h("p", { class: "muted" }, "Bu grupta belge yok.")]));
  // kapak görseli: ana CV + en son düzenlenen ilan CV'si
  const art = $("#docs-art");
  const keys = ["base", ...docs.filter((d) => d.key !== "base").map((d) => d.key)].slice(0, 2);
  Promise.all(keys.map(cvHtml)).then((hs) => art.replaceChildren(...hs.map(miniCv)));
}
$$("#docs-chips .chip").forEach((c) => c.addEventListener("click", () => {
  $$("#docs-chips .chip").forEach((x) => x.classList.toggle("active", x === c));
  docsFilter = c.dataset.dc; renderDocs();
}));
$("#docs-create").addEventListener("click", () => { const v = $("#docs-newjob").value || "base"; selectDeskJob(v); });
$("#docs-rules").addEventListener("click", () => { selectDeskJob(deskKey || "base"); deskTab("ag"); $("#d-rulesbox").open = true; });

/* ---------- CV Stüdyosu: genel bakış, sekmeler, üst çubuktan agent'a yazma */
const PROFILE_NAME = () => ((PROFILE.md || "").match(/^#\s*([^\s#–-]+)/m) || [])[1] || "";
function deskTab(name) {
  $$(".dk-tabs button").forEach((b) => b.classList.toggle("active", b.dataset.dt === name));
  $("#dt-ov").classList.toggle("hidden", name !== "ov");
  $("#dt-ag").classList.toggle("hidden", name !== "ag");
}
$$(".dk-tabs button").forEach((b) => b.addEventListener("click", () => deskTab(b.dataset.dt)));
function askAgent(text) {
  if (text) $("#d-instr").value = text;
  deskTab("ag");
  $("#d-tailor").click();
}
function bubble(who, text) {
  if (!text) return;
  $("#d-chat").append(h("div", { class: `bubble ${who}` }, text));
}
const lvlOf = (v) => (v >= 70 ? ["good", "iyi"] : v >= 45 ? ["mid", "orta"] : ["bad", "zayıf"]);
function cvSections() {
  const out = []; let cur = null;
  for (const el of cv.children) {
    if (el.tagName === "H2") { cur = { name: el.textContent.trim(), text: "" }; out.push(cur); }
    else if (cur && !el.classList.contains("cv-look")) cur.text += " " + el.textContent;
  }
  return out;
}
function renderOverviewDesk() {
  const j = JOBS.find((x) => x.id === deskKey);
  const a = j?.analysis;
  const score = a ? a.match_score : j ? scoreOf(j) : null;
  // halka
  const R = 70, C = 2 * Math.PI * R, v = score ?? 0;
  $("#ov-ring").innerHTML = "";
  const ns = "http://www.w3.org/2000/svg";
  const sv = document.createElementNS(ns, "svg"); sv.setAttribute("viewBox", "0 0 170 170");
  const c1 = document.createElementNS(ns, "circle"); c1.setAttribute("class", "bg"); c1.setAttribute("cx", 85); c1.setAttribute("cy", 85); c1.setAttribute("r", R);
  const c2 = document.createElementNS(ns, "circle"); c2.setAttribute("class", "fg"); c2.setAttribute("cx", 85); c2.setAttribute("cy", 85); c2.setAttribute("r", R);
  c2.setAttribute("stroke-dasharray", `${(C * v) / 100} ${C}`);
  sv.append(c1, c2);
  $("#ov-ring").append(h("div", {}, sv, h("div", { class: "val" }, score != null ? `%${score}` : "—")),
    h("div", { class: "cap" }, !j ? "İlan seçince uyum yüzdesi burada görünür" : a ? "CV'nin bu ilana uyumu (detaylı analiz)" : "Tahmini uyum · kesin sonuç için \"Analiz et\""));
  // kutucuklar
  const text = cv.textContent.toLocaleLowerCase("tr");
  const kws = a?.missing_keywords || [];
  const added = kws.filter((k) => text.includes(k.toLocaleLowerCase("tr"))).length;
  const pageH = cv.offsetWidth * 297 / 210;
  const pages = pageH ? Math.max(1, Math.ceil((cv.scrollHeight - 4) / pageH)) : 1;
  const tile = (label, val, lv) => h("div", { class: "ov-tile" }, h("div", { class: "l" }, label),
    h("div", { class: "row2" }, h("div", { class: "v" }, val), lv ? h("span", { class: `lvl ${lv[0]}` }, lv[1]) : null));
  const tiles = [];
  if (a) {
    tiles.push(tile("CV uyumu", `%${a.match_score}`, lvlOf(a.match_score)));
    tiles.push(tile("Mülakat şansı", `%${a.acceptance_chance}`, lvlOf(a.acceptance_chance)));
  }
  if (kws.length) tiles.push(tile("Eksik kelimeler eklendi", `${added}/${kws.length}`, lvlOf((added / kws.length) * 100)));
  tiles.push(tile("Sayfa", String(pages), pages === 1 ? ["good", "tek sayfa"] : ["mid", "uzun"]));
  if (j) tiles.push(tile("Uygunluk", ELIG_LABEL[j.eligibility] || "?", j.eligibility === "uygun" ? ["good", "✓"] : j.eligibility === "elendi" ? ["bad", "✕"] : ["mid", "?"]));
  $("#ov-tiles").replaceChildren(...tiles);
  // bölümler: her bölüm için ilandaki eksik kelimelerden kaçı orada + tek tıkla güçlendir
  const secs = cvSections().filter((x) => !/reference|referans/i.test(x.name));
  $("#ov-secs").replaceChildren(...secs.map((sec) => {
    const t = sec.text.toLocaleLowerCase("tr");
    const hit = kws.filter((k) => t.includes(k.toLocaleLowerCase("tr"))).length;
    const btn = h("button", { title: "Agent bu bölümü ilana göre düzenlesin" }, j ? "Güçlendir →" : "Düzenle →");
    btn.addEventListener("click", () => askAgent(j
      ? `${sec.name} bölümünü bu ilana göre güçlendir; kurallarıma uy, uydurma bilgi ekleme.`
      : `${sec.name} bölümünü daha net ve etkili hale getir; uydurma bilgi ekleme.`));
    const n = sec.name.toLocaleLowerCase("tr");
    const ico = /summar|özet|profil|about/.test(n) ? "≡" : /educa|eğitim/.test(n) ? "🎓" : /exper|deneyim|work/.test(n) ? "💼"
      : /project|proje/.test(n) ? "▣" : /skill|beceri|additional|ek bilgi/.test(n) ? "◆" : /certif|sertifika/.test(n) ? "✪" : /lang|dil/.test(n) ? "文" : "•";
    const done = kws.length ? hit > 0 : sec.text.trim().length > 20;
    return h("div", { class: "ov-sec" }, h("span", { class: "ico" }, ico), h("span", { class: "nm" }, n),
      kws.length ? h("span", { class: "sc" }, `${hit} kelime`) : null, btn, h("span", { class: `dot${done ? " on" : ""}` }, done ? "✓" : ""));
  }));
}
let ovTimer = null;
cv.addEventListener("input", () => { clearTimeout(ovTimer); ovTimer = setTimeout(renderOverviewDesk, 800); });

/* ---------- Masa: agent düzenlemeleri */
$$(".chip.q").forEach((c) => c.addEventListener("click", () => { const t = $("#d-instr"); t.value = c.dataset.q; t.dispatchEvent(new Event("input")); t.focus(); }));
$("#d-instr").addEventListener("input", (e) => { const t = e.target; t.style.height = "auto"; t.style.height = Math.min(t.scrollHeight, 160) + "px"; });
$("#d-instr").addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) $("#d-tailor").click(); });
$("#d-tailor").addEventListener("click", async () => {
  if ($("#d-tailor").disabled) return;
  await saveNow();
  if ($("#d-remember").checked && $("#d-instr").value.trim()) {
    try {
      const r = await api("/api/cv-rules/add", { method: "POST", body: { rule: $("#d-instr").value.trim() } });
      $("#d-rules").value = r.md || $("#d-rules").value;
    } catch (_) {}
    $("#d-remember").checked = false;
  }
  const instr0 = $("#d-instr").value;
  const blocks = getBlocks();
  const snapshot = Object.fromEntries(blocks.map((b) => [b.bid, b.html]));
  deskTab("ag");
  const run = { id: uid(), at: Date.now(), instr: instr0.trim() || "CV'yi bu ilana en uygun hale getir.", summary: "", changes: [], running: true };
  HIST.runs.unshift(run); renderHist();
  $("#d-instr").value = ""; $("#d-instr").style.height = "";
  $("#d-tailor").disabled = true;
  try {
    const res = await runTask(api("/api/tailor", { method: "POST", body: {
      blocks, job_id: deskKey === "base" ? null : deskKey, instruction: instr0,
    } }), $("#d-log"));
    run.running = false;
    run.summary = res.summary || "";
    run.changes = (res.edits || []).map((e) => {
      const t = blockByBid(e.bid);
      return { id: uid(), e, state: "new", op: e.op, reason: e.reason || "", sec: t ? secOf(t) : "" };
    });
    if (!run.changes.length && (res.questions || []).length) HIST.runs = HIST.runs.filter((r) => r !== run);
    $("#d-log").classList.add("hidden");
    renderQuestions(res.questions || [], instr0, !!res.pre);
    renderHist();
    await playEdits(run, snapshot);
  } catch (err) {
    run.running = false; run.error = String(err.message || err);
    renderHist();
  } finally { $("#d-tailor").disabled = false; saveHist(); }
});

/* Agent'ın soruları: her sorunun altında cevap kutusu. Cevaplar Sena.md'ye kaydedilir (bir daha sorulmasın)
   ve agent cevaplarla yeniden çalıştırılır. */
function renderQuestions(questions, lastInstr, pre = false) {
  const box = $("#d-questions");
  if (!questions.length) { box.replaceChildren(); return; }
  const rows = questions.map((q) => {
    const ta = h("textarea", { rows: "2", placeholder: "Cevabını buraya yaz (boş bırakırsan bu soru atlanır)" });
    return { q, ta, el: h("div", { class: "qa" }, h("div", { class: "q" }, q), ta) };
  });
  const btn = h("button", { class: "primary" }, pre ? "Cevapla ve devam et" : "Cevapla ve CV'yi tekrar düzenle");
  btn.addEventListener("click", async () => {
    const answered = rows.filter((r) => r.ta.value.trim());
    if (!answered.length) { box.replaceChildren(); if (pre) { $("#d-instr").value = lastInstr || ""; $("#d-tailor").click(); } return; }
    const qa = answered.map((r) => `- Soru: ${r.q}\n  Cevabım: ${r.ta.value.trim()}`).join("\n");
    btn.disabled = true; btn.textContent = "Kaydediliyor…";
    try {
      const md = (PROFILE.md || $("#md").value || "").trimEnd();
      const head = "## Agent'ın sorularına cevaplarım";
      const next = md.includes(head) ? `${md}\n${qa}\n` : `${md}\n\n${head}\n${qa}\n`;
      await api("/api/profile", { method: "PUT", body: { md: next } });
      PROFILE.md = next; if ($("#md")) $("#md").value = next;
    } catch (_) { /* kaydedilemese de devam */ }
    $("#d-instr").value = (lastInstr ? lastInstr.trim() + "\n\n" : "") + "Sorularına cevaplarım:\n" + qa;
    box.replaceChildren();
    $("#d-tailor").click();
  });
  box.replaceChildren(h("div", { class: "questions" },
    h("strong", {}, pre ? "Başlamadan önce: bu ilana uygun musun?" : "Agent'ın sana soruları"),
    h("p", { class: "muted" }, "İstediğine cevap yaz, sonra alttaki düğmeye bas. Cevapların profiline (Sena.md) kaydedilir, aynı şey bir daha sorulmaz."),
    ...rows.map((r) => r.el),
    h("div", { class: "row" }, btn, h("button", { onclick: () => { box.replaceChildren(); if (pre) { $("#d-instr").value = lastInstr || ""; $("#d-tailor").click(); } } }, pre ? "Geç ve devam et" : "Soruları geç"))));
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------- Agent değişiklik geçmişi: her turun her değişikliği kalıcı kaydedilir (önce/sonra, zaman),
   tek tek ya da turca geri alınabilir; sayfa kapanıp açılsa da geri alma çalışır (bloklar data-bid ile bulunur). */
let HIST = { runs: [] }, HIST_KEY = null, histTimer = null;
const uid = () => Math.random().toString(36).slice(2, 10);
const plainOf = (html) => { const d = document.createElement("div"); d.innerHTML = html || ""; return d.textContent.replace(/\s+/g, " ").trim(); };
const blockByBid = (b) => (b ? cv.querySelector(`[data-bid="${CSS.escape(b)}"]`) : null);
const OPN = { replace: "değiştirildi", insert_after: "eklendi", delete: "silindi", replace_section: "yeniden yazıldı" };
function secOf(el) {
  let n = el;
  while (n && n.parentElement !== cv) n = n.parentElement;
  if (!n) return "";
  if (n.tagName === "H2") return n.textContent.trim();
  for (let x = n.previousElementSibling; x; x = x.previousElementSibling) if (x.tagName === "H2") return x.textContent.trim();
  return "Üst bilgi";
}
const cleanOuter = (el) => { const c = el.cloneNode(true); c.classList?.remove("flash", "ghost-add"); c.removeAttribute?.("data-pending");
  $$(".flash,.ghost-add", c).forEach((x) => x.classList.remove("flash", "ghost-add")); return c.outerHTML; };
const fromHtml = (html) => { const t = document.createElement("template"); t.innerHTML = html; return t.content.firstElementChild; };
const flash = (el) => { if (!el) return; el.classList.remove("flash"); void el.offsetWidth; el.classList.add("flash"); };

async function loadHist(key) {
  if (key !== deskKey) return;
  HIST_KEY = key; HIST = { runs: [] }; renderHist();
  try { const r = await api(`/api/cv-history/${key}`); if (HIST_KEY === key && deskKey === key && r && Array.isArray(r.runs)) HIST = r; } catch (_) {}
  if (deskKey !== key) return;
  HIST.runs.forEach((r) => { if (r.running) { r.running = false; r.error = r.error || "Yarıda kaldı"; } });
  renderHist();
}
function saveHist() {
  const key = HIST_KEY; if (!key) return;
  clearTimeout(histTimer);
  const data = { runs: HIST.runs.slice(0, 20).map((r) => ({ ...r, running: false })) };
  histTimer = setTimeout(() => api(`/api/cv-history/${key}`, { method: "PUT", body: data }).catch(() => {}), 800);
}

async function playEdits(run, snapshot) {
  const live = $("#d-live").checked;
  for (const ch of run.changes) {
    const target = blockByBid(ch.e.bid);
    const conflict = !target || (snapshot[ch.e.bid] != null && target.innerHTML !== snapshot[ch.e.bid]);
    if (live && !conflict) { applyChange(ch); renderHist(ch.id); await sleep(650); }
    else {
      ch.state = "pending";
      ch.note = !target ? "Hedef kısım bulunamadı." : conflict ? "Bu kısmı sen değiştirmişsin, onayını bekliyor." : "";
      if (target) target.dataset.pending = "1";
      renderHist();
    }
  }
  try { await fixTemplate(true); } catch (_) {}
  try { renderOverviewDesk(); } catch (_) {}
  scheduleSave(); saveHist();
}

function applyChange(ch) {
  const e = ch.e;
  const target = blockByBid(e.bid);
  if (!target) { ch.state = "failed"; ch.note = "Hedef kısım artık yok."; return false; }
  ch.sec = ch.sec || secOf(target);
  target.removeAttribute("data-pending");
  target.scrollIntoView({ behavior: "smooth", block: "center" });
  const html = sanitize(e.html || "");
  if (e.op === "replace") {
    const prev = target.innerHTML;
    const oldR = target.querySelector(":scope > span.r");
    ch.before = plainOf(prev);
    target.innerHTML = html;
    if (oldR && !target.querySelector(":scope > span.r")) keepRight(target, oldR);
    flash(target);
    ch.after = plainOf(target.innerHTML);
    ch.u = { op: "replace", bid: e.bid, prev };
  } else if (e.op === "insert_after") {
    const tag = e.tag || target.tagName.toLowerCase();
    const el = document.createElement(tag);
    el.innerHTML = html; el.dataset.bid = newBid();
    if (target.tagName.toLowerCase() === tag) copyLook(target, el);
    el.classList.add("ghost-add");
    if (tag === "li" && target.tagName !== "LI") { const ul = document.createElement("ul"); ul.append(el); target.after(ul); }
    else if (tag !== "li" && target.tagName === "LI") target.closest("ul,ol").after(el);
    else target.after(el);
    ch.before = ""; ch.after = plainOf(el.innerHTML);
    ch.u = { op: "insert", bids: [el.dataset.bid] };
  } else if (e.op === "replace_section") {
    const old = [];
    for (let n = target.nextSibling; n && !(n.nodeType === 1 && n.tagName === "H2"); n = n.nextSibling) old.push(n);
    const oldEls = old.filter((n) => n.nodeType === 1);
    const frag = buildSection(e.html || "");
    matchSectionLook(oldEls, [...frag.childNodes].filter((n) => n.nodeType === 1));
    const added = [...frag.childNodes].filter((n) => n.nodeType === 1);
    ch.before = oldEls.map((n) => n.textContent.replace(/\s+/g, " ").trim()).join("\n");
    ch.u = { op: "section", h2: e.bid, old: oldEls.map(cleanOuter), nb: [] };
    old.forEach((n) => n.remove());
    target.after(frag);
    added.forEach((n) => {
      n.classList.add("ghost-add");
      if (!n.dataset.bid && /^(H1|H2|H3|P|LI)$/.test(n.tagName)) n.dataset.bid = newBid();
      if (n.dataset.bid) ch.u.nb.push(n.dataset.bid);
      $$("[data-bid]", n).forEach((x) => ch.u.nb.push(x.dataset.bid));
    });
    ch.after = added.map((n) => n.textContent.replace(/\s+/g, " ").trim()).join("\n");
    flash(target);
  } else if (e.op === "delete") {
    const pe = target.previousElementSibling, ne = target.nextElementSibling, par = target.parentElement;
    ch.before = plainOf(target.innerHTML); ch.after = "";
    ch.u = { op: "delete", html: cleanOuter(target), prev: pe?.dataset.bid || null, next: ne?.dataset.bid || null,
             pprev: par && par !== cv ? par.previousElementSibling?.dataset.bid || null : null, li: target.tagName === "LI" };
    target.remove();
    if (par && par !== cv && /^(UL|OL)$/.test(par.tagName) && !par.children.length) par.remove();
  }
  ch.before = (ch.before || "").slice(0, 1500); ch.after = (ch.after || "").slice(0, 1500);
  ch.state = "applied"; ch.at = Date.now(); delete ch.note;
  return true;
}

function removeByBid(b) {
  const el = blockByBid(b); if (!el) return;
  const par = el.parentElement; el.remove();
  if (par && par !== cv && /^(UL|OL)$/.test(par.tagName) && !par.children.length) par.remove();
}
function undoChange(ch) {
  const u = ch.u; if (!u) return false;
  if (u.op === "replace") {
    const el = blockByBid(u.bid); if (!el) return false;
    el.innerHTML = u.prev; flash(el); el.scrollIntoView({ behavior: "smooth", block: "center" });
  } else if (u.op === "insert") {
    u.bids.forEach(removeByBid);
  } else if (u.op === "section") {
    const h2 = blockByBid(u.h2); if (!h2) return false;
    u.nb.forEach(removeByBid);
    let at = h2;
    u.old.forEach((html) => { const n = fromHtml(html); if (n) { at.after(n); at = n; } });
    flash(h2); h2.scrollIntoView({ behavior: "smooth", block: "center" });
  } else if (u.op === "delete") {
    const n = fromHtml(u.html); if (!n) return false;
    const prev = blockByBid(u.prev), next = blockByBid(u.next), pp = blockByBid(u.pprev);
    if (prev) prev.after(n);
    else if (next) next.before(n);
    else if (u.li) { const ul = document.createElement("ul"); ul.append(n); pp ? pp.after(ul) : cv.append(ul); }
    else pp ? pp.after(n) : cv.append(n);
    flash(n); n.scrollIntoView({ behavior: "smooth", block: "center" });
  }
  ch.state = "undone"; ch.undoneAt = Date.now();
  return true;
}
function afterHistChange() {
  try { renderOverviewDesk(); } catch (_) {}
  scheduleSave(); saveHist();
}
function undoOne(ch, run) {
  if (!undoChange(ch)) { ch.note = "Bu kısım sonradan değişmiş ya da silinmiş, geri alınamadı."; renderHist(); return; }
  renderHist(); afterHistChange();
  askWhy(ch, "geri_alindi");
}
function undoRun(run) {
  const list = run.changes.filter((c) => c.state === "applied").reverse();
  let fail = 0;
  for (const ch of list) if (!undoChange(ch)) { fail++; ch.note = "Bu kısım sonradan değişmiş, geri alınamadı."; }
  run.undoneAt = Date.now();
  renderHist(); afterHistChange();
}
function applyPending(ch) {
  if (applyChange(ch)) { renderHist(ch.id); afterHistChange(); } else renderHist();
}
function rejectPending(ch) {
  blockByBid(ch.e.bid)?.removeAttribute("data-pending");
  ch.state = "rejected"; renderHist(); saveHist();
  askWhy(ch, "reddedildi");
}
function askWhy(ch, kind) {
  const li = $(`#d-hist [data-cid="${ch.id}"]`); if (!li) return;
  sendFeedback({ e: ch.e, before: ch.before || "", fbId: ch.id }, kind, li);
}

const fmtWhen = (t) => {
  const d = new Date(t), now = new Date();
  const hm = d.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 864e5);
  return diff === 0 ? `Bugün ${hm}` : diff === 1 ? `Dün ${hm}` : `${d.toLocaleDateString("tr-TR", { day: "numeric", month: "long" })} ${hm}`;
};
const secName = (x) => { const L = cv.lang === "tr" ? "tr" : "en"; x = (x || "CV").trim();
  return x === x.toLocaleUpperCase(L) ? x.toLocaleLowerCase(L).replace(/^./, (c) => c.toLocaleUpperCase(L)) : x; };
const STATE_TXT = { undone: "Geri alındı", rejected: "Reddedildi", failed: "Uygulanamadı" };
function renderChange(ch, run) {
  const op = ch.op || ch.e?.op;
  const li = h("li", { class: `ag-c ${ch.state}`, "data-cid": ch.id });
  const btns = h("div", { class: "ag-c-act" });
  if (ch.state === "applied") btns.append(h("button", { class: "pill", onclick: (ev) => { ev.stopPropagation(); undoOne(ch, run); } }, "Geri al"));
  else if (ch.state === "pending") btns.append(
    h("button", { class: "pill primary", onclick: (ev) => { ev.stopPropagation(); applyPending(ch); } }, "Uygula"),
    h("button", { class: "pill", onclick: (ev) => { ev.stopPropagation(); rejectPending(ch); } }, "Reddet"));
  else if (STATE_TXT[ch.state]) btns.append(h("span", { class: "ag-c-st" }, STATE_TXT[ch.state]));
  const before = ch.state === "pending" ? plainOf(blockByBid(ch.e.bid)?.innerHTML || "") : ch.before;
  const after = ch.state === "pending" ? (op === "delete" ? "" : plainOf(ch.e.html)) : ch.after;
  const diff = h("div", { class: "ag-diff" },
    ...[before ? h("div", { class: "del" }, h("span", { class: "lab" }, "Önce"), h("p", {}, before)) : null,
        after ? h("div", { class: "ins" }, h("span", { class: "lab" }, op === "insert_after" ? "Eklenen" : "Sonra"), h("p", {}, after)) : null,
        ch.note ? h("p", { class: "ag-note" }, ch.note) : null,
        ch.state === "applied" || ch.state === "pending" ? h("button", { class: "ag-goto", onclick: (ev) => { ev.stopPropagation();
          const b = ch.u?.bid || ch.u?.h2 || ch.u?.bids?.[0] || ch.e?.bid; const el = blockByBid(b);
          if (el) { el.scrollIntoView({ behavior: "smooth", block: "center" }); flash(el); } } }, "Belgede göster") : null].filter(Boolean));
  const top = h("div", { class: "ag-c-top" },
    h("span", { class: `ag-dot ${op}` }),
    h("div", { class: "ag-c-txt" },
      h("div", { class: "ag-c-t" }, h("b", {}, secName(ch.sec)), ` ${OPN[op] || op}`),
      ch.reason ? h("div", { class: "ag-c-r" }, ch.reason) : null),
    btns);
  top.addEventListener("click", () => li.classList.toggle("open"));
  li.append(top, diff);
  if (ch.note && ch.state !== "pending") li.classList.add("open");
  return li;
}
function renderHist(highlight) {
  const box = $("#d-hist"); if (!box) return;
  const runs = HIST.runs;
  const total = runs.reduce((n, r) => n + r.changes.filter((c) => c.state === "applied").length, 0);
  $("#d-hist-count").textContent = total ? `${total} değişiklik uygulandı` : "";
  if (!runs.length) {
    box.replaceChildren(h("div", { class: "ag-empty" },
      h("div", { class: "ag-empty-ic" }, svg("hist")),
      h("b", {}, "Henüz değişiklik yok"),
      h("p", {}, "Agent'a bir şey yaptırdığında, değiştirdiği her satır önce ve sonra haliyle burada durur. Beğenmediğini tek dokunuşla geri alırsın.")));
    return;
  }
  box.replaceChildren(...runs.map((run) => {
    const applied = run.changes.filter((c) => c.state === "applied").length;
    const n = run.changes.length;
    const meta = run.running ? "Çalışıyor…" : run.error ? `${fmtWhen(run.at)} · hata` : `${fmtWhen(run.at)} · ${n ? `${n} değişiklik` : "değişiklik yok"}`;
    const head = h("div", { class: "ag-run-h" },
      h("div", { class: "ag-run-ht" }, h("div", { class: "ag-run-t" }, run.instr), h("div", { class: "ag-run-m" }, run.running ? h("span", { class: "spin" }) : null, meta)),
      applied > 1 ? h("button", { class: "pill", onclick: () => undoRun(run) }, "Tümünü geri al")
        : n && !applied && run.changes.every((c) => c.state === "undone") ? h("span", { class: "ag-c-st" }, "Tümü geri alındı") : null);
    const card = h("div", { class: `ag-run${run.running ? " running" : ""}` }, head,
      run.summary ? h("p", { class: "ag-run-s" }, run.summary) : null,
      run.error ? h("p", { class: "ag-run-s err" }, run.error) : null,
      n ? h("ul", { class: "ag-chg" }, ...run.changes.map((ch) => renderChange(ch, run))) : null);
    return card;
  }));
  if (highlight) { const li = $(`#d-hist [data-cid="${highlight}"]`); if (li) { li.classList.add("just"); setTimeout(() => li.classList.remove("just"), 1200); } }
}

/* ---------- Biçim koruma: agent bir şey ekleyince girinti, hizalama ve tarih konumu bozulmasın */
const LOOK_CLS = /^(tech|meta|ind|c|cols|contact)$/;
const lookClasses = (el) => [...el.classList].filter((c) => LOOK_CLS.test(c));
function copyLook(from, to) { lookClasses(from).forEach((c) => to.classList.add(c)); }
const labelOf = (el) => ((el.textContent || "").trim().match(/^([^:]{1,40}):/) || [])[1]?.toLowerCase() || "";
const DATE_TAIL = /\s*((?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|oca|şub|nis|haz|tem|ağu|eyl|eki|kas|ara)[a-zçğıöşü]*\.?\s+)?\d{4}(?:\s*[-–—]\s*(?:(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|oca|şub|nis|haz|tem|ağu|eyl|eki|kas|ara)[a-zçğıöşü]*\.?\s+)?\d{4}|present|current|now|devam|halen|günümüz))?)\s*$/i;
function keepRight(el, oldR) {
  // satırın sonundaki tarihi sağa yaslı kutuya geri koy; yoksa eskisini geri ekle
  const last = el.lastChild;
  const txt = last && last.nodeType === 3 ? last.textContent : (last && last.nodeType === 1 ? last.textContent : "");
  const m = txt.match(DATE_TAIL);
  const r = document.createElement("span"); r.className = "r";
  if (m && m[1]) {
    if (last.nodeType === 3) last.textContent = txt.slice(0, m.index);
    else last.textContent = txt.slice(0, m.index);
    const inner = oldR.firstElementChild && oldR.firstElementChild.tagName === "B" ? document.createElement("b") : null;
    if (inner) { inner.textContent = m[1]; r.append(inner); } else r.textContent = m[1];
  } else r.innerHTML = oldR.innerHTML;
  el.append(r);
}
function matchSectionLook(oldEls, newEls) {
  const flat = (els) => els.flatMap((n) => (n.tagName === "UL" ? [...n.children] : [n]));
  const olds = flat(oldEls), news = flat(newEls);
  for (const el of news) {
    const tag = el.tagName;
    const same = olds.filter((o) => o.tagName === tag);
    if (!same.length) continue;
    const lab = labelOf(el);
    const twin = (lab && same.find((o) => labelOf(o) === lab)) || null;
    if (!lookClasses(el).length) {
      if (twin) copyLook(twin, el);
      else {
        const sigs = new Set(same.map((o) => lookClasses(o).join(" ")));
        if (sigs.size === 1) copyLook(same[0], el);
      }
    }
    if (tag === "H3" && !el.querySelector(":scope > span.r")) {
      const withR = same.find((o) => o.querySelector(":scope > span.r"));
      if (withR) {
        const m = (el.lastChild?.textContent || "").match(DATE_TAIL);
        if (m && m[1]) keepRight(el, withR.querySelector(":scope > span.r"));
      }
    }
  }
}
/* Şablonu düzelt: ana CV'yi şablon kabul eder, kayan girinti/hizalama/boşlukları düzeltir. */
async function fixTemplate(silent = false) {
  let base = null;
  if (deskKey !== "base") {
    try {
      const { html } = await api("/api/cv/base");
      base = document.createElement("div"); base.innerHTML = sanitizeDoc(html);
    } catch (_) { base = null; }
  }
  let n = 0;
  // 1) elle düzenlemenin bıraktığı satır içi stiller, boş bloklar, tuhaf boşluklar
  $$("[style]", cv).forEach((el) => { el.removeAttribute("style"); n++; });
  $$("font", cv).forEach((el) => { el.replaceWith(...el.childNodes); n++; });
  $$("h1,h2,h3,p,li", cv).forEach((el) => {
    if (el.closest(".cv-look,.photo")) return;
    if (!el.textContent.trim() && !el.querySelector("img")) { el.remove(); n++; return; }
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let t = walker.nextNode(); t; t = walker.nextNode()) {
      const v = t.textContent.replace(/\u00a0/g, " ").replace(/[ \t]{2,}/g, " ")
        .replace(/\s*·\s*/g, " · ").replace(/\s+([,;:.])(\s|$)/g, "$1$2");
      if (v !== t.textContent) { t.textContent = v; n++; }
    }
    // satır sonunda/başında kalan ayırıcı (·, |, ,) temizliği
    const first = el.firstChild, last = el.lastChild;
    if (last && last.nodeType === 3 && /\s*[·|,]\s*$/.test(last.textContent)) { last.textContent = last.textContent.replace(/\s*[·|,]\s*$/, ""); n++; }
    if (first && first.nodeType === 3 && /^\s*[·|]\s*/.test(first.textContent)) { first.textContent = first.textContent.replace(/^\s*[·|]\s*/, ""); n++; }
  });
  $$("ul", cv).forEach((ul) => { if (!ul.children.length) { ul.remove(); n++; } });
  // 2) ana CV'deki aynı bölümün biçimini uygula (girinti, ortalama, tarih sağda)
  if (base) {
    const sections = (root) => {
      const map = new Map(); let key = "_top";
      for (const el of root.children) {
        if (el.tagName === "H2") { key = el.textContent.trim().toLowerCase(); map.set(key, []); continue; }
        if (!map.has(key)) map.set(key, []);
        map.get(key).push(el);
      }
      return map;
    };
    const bs = sections(base), cs = sections(cv);
    for (const [key, els] of cs) {
      const tpl = bs.get(key);
      if (!tpl) continue;
      const before = els.map((e) => e.outerHTML).join("");
      // önce yanlış eklenmiş biçim sınıflarını temizle, sonra şablondan uygula
      const flat = (a) => a.flatMap((x) => (x.tagName === "UL" ? [...x.children] : [x]));
      flat(els).forEach((el) => {
        const lab = labelOf(el);
        const twin = flat(tpl).find((o) => o.tagName === el.tagName && lab && labelOf(o) === lab);
        if (twin) { lookClasses(el).forEach((c) => el.classList.remove(c)); copyLook(twin, el); }
      });
      matchSectionLook(tpl, els);
      if (els.map((e) => e.outerHTML).join("") !== before) n++;
    }
    // görünüm ayarları kaybolduysa ana CV'den geri getir
    if (!cv.querySelector(".cv-look") && base.querySelector(".cv-look")) { cv.prepend(base.querySelector(".cv-look").cloneNode()); n++; }
  }
  ensureBids();
  applyDocLook();
  scheduleSave();
  if (!silent) {
    $("#save-state").textContent = n ? `Şablon düzeltildi (${n} düzeltme)` : "Şablon zaten düzgün ✓";
  }
  return n;
}
$("#t-fix")?.addEventListener("click", () => fixTemplate());

const SECTION_P_CLS = /^(tech|meta|ind|c|cols)$/;
function buildSection(html) {
  // ajanın yazdığı bölüm html'ini güvenli bloklara çevirir: h3, p, ul>li (satır içi biçim sanitize ile)
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, "text/html");
  const frag = document.createDocumentFragment();
  let ul = null;
  const block = (tag, src) => {
    const el = document.createElement(tag);
    el.innerHTML = sanitize(src.innerHTML);
    const cls = (src.getAttribute("class") || "").split(/\s+/).filter((c) => SECTION_P_CLS.test(c));
    if (cls.length && tag === "p") el.className = cls.join(" ");
    el.dataset.bid = newBid();
    return el;
  };
  for (const n of doc.body.firstChild.childNodes) {
    if (n.nodeType === 3) { if (n.textContent.trim()) { ul = null; const p = document.createElement("p"); p.textContent = n.textContent.trim(); p.dataset.bid = newBid(); frag.append(p); } continue; }
    if (n.nodeType !== 1) continue;
    const t = n.tagName;
    if (t === "UL" || t === "OL") {
      const list = document.createElement("ul");
      $$(":scope > li", n).forEach((li) => list.append(block("li", li)));
      if (list.children.length) frag.append(list);
      ul = null;
    } else if (t === "LI") {
      if (!ul) { ul = document.createElement("ul"); frag.append(ul); }
      ul.append(block("li", n));
    } else if (t === "H3" || t === "H4") { ul = null; frag.append(block("h3", n)); }
    else if (t === "P" || t === "DIV") { ul = null; frag.append(block("p", n)); }
  }
  return frag;
}

/* ---------- Agent'ı eğitmek: kalıcı kurallar + beğenilmeyen düzenlemelerden öğrenme */
async function loadRules() {
  try { $("#d-rules").value = (await api("/api/cv-rules")).md || ""; } catch (_) {}
}
$("#d-rules-save").addEventListener("click", async () => {
  await api("/api/cv-rules", { method: "PUT", body: { md: $("#d-rules").value } });
  $("#d-rules-state").textContent = "Kaydedildi ✓";
  setTimeout(() => ($("#d-rules-state").textContent = ""), 2500);
});
function sendFeedback(state, kind, card) {
  const id = state.fbId || (state.fbId = Math.random().toString(36).slice(2));
  const plain = (html) => { const d = document.createElement("div"); d.innerHTML = html || ""; return d.textContent.trim(); };
  const body = { id, kind, op: state.e.op, after: plain(state.e.html).slice(0, 600), before: state.before || "", reason: "" };
  api("/api/cv-feedback", { method: "POST", body }).catch(() => {});
  const inp = h("input", { placeholder: "Neden? (isteğe bağlı, agent öğrenir)" });
  const ok = h("button", { class: "small" }, "Gönder");
  const send = () => {
    if (!inp.value.trim()) return;
    api("/api/cv-feedback", { method: "POST", body: { ...body, reason: inp.value.trim() } }).catch(() => {});
    why.replaceChildren(h("span", { class: "muted" }, "Not alındı, agent bir dahakine buna dikkat edecek ✓"));
  };
  ok.addEventListener("click", send);
  inp.addEventListener("keydown", (ev) => { if (ev.key === "Enter") send(); });
  const why = h("div", { class: "why" }, inp, ok);
  card.append(why);
}

/* ============================== Başlangıç */
(async function init() {
  await Promise.all([loadSettings(), loadProfile(), loadRules()]);
  await loadJobs();
})();

/* ---------- Hesap adı (Sena.md başlığından) */
function renderAcct() {
  const m = (PROFILE.md || "").match(/^#\s*(.+)$/m);
  let full = m ? m[1].replace(/[–—|-].*$/, "").trim() : "";
  if (!full || full.split(/\s+/).length > 4) full = PROFILE_NAME() || "Sena";
  $("#acct-nm").textContent = full;
  $("#acct-av").textContent = full.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toLocaleUpperCase("tr");
}
$("#acct").addEventListener("click", () => showTab("profile"));
if (PROFILE.md) renderAcct();

/* ---------- Telefon: QR ile bağlanma + uygulama kabuğu */
async function loadPhone() {
  let ph;
  try { ph = await api("/api/phone"); } catch (_) { $("#phone-panel").classList.add("hidden"); return; }
  if (!ph.url) { $("#phone-panel").classList.add("hidden"); return; } // telefondan açıldıysa bu bölüm gerekmez
  $("#ph-on").checked = ph.on;
  $("#ph-body").classList.toggle("hidden", !ph.on);
  if (ph.on) {
    const qr = qrcode(0, "M"); qr.addData(ph.url); qr.make();
    $("#ph-qr").innerHTML = qr.createSvgTag({ cellSize: 5, margin: 3, scalable: true });
    $("#ph-url").textContent = `Adres: http://${ph.ip}:${ph.port}`;
  }
}
$("#ph-on").addEventListener("change", async (e) => {
  await api("/api/phone", { method: "PUT", body: { on: e.target.checked } }); loadPhone();
});
$("#ph-reset").addEventListener("click", async () => {
  await api("/api/phone", { method: "PUT", body: { reset: true } }); loadPhone();
});
loadPhone();
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
document.addEventListener("pointerdown", (e) => {
  const b = e.target.closest("button, .jc, .doc, .hk, .b-best, .line-row, .chip");
  if (!b) return;
  b.classList.add("pressed");
  const off = () => { b.classList.remove("pressed"); window.removeEventListener("pointerup", off); window.removeEventListener("pointercancel", off); };
  window.addEventListener("pointerup", off); window.addEventListener("pointercancel", off);
});
$$(".file-btn input").forEach((inp) => inp.addEventListener("change", () => {
  const n = inp.closest(".file-btn").querySelector(".fb-n");
  n.textContent = inp.files[0]?.name || n.textContent;
  inp.closest(".file-btn").classList.toggle("has", !!inp.files[0]);
}));

$$("#top-seg button").forEach((b) => b.addEventListener("click", () => {
  TOP_VIEW = b.dataset.v; TOP_ALL = false;
  $$("#top-seg button").forEach((x) => x.classList.toggle("active", x === b));
  renderOverview();
}));

/* ---------- Görünüm (telefonda tema) */
$$("#theme-seg button").forEach((b) => {
  b.classList.toggle("active", b.dataset.v === (window.KARIYER_THEME || "auto"));
  b.addEventListener("click", () => { localStorage.setItem("kariyer_theme", b.dataset.v); location.reload(); });
});

/* Telefonda iki parmakla yakınlaştırmayı engelle (iOS viewport ayarını yok sayabiliyor) */
if (matchMedia("(max-width: 700px)").matches) {
  ["gesturestart", "gesturechange", "gestureend"].forEach((t) => document.addEventListener(t, (e) => e.preventDefault(), { passive: false }));
  document.addEventListener("touchmove", (e) => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
}
