// Sender-App (Handy): Fotos/Videos auswählen, verkleinern, hochladen, Sendung anlegen.
import { supabase, configOk, configHint, BUCKET } from "./supa.js?v=3";

// ---- Einstellungen ---------------------------------------------------
const MAX_IMAGE_SIDE = 2048;     // iPad 6: 2048 x 1536 Pixel – mehr bringt nichts
const JPEG_QUALITY = 0.85;
const MAX_VIDEO_MB = 50;         // Limit pro Datei im Supabase Free-Tarif
const SIGNED_URL_SECONDS = 60 * 60;

// ---- DOM -------------------------------------------------------------
const $ = (id) => document.getElementById(id);
const els = {
  configWarn: $("configWarn"), loginView: $("loginView"), appView: $("appView"),
  loginForm: $("loginForm"), email: $("email"), password: $("password"), loginMsg: $("loginMsg"),
  logoutBtn: $("logoutBtn"), fileInput: $("fileInput"), items: $("items"), itemsHint: $("itemsHint"),
  imageSeconds: $("imageSeconds"), totalMinutes: $("totalMinutes"), fit: $("fit"), title: $("title"),
  sendBtn: $("sendBtn"), progress: $("progress"), progressBar: $("progressBar"), sendMsg: $("sendMsg"),
  history: $("history"), senderWarn: $("senderWarn"), nowPlaying: $("nowPlaying"), nowPlayingInfo: $("nowPlayingInfo"), stopBtn: $("stopBtn"),
};

let user = null;
let selection = [];   // { file, type: 'image'|'video', preview }
let currentShow = null;
let sending = false;
let canSend = true;

// ---- Einstellungen merken ---------------------------------------------
const PREFS_KEY = "fotoframe-send-prefs";
function loadPrefs() {
  try {
    const p = JSON.parse(localStorage.getItem(PREFS_KEY) || "{}");
    if (p.imageSeconds) els.imageSeconds.value = p.imageSeconds;
    if (p.totalMinutes !== undefined) els.totalMinutes.value = p.totalMinutes;
    if (p.fit) els.fit.value = p.fit;
  } catch {}
}
function savePrefs() {
  localStorage.setItem(PREFS_KEY, JSON.stringify({
    imageSeconds: els.imageSeconds.value, totalMinutes: els.totalMinutes.value, fit: els.fit.value,
  }));
}

// ---- Start -----------------------------------------------------------
init();

async function init() {
  loadPrefs();
  if (!configOk) {
    els.configWarn.textContent = configHint();
    els.configWarn.hidden = false;
    return;
  }
  const { data } = await supabase.auth.getSession();
  setUser(data.session?.user ?? null);
  supabase.auth.onAuthStateChange((_evt, session) => setUser(session?.user ?? null));
}

function setUser(u) {
  const changed = (u?.id || null) !== (user?.id || null);
  user = u;
  els.loginView.hidden = !!u;
  els.appView.hidden = !u;
  els.logoutBtn.hidden = !u;
  if (u && changed) { checkSender(); refresh(); }
}

// Darf dieses Konto senden? (Liste "senders" in Supabase)
async function checkSender() {
  const { data, error } = await supabase.rpc("is_sender");
  canSend = error ? true : data === true; // bei Fehler nicht blockieren, die Datenbank prüft ohnehin
  els.senderWarn.hidden = canSend;
  renderSelection();
}

// ---- Login -----------------------------------------------------------
els.loginForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  setMsg(els.loginMsg, "Melde an …");
  const { error } = await supabase.auth.signInWithPassword({
    email: els.email.value.trim(), password: els.password.value,
  });
  setMsg(els.loginMsg, error ? "Anmeldung fehlgeschlagen: " + error.message : "", error ? "err" : "");
});
els.logoutBtn.addEventListener("click", () => supabase.auth.signOut());

// ---- Auswahl ---------------------------------------------------------
els.fileInput.addEventListener("change", () => {
  for (const file of els.fileInput.files) {
    const type = file.type.startsWith("video/") || /\.(mov|mp4|m4v)$/i.test(file.name) ? "video" : "image";
    selection.push({ file, type, preview: URL.createObjectURL(file) });
  }
  els.fileInput.value = "";
  renderSelection();
});

