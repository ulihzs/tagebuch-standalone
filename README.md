# Tagebuch 2.0 – Standalone (ohne Server)

Eine schlanke, datensparsame **Offline-first Tagebuch-App** für Android, Windows und Linux – vollständig ohne eigenen Server, ohne Konto und ohne Cloud-Zwang. Alle Einträge, Fotos und optionalen API-Keys verbleiben ausschließlich auf deinem jeweiligen Gerät.

| Plattform | Variante | Datenspeicherung | Datensicherung |
| :--- | :--- | :--- | :--- |
| **Android / PC (Browser)** | Web-App (PWA) | Lokal im Browser (`IndexedDB`) | ⚙︎ → *„Komplettsicherung (ZIP mit Fotos)“* |
| **Windows / Linux** | Portables Programm (Neutralinojs) | Ordner `daten/` neben dem Programm | Ordner kopieren + 14 tägliche Backups in `daten/backups/` |

---

## Direkt installieren & nutzen

### 1. Android & PC (PWA) – direkt über GitHub Pages
Öffne **[https://ulihzs.github.io/tagebuch-standalone/](https://ulihzs.github.io/tagebuch-standalone/)** im Browser:
- **Android (Chrome / Brave):** Menü **⋮ → „App installieren“ / „Zum Startbildschirm hinzufügen“**
- **PC (Chrome / Edge):** **Installieren-Symbol** rechts in der Adressleiste anklicken

Nach dem ersten Laden funktioniert die App komplett offline. Über die Web-Adresse werden lediglich die Programmdateien ausgeliefert – **es liegen dort keinerlei Tagebuchdaten oder API-Keys.**

### 2. Windows & Linux (Portables Programm) – direkt aus GitHub Releases
Lade das fertige Paket unter **[Releases](https://github.com/ulihzs/tagebuch-standalone/releases/latest)** herunter:
- **Windows (x64):** `tagebuch-standalone-win-x64.zip` entpacken und `tagebuch-win_x64.exe` starten.
- **Linux (x64):** `tagebuch-standalone-linux-x64.zip` entpacken, `chmod +x tagebuch-linux_x64` ausführen und starten (benötigt WebKitGTK, z. B. `libwebkit2gtk-4.1-0`).

> Die Datei `resources.neu` muss immer im selben Ordner wie die Programmdatei liegen. Beim ersten Start entsteht daneben automatisch der Ordner `daten/`.

---

## Funktionen

- **Strukturierte Einträge:** Datum, Uhrzeit, Titel, Freitext, Stimmung (1–5), Energie (1–5), Tags, Personen, Orte, Aktivitäten, Kategorien, Kurzfassung und Fotos.
- **Optionale KI-Funktionen (direkt oder ohne API-Kosten):**
  - *Mit eigenem API-Key:* Einträge strukturieren, Abend-Interview führen, Zeiträume rückblickend auswerten und Fragen ans Tagebuch stellen – direkt über **Anthropic Claude** oder **Google Gemini** inkl. lokaler Verbrauchs- & Kostenschätzung.
  - *Ohne API-Key (Abo-Modus):* Mit **„📋 Für KI-App“** lassen sich Prompts und Zeiträume direkt an die Apps von Claude, Gemini oder ChatGPT übergeben und die Ergebnisse wieder einfügen.
- **Suche & Facetten-Filter:** Volltext, `#tag`, `@person`, Zeitraum, Mindest-Stimmung, nur mit Fotos, Einträge vs. Rückblicke und anklickbare Facetten.
- **Rückblick & Statistik (ohne KI):** Zähler, Ø Stimmung/Energie, SVG-Stimmungsverlauf und Top-Tags/-Personen/-Orte.
- **PDF-Export & Karten:** Druck-/PDF-Ausgabe mit Titelseite, Fotos, EXIF-GPS-Fotoorten, Einzelkarten und Übersichtskarte (OpenStreetMap).
- **Komplettsicherung & Gerätewechsel:** Abhängigkeitsfreier **ZIP-Export & -Import** (inkl. Fotos) – kompatibel auch mit dem `data/`-Ordner der Server-Version (v1.x).

---

## Projektstruktur

```text
tagebuch-standalone/
├── app/                         # Statische Web-App (PWA & Grundlage für Desktop)
│   ├── index.html
│   ├── app.js
│   ├── style.css
│   ├── sw.js
│   ├── manifest.webmanifest
│   └── icon.svg / icon-192.png / icon-512.png
├── desktop/                     # Neutralinojs-Konfiguration & Bau-Skripte
│   ├── neutralino.config.json
│   ├── bauen.cmd                # Windows-Build-Skript
│   └── bauen.sh                 # Linux-Build-Skript
├── hosting/
│   └── docker-compose.yml       # Optional: Self-Hosting als statische Dateien via Nginx
├── docs/
│   └── INSTALLATION.md          # Ausführliche Installations-, Backup- & Migrationsanleitung
└── .github/workflows/
    ├── pages.yml                # Automatisches Deployment von app/ auf GitHub Pages
    └── release-desktop.yml      # Automatischer Build & Release der Desktop-Pakete
```

---

## Ausführliche Anleitung

Details zu **Self-Hosting (Docker / Synology)**, **eigenem Desktop-Build**, **Umzug von der Server-Version**, **Geräte-Austausch per ZIP**, **Updates** und **Fehlerbehebung** stehen in **[docs/INSTALLATION.md](docs/INSTALLATION.md)**.

---

## Sicherheit & Datenschutz

- **Kein zentraler Server:** Einträge, Fotos und Einstellungen verlassen dein Gerät nicht, außer du löst aktiv externe Funktionen aus.
- **Externe Verbindungen (nur bei aktiver Nutzung):**
  - *KI (optional):* Bei Nutzung der ✨-Funktionen werden ausschließlich die betroffenen Texte (niemals Fotos) direkt an Anthropic (`api.anthropic.com`) oder Google (`generativelanguage.googleapis.com`) gesendet.
  - *Karten & Ortssuche:* Kacheln werden von OpenStreetMap (`tile.openstreetmap.org`) geladen; die manuelle Ortssuche fragt Nominatim (`nominatim.openstreetmap.org`) ab.
  - *Spracheingabe (🎤 im Browser):* Nutzt die Web Speech API des Browsers (z. B. Google-Spracherkennung in Chrome).
- **Lokale API-Keys:** Im Browser liegen eingetragene API-Keys in `IndexedDB`, in der Desktop-Version in `daten/einstellungen.json`. ZIP-Komplettsicherungen enthalten bewusst **keine** API-Keys.
- **Minimale Desktop-Rechte:** `desktop/neutralino.config.json` schränkt `nativeAllowList` strikt auf die tatsächlich benötigten Datei-, Dialog- und Beenden-Aufrufe ein (kein Shell-Zugriff wie `os.execCommand`, kein Zugriff auf Umgebungsvariablen) und nutzt `tokenSecurity: "one-time"`.

---

## Lizenz

[MIT License](LICENSE)
