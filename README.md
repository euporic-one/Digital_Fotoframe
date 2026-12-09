# Digital_Fotoframe

Ein DIY-Digitalbilderrahmen aus einem alten **iPad (6. Generation, iPadOS 17)** in einem Holzrahmen.
Fotos und kurze Videos schickst du vom Handy, das iPad zeigt sie sofort als Diashow und ist danach wieder **komplett schwarz**.

- Kein Raspberry Pi, kein eigener Server, **alles kostenlos**
- **Supabase** (Free-Tarif): speichert Bilder/Videos, die Sendungen und sorgt per *Realtime* dafür, dass das iPad sofort reagiert
- **GitHub Pages**: hostet die Web-App (zwei Seiten: *Senden* fürs Handy, *Anzeige* fürs iPad)
- Nur du kannst senden: Anmeldung mit E-Mail und Passwort, neue Registrierungen sind gesperrt

```
 Handy (send.html)                Supabase                     iPad im Rahmen (display.html)
 ─────────────────               ─────────                    ─────────────────────────────
 Fotos wählen  ──verkleinern──▶  Storage "media"   ◀──lädt──  schwarz … schwarz …
 Dauer einstellen ──────────▶    Tabelle "shows"   ──Realtime─▶ ▶ Diashow  ▶ wieder schwarz
```

---

## Inhalt

