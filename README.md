# Taadaa

**order · rhythm · steady progress**

Taadaa is a mobile-first Progressive Web App (PWA) daily routine and habit tracker built with frosted glassmorphism, a lavender-to-purple completion gradient, and zero external runtime dependencies.

## Features

- **Native-Feeling PWA Shell:** Full-screen standalone support (`manifest.json`, `sw.js`, iOS `apple-mobile-web-app-capable`, `viewport-fit=cover`, and `180×180` / `192×192` / `512×512` home screen icons), centered inside a sleek mobile frame on desktop viewports (`>= 520px`).
- **Splash & 2-Step Onboarding:** `1.4s` splash loader followed by first-launch personalization (name + multi-select daily focus/motto) and routine setup (quick-add pills + custom goals with optional mobile-keyboard icon input).
- **Today View:**
  - **Today / Month-to-Date Toggle:** View daily completion (`0%–100%`) with a `50%` streak-threshold indicator first, or toggle to Month-to-Date progress (`Dec 1–Today` + full-month projection).
  - **Instant Ticking & Auto-Sorting:** Ticking any habit marks it done immediately and moves completed items to the bottom while keeping pending items at the top.
  - **Daily Reflection:** Auto-saving one-line reflection note stored per day.
- **Calendar View:**
  - Unified frosted-glass streak bar (**Current Streak**, **Best Streak**, **This Month** consistency).
  - Monthly grid with animated SVG radial progress rings colored along a **20% Lavender → 60% Lilac → 100% Purple** completion gradient.
  - Tap any past or current day to view or update that day's historical snapshot and reflection note.
- **Historical Snapshot Integrity:** Each day freezes its active goal count snapshot so adding, editing, or removing habits mid-month never distorts earlier days' denominators.
- **Routine Manager:** Add, edit, reorder, or remove daily habits from today onward.
- **My Profile:** Collapsible glass dropdowns for **Edit Profile**, **Appearance** (Dark & Light modes), **Add to Home Screen** (iOS Safari & Android Chrome URL-to-icon guide), and **Backup & Data** (**Export** dropdown for CSV / Google Sheets & printable PDF report, plus Reset All Data).

## Project Structure

```text
├── index.html          # PWA shell, meta tags, splash & print report mount
├── manifest.json       # Web app manifest & PNG icons
├── sw.js               # Network-first service worker with offline cache fallback
├── css/
│   └── styles.css      # Glassmorphism tokens (Dark & Light themes), animations & print CSS
├── js/
│   ├── app.js          # UI state, onboarding, Today, Calendar, Routine & My Profile views
│   ├── store.js        # localStorage persistence, monthly/streak math & CSV export/import
│   ├── icons.js        # Brand logo & minimal inline SVG icons
│   └── confetti.js     # Subtle completion feedback module
├── assets/
│   ├── taadaa-logo.jpg
│   ├── icon-180.png
│   ├── icon-192.png
│   └── icon-512.png
└── tests/
    └── store.test.mjs  # Unit tests for monthly math, snapshot integrity, streaks & CSV
```

## Running Locally

Serve the repository over HTTP so the Service Worker and PWA manifest load properly:

```bash
python -m http.server 8080
```

Then open `http://localhost:8080` (use a mobile viewport like `390×844` in DevTools or open on your phone on the same network).

## Tests

Requires Node.js (tested on Node v26):

```bash
node --test tests/store.test.mjs
```
