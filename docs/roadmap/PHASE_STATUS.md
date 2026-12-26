# Phase status

Labels: **Not started · In progress · Implemented** (written) **· Tested** (automated tests pass) **· Verified** (also checked in the way it will really be used) **· Blocked**.

"Verified" is used sparingly. Nothing that depends on real instruments, rooms, phones or listeners is called verified, because none were available.

| Phase | Status | Evidence and what is missing |
|---|---|---|
| 0 Foundation | Verified | Documents, lint, formatting and CI exist, and CI ran on GitHub |
| 1 Core application | Tested | 21 pages in English and Persian pass accessibility and layout checks on desktop and phone sizes, in Chromium, Firefox and WebKit. Screens were reviewed by eye. No test on a real phone |
| 2 Learning | Tested | Theory is covered by tests. Lessons were not reviewed by a teacher |
| 3 Practice intelligence | Tested | On ten recorded guitar solos kept out of the tuning, the report accepted 93% of the correct notes it compared, called 5% missed, and caught 95% of notes one semitone off. Electric guitar and beginners not compared |
| 4 Recording | Tested | Recorded, paused and reloaded in Chromium, Firefox and WebKit with simulated microphones. Real interfaces not tested |
| 5 Multitrack studio | Tested | Editing, undo, saving, backup and restore run in browser tests |
| 6 Guitar effects | Tested | 19 effects tested on signals; load measured. No listening test |
| 7 Pitch correction | Tested | Real singing: pitch right in 96% of frames, and notes brought from 27 cents off the scale to 1. Chords are tuned as a whole only. No listening test |
| 8 Vocal studio | Tested | Presets, clean-up, automation and correction work; only correction was measured on real voices |
| 9 Cover creator | Tested | The whole flow from song to check runs in a browser test |
| 10 Stem separation | Tested | On-device separation measured; Demucs ran through the server's job queue on a simple test mix. Real songs not tried |
| 11 AI assistant | Tested | Built-in answers tested. The model connection was tested against a simulated endpoint, not a real model |
| 12 Creator export | Verified | Files in six formats and a video were checked with ffprobe and ffmpeg. Not uploaded to any platform |
| 13 Advanced studio | Tested | MIDI, automation, buses, versions and sharing. Live collaboration not started |
| 14 Platform integration | Tested | Reports open in the studio, weak skills shape plans, songs become covers, presets are shared between them |
| 15 Production readiness | In progress | See below |

## Phase 15

| Item | Status |
|---|---|
| Regression tests | Tested, in CI, in three browser engines |
| Security review | Tested by scanners and access tests. No independent audit |
| Performance | Measured in Chromium and Node. No low-end device |
| Accessibility | Automated rules pass, including every editor panel. No test with a screen-reader user |
| Browser compatibility | Tested in Chromium, Firefox and WebKit on macOS. Safari on a real iPhone not tried |
| Analysis on real recordings | Tested: [results](../testing/REAL_RECORDINGS.md). Key was exactly right in 60% of solo guitar takes and chords in 61% of the time, so both stay editable suggestions |
| Listening tests | Blocked: needs people |
| Error log, backup and recovery | Tested, on the device. No central monitoring, by design |
| Docker image with PostgreSQL | Verified: built, started, kept data after a restart |
| Accounts for the public | Tested: password reset, address confirmation, moderation, privacy page. The operator must fill in mail and contact settings |
| Hosting and release | Ready to start: one manual workflow publishes to GitHub Pages. Waiting for the owner |