function renderSelection() {
  els.items.innerHTML = "";
  selection.forEach((it, i) => {
    const li = document.createElement("li");
    const thumb = it.type === "video" ? document.createElement("video") : document.createElement("img");
    thumb.className = "thumb";
    if (it.type === "video") { thumb.muted = true; thumb.playsInline = true; thumb.preload = "metadata"; thumb.src = it.preview + "#t=0.1"; }
    else thumb.src = it.preview;
    const meta = document.createElement("div");
    meta.className = "meta";
    meta.textContent = `${it.type === "video" ? "🎬 " : ""}${it.file.name} · ${fmtMB(it.file.size)}`;
    const btns = document.createElement("div");
    btns.className = "btns";
    btns.append(
      btn("↑", () => move(i, -1), i === 0),
      btn("↓", () => move(i, +1), i === selection.length - 1),
      btn("✕", () => { URL.revokeObjectURL(it.preview); selection.splice(i, 1); renderSelection(); }),
    );
    li.append(thumb, meta, btns);
    els.items.append(li);
  });
  els.itemsHint.textContent = selection.length
    ? `${selection.length} Datei(en). Reihenfolge mit ↑ ↓ ändern.`
    : "Noch nichts ausgewählt. Reihenfolge mit ↑ ↓ ändern.";
  els.sendBtn.disabled = !selection.length || sending || !canSend;
}

function move(i, d) {
  const j = i + d;
  [selection[i], selection[j]] = [selection[j], selection[i]];
  renderSelection();
}

// ---- Senden ----------------------------------------------------------
els.sendBtn.addEventListener("click", send);

async function send() {
  if (!selection.length || sending || !canSend) return;
  const imageSeconds = clampInt(els.imageSeconds.value, 2, 3600, 8);
  const totalMinutes = clampInt(els.totalMinutes.value, 0, 1440, 5);
  savePrefs();

  const tooBig = selection.find((it) => it.type === "video" && it.file.size > MAX_VIDEO_MB * 1024 * 1024);
  if (tooBig) {
    setMsg(els.sendMsg, `„${tooBig.file.name}“ ist ${fmtMB(tooBig.file.size)} groß. Maximal ${MAX_VIDEO_MB} MB pro Video – bitte kürzen.`, "err");
    return;
  }

  sending = true;
  els.sendBtn.disabled = true;
  els.progress.hidden = false;
  const uploaded = [];
  try {
    const day = new Date().toISOString().slice(0, 10);
    for (let i = 0; i < selection.length; i++) {
      const it = selection[i];
      setMsg(els.sendMsg, `Lade ${i + 1} von ${selection.length} hoch …`);
      setProgress(i / selection.length);

      let blob = it.file, ext, contentType;
      if (it.type === "image" && it.file.type !== "image/gif") {
        blob = await compressImage(it.file);
        ext = "jpg"; contentType = "image/jpeg";
      } else if (it.type === "image") {
        ext = "gif"; contentType = "image/gif";
      } else {
        const isMov = it.file.type === "video/quicktime" || /\.mov$/i.test(it.file.name);
        ext = isMov ? "mov" : "mp4";
        contentType = isMov ? "video/quicktime" : "video/mp4";
      }
      const path = `${user.id}/${day}/${randomId()}.${ext}`;
      const { error } = await supabase.storage.from(BUCKET).upload(path, blob, { contentType, upsert: false });
      if (error) throw new Error(`Upload von „${it.file.name}“ fehlgeschlagen: ${error.message}`);
      uploaded.push({ path, type: it.type });
    }
    setProgress(1);

    const { error } = await supabase.from("shows").insert({
      title: els.title.value.trim() || null,
      items: uploaded,
      image_seconds: imageSeconds,
      total_minutes: totalMinutes,
      fit: els.fit.value,
    });
    if (error) throw new Error("Sendung konnte nicht gespeichert werden: " + error.message);

    selection.forEach((it) => URL.revokeObjectURL(it.preview));
    selection = [];
    els.title.value = "";
    renderSelection();
    setMsg(els.sendMsg, "Gesendet! Der Rahmen zeigt es jetzt an. ✓", "ok");
    refresh();
  } catch (err) {
    console.error(err);
    // Bereits hochgeladene Dateien wieder entfernen, damit kein Müll bleibt
    if (uploaded.length) await supabase.storage.from(BUCKET).remove(uploaded.map((u) => u.path));
    setMsg(els.sendMsg, err.message || String(err), "err");
  } finally {
    sending = false;
    els.progress.hidden = true;
    setProgress(0);
    renderSelection();
  }
}

// Bild verkleinern und als JPEG neu kodieren (spart Speicher und Bandbreite).
async function compressImage(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const w0 = img.naturalWidth, h0 = img.naturalHeight;
    const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(w0, h0));
    const w = Math.round(w0 * scale), h = Math.round(h0 * scale);
    const canvas = document.createElement("canvas");
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, w, h);
    const blob = await new Promise((res) => canvas.toBlob(res, "image/jpeg", JPEG_QUALITY));
    canvas.width = canvas.height = 0; // Speicher auf iOS sofort freigeben
    if (!blob) throw new Error("Bild konnte nicht umgewandelt werden: " + file.name);
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}

// ---- Läuft gerade / Verlauf -------------------------------------------
els.stopBtn.addEventListener("click", async () => {
  if (!currentShow) return;
  els.stopBtn.disabled = true;
  const { error } = await supabase.from("shows").update({ stopped_at: new Date().toISOString() }).eq("id", currentShow.id);
  els.stopBtn.disabled = false;
  if (error) alert("Stoppen fehlgeschlagen: " + error.message);
  refresh();
});

