// =====================================================================
// Zugangsdaten zu deinem Supabase-Projekt.
// Zu finden unter: Supabase Dashboard -> Project Settings -> API (Keys)
//
// Der "anon"- bzw. "publishable"-Key ist ÖFFENTLICH gedacht und darf hier
// stehen. Geschützt werden die Daten durch die Policies in supabase/schema.sql
// (nur eingeloggte Konten dürfen lesen/senden).
// NIEMALS den "service_role"- bzw. "secret"-Key hier eintragen!
//
// Tipp: Wenn du in GitHub die Repository-Variablen SUPABASE_URL und
// SUPABASE_ANON_KEY setzt, überschreibt der Deploy-Workflow diese Datei
// automatisch – dann musst du hier gar nichts ändern.
// =====================================================================
window.FRAME_CONFIG = {
  SUPABASE_URL: "https://DEIN-PROJEKT.supabase.co",
  SUPABASE_ANON_KEY: "DEIN-ANON-ODER-PUBLISHABLE-KEY",
};
