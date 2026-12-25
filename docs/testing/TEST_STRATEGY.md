# Test strategy

| Layer | Tool | Command | Covers |
|---|---|---|---|
| Signal processing and logic | Vitest, 138 tests | `npm test` in `web/` | Synthetic signals with known answers, engine, edits, project format, plans, theory, translations |
| Interface | Playwright, 18 tests | `npm run e2e` | Every page and editor panel in both languages and themes, on desktop and phone sizes: accessibility rules (axe, WCAG A and AA), console errors, sideways scrolling. Recording from a fake microphone, editing, pitch correction, covers, exports checked with ffprobe and ffmpeg |
| App with server | Playwright, 3 tests | `npm run e2e:server` | Two people: upload, share, conflict, community, account deletion |
| Server | Pytest, 33 tests | `uv run pytest` in `api/` | Access rules, sessions, limits, uploads, jobs, AI proxy, migrations; on SQLite and PostgreSQL |
| Audio quality and speed | Vitest | `npm run measure` | Writes [MEASUREMENTS](MEASUREMENTS.md) |

One server test, real stem separation, downloads a model and runs only with `WANGER_TEST_STEMS=1`.

## Rules

- Test signals are generated in code. No recording by anyone is in the repository.
- Expected values come from the signal's construction or from an independent tool, never from an earlier run of the same code.
- Playwright needs no trace for normal runs: `npm run e2e -- --trace off`.
- A failing test is fixed, not skipped.

## Not covered

- Safari and Firefox, real phones and tablets.
- Real microphones, audio interfaces, guitars, voices and rooms.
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