async function refresh() {
  if (!user) return;
  const { data: shows, error } = await supabase
    .from("shows").select("*").order("created_at", { ascending: false }).limit(15);
  if (error) { els.history.innerHTML = `<li class="small">Fehler: ${escapeHtml(error.message)}</li>`; return; }

  currentShow = isRunning(shows[0]) ? shows[0] : null;
  els.nowPlaying.hidden = !currentShow;
  if (currentShow) {
    els.nowPlayingInfo.textContent = `${currentShow.title || "Ohne Titel"} · ${currentShow.total_minutes
      ? "bis " + endTime(currentShow).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" }) + " Uhr"
      : "bis du stoppst"}`;
  }

  // Vorschaubilder (erstes Foto jeder Sendung)
  const firstImages = shows.map((s) => s.items.find((it) => it.type === "image")?.path).filter(Boolean);
  const urls = {};
  if (firstImages.length) {
    const { data } = await supabase.storage.from(BUCKET).createSignedUrls(firstImages, SIGNED_URL_SECONDS);
    (data || []).forEach((d) => { if (d.signedUrl) urls[d.path] = d.signedUrl; });
  }

  els.history.innerHTML = "";
  if (!shows.length) els.history.innerHTML = `<li class="small">Noch nichts gesendet.</li>`;
  for (const s of shows) {
    const li = document.createElement("li");
    const thumbPath = s.items.find((it) => it.type === "image")?.path;
    const thumb = document.createElement("img");
    thumb.className = "thumb";
    thumb.style.cssText = "width:56px;height:42px;object-fit:cover;border-radius:6px;background:#000;flex:none";
    if (thumbPath && urls[thumbPath]) thumb.src = urls[thumbPath];
    else thumb.alt = "🎬";
    const info = document.createElement("div");
    info.className = "info";
    const n = s.items.length;
    const running = s === currentShow;
    info.innerHTML = `<strong>${escapeHtml(s.title || "Ohne Titel")}</strong>
      <span class="small">${new Date(s.created_at).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" })}
      · ${n} Datei${n === 1 ? "" : "en"} · ${s.image_seconds}s/Bild · ${s.total_minutes ? s.total_minutes + " min" : "endlos"}
      ${running ? " · <b style='color:#a5d6a7'>läuft</b>" : ""}</span>`;
    li.append(thumb, info,
      btn("Nochmal", () => resend(s)),
      btn("🗑", () => removeShow(s, shows)));
    els.history.append(li);
  }
}

function isRunning(s) {
  if (!s || s.stopped_at) return false;
  return s.total_minutes === 0 || endTime(s) > new Date();
}
function endTime(s) { return new Date(new Date(s.created_at).getTime() + s.total_minutes * 60000); }

async function resend(s) {
  const { error } = await supabase.from("shows").insert({
    title: s.title, items: s.items, image_seconds: s.image_seconds, total_minutes: s.total_minutes, fit: s.fit,
  });
  if (error) alert("Fehler: " + error.message);
  refresh();
}

async function removeShow(s) {
  if (!confirm(`„${s.title || "Ohne Titel"}“ löschen? Die Dateien werden ebenfalls gelöscht, sofern keine andere Sendung sie nutzt.`)) return;
  const { error } = await supabase.from("shows").delete().eq("id", s.id);
  if (error) { alert("Fehler: " + error.message); return; }
  // Welche Dateien werden noch von anderen Sendungen benutzt?
  const { data: rest } = await supabase.from("shows").select("items");
  const stillUsed = new Set((rest || []).flatMap((r) => r.items.map((it) => it.path)));
  const orphans = s.items.map((it) => it.path).filter((p) => !stillUsed.has(p));
  if (orphans.length) await supabase.storage.from(BUCKET).remove(orphans);
  refresh();
}

setInterval(() => { if (user && !document.hidden) refresh(); }, 30000);
document.addEventListener("visibilitychange", () => { if (!document.hidden && user) refresh(); });

// ---- Helfer ----------------------------------------------------------
function btn(label, onClick, disabled = false) {
  const b = document.createElement("button");
  b.type = "button"; b.textContent = label; b.disabled = disabled;
  b.addEventListener("click", onClick);
  return b;
}
function setMsg(el, text, cls = "") { el.textContent = text; el.className = "msg " + cls; }
function setProgress(f) { els.progressBar.style.width = Math.round(f * 100) + "%"; }
function fmtMB(b) { return (b / 1024 / 1024).toFixed(1).replace(".", ",") + " MB"; }
function clampInt(v, min, max, def) { const n = parseInt(v, 10); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def; }
function randomId() { return crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36); }
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
