# Installations-, Betriebs- und Migrationsanleitung

Diese Anleitung beschreibt alle Wege zur Nutzung, Installation, Aktualisierung und Sicherung von **Tagebuch 2.0 (Standalone)**.

---

## Inhaltsverzeichnis

1. [Android & PC als Web-App (PWA) über GitHub Pages](#1-android--pc-als-web-app-pwa-über-github-pages)
2. [Windows & Linux als portables Programm (GitHub Releases)](#2-windows--linux-als-portables-programm-github-releases)
3. [Desktop-Programm selbst bauen (aus dem Quellcode)](#3-desktop-programm-selbst-bauen-aus-dem-quellcode)
4. [Optional: Eigenes Hosting (Docker / Synology NAS)](#4-optional-eigenes-hosting-docker--synology-nas)
5. [KI einrichten (API-Key oder Abo-App)](#5-ki-einrichten-api-key-oder-abo-app)
6. [Datensicherung, Gerätewechsel & Umzug von der Server-Version](#6-datensicherung-gerätewechsel--umzug-von-der-server-version)
7. [Updates einspielen](#7-updates-einspielen)
8. [Fehlerbehebung (Troubleshooting)](#8-fehlerbehebung-troubleshooting)

---

## 1. Android & PC als Web-App (PWA) über GitHub Pages

Eine PWA muss einmalig über eine HTTPS-Adresse geladen werden, damit Browser die App-Installation und den Offline-Cache erlauben. Danach läuft sie vollständig lokal auf deinem Gerät.

1. Öffne im Browser: **[https://ulihzs.github.io/tagebuch-standalone/](https://ulihzs.github.io/tagebuch-standalone/)**
2. **Android (Chrome oder Brave):**
   - Tippe auf **⋮ → „App installieren“** (bzw. *„Zum Startbildschirm hinzufügen“*).
   - Die App startet danach im Vollbild und funktioniert komplett offline.
3. **PC (Chrome oder Edge):**
   - Klicke rechts in der Adressleiste auf das **Installieren-Symbol**.
4. **Speicherschutz prüfen:**
   - Öffne in der App **⚙︎ Einstellungen → Datensicherung**. Dort siehst du, ob der Browser dauerhaften Speicher (`dauerhaft gespeichert ✓`) gewährt hat.
   - **Wichtig für Brave:** Ist *„Browserdaten beim Beenden löschen“* aktiv, löscht Brave beim Schließen auch das Tagebuch. Deaktiviere diese Option für die Tagebuch-Adresse und erstelle regelmäßig ZIP-Sicherungen.

---

## 2. Windows & Linux als portables Programm (GitHub Releases)

Für PCs gibt es fertige, portable Pakete (ohne Installation und ohne Node.js):

1. Lade das passende Archiv unter **[GitHub Releases](https://github.com/ulihzs/tagebuch-standalone/releases/latest)** herunter:
   - **Windows 10/11 (x64):** `tagebuch-standalone-win-x64.zip` (nutzt das in Windows enthaltene WebView2)
   - **Linux (x64):** `tagebuch-standalone-linux-x64.zip` (nutzt WebKitGTK)
2. Optional Prüfsumme gegen `SHA256SUMS.txt` vergleichen.
3. ZIP in einen beliebigen Ordner (z. B. `C:\Programme\Tagebuch` oder auf einen USB-Stick) entpacken.
   - Wichtig: **`resources.neu` muss immer neben dem Programm liegen.**
4. **Starten:**
   - **Windows:** `tagebuch-win_x64.exe` doppelklicken. Da das Programm nicht kostenpflichtig code-signiert ist, fragt Windows SmartScreen beim ersten Start nach (*„Weitere Informationen → Trotzdem ausführen“*).
   - **Linux:**
     ```bash
     # Falls WebKitGTK noch nicht installiert ist (Debian/Ubuntu):
     sudo apt install libwebkit2gtk-4.1-0

     chmod +x tagebuch-linux_x64
     ./tagebuch-linux_x64
     ```
5. Beim ersten Start wird automatisch der Ordner `daten/` neben dem Programm angelegt (`entries.json`, `einstellungen.json`, `attachments/`, `backups/`). Der gesamte Programmordner lässt sich jederzeit verschieben oder auf einen USB-Stick kopieren.

---

## 3. Desktop-Programm selbst bauen (aus dem Quellcode)

Voraussetzung: **Node.js ≥ 18** und Internetverbindung (für den Download der gepinnten Neutralinojs-Binaries v6.11.0).

```bash
git clone https://github.com/ulihzs/tagebuch-standalone.git
cd tagebuch-standalone
```

- **Windows:** `desktop\bauen.cmd` ausführen (oder doppelklicken)
- **Linux / macOS:** `sh desktop/bauen.sh`

Die fertigen Dateien liegen anschließend in `desktop/dist/tagebuch/`:
- `tagebuch-win_x64.exe`
- `tagebuch-linux_x64`
- `resources.neu`

> **Hinweis zum internen Port:** Neutralino verwendet standardmäßig den lokalen Port `47615`. Falls dieser belegt ist, in `desktop/neutralino.config.json` anpassen und neu bauen.

---

## 4. Optional: Eigenes Hosting (Docker / Synology NAS)

Wenn du die Web-App lieber über deine eigene Domain statt über GitHub Pages ausliefern möchtest:

1. Erstelle auf deinem Server bzw. deiner Synology NAS einen Ordner, z. B. `/docker/tagebuch-web`.
2. Kopiere `hosting/docker-compose.yml` und den gesamten Ordner `app/` hinein.
3. Starte den Container (`docker compose up -d` bzw. im Synology **Container Manager → Projekt → Erstellen**).
4. Richte einen **HTTPS Reverse Proxy** auf Port `8085` ein (z. B. `https://tagebuch.example.de` → `http://localhost:8085`).

Der Container nutzt `nginx:alpine` und liefert `app/` rein statisch (`:ro`) aus – es werden keine Nutzerdaten auf dem Server gespeichert.

---

## 5. KI einrichten (API-Key oder Abo-App)

### Variante A: Mit eigenem API-Key (direkt in der App)
1. Öffne **⚙︎ Einstellungen → KI-Anbieter**.
2. Wähle **Claude (Anthropic)** oder **Gemini (Google)** und trage deinen API-Key ein:
   - Anthropic: [console.anthropic.com](https://console.anthropic.com/)
   - Google AI Studio: [aistudio.google.com](https://aistudio.google.com/)
3. Optional lassen sich unter *„Modelle anpassen“* die verwendeten schnellen/großen Modelle überschreiben.
4. Auf **Speichern** klicken.

> **Sicherheitshinweis:** Die API-Keys werden lokal im Browser (`IndexedDB`) bzw. in `daten/einstellungen.json` gespeichert. Wer Zugriff auf deinen Desktop-Ordner `daten/` hat, kann `einstellungen.json` lesen. ZIP-Komplettsicherungen enthalten keine API-Keys.

### Variante B: Ohne API-Kosten über bestehende KI-Abo-Apps
Alle KI-Funktionen (Strukturieren, Interview, Rückblick, Fragen) funktionieren auch ohne API-Key über **„📋 Für KI-App“ / „📤 Für KI-App“** (Teilen-Menü am Smartphone bzw. Zwischenablage/Datei am PC) und **„📥 Antwort einfügen“** mit den Apps von Claude, Gemini oder ChatGPT.

---

## 6. Datensicherung, Gerätewechsel & Umzug von der Server-Version

### Komplettsicherung erstellen (Browser/PWA & Desktop)
- **Browser/PWA:** Unter **⚙︎ Einstellungen → Datensicherung → „💾 Komplettsicherung (ZIP mit Fotos)“**. Die Statusanzeige oben rechts erinnert nach 14 Tagen mit ungesicherten Änderungen (*„💾 Sicherung fällig“*).
- **Desktop:** Den kompletten Ordner `daten/` kopieren (zusätzlich legt das Programm automatisch 14 tägliche Backups unter `daten/backups/entries-YYYY-MM-DD.json` an). Die ZIP-Komplettsicherung steht ebenfalls zur Verfügung.

### Einträge zwischen Geräten übertragen
Da es keine Server-Synchronisation gibt, erfolgt der Austausch über die ZIP-Komplettsicherung:
1. Auf Gerät A **⚙︎ → Komplettsicherung** erstellen.
2. ZIP auf Gerät B übertragen und dort unter **⚙︎ → „Wiederherstellen / Importieren …“** laden.
3. Vorhandene Einträge werden nur durch neuere Fassungen (`updatedAt`) ersetzt; Löschungen werden ebenfalls übernommen. Mehrfaches Importieren erzeugt keine Duplikate.

### Umzug von der Server-Version (v1.x)
1. Den Datenordner `data/` der Server-Version als ZIP komprimieren (enthält `entries.json` und `attachments/`).
2. **Browser/PWA:** Unter **⚙︎ → „Wiederherstellen / Importieren …“** diese ZIP auswählen – Einträge und Fotos werden direkt übernommen.
3. **Desktop:** Entweder genauso importieren oder bei geschlossenem Programm `entries.json` und `attachments/` direkt in den Ordner `daten/` kopieren.

---

## 7. Updates einspielen

- **PWA (GitHub Pages):** Sobald Änderungen auf `main` gepusht werden, aktualisiert der Pages-Workflow die App automatisch. Installierte Apps laden das Update beim nächsten Start im Hintergrund (danach einmal vollständig schließen und neu öffnen).
- **Desktop (GitHub Releases):** Neues Release-ZIP herunterladen und nur die Programmdatei sowie `resources.neu` ersetzen. **Den Ordner `daten/` nicht anfassen.**

---

## 8. Fehlerbehebung (Troubleshooting)

| Problem | Ursache & Lösung |
| :--- | :--- |
| **Windows SmartScreen warnt beim Start** | Die `.exe` ist nicht kommerziell signiert. Auf *„Weitere Informationen → Trotzdem ausführen“* klicken oder das Programm aus dem Quellcode selbst bauen. |
| **Linux-Binary startet nicht** | Prüfen, ob `chmod +x tagebuch-linux_x64` gesetzt und WebKitGTK installiert ist (z. B. `sudo apt install libwebkit2gtk-4.1-0`). |
| **Diktier-Button (🎤) fehlt auf dem Desktop** | Neutralino/WebView bietet keine Web Speech API. Unter Windows stattdessen **Win + H** für die System-Spracheingabe nutzen. |
| **Diktieren im Browser schlägt fehl** | Brave schaltet die Web Speech API ab. Lösung: Mikrofon der Smartphone-Tastatur oder Chrome/Edge nutzen. |
| **PDF-Export zeigt keine Karten** | Kartenkacheln stammen von OpenStreetMap und erfordern beim Export eine aktive Internetverbindung. |
| **Fotos vom Smartphone haben keinen Ort** | Android entfernt beim Browser-Upload häufig GPS-EXIF-Daten. Im Editor über den Button **📍** am Foto manuell setzen (aktueller Standort oder Ortssuche). |
| **Desktop meldet „entries.json ist beschädigt“** | Die App überschreibt beschädigte Dateien nicht automatisch. Programm schließen und die neueste intakte Datei aus `daten/backups/` als `daten/entries.json` kopieren. |
