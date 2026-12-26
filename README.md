# Wanger Guitar

Learn guitar, find out what to practise next, and record covers in one free app that runs in the browser.

**Languages:** The interface supports Persian (right-to-left) and English. Choose your language on the welcome screen or in Settings.

- **Learn:** 7 paths with 31 lessons, an interactive fretboard, chord and scale library, quizzes, ear training, and a tuner.
- **Practise:** Record an exercise against a click and see which notes were late, wrong, or missing. Your weak spots shape the next day's plan.
- **Studio:** Multitrack recording and editing, 19 effects, takes, automation, MIDI parts, clean-up, and pitch correction with an editable note view.
- **Covers:** Slow a song down, find its chords, split it into stems, record over it, line it up, and export audio or video.

Everything above works without an account and without a server. Recordings stay in your browser. An optional server adds accounts, sync, sharing, community presets, neural stem separation, and a connection to an AI model you choose.

## Status

Version 0.1.0, not released or deployed. [Phase status](docs/roadmap/PHASE_STATUS.md) lists what is implemented, tested, and verified, as well as what is not. The analysis has been checked against [real guitar and voice recordings](docs/testing/REAL_RECORDINGS.md), and the browser tests run in Chromium, Firefox, and WebKit. It has not yet been tested on a physical phone or evaluated in a listening test.

## Run it

You need Node.js 22 or newer.

```sh
cd web
npm ci
npm run dev        # http://localhost:5173
```

With the optional server (Docker):

```sh
cp .env.example .env    # then set POSTGRES_PASSWORD
docker compose up --build    # http://localhost:8000
```

[Development setup](docs/development/DEVELOPMENT_SETUP.md) explains how to run both parts without Docker and documents every setting.

## Documentation

| Area | Documents |
|---|---|
| Product | [Requirements](docs/product/PRD.md) · [Features](docs/product/FEATURES.md) |
| Architecture | [System](docs/architecture/SYSTEM_ARCHITECTURE.md) · [Audio engine](docs/architecture/AUDIO_ENGINE.md) · [Data model](docs/architecture/DATA_MODEL.md) · [API](docs/architecture/API_DESIGN.md) · [Project format](docs/architecture/PROJECT_FORMAT.md) |
| Security | [Privacy](docs/security/PRIVACY.md) · [Threat model](docs/security/THREAT_MODEL.md) · [Reporting](SECURITY.md) |
| Quality | [Test strategy](docs/testing/TEST_STRATEGY.md) · [Audio measurements](docs/testing/MEASUREMENTS.md) |
| Plan | [Roadmap](docs/roadmap/ROADMAP.md) · [Phase status](docs/roadmap/PHASE_STATUS.md) |

## Licence

[MIT](LICENSE). Lessons, exercises, and presets were written for this project. Use only audio you have the right to use.
