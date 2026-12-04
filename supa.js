// Gemeinsamer Supabase-Client für Sender und Anzeige.
import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/+esm";

const cfg = window.FRAME_CONFIG || {};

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
