# Carrier Tool

**A personal job, internship and Erasmus application assistant — on iPhone and on the web.**

<p align="center">
  <img src="docs/screens-light.png" alt="Carrier Tool on iPhone, light theme" width="880">
</p>

## What it does

- **Finds postings automatically.** Every 3 hours it scans job boards and company career pages, starting from the home city and moving outward across Europe.
- **Filters out what doesn't fit.** Each posting is read and checked against the candidate's profile (citizenship, language, level), with a match score.
- **Tailors the CV.** An AI agent rewrites the CV for a chosen posting in a live editor, following the user's own rules.
- **Works like a native app.** Installed from Safari to the Home Screen, with a bottom tab bar, sheets and Apple-style touch targets.

## Light and dark

The app follows the iPhone's appearance setting, or you can pick one in Settings.

<p align="center">
  <img src="docs/screens-dark.png" alt="Carrier Tool on iPhone, dark theme" width="880">
</p>

## On the web

On a computer the same app opens as a full dashboard: job board with filters, and a CV studio with the live editor and the AI agent side by side.

<p align="center">
  <img src="docs/screens-web.png" alt="Carrier Tool on the web" width="880">
</p>

<sub>Screenshots use sample data.</sub>

## How it works

- This repository only holds the app's interface, served by GitHub Pages.
- The data lives in a separate private repository. The app reads and writes it through the GitHub API with an access token that is stored only on the phone.
- Scanning and AI features (CV tailoring, match analysis) run on GitHub Actions in that private repository, using the free Gemini API. The API key is kept there as a secret, never in the app.

## Install on iPhone

1. Open the app's GitHub Pages address in Safari.
2. Tap **Share**, then **Add to Home Screen**.
3. Open it from the Home Screen and paste your access token once.

The interface is in Turkish.
