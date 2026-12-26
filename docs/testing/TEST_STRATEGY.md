# Test strategy

| Layer | Tool | Command | Covers |
|---|---|---|---|
| Signal processing and logic | Vitest, 141 tests | `npm test` in `web/` | Synthetic signals with known answers, engine, edits, project format, plans, theory, translations |
| Interface | Playwright, 18 tests | `npm run e2e` | Every page and editor panel in both languages and themes, on desktop and phone sizes: accessibility rules (axe, WCAG A and AA), console errors, sideways scrolling. Recording from a fake microphone, editing, pitch correction, covers, exports checked with ffprobe and ffmpeg |
| App with server | Playwright, 5 tests | `npm run e2e:server` | Several people: upload, share, conflict, community, moderation, password reset with real SMTP messages, account deletion |
| Other browsers | Playwright, 36 runs | `npm run e2e:browsers` | The interface tests in Firefox, WebKit on macOS, and WebKit at iPhone size |
| Real recordings | Vitest | `npm run measure:real` | Writes [REAL_RECORDINGS](REAL_RECORDINGS.md); needs a download, so it is not in CI |
| Server | Pytest, 39 tests | `uv run pytest` in `api/` | Access rules, sessions, limits, uploads, jobs, AI proxy, migrations; on SQLite and PostgreSQL |
| Audio quality and speed | Vitest | `npm run measure` | Writes [MEASUREMENTS](MEASUREMENTS.md) |

One server test, real stem separation, downloads a model and runs only with `WANGER_TEST_STEMS=1`.

## Rules

- Test signals are generated in code. No recording by anyone is in the repository; the real recordings are downloaded under their own licence.
- WebKit gets a generated microphone, because Playwright offers none there. Everything behind the permission prompt is the app's own code.
- Expected values come from the signal's construction or from an independent tool, never from an earlier run of the same code.
- Playwright needs no trace for normal runs: `npm run e2e -- --trace off`.
- A failing test is fixed, not skipped.

## Not covered

- Real phones and tablets, and Safari itself: WebKit is its engine, not the product.
- Live microphones and audio interfaces, electric guitars, beginners and noisy rooms.
- Listening tests of effects, correction or stems.
- Screen readers used by a person. Automated rules find only part of the problems.
- Load on a server with many users.
- Isolated component tests: interface behaviour is tested in a real browser instead.

## Browser performance, measured once

Chromium without a graphics card, on a 4-core virtual machine:

| Case | Result |
|---|---|
| First page, 1.6 Mbit/s, 150 ms delay, 4× slower CPU, uncompressed files | Main content after 4.0 s, 661 KB |
| Opening a project with 24 tracks and 960 regions | 0.9 s |
| Frame time while scrolling that project | 36 ms median |
| Frame time while playing it | 23 ms median |

The encoders (up to 1.1 MB each) load only at the first export.
