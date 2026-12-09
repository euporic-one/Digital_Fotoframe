// Anzeige-Seite fürs iPad: im Ruhezustand komplett schwarz.
// Kommt eine neue Sendung (Realtime oder Abfrage alle 60 s), läuft die Diashow,
// danach wieder schwarz.
import { supabase, configOk, configHint, BUCKET } from "./supa.js?v=2";

// ---- Einstellungen ---------------------------------------------------
const POLL_SECONDS = 60;            // Sicherheitsnetz, falls Realtime mal hängt
const SIGNED_URL_SECONDS = 4 * 3600;
const RESIGN_AFTER_MS = 2 * 3600 * 1000;
const LOAD_TIMEOUT_MS = 30000;
const RELOAD_AFTER_IDLE_HOURS = 12; // Seite ab und zu neu laden (Safari-Speicher)
const FINISHED_KEY = "fotoframe-finished";

// ---- DOM -------------------------------------------------------------
const $ = (id) => document.getElementById(id);
const layers = [$("layerA"), $("layerB")];
let activeLayer = 0;

let user = null;
let channel = null;
let current = null;      // { show, token, endAt, cancel }
let lastCheck = null;
let realtimeStatus = "–";
const startedAt = Date.now();

// ---- Start -----------------------------------------------------------
init();

async function init() {
  if (!configOk) {
    $("configWarn").textContent = configHint();
    $("configWarn").hidden = false;
    $("loginForm").hidden = true;
    $("login").hidden = false;
    return;
  }
  const { data } = await supabase.auth.getSession();
  setUser(data.session?.user ?? null);
  supabase.auth.onAuthStateChange((evt, session) => {
    if (evt === "TOKEN_REFRESHED" && channel) supabase.realtime.setAuth(session?.access_token);
    setUser(session?.user ?? null);
  });

  setInterval(() => { if (user) checkLatest(); }, POLL_SECONDS * 1000);
  setInterval(maybeReload, 10 * 60 * 1000);
  window.addEventListener("online", () => user && (subscribe(), checkLatest()));
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && user) { subscribe(); checkLatest(); requestWakeLock(); }
  });
}

function setUser(u) {
  const changed = (u?.id || null) !== (user?.id || null);
  user = u;
  $("login").hidden = !!u;
  if (!changed) return;
  if (u) {
    subscribe();
    checkLatest();
    showHint();
  } else {
    stopShow();
    if (channel) { supabase.removeChannel(channel); channel = null; }
  }
}

$("loginForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("loginMsg").textContent = "Melde an …";
  const { error } = await supabase.auth.signInWithPassword({
    email: $("email").value.trim(), password: $("password").value,
  });
  $("loginMsg").textContent = error ? "Fehler: " + error.message : "";
});

// ---- Realtime + Abfrage ----------------------------------------------
function subscribe() {
  if (channel) supabase.removeChannel(channel);
  channel = supabase
    .channel("shows-display")
    .on("postgres_changes", { event: "*", schema: "public", table: "shows" }, (payload) => {
      if (payload.eventType === "DELETE") {
        if (current && payload.old?.id === current.show.id) stopShow();
        return;
      }
      handleShow(payload.new);
    })
    .subscribe((status) => {
      realtimeStatus = status;
      if (status === "SUBSCRIBED") checkLatest(); // nichts verpassen, was während der Verbindung kam
    });
}

async function checkLatest() {
  const { data, error } = await supabase
    .from("shows").select("*").order("created_at", { ascending: false }).limit(1);
  lastCheck = { at: new Date(), error: error?.message };
  if (error) return;
  const latest = data[0];
  if (!latest) { if (current) stopShow(); return; }
  if (current && current.show.id !== latest.id &&
      new Date(latest.created_at) < new Date(current.show.created_at)) return;
  handleShow(latest);
}

function handleShow(show) {
  if (!show) return;
  if (current && current.show.id === show.id) {
    if (show.stopped_at) finishShow();
    return;
  }
  // Ältere Sendungen ignorieren, wenn gerade eine neuere läuft
  if (current && new Date(show.created_at) < new Date(current.show.created_at)) return;
  if (!shouldPlay(show)) return;
  playShow(show);
}

