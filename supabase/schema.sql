-- =====================================================================
-- Digital_Fotoframe – Datenbank-Setup für Supabase
-- Einmal komplett im Supabase "SQL Editor" ausführen.
-- Kann gefahrlos mehrfach ausgeführt werden.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 0) Wer darf SENDEN? Nur Konten in dieser Liste. Alle anderen angemeldeten
-- Konten (z. B. das iPad) dürfen nur anzeigen.
-- ---------------------------------------------------------------------
create table if not exists public.senders (
  user_id uuid primary key references auth.users(id) on delete cascade
);
alter table public.senders enable row level security;
revoke all on table public.senders from anon, authenticated;

-- Hilfsfunktion: Ist das angemeldete Konto ein Sender?
-- security definer, damit sie die Liste lesen darf, ohne dass die App das kann.
create or replace function public.is_sender()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.senders where user_id = (select auth.uid()))
$$;
revoke all on function public.is_sender() from public, anon;
grant execute on function public.is_sender() to authenticated;

-- ---------------------------------------------------------------------
-- 1) Tabelle "shows": jede Sendung vom Handy ist eine Zeile.
--    items = Liste der Dateien in Reihenfolge, z. B.
--    [{"path":"<user>/2026-12-04/abc.jpg","type":"image"},
--     {"path":"<user>/2026-12-04/def.mp4","type":"video"}]
-- ---------------------------------------------------------------------
create table if not exists public.shows (
  id            uuid primary key default gen_random_uuid(),
  created_at    timestamptz not null default now(),
  owner_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title         text,
  items         jsonb not null check (jsonb_typeof(items) = 'array'),
  image_seconds integer not null default 8  check (image_seconds between 2 and 3600),
  total_minutes integer not null default 5  check (total_minutes between 0 and 1440), -- 0 = bis gestoppt
  fit           text    not null default 'contain' check (fit in ('contain','cover')),
  stopped_at    timestamptz
);

create index if not exists shows_created_at_idx on public.shows (created_at desc);

alter table public.shows enable row level security;

-- Neuere Supabase-Projekte geben neue Tabellen nicht mehr automatisch für die
-- Data API frei. Ohne diese Zeile kommt "permission denied for table shows".
-- Wer was genau darf, regeln trotzdem die Policies darunter.
grant usage on schema public to authenticated;
grant select, insert, update, delete on table public.shows to authenticated;

-- Nur eingeloggte Benutzer (also nur die Konten, die DU im Dashboard anlegst)
-- dürfen lesen. Senden/Stoppen/Löschen nur eigene Sendungen.
drop policy if exists "shows lesen"    on public.shows;
drop policy if exists "shows anlegen"  on public.shows;
drop policy if exists "shows ändern"   on public.shows;
drop policy if exists "shows löschen"  on public.shows;

create policy "shows lesen" on public.shows
  for select to authenticated using (true);

create policy "shows anlegen" on public.shows
  for insert to authenticated
  with check (owner_id = (select auth.uid()) and (select public.is_sender()));

create policy "shows ändern" on public.shows
  for update to authenticated
  using (owner_id = (select auth.uid()) and (select public.is_sender()))
  with check (owner_id = (select auth.uid()));

create policy "shows löschen" on public.shows
  for delete to authenticated
  using (owner_id = (select auth.uid()) and (select public.is_sender()));

-- Realtime für die Tabelle einschalten (damit das iPad sofort reagiert)
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'shows'
  ) then
    alter publication supabase_realtime add table public.shows;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 2) Storage-Bucket "media" (privat) für Fotos und Videos.
--    50 MB ist das Maximum pro Datei im Free-Tarif.
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('media', 'media', false, 52428800,
        array['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/quicktime'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "media lesen"    on storage.objects;
drop policy if exists "media hochladen" on storage.objects;
drop policy if exists "media löschen"  on storage.objects;

create policy "media lesen" on storage.objects
  for select to authenticated using (bucket_id = 'media');

-- Hochladen nur in den eigenen Ordner <user-id>/...
create policy "media hochladen" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'media'
              and (storage.foldername(name))[1] = (select auth.uid())::text
              and (select public.is_sender()));

create policy "media löschen" on storage.objects
  for delete to authenticated
  using (bucket_id = 'media'
         and (storage.foldername(name))[1] = (select auth.uid())::text
         and (select public.is_sender()));

-- ---------------------------------------------------------------------
-- 3) ping(): winzige Funktion für den Keep-alive-Job (GitHub Action).
--    Supabase pausiert Free-Projekte nach ca. 1 Woche ohne Aktivität.
-- ---------------------------------------------------------------------
create or replace function public.ping()
returns timestamptz
language sql
stable
as $$ select now() $$;

grant execute on function public.ping() to anon, authenticated;

-- ---------------------------------------------------------------------
-- 4) DEIN Konto als Sender freischalten (E-Mail anpassen!).
--    Weitere Sender einfach mit einer weiteren Zeile hinzufügen.
-- ---------------------------------------------------------------------
insert into public.senders (user_id)
select id from auth.users where email = 'DEINE-EMAIL@example.com'
on conflict do nothing;