1. [Supabase-Projekt anlegen](#1-supabase-projekt-anlegen)
2. [Datenbank und Speicher einrichten (SQL)](#2-datenbank-und-speicher-einrichten-sql)
3. [Benutzerkonten anlegen und Registrierung sperren](#3-benutzerkonten-anlegen-und-registrierung-sperren)
4. [Schlüssel (URL und Key) heraussuchen](#4-schlüssel-url-und-key-heraussuchen)
5. [GitHub: Variablen setzen und Pages einschalten](#5-github-variablen-setzen-und-pages-einschalten)
6. [Handy einrichten (Sender)](#6-handy-einrichten-sender)
7. [iPad einrichten (Anzeige)](#7-ipad-einrichten-anzeige)
8. [Bedienung](#8-bedienung)
9. [Grenzen des Gratis-Tarifs](#9-grenzen-des-gratis-tarifs)
10. [Fehlerbehebung](#10-fehlerbehebung)
11. [Dateien im Repo](#11-dateien-im-repo)

---

## 1. Supabase-Projekt anlegen

1. Auf [supabase.com](https://supabase.com) kostenlos registrieren (z. B. mit GitHub-Login).
2. **New project** klicken.
   - Name: z. B. `fotoframe`
   - Database Password: irgendein sicheres Passwort (brauchst du hier nicht wieder, aber gut aufheben)
   - Region: **Central EU (Frankfurt)**
   - Plan: **Free**
3. Ein, zwei Minuten warten, bis das Projekt bereit ist.

## 2. Datenbank und Speicher einrichten (SQL)

1. Im Supabase-Dashboard links auf **SQL Editor** → **New query**.
2. Den kompletten Inhalt von [`supabase/schema.sql`](supabase/schema.sql) hineinkopieren.
3. **Ganz unten** `DEINE-EMAIL@example.com` durch die E-Mail deines Sender-Kontos ersetzen (das Konto legst du in Schritt 3 an – du kannst das Skript danach einfach nochmal ausführen).
4. **Run** klicken. Es sollte „Success. No rows returned“ erscheinen.

Das legt an:
- die Tabelle `shows` (jede Sendung vom Handy = eine Zeile) inkl. Realtime,
- den privaten Speicher-Bucket `media` (max. 50 MB pro Datei),
- Zugriffsregeln (*Row Level Security*): **nur angemeldete Konten** dürfen lesen und senden,
- die Liste `senders`: **nur Konten darin dürfen senden**, alle anderen (z. B. das iPad) nur anzeigen,
- die Mini-Funktion `ping()` für den Keep-alive-Job.

Das Skript darf man gefahrlos mehrfach ausführen.

## 3. Benutzerkonten anlegen und Registrierung sperren

**Registrierung sperren** (wichtig, sonst könnte sich jeder ein Konto anlegen):
- **Authentication** → **Sign In / Providers** (bzw. *Settings*) → **Allow new users to sign up** ausschalten → speichern.
- Bei **Email** kannst du „Confirm email“ anlassen, das stört nicht, weil du die Konten selbst bestätigt anlegst.

**Konten anlegen**: **Authentication** → **Users** → **Add user** → **Create new user**
- Konto 1 für dich (Handy), z. B. deine E-Mail-Adresse + Passwort
- Konto 2 für den Rahmen, z. B. `rahmen@example.com` + eigenes Passwort (die E-Mail muss nicht echt sein)
- Jeweils **Auto Confirm User** anhaken.

> Ein eigenes Konto fürs iPad ist sauberer: Wenn das iPad mal weg ist, löschst du nur dieses Konto.
> Du kannst aber auch auf beiden Geräten dasselbe Konto benutzen.

## 4. Schlüssel (URL und Key) heraussuchen

**Project Settings** (Zahnrad) → **API Keys** bzw. **Data API**:
- **Project URL**, z. B. `https://abcdefghijkl.supabase.co`
- **Publishable key** (`sb_publishable_…`) – oder bei älteren Projekten der **anon public** Key (`eyJ…`)

Beide sind **öffentlich gedacht** und dürfen im Browser stehen. Geschützt wird alles durch die Regeln aus Schritt 2.
**Niemals** den `service_role`- bzw. `secret`-Key verwenden!

## 5. GitHub: Variablen setzen und Pages einschalten

1. Im Repo auf GitHub: **Settings** → **Secrets and variables** → **Actions** → Reiter **Variables** → **New repository variable**
   - `SUPABASE_URL` = Project URL aus Schritt 4
   - `SUPABASE_ANON_KEY` = Publishable- bzw. anon-Key aus Schritt 4

   (Alternativ kannst du die beiden Werte direkt in [`config.js`](config.js) eintragen und committen. Die Variablen sind bequemer und werden auch vom Keep-alive-Job gebraucht.)
2. **Settings** → **Pages** → bei **Source** „**GitHub Actions**“ auswählen.
3. **Actions** → Workflow **„Deploy auf GitHub Pages“** → **Run workflow** (läuft danach bei jedem Push automatisch).
4. Nach ca. einer Minute ist die App erreichbar unter:
   **`https://euporic-one.github.io/Digital_Fotoframe/`**
   - Senden: `…/Digital_Fotoframe/send.html`
   - Anzeige: `…/Digital_Fotoframe/display.html`
5. **Actions** → **„Supabase wach halten“** → **Run workflow** einmal von Hand starten und prüfen, dass er grün wird. Danach läuft er automatisch alle 2 Tage.

> GitHub Pages ist für **öffentliche** Repos kostenlos. Der Code enthält nichts Geheimes; deine Bilder liegen privat in Supabase.

## 6. Handy einrichten (Sender)

1. `https://euporic-one.github.io/Digital_Fotoframe/send.html` in Safari (iPhone) oder Chrome (Android) öffnen.
2. Mit deinem Konto aus Schritt 3 anmelden.
3. **Teilen** → **Zum Home-Bildschirm**. Dann hast du ein App-Icon „Fotoframe“.

## 7. iPad einrichten (Anzeige)

### 7.1 Seite öffnen und anmelden
1. Auf dem iPad in Safari `https://euporic-one.github.io/Digital_Fotoframe/display.html` öffnen.
2. Mit dem Rahmen-Konto anmelden. Danach ist der Bildschirm schwarz – das ist richtig.
3. **Empfohlen:** **Teilen** → **Zum Home-Bildschirm** und die Seite ab jetzt über das Icon „Rahmen“ starten. So läuft sie echt im Vollbild ohne Safari-Leisten. (Beim ersten Start dort nochmal anmelden, Home-Bildschirm-Apps haben einen eigenen Speicher.)

Kurz auf den Bildschirm tippen zeigt für 5 Sekunden den Status („Wartet auf neue Bilder · Live-Verbindung ✓ …“) mit den Knöpfen *Neu laden* und *Abmelden*.

### 7.2 iPad wach halten
Eine Webseite kann ein **gesperrtes iPad nicht aufwecken**. Deshalb bleibt das iPad dauerhaft an und zeigt im Ruhezustand reines Schwarz.

- **Einstellungen → Anzeige & Helligkeit → Automatische Sperre → Nie**
- **Einstellungen → Anzeige & Helligkeit**: *True Tone* und *Night Shift* nach Geschmack (für neutrale Farben aus).

### 7.3 Geführter Zugriff (Kiosk-Modus)
Damit niemand versehentlich die App verlässt und das iPad nichts anderes anzeigt:

1. **Einstellungen → Bedienungshilfen → Geführter Zugriff** einschalten.
2. **Code-Einstellungen** → Code festlegen (und ggf. Touch ID).
3. **Automatische Sperre** (in den Einstellungen des Geführten Zugriffs) → **Nie**. *Wichtig, das ist eine eigene Einstellung!*
4. Die Rahmen-App öffnen → **dreimal schnell die Home-Taste** drücken → **Optionen**: *Sleep/Wake-Taste* aus, *Lautstärketasten* aus, *Berührung* nach Wunsch → **Starten**.
5. Beenden: wieder dreimal Home-Taste + Code.

### 7.4 Ruhe vor Störungen
- **Fokus → Nicht stören** dauerhaft aktivieren (keine Benachrichtigungsbanner über den Fotos).
- **Einstellungen → Allgemein → Softwareupdate → Automatische Updates** aus (ein Update-Neustart würde den Kiosk beenden).
- Bluetooth aus, unnötige Apps löschen, Hintergrundaktualisierung aus.

### 7.5 Helligkeit und Strom
- Ein schwarzes Bild ist auf dem LCD des iPad 6 **nicht ganz aus**, die Hintergrundbeleuchtung leuchtet leicht. Im dunklen Raum hilft:
  - Helligkeit eher niedrig stellen (30–50 % reichen im Wohnzimmer meist).
  - **Kurzbefehle → Automation → Tageszeit**: z. B. 22:30 Uhr „Helligkeit auf 0 %“ und 7:00 Uhr „Helligkeit auf 50 %“, jeweils „Sofort ausführen“.
- **Smarte Steckdose (Tipp):** iPad über eine WLAN-Steckdose laden und per Zeitplan z. B. nur 2× täglich 3 Stunden Strom geben. So hängt der Akku nicht dauerhaft auf 100 % (schont ihn und verringert das Risiko eines aufgeblähten Akkus). Akkustand ab und zu prüfen und den Zeitplan anpassen.
- Kabel sauber im Rahmen verlegen, Lüftung lassen – das iPad wird beim Laden warm.

## 8. Bedienung

Auf dem Handy in der Fotoframe-App:
1. **＋ Fotos / Videos auswählen** (mehrere gleichzeitig möglich), Reihenfolge mit ↑ ↓.
2. **Sekunden pro Bild** – wie lange jedes Foto steht (Videos laufen immer bis zum Ende).
3. **Anzeigedauer gesamt (Minuten)** – wie lange die ganze Diashow (in Schleife) läuft. **0 = bis du stoppst.**
4. **Darstellung** – *Ganzes Bild* (schwarze Ränder) oder *Rahmen füllen* (Ränder werden abgeschnitten).
5. **An den Rahmen senden** – das iPad blendet innerhalb von 1–2 Sekunden über.

Unter **Läuft gerade** kannst du die Diashow sofort **stoppen**. Unter **Letzte Sendungen** kannst du eine alte Diashow **nochmal** zeigen oder **löschen** (die Dateien werden dann auch aus dem Speicher entfernt, sofern keine andere Sendung sie nutzt).

Die jeweils **neueste** Sendung gewinnt: Schickst du etwas Neues, während eine Diashow läuft, wird sofort umgeschaltet.

Videos laufen **stumm** (Safari erlaubt automatisches Abspielen nur ohne Ton).

## 9. Grenzen des Gratis-Tarifs

| Supabase Free | Grenze | Was die App dagegen tut |
|---|---|---|
| Speicher | 1 GB | Fotos werden auf dem Handy auf max. 2048 px verkleinert und als JPEG (~0,3–0,8 MB) hochgeladen. Alte Sendungen löschen schafft Platz. |
| Dateigröße | 50 MB pro Datei | Größere Videos werden mit Hinweis abgelehnt. Videos kurz halten (iPhone: Video in Fotos-App kürzen, 1080p statt 4K filmen). |
| Datenverkehr | 5 GB / Monat | Eine Diashow wird pro Durchlauf einmal geladen, danach meist aus dem Safari-Cache. |
| Pausieren | nach ca. 7 Tagen ohne Aktivität | Das iPad fragt jede Minute nach; zusätzlich ruft der GitHub-Workflow „Supabase wach halten“ alle 2 Tage `ping()` auf. |

Hinweis: GitHub schaltet zeitgesteuerte Workflows ab, wenn im Repo 60 Tage lang nichts passiert. Du bekommst dann eine Mail und kannst ihn unter **Actions** mit einem Klick wieder einschalten. Solange das iPad läuft, ist das aber egal.

Falls Supabase das Projekt doch pausiert hat: Im Dashboard auf **Restore project** klicken, nach ein paar Minuten läuft alles wieder.

## Sicherheit

- **Keine Geheimnisse im Repo:** Nur der öffentliche Publishable-/anon-Key steht im Code. Der `secret`-/`service_role`-Key wird nirgends verwendet.
- **Registrierung aus:** Nur Konten, die du im Dashboard anlegst, können sich anmelden. *Das ist die wichtigste Einstellung – bitte prüfen!*
- **Row Level Security:** Lesen nur für angemeldete Konten. Senden, Stoppen, Löschen und Hochladen nur für Konten in der Tabelle `senders` – das iPad-Konto kann also nichts verschicken, selbst wenn jemand das iPad in die Hand bekommt.
- **Privater Speicher:** Fotos sind nur über zeitlich begrenzte, signierte Links abrufbar.
- **Kein fremdes CDN:** Die Supabase-Bibliothek liegt in `vendor/` im Repo.
- **Content-Security-Policy:** Der Browser führt nur Skripte von der eigenen Seite aus und verbindet sich nur mit Supabase.
- **Selbst tun:** starke Passwörter, iPad am besten ins Gäste-WLAN, Geführter Zugriff mit Code.

Weiteren Sender freischalten (SQL Editor):
```sql
insert into public.senders (user_id)
select id from auth.users where email = 'andere@example.com'
on conflict do nothing;
```

## 10. Fehlerbehebung

- **„config.js ist noch nicht ausgefüllt“** – Schritt 5.1 fehlt oder der Pages-Workflow ist danach nicht neu gelaufen (Actions → Run workflow).
- **Anmeldung schlägt fehl** – Konto in Supabase unter *Authentication → Users* prüfen, „Auto Confirm“ vergessen?
- **iPad reagiert nicht sofort** – kurz antippen und Status ansehen. Steht dort nicht „Live-Verbindung ✓“, kommt die Sendung spätestens nach 60 Sekunden über die normale Abfrage. Sonst *Neu laden*.
- **„Dieses Konto ist nur zum Anzeigen freigeschaltet“ oder „new row violates row-level security“** – dein Konto steht nicht in `senders`. Siehe Abschnitt *Sicherheit* oben, oder `schema.sql` mit deiner E-Mail ganz unten nochmal ausführen.
- **„permission denied for table shows“** – `schema.sql` nochmal komplett ausführen (vergibt die Tabellenrechte).
- **Video wird übersprungen** – Format prüfen. MP4 (H.264) und iPhone-MOV laufen; sehr große 4K-Videos schafft das iPad 6 schlecht.
- **Nach Stromausfall** – das iPad startet nicht von selbst in die App. Einmal entsperren, „Rahmen“-Icon öffnen, Geführten Zugriff wieder starten.

## 11. Dateien im Repo

| Datei | Zweck |
|---|---|
| `index.html` | Startseite mit Links zu Senden und Anzeige |
| `send.html`, `send.js`, `send.css` | Sender-App fürs Handy (Auswahl, Verkleinern, Upload, Verlauf, Stopp) |
| `display.html`, `display.js`, `display.css` | Anzeige fürs iPad (schwarz im Leerlauf, Diashow mit Überblendung, Realtime + Abfrage alle 60 s) |
| `supa.js` | Gemeinsamer Supabase-Client |
| `vendor/supabase-js-2.120.0.js` | Supabase-Bibliothek als eine Datei (aus npm gebündelt, kein CDN) |
| `config.js` | Supabase-URL und öffentlicher Key (wird beim Deploy aus den GitHub-Variablen erzeugt) |
| `supabase/schema.sql` | Tabelle, Speicher-Bucket, Zugriffsregeln, `ping()` |
| `.github/workflows/pages.yml` | Deploy auf GitHub Pages |
| `.github/workflows/keepalive.yml` | Hält das Supabase-Projekt wach |

Kein Framework, kein Build-Schritt: einfaches HTML + JavaScript, geschrieben für Safari auf iPadOS 17.
Lokal testen geht z. B. mit `python3 -m http.server` im Repo-Ordner und dann `http://localhost:8000/send.html`.
