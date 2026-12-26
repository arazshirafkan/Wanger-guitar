# Changelog

Versions follow [Semantic Versioning](https://semver.org). Nothing has been released yet.

## Unreleased (0.1.0)

### Added

- Learning: paths, lessons, interactive fretboard, tunings, chords, scales, quizzes, ear training, tuner.
- Practice: daily and weekly plans, exercise runner with recording and click, goals, tempo suggestions and rest advice.
- Guitar Intelligence: per-note performance reports, skill profile, weakness map, replay of difficult passages.
- Studio: recording, multitrack editing, takes, effects, automation, MIDI, snapshots, crash recovery, backup files.
- Pitch correction with five modes and an editable note view, chord-aware tuning, live tuning, clean-up tools.
- Song explorer and cover creator with stems, alignment, checks, and audio and video export.
- Built-in assistant that answers on the device, with an optional AI model.
- English and Persian interface, dark and light themes.
- Optional server: accounts, sync with conflict detection, sharing, community presets, Demucs stems, format conversion.
- Docker image, CI, code scanning and an audio measurement suite.
- Password recovery and address confirmation by email through any SMTP provider, password change, preset moderation, and a privacy page that names the operator.
- Workflow that publishes the web app to GitHub Pages when started by hand.
- Browser tests in Firefox and WebKit, and measurements on real guitar and voice recordings.

### Fixed

- Continuing a paused recording could move the previous part into the takes list.
- Reports called slurred notes missed, and notes under ringing strings wrong.
- Recording failed in Firefox when the microphone ran at another sample rate.
- Sound started too late for Safari's rules, and nothing was said when the device had no sound output.