function shouldPlay(show) {
  if (show.stopped_at) return false;
  if (getFinished().includes(show.id)) return false;
  if (!Array.isArray(show.items) || !show.items.length) return false;
  return show.total_minutes === 0 || endOf(show) > Date.now();
}
function endOf(show) { return new Date(show.created_at).getTime() + show.total_minutes * 60000; }

// ---- Diashow ---------------------------------------------------------
async function playShow(show) {
  stopShow();
  const token = {};
  current = { show, token, endAt: show.total_minutes ? endOf(show) : null, cancel: null };
  const alive = () => current && current.token === token;
  const timeLeft = () => (current.endAt ? current.endAt - Date.now() : Infinity);

  let urls = await signUrls(show.items);
  let signedAt = Date.now();
  if (!alive()) return;

  const n = show.items.length;
  let i = 0;
  let shownPath = null;
  while (alive() && timeLeft() > 0) {
    const item = show.items[i % n];
    if (Date.now() - signedAt > RESIGN_AFTER_MS) { urls = await signUrls(show.items); signedAt = Date.now(); }
    if (!Object.keys(urls).length) {      // z. B. WLAN kurz weg: gleich nochmal versuchen
      await wait(Math.min(15000, timeLeft()), token);
      if (alive()) { urls = await signUrls(show.items); signedAt = Date.now(); }
      continue;
    }
    const url = urls[item.path];
    if (!url) { i++; continue; }

    if (item.type === "video") {
      await playVideo(url, show.fit, token, timeLeft);
      shownPath = null;
    } else {
      if (shownPath !== item.path) {       // ein einzelnes Bild nicht ständig neu einblenden
        const ok = await showImage(url, show.fit, token);
        if (ok) shownPath = item.path;
      }
      await wait(Math.min(show.image_seconds * 1000, timeLeft()), token);
    }
    i++;
  }
  if (alive()) finishShow();
}

function finishShow() {
  if (!current) return;
  const f = getFinished().filter((id) => id !== current.show.id);
  f.push(current.show.id);
  localStorage.setItem(FINISHED_KEY, JSON.stringify(f.slice(-100)));
  stopShow();
}

function stopShow() {
  if (current?.cancel) current.cancel();
  current = null;
  // sanft auf Schwarz ausblenden
  layers.forEach((l) => l.classList.remove("visible"));
  setTimeout(() => {
    if (current) return;
    layers.forEach(clearLayer);
  }, 1500);
}

function getFinished() {
  try { return JSON.parse(localStorage.getItem(FINISHED_KEY) || "[]"); } catch { return []; }
}

async function signUrls(items) {
  const paths = [...new Set(items.map((it) => it.path))];
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrls(paths, SIGNED_URL_SECONDS);
  const urls = {};
  if (error) { console.warn(error); return urls; }
  for (const d of data) if (d.signedUrl) urls[d.path] = d.signedUrl;
  return urls;
}

// Bild in die verdeckte Ebene laden und dann überblenden.
async function showImage(url, fit, token) {
  const img = new Image();
  img.decoding = "async";
  img.src = url;
  try {
    await withTimeout(img.decode(), LOAD_TIMEOUT_MS);
  } catch (e) {
    console.warn("Bild konnte nicht geladen werden", e);
    return false;
  }
  if (!current || current.token !== token) return false;
  swapIn(img, fit);
  return true;
}

function playVideo(url, fit, token, timeLeft) {
  return new Promise((resolve) => {
    const v = document.createElement("video");
    v.muted = true;                // iPad spielt ohne Antippen nur stumm automatisch ab
    v.playsInline = true;
    v.setAttribute("playsinline", "");
    v.setAttribute("webkit-playsinline", "");
    v.preload = "auto";
    v.src = url;

    let done = false;
    let maxTimer = null;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(loadTimer); clearTimeout(maxTimer);
      if (current && current.token === token) current.cancel = null;
      resolve();
    };
    const loadTimer = setTimeout(finish, LOAD_TIMEOUT_MS);
    if (current) current.cancel = () => { v.pause(); finish(); };

    v.addEventListener("ended", finish);
    v.addEventListener("error", () => { console.warn("Video-Fehler", v.error); finish(); });
    v.addEventListener("canplay", () => {
      clearTimeout(loadTimer);
      if (!current || current.token !== token) return finish();
      swapIn(v, fit);
      v.play().catch((e) => { console.warn(e); finish(); });
      const left = timeLeft();
      if (Number.isFinite(left)) maxTimer = setTimeout(finish, Math.max(0, left));
    }, { once: true });
    v.load();
  });
}

