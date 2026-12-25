# Contributing

Set up the project with [DEVELOPMENT_SETUP](docs/development/DEVELOPMENT_SETUP.md).

## Ground rules

1. **Say what is real.** A control does what its label says or it is not there. A number shown to a player is marked as measured, estimated or AI-generated.
2. **Free first.** Every feature works without a paid service, or explains what is missing.
3. **Private by default.** Audio leaves the device only after the player agrees to it for that purpose.
4. **Nothing borrowed.** No copyrighted songs, tabs, lessons, stems or factory presets, in code, tests or screenshots.
5. **Both languages.** Every string is added in English and Persian in `web/src/i18n/messages.ts`; a test checks it. Layouts use logical directions (`ms-`, `start-`) so they mirror.

## Changes

- Work on a branch and open a pull request against `main`. Never force-push a shared branch.
- Keep a change to one subject. Write the commit subject as an instruction: "Add…", "Fix…".
- Run the checks before pushing:

  ```sh
  cd web && npm run lint && npm run format:check && npm run typecheck && npm test
  cd api && uv run ruff check . && uv run ruff format --check . && uv run mypy && uv run pytest
  ```

- Fix a failing test or its cause. Do not skip it.
- Changes to `web/src/dsp` or `web/src/engine` need a test with a synthetic signal. If they may alter quality or speed, run `npm run measure` and commit the new [MEASUREMENTS.md](docs/testing/MEASUREMENTS.md).
- Changes to the project format need a higher `PROJECT_FORMAT_VERSION` and a migration that opens older files. Database changes need an Alembic migration; never edit one that is already on `main`.

## Where things go

`web/src/dsp` is pure signal processing with no browser APIs. `engine` mixes. `workers` runs long jobs. `lib` holds storage and domain logic. `content` holds lessons, exercises and presets. `pages` and `ui` are the interface. The server in `api/` stays optional: the web app must work when it is absent.

## Branch protection

Recommended for `main` (a repository administrator sets this under Settings → Branches): require a pull request, require the CI checks *Web*, *API* and *End to end*, block force pushes and deletions. These rules cannot be set from the code, so check that they are active.
