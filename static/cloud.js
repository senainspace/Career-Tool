/* Kariyer – telefon/bulut sürümü.
 * GitHub Pages'te (…github.io) açılınca devreye girer. Arayüz aynı; /api istekleri sunucu yerine
 * gizli "kariyer-veri" deposundaki dosyalara (GitHub API) gider. Yapay zekâ işleri (CV agent'ı, analiz,
 * link ekleme, CV yükleme) GitHub Actions'ta çalışır; Gemini anahtarı orada gizli anahtar olarak durur.
 * Telefonda sadece GitHub erişim anahtarı (token) saklanır, o da yalnızca bu cihazda (localStorage). */
(function () {
  const params = new URLSearchParams(location.search);
  if (!location.hostname.endsWith("github.io") && !params.has("cloud") && !localStorage.getItem("kariyer_cloud_test")) return;

  const GH = window.KARIYER_GH_API || "https://api.github.com";
  const TOKEN_KEY = "kariyer_gh_token", REPO_KEY = "kariyer_gh_repo";
  const DEFAULT_REPO = "senainspace/kariyer-veri";
  let token = localStorage.getItem(TOKEN_KEY) || "";
  let repo = localStorage.getItem(REPO_KEY) || DEFAULT_REPO;

  /* Anahtar kalıcı dursun: localStorage + IndexedDB yedeği, tarayıcıdan kalıcı depolama izni.
   * (iPhone'da ana ekrandaki uygulama ile Safari ayrı depolama kullanır; ana ekrandakine bir kez girmek yeter.) */
  function idb(mode, fn) {
    return new Promise((res) => {
      try {
        const rq = indexedDB.open("kariyer", 1);
        rq.onupgradeneeded = () => rq.result.createObjectStore("kv");
        rq.onsuccess = () => { const tx = rq.result.transaction("kv", mode); const r = fn(tx.objectStore("kv")); tx.oncomplete = () => res(r && r.result); tx.onerror = () => res(null); };
        rq.onerror = () => res(null);
      } catch (_) { res(null); }
    });
  }
  const saveCreds = () => {
    localStorage.setItem(TOKEN_KEY, token); localStorage.setItem(REPO_KEY, repo);
    idb("readwrite", (st) => { st.put(token, TOKEN_KEY); st.put(repo, REPO_KEY); });
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  };
  const clearCreds = () => { localStorage.removeItem(TOKEN_KEY); idb("readwrite", (st) => st.delete(TOKEN_KEY)); };
  let readyResolve;
  const ready = new Promise((r) => (readyResolve = r));
  document.documentElement.classList.add("cloud");

  /* ---------------- GitHub yardımcıları */
  class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
  async function gh(path, { method = "GET", body, raw = false } = {}) {
    const headers = { Authorization: `Bearer ${token}`, Accept: raw ? "application/vnd.github.raw+json" : "application/vnd.github+json" };
    if (body) headers["Content-Type"] = "application/json";
    let r;
    try {
      r = await fetch(GH + path, { method, headers, cache: "no-store", body: body ? JSON.stringify(body) : undefined });
    } catch (_) { throw new HttpError(0, "İnternet bağlantısı yok gibi. Bağlanınca tekrar dene."); }
    if (r.status === 401) {
      // tek bir hatalı yanıtla anahtarı isteme: GitHub'a bir kez daha sor
      const again = await fetch(GH + "/user", { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" }).catch(() => null);
      if (again && again.status === 401) askToken("Erişim anahtarının süresi dolmuş ya da GitHub'dan silinmiş. Yenisini yapıştır.");
      throw new HttpError(401, "GitHub şu an isteği kabul etmedi, biraz sonra tekrar dene.");
    }
    if (!r.ok) {
      const t = await r.text().catch(() => "");
      let m = ""; try { m = JSON.parse(t).message || ""; } catch (_) {}
      throw new HttpError(r.status, m || `GitHub hatası ${r.status}`);
    }
    if (r.status === 204) return null;
    return raw ? r.text() : r.json();
  }
  const enc = (p) => p.split("/").map(encodeURIComponent).join("/");
  const cpath = (p) => `/repos/${repo}/contents/data/${enc(p)}`;
  async function readText(p) {
    try { return await gh(cpath(p) + "?ref=main", { raw: true }); }
    catch (e) { if (e.status === 404) return null; throw e; }
  }
  async function readJSON(p, def) {
    const t = await readText(p);
    if (t == null || !t.trim()) return def;
    try { return JSON.parse(t); } catch (_) { return def; }
  }
  async function shaOf(p) {
    try { return (await gh(cpath(p) + "?ref=main")).sha; } catch (e) { if (e.status === 404) return null; throw e; }
  }
  function b64(str) {
    const bytes = typeof str === "string" ? new TextEncoder().encode(str) : str;
    let s = "";
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }
  async function writeFile(p, content, msg) {
    for (let i = 0; i < 4; i++) {
      const sha = await shaOf(p);
      try {
        return await gh(cpath(p), { method: "PUT", body: { message: msg || `telefon: ${p}`, content: b64(content), branch: "main", ...(sha ? { sha } : {}) } });
      } catch (e) { if (e.status !== 409 && e.status !== 422 || i === 3) throw e; await sleep(800 * (i + 1)); }
    }
  }
  async function deleteFile(p, msg) {
    const sha = await shaOf(p);
    if (sha) await gh(cpath(p), { method: "DELETE", body: { message: msg || `telefon: ${p} silindi`, sha, branch: "main" } });
  }
  /* Oku-değiştir-yaz; araya başka yazma girerse baştan */
  async function updateJSON(p, def, fn, msg) {
    for (let i = 0; i < 4; i++) {
      let sha = null, data = def;
      try {
        const meta = await gh(cpath(p) + "?ref=main");
        sha = meta.sha;
        data = JSON.parse(await gh(cpath(p) + "?ref=main", { raw: true }) || "null") ?? def;
      } catch (e) { if (e.status !== 404) throw e; }
      const out = fn(JSON.parse(JSON.stringify(data))) ?? data;
      try {
        await gh(cpath(p), { method: "PUT", body: { message: msg || `telefon: ${p}`, content: b64(JSON.stringify(out, null, 1)), branch: "main", ...(sha ? { sha } : {}) } });
        return out;
      } catch (e) { if (e.status !== 409 && e.status !== 422 || i === 3) throw e; await sleep(700 * (i + 1)); }
    }
  }
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function dispatch(workflow, inputs) {
    await gh(`/repos/${repo}/actions/workflows/${workflow}/dispatches`, { method: "POST", body: { ref: "main", inputs } });
  }

  /* ---------------- Önbellek */
  let JOBS = null, JOBS_AT = 0, FULL = null, PHONE = null;
  async function phone() { if (!PHONE) PHONE = await readJSON("telefon.json", {}); return PHONE; }
  async function setPhone(fn, msg) { PHONE = await updateJSON("telefon.json", {}, (d) => { fn(d); return d; }, msg); return PHONE; }
  async function jobsList(force) {
    if (!JOBS || force || Date.now() - JOBS_AT > 60000) {
      const [list, ph] = await Promise.all([readJSON("jobs_list.json", []), readJSON("telefon.json", {})]);
      PHONE = ph;
      JOBS = list; JOBS_AT = Date.now();
    }
    const marks = (PHONE && PHONE.jobs) || {};
    return JOBS.filter((j) => !(marks[j.id] || {}).deleted).map((j) => {
      const m = marks[j.id] || {};
      const o = { ...j };
      for (const k of ["status", "starred", "notes", "keep"]) if (k in m) o[k] = m[k];
      return o;
    });
  }

  /* ---------------- Görevler (GitHub Actions) */
  const TASKS = {};
  function rid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  async function startTask(kind, body) {
    const id = rid();
    const t = { id, kind, start: Date.now(), log: ["☁️ İstek gönderiliyor…"], lastCheck: 0, done: null };
    TASKS[id] = t;
    await writeFile(`istekler/${id}.json`, JSON.stringify({ kind, body, t: Date.now() }), `telefon: ${kind} isteği`);
    await dispatch("task.yml", { rid: id });
    t.log.push("⏳ GitHub'da sunucu hazırlanıyor (genelde 30-60 sn)…");
    return { task: id };
  }
  const WAIT_MSGS = ["🤖 Yapay zekâ çalışıyor…", "⏳ Hâlâ çalışıyor, birazdan biter…", "⏳ Biraz uzun sürdü; Gemini yoğun olabilir…"];
  async function taskStatus(id) {
    const t = TASKS[id];
    if (!t) throw new Error("Görev bulunamadı");
    if (t.done) return t.done;
    const el = (Date.now() - t.start) / 1000;
    const want = Math.min(WAIT_MSGS.length, Math.floor(el / 40));
    while (t.log.length - 2 < want) t.log.push(WAIT_MSGS[t.log.length - 2]);
    if (Date.now() - t.lastCheck > 4000) {
      t.lastCheck = Date.now();
      const res = await readJSON(`sonuc/${id}.json`, null).catch(() => null);
      if (res) {
        t.done = { ...res, log: [...t.log, ...(res.log || [])] };
        JOBS_AT = 0; FULL = null;
        return t.done;
      }
      if (el > 900) { t.done = { status: "error", log: t.log, error: "İş 15 dakikada bitmedi. GitHub'da Actions sekmesine bakabilirsin." }; return t.done; }
    }
    return { status: "running", log: t.log };
  }

  /* ---------------- Tarama durumu */
  let AUTO = null, AUTO_AT = 0, RUN_AT = 0, RUNNING = false, KICKED = 0;
  async function autoStatus() {
    const now = Date.now();
    if (!AUTO || now - AUTO_AT > 30000) { AUTO = await readJSON("durum.json", {}); AUTO_AT = now; }
    if (now - RUN_AT > (RUNNING || now - KICKED < 120000 ? 10000 : 45000)) {
      RUN_AT = now;
      try {
        const r = await gh(`/repos/${repo}/actions/workflows/scan.yml/runs?per_page=1`);
        const run = (r.workflow_runs || [])[0];
        const was = RUNNING;
        RUNNING = !!run && run.status !== "completed";
        if (was && !RUNNING) { AUTO_AT = 0; JOBS_AT = 0; AUTO = await readJSON("durum.json", {}); }
      } catch (_) {}
    }
    const ph = PHONE || {};
    const running = RUNNING || now - KICKED < 60000;
    return {
      enabled: ((ph.auto || {}).enabled ?? AUTO.enabled ?? true), running,
      last_run: AUTO.last_run || 0, next_run: AUTO.next_run || 0, note: AUTO.note || "",
      queue: AUTO.queue || 0, quota_reset: AUTO.quota_reset || now / 1000,
      log: running ? ["☁️ Tarama GitHub'da sürüyor; bitince ilanlar kendiliğinden gelir."] : (AUTO.log || []),
      error: AUTO.error || null, task_status: running ? "running" : "done", autostart: false,
    };
  }

  /* ---------------- /api yönlendirici */
  const SETTINGS = { provider: "gemini", gemini_model: "", claude_model: "", demo: false, has_gemini_key: true, has_claude_key: false };
  async function route(path, opts) {
    const method = (opts.method || "GET").toUpperCase();
    const body = opts.body;
    const u = new URL(path, location.origin);
    const p = u.pathname.replace(/^.*?\/api\//, "/api/");
    let m;
    if (p === "/api/settings") return SETTINGS;
    if (p === "/api/models") return { models: [] };
    if (p === "/api/phone") throw new Error("Bulut sürümünde yok");
    if (p === "/api/profile") {
      if (method === "PUT") { await writeFile("Sena.md", body.md || "", "telefon: profil"); return { ok: true }; }
      return { md: (await readText("Sena.md")) || "" };
    }
    if (p === "/api/jobs" && method === "GET") return jobsList(false);
    if (p === "/api/jobs/manual") return startTask("manual", body);
    if ((m = p.match(/^\/api\/jobs\/([^/]+)\/analyze$/))) return startTask("analyze", { job_id: decodeURIComponent(m[1]) });
    if ((m = p.match(/^\/api\/jobs\/([^/]+)$/))) {
      const id = decodeURIComponent(m[1]);
      if (method === "PATCH") {
        await setPhone((d) => { d.jobs = d.jobs || {}; const x = (d.jobs[id] = d.jobs[id] || {});
          for (const k of ["status", "notes", "starred", "keep"]) if (k in body) x[k] = body[k]; }, "telefon: ilan durumu");
        return (await jobsList(false)).find((j) => j.id === id) || {};
      }
      if (method === "DELETE") {
        await setPhone((d) => { d.jobs = d.jobs || {}; (d.jobs[id] = d.jobs[id] || {}).deleted = true; }, "telefon: ilan silindi");
        return { ok: true };
      }
      const j = (await jobsList(false)).find((x) => x.id === id);
      if (!j) throw new Error("İlan bulunamadı");
      if (!FULL) FULL = await readJSON("jobs.json", {}).catch(() => ({}));
      return { ...j, page_text: ((FULL[id] || {}).page_text || "").slice(0, 15000) };
    }
    if (p === "/api/auto" && method === "GET") return autoStatus();
    if (p === "/api/auto/run") { await dispatch("scan.yml", { manual: "true" }); KICKED = Date.now(); RUN_AT = 0; return { task: null }; }
    if (p === "/api/auto" && method === "PUT") {
      if ("enabled" in body) await setPhone((d) => { d.auto = { ...(d.auto || {}), enabled: !!body.enabled }; }, "telefon: otomatik tarama");
      if (body.autostart) throw new Error("Bu ayar sadece bilgisayardaki uygulamada var.");
      return autoStatus();
    }
    if (p === "/api/search") { await dispatch("scan.yml", { manual: "true" }); KICKED = Date.now(); return { task: null }; }
    if ((m = p.match(/^\/api\/tasks\/(.+)$/))) return taskStatus(decodeURIComponent(m[1]));
    if (p === "/api/cvs") {
      let list = [];
      try { list = await gh(`/repos/${repo}/contents/data/cvs?ref=main`); } catch (e) { if (e.status !== 404) throw e; }
      const mt = (PHONE || (await phone())).cv_mtime || {};
      return list.filter((f) => f.name.endsWith(".html"))
        .map((f) => ({ key: f.name.slice(0, -5), mtime: mt[f.name.slice(0, -5)] || 0 }))
        .sort((a, b) => b.mtime - a.mtime);
    }
    if (p === "/api/cv/import") {
      const f = body instanceof FormData ? body.get("file") : null;
      if (!f) throw new Error("Dosya seçilmedi");
      if (f.size > 8_000_000) throw new Error("Dosya çok büyük (en çok 8 MB).");
      const data = b64(new Uint8Array(await f.arrayBuffer()));
      return startTask("import", { filename: f.name, data });
    }
    if ((m = p.match(/^\/api\/cv\/([^/]+)\/reset$/))) {
      const key = decodeURIComponent(m[1]);
      if (key !== "base") await deleteFile(`cvs/${key}.html`, "telefon: CV sıfırlandı");
      return { html: (await readText("cvs/base.html")) || "" };
    }
    if ((m = p.match(/^\/api\/cv\/([^/]+)$/))) {
      const key = decodeURIComponent(m[1]).replace(/[^\w-]/g, "") || "base";
      if (method === "PUT") {
        await writeFile(`cvs/${key}.html`, body.html || "", "telefon: CV kaydedildi");
        setPhone((d) => { d.cv_mtime = { ...(d.cv_mtime || {}), [key]: Date.now() / 1000 }; }).catch(() => {});
        return { ok: true };
      }
      const own = await readText(`cvs/${key}.html`);
      if (own != null) return { html: own, own: true };
      return { html: (await readText("cvs/base.html")) || "", own: false };
    }
    if ((m = p.match(/^\/api\/cv-history\/([^/]+)$/))) {
      const key = decodeURIComponent(m[1]).replace(/[^\w-]/g, "") || "base";
      if (method === "PUT") {
        await writeFile(`cv_gecmis/${key}.json`, JSON.stringify({ runs: (body.runs || []).slice(0, 20) }), "telefon: CV değişiklik geçmişi");
        return { ok: true };
      }
      return (await readJSON(`cv_gecmis/${key}.json`, { runs: [] }).catch(() => ({ runs: [] }))) || { runs: [] };
    }
    if (p === "/api/cv-rules") {
      if (method === "PUT") { await writeFile("cv_kurallarim.md", (body.md || "").trim() + "\n", "telefon: kurallar"); return { ok: true }; }
      return { md: (await readText("cv_kurallarim.md")) || "" };
    }
    if (p === "/api/cv-rules/add") {
      const rule = (body.rule || "").replace(/\s+/g, " ").trim();
      let md = ((await readText("cv_kurallarim.md")) || "").trimEnd();
      if (rule && !md.includes(rule)) { md += `\n- ${rule}\n`; await writeFile("cv_kurallarim.md", md, "telefon: kural eklendi"); }
      return { md };
    }
    if (p === "/api/cv-feedback") {
      const item = {};
      for (const k of ["id", "kind", "op", "reason", "before", "after", "note"]) item[k] = String(body[k] || "").slice(0, 1500);
      const d = new Date(); item.at = d.toISOString().slice(0, 16).replace("T", " ");
      await updateJSON("cv_geri_bildirim.json", [], (fb) => [...fb.filter((x) => x.id !== item.id), item].slice(-25), "telefon: geri bildirim");
      return { ok: true };
    }
    if (p === "/api/tailor") return startTask("tailor", body);
    throw new Error(`Bu işlem telefonda yok: ${p}`);
  }

  /* ---------------- Bağlantı ekranı ve ayarlar */
  function el(tag, attrs = {}, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    for (const k of kids) e.append(k);
    return e;
  }
  function askToken(msg) {
    if (document.getElementById("gh-setup")) return;
    const inp = el("input", { type: "password", id: "gh-tok", placeholder: "github_pat_…", autocomplete: "off", autocapitalize: "off", spellcheck: "false" });
    const rep = el("input", { id: "gh-repo", value: repo, autocapitalize: "off", spellcheck: "false" });
    const err = el("p", { class: "gs-err" }, msg || "");
    const btn = el("button", { class: "primary", type: "button" }, "Bağlan");
    const box = el("div", { class: "gh-setup", id: "gh-setup" },
      el("div", { class: "gs-card" },
        el("img", { src: "static/icons/icon-192.png", alt: "", class: "gs-logo" }),
        el("h1", {}, "Kariyer'e hoş geldin"),
        el("p", { class: "gs-sub" }, "Bu telefonu verilerinin durduğu gizli GitHub deposuna bağla. Bunu bir kez yapman yeterli."),
        el("label", {}, "GitHub erişim anahtarı", inp),
        el("details", {}, el("summary", {}, "Depo"), el("label", {}, "Veri deposu", rep)),
        err, btn,
        el("p", { class: "gs-note" }, "Anahtar sadece bu telefonda saklanır. Kaybedersen GitHub'dan silip yenisini oluşturabilirsin.")));
    document.body.append(box);
    btn.addEventListener("click", async () => {
      const t = inp.value.trim(), r = rep.value.trim().replace(/^https:\/\/github.com\//, "").replace(/\/$/, "");
      if (!t) { err.textContent = "Anahtarı yapıştır."; return; }
      btn.disabled = true; btn.textContent = "Kontrol ediliyor…"; err.textContent = "";
      const old = [token, repo]; token = t; repo = r;
      try {
        const info = await gh(`/repos/${repo}`);
        if (!info.private) throw new Error("Bu depo herkese açık. Verilerin için gizli (private) depo kullan.");
        await gh(`/repos/${repo}/contents/data/jobs_list.json?ref=main`).catch((e) => { if (e.status !== 404) throw e; });
        saveCreds();
        box.remove(); readyResolve();
      } catch (e) {
        [token, repo] = old;
        err.textContent = e.status === 404 ? "Depo bulunamadı. Anahtara bu depoya erişim verdiğinden emin ol." : e.message;
        btn.disabled = false; btn.textContent = "Bağlan";
      }
    });
  }
  function settingsPanel() {
    const tab = document.getElementById("tab-settings");
    if (!tab) return;
    const ai = tab.querySelector(".panel");
    if (ai) ai.classList.add("hidden");
    const ac = document.getElementById("a-autostart");
    if (ac) ac.closest("label").classList.add("hidden");
    const out = el("button", { type: "button" }, "Bu telefonun bağlantısını kaldır");
    out.addEventListener("click", () => {
      if (!confirm("Bu telefondaki GitHub anahtarı silinsin mi? Sonra tekrar yapıştırman gerekir.")) return;
      clearCreds(); setTimeout(() => location.reload(), 300);
    });
    const panel = el("div", { class: "panel narrow" },
      el("h2", {}, "Bulut bağlantısı"),
      el("p", { class: "muted" }, "Kariyer bu telefonda bilgisayarın kapalıyken de çalışır. İlanlar 3 saatte bir GitHub'da taranır, CV agent'ı ve analizler de orada yapılır. Gemini anahtarın GitHub'da gizli anahtar olarak durur, telefonda saklanmaz."),
      el("p", { class: "muted small" }, `Veri deposu: ${repo}`),
      el("p", { class: "muted small" }, "Agent ve analiz istekleri GitHub'da sunucu açıldığı için yaklaşık 1 dakika sürer."),
      out);
    tab.prepend(panel);
    panel.after(pushPanel());
  }

  /* ---------------- Bildirimler (Web Push) */
  function u8(b64) {
    const pad = "=".repeat((4 - (b64.length % 4)) % 4);
    const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
    return Uint8Array.from(raw, (c) => c.charCodeAt(0));
  }
  function pushPanel() {
    const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
    const standalone = navigator.standalone || matchMedia("(display-mode: standalone)").matches;
    const sw = el("input", { type: "checkbox", id: "push-on" });
    const cNew = el("input", { type: "checkbox", id: "push-new" });
    const cRem = el("input", { type: "checkbox", id: "push-rem" });
    const note = el("p", { class: "muted small" });
    const test = el("button", { type: "button" }, "Deneme bildirimi gönder");
    const opts = el("div", { class: "push-opts" },
      el("label", { class: "check" }, cNew, " Uygun yeni ilan bulununca (tarama başına bir özet)"),
      el("label", { class: "check" }, cRem, " CV'sini düzenlemediğim uygun ilanları hatırlat (günde en fazla bir kez)"),
      test);
    const sr = el("label", { class: "switch-row" }, el("span", {}, el("b", {}, "Telefona bildirim"),
      el("small", {}, "Bildirime dokununca ilgili ilan açılır.")), el("span", { class: "sw" }, sw, el("i")));
    const panel = el("div", { class: "panel narrow" }, el("h2", {}, "Bildirimler"), sr, opts, note);
    const say = (t) => { note.textContent = t; };
    async function reg() { return navigator.serviceWorker.ready; }
    async function refresh() {
      if (!supported) { sw.disabled = true; opts.classList.add("hidden"); say("Bu tarayıcı bildirim desteklemiyor. iPhone'da iOS 16.4 ya da sonrası gerekir."); return; }
      if (!standalone && /iPhone|iPad/.test(navigator.userAgent)) say("iPhone'da bildirimler için uygulamayı ana ekrandan açman gerekir (Paylaş > Ana Ekrana Ekle).");
      await ready;
      const ph = await phone();
      const r = await reg();
      const sub = await r.pushManager.getSubscription();
      const mine = !!sub && (ph.push_subs || []).some((x) => x.endpoint === sub.endpoint);
      sw.checked = mine && Notification.permission === "granted" && (ph.push || {}).enabled !== false;
      cNew.checked = (ph.push || {}).new !== false;
      cRem.checked = (ph.push || {}).remind !== false;
      opts.classList.toggle("hidden", !sw.checked);
    }
    sw.addEventListener("change", async () => {
      if (sw.checked) {
        const perm = await Notification.requestPermission();
        if (perm !== "granted") { sw.checked = false; say("Bildirim izni verilmedi. iPhone Ayarlar > Bildirimler > Kariyer'den açabilirsin."); return; }
        try {
          say("Açılıyor…");
          const key = (await readJSON("bildirim.json", {})).vapid_public;
          if (!key) throw new Error("Bildirim anahtarı henüz hazır değil, ilk taramadan sonra tekrar dene.");
          const r = await reg();
          const sub = (await r.pushManager.getSubscription()) || await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: u8(key) });
          const js = sub.toJSON();
          await setPhone((d) => {
            d.push_subs = [...(d.push_subs || []).filter((x) => x.endpoint !== js.endpoint), { endpoint: js.endpoint, keys: js.keys, added: Date.now() }];
            d.push = { new: true, remind: true, ...(d.push || {}), enabled: true };
          }, "telefon: bildirimler açıldı");
          say("Bildirimler açık. Yeni uygun ilan bulununca haber vereceğim.");
        } catch (e) { sw.checked = false; say(e.message || "Bildirim açılamadı."); }
      } else {
        try {
          const r = await reg(); const sub = await r.pushManager.getSubscription();
          const ep = sub && sub.endpoint; if (sub) await sub.unsubscribe();
          await setPhone((d) => { d.push_subs = (d.push_subs || []).filter((x) => x.endpoint !== ep); }, "telefon: bildirimler kapatıldı");
          say("Bildirimler kapalı.");
        } catch (e) { say(e.message); }
      }
      opts.classList.toggle("hidden", !sw.checked);
    });
    for (const [c, k] of [[cNew, "new"], [cRem, "remind"]])
      c.addEventListener("change", () => setPhone((d) => { d.push = { ...(d.push || {}), [k]: c.checked }; }, "telefon: bildirim tercihi").catch((e) => say(e.message)));
    test.addEventListener("click", async () => {
      const r = await reg();
      r.showNotification("Kariyer", { body: "Bildirimler çalışıyor. Uygun ilan bulununca böyle haber vereceğim.", icon: "static/icons/icon-192.png", data: { url: "./" } });
    });
    refresh().catch(() => {});
    return panel;
  }

  window.CLOUD = {
    async api(path, opts = {}) { await ready; return route(path, opts); },
    logo(j) { return j.logo_src || ""; },
  };
  settingsPanel();
  (async () => {
    if (!token) {  // localStorage silinmişse IndexedDB yedeğinden geri getir
      const [t, r] = await Promise.all([idb("readonly", (st) => st.get(TOKEN_KEY)), idb("readonly", (st) => st.get(REPO_KEY))]);
      if (t) { token = t; repo = r || repo; localStorage.setItem(TOKEN_KEY, token); localStorage.setItem(REPO_KEY, repo); }
    }
    if (token) { readyResolve(); if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); idb("readwrite", (st) => { st.put(token, TOKEN_KEY); st.put(repo, REPO_KEY); }); }
    else if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => askToken());
    else askToken();
  })();
})();