function swapIn(el, fit) {
  const next = 1 - activeLayer;
  const nextLayer = layers[next], oldLayer = layers[activeLayer];
  clearLayer(nextLayer);
  nextLayer.classList.toggle("cover", fit === "cover");
  nextLayer.appendChild(el);
  // Reflow erzwingen, damit die Überblendung sicher startet
  void nextLayer.offsetWidth;
  nextLayer.classList.add("visible");
  oldLayer.classList.remove("visible");
  activeLayer = next;
  setTimeout(() => { if (!oldLayer.classList.contains("visible")) clearLayer(oldLayer); }, 1500);
}

function clearLayer(layer) {
  for (const el of layer.querySelectorAll("video")) {
    el.pause(); el.removeAttribute("src"); el.load(); // Videospeicher freigeben
  }
  layer.innerHTML = "";
}

function wait(ms, token) {
  return new Promise((resolve) => {
    if (ms <= 0) return resolve();
    const t = setTimeout(done, ms);
    function done() { clearTimeout(t); if (current && current.token === token) current.cancel = null; resolve(); }
    if (current && current.token === token) current.cancel = done;
  });
}

function withTimeout(p, ms) {
  return Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error("Timeout")), ms))]);
}

// ---- Wach bleiben, Vollbild, Status ------------------------------------
let wakeLock = null;
async function requestWakeLock() {
  try {
    if ("wakeLock" in navigator && !wakeLock) {
      wakeLock = await navigator.wakeLock.request("screen");
      wakeLock.addEventListener("release", () => { wakeLock = null; });
    }
  } catch { /* nicht schlimm: Auto-Sperre am iPad auf "Nie" stellen */ }
}

function requestFullscreen() {
  const el = document.documentElement;
  const fn = el.requestFullscreen || el.webkitRequestFullscreen;
  if (fn && !(document.fullscreenElement || document.webkitFullscreenElement)) {
    try { const r = fn.call(el); if (r && r.catch) r.catch(() => {}); } catch {}
  }
}

function showHint() {
  const standalone = window.navigator.standalone || matchMedia("(display-mode: standalone)").matches;
  if (standalone) return;
  $("hint").hidden = false;
  setTimeout(() => { $("hint").hidden = true; }, 15000);
}

let statusTimer = null;
document.addEventListener("click", (e) => {
  if (!user || e.target.closest("#login")) return;
  if (e.target.closest(".statusBtns")) return;
  $("hint").hidden = true;
  requestFullscreen();
  requestWakeLock();
  showStatus();
});

function showStatus() {
  const rt = realtimeStatus === "SUBSCRIBED" ? "Live-Verbindung ✓" : "Live-Verbindung: " + realtimeStatus;
  const chk = lastCheck
    ? (lastCheck.error ? "Fehler: " + lastCheck.error : "zuletzt geprüft " + lastCheck.at.toLocaleTimeString("de-DE"))
    : "noch nicht geprüft";
  const what = current
    ? `Zeigt: ${current.show.title || "Diashow"}${current.endAt ? " bis " + new Date(current.endAt).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" }) : ""}`
    : "Wartet auf neue Bilder";
  $("statusText").textContent = `${what} · ${rt} · ${chk}`;
  $("status").hidden = false;
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => { $("status").hidden = true; }, 5000);
}

$("reloadBtn").addEventListener("click", () => location.reload());
$("logoutBtn").addEventListener("click", async () => {
  if (confirm("Rahmen wirklich abmelden?")) { await supabase.auth.signOut(); $("status").hidden = true; }
});

function maybeReload() {
  if (current) return; // nie mitten in einer Diashow
  if (Date.now() - startedAt > RELOAD_AFTER_IDLE_HOURS * 3600 * 1000 && navigator.onLine) location.reload();
}
