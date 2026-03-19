# 🎙️ Meeting Mind

Dein persönlicher Meeting-Assistent mit Gedächtnis – als PWA für iPhone.

## Features

- **Live-Transkription** – läuft komplett lokal auf deinem Gerät (Web Speech API)
- **KI-Analyse** – erkennt automatisch Widersprüche, offene Punkte und vage Zusagen
- **Chat** – stelle Fragen zum laufenden Meeting oder zu vergangenen Gesprächen
- **Wissensarchiv** – alle Meetings werden lokal gespeichert mit automatischer Zusammenfassung
- **Speaker-Labels** – markiere, wer gerade spricht
- **PWA** – installierbar auf dem iPhone-Homescreen wie eine native App

## Voraussetzungen

- [Node.js 18+](https://nodejs.org)
- Ein [Anthropic API-Key](https://console.anthropic.com)
- Ein [Vercel-Account](https://vercel.com) (kostenlos)
- Git installiert

---

## 🚀 Deployment auf Vercel

### Option A: Über GitHub (empfohlen)

**Schritt 1: Repository erstellen**

```bash
cd meeting-mind
git init
git add .
git commit -m "Initial commit - Meeting Mind PWA"
```

Erstelle ein neues Repository auf [github.com/new](https://github.com/new), dann:

```bash
git remote add origin https://github.com/DEIN-USERNAME/meeting-mind.git
git branch -M main
git push -u origin main
```

**Schritt 2: Mit Vercel verbinden**

1. Gehe auf [vercel.com/new](https://vercel.com/new)
2. Klicke **"Import Git Repository"**
3. Wähle dein `meeting-mind` Repository
4. Vercel erkennt automatisch Vite – keine Konfiguration nötig
5. Klicke **"Deploy"**
6. In 30-60 Sekunden ist deine App live unter `meeting-mind-xxx.vercel.app`

**Schritt 3: Custom Domain (optional)**

In den Vercel Project Settings → Domains → eigene Domain hinzufügen.

---

### Option B: Direkt per CLI

```bash
# Vercel CLI installieren
npm install -g vercel

# Im Projektordner deployen
cd meeting-mind
vercel

# Folge den Prompts:
# - Set up and deploy? Yes
# - Which scope? (dein Account)
# - Link to existing project? No
# - Project name? meeting-mind
# - Directory? ./
# - Override settings? No
```

Für Production-Deploy:
```bash
vercel --prod
```

---

## 📱 Auf dem iPhone installieren

1. Öffne die Vercel-URL in **Safari** auf deinem iPhone
2. Tippe auf das **Teilen-Symbol** (Quadrat mit Pfeil nach oben)
3. Scrolle runter und tippe **"Zum Home-Bildschirm"**
4. Bestätige mit **"Hinzufügen"**

Die App erscheint als Icon auf deinem Homescreen und öffnet sich wie eine native App – ohne Safari-Leiste.

---

## ⚙️ Erste Einrichtung

1. Öffne die App
2. Gehe in die **Einstellungen** (Zahnrad-Icon)
3. Hinterlege deinen **Anthropic API-Key**
4. Wähle deine **Sprache** (Deutsch voreingestellt)
5. Stelle das **Analyse-Intervall** ein (60s empfohlen)
6. Zurück zum Meeting-Screen → **Aufnahme-Button drücken**

---

## 🔒 Sicherheitshinweis zum API-Key

Der API-Key wird im `localStorage` deines Browsers gespeichert und direkt vom Browser an die Anthropic API gesendet. Das ist für den persönlichen Gebrauch in Ordnung, aber beachte:

- Der Key ist nur auf deinem Gerät gespeichert
- Er wird über HTTPS an die Anthropic API gesendet
- Für Teamnutzung solltest du einen API-Proxy (z.B. Cloudflare Worker) einrichten

---

## 🏗️ Lokal entwickeln

```bash
npm install
npm run dev
```

Öffne `http://localhost:5173` im Browser. Für Mikrofon-Zugriff muss die Seite über HTTPS oder localhost laufen.

---

## 📂 Projektstruktur

```
meeting-mind/
├── public/
│   ├── favicon.svg         # Browser-Tab-Icon
│   ├── icon-192.png        # PWA-Icon (klein)
│   ├── icon-512.png        # PWA-Icon (groß)
│   └── apple-touch-icon.png # iOS-Homescreen-Icon
├── src/
│   ├── main.jsx            # React Entry Point
│   └── App.jsx             # Meeting Mind App
├── index.html              # HTML mit iOS PWA Meta-Tags
├── vite.config.js          # Vite + PWA Plugin Config
├── vercel.json             # Vercel Routing & Headers
└── package.json
```

---

## ⚖️ Rechtliches

**§201 StGB:** Das Aufnehmen von Gesprächen anderer Personen ohne deren Einwilligung ist in Deutschland strafbar. Nutze die App nur mit Zustimmung aller Meeting-Teilnehmer.

**DSGVO:** Transkripte sind personenbezogene Daten. Die lokale Speicherung im Browser ist datenschutzfreundlich, aber für die KI-Analyse werden Textdaten an die Anthropic API gesendet.
