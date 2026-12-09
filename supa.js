// Gemeinsamer Supabase-Client für Sender und Anzeige.
// Supabase-Bibliothek liegt im Repo (vendor/), damit kein fremdes CDN Code nachladen kann.
import { createClient } from "./vendor/supabase-js-2.120.0.js";

// config.js immer frisch laden (nie aus dem Browser-Cache), damit geänderte Zugangsdaten sofort greifen.
try {
  await import("./config.js?v=" + Date.now());
} catch (e) {
  console.warn("config.js konnte nicht geladen werden", e);
}
const cfg = { ...(window.FRAME_CONFIG || {}) };

// Häufiger Fehler: Dashboard-Link statt Projekt-URL eingetragen -> automatisch korrigieren.
if (cfg.SUPABASE_URL) {
  const m = cfg.SUPABASE_URL.match(/supabase\.com\/dashboard\/project\/([a-z0-9]+)/i);
  if (m) cfg.SUPABASE_URL = `https://${m[1]}.supabase.co`;
  cfg.SUPABASE_URL = cfg.SUPABASE_URL.trim().replace(/\/+$/, "");
}

export const configOk =
  !!cfg.SUPABASE_URL &&
  !!cfg.SUPABASE_ANON_KEY &&
  !cfg.SUPABASE_URL.includes("DEIN-PROJEKT") &&
  !cfg.SUPABASE_ANON_KEY.startsWith("DEIN-");

export const BUCKET = "media";

export const supabase = configOk
  ? createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, storageKey: "fotoframe-auth" },
      realtime: { params: { eventsPerSecond: 5 } },
    })
  : null;

export function configHint() {
  return "config.js ist noch nicht ausgefüllt. Trage SUPABASE_URL und SUPABASE_ANON_KEY ein (siehe README).";
}
