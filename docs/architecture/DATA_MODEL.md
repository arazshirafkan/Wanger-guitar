# Data model

## On the device (IndexedDB `wanger-guitar`, version 1)

| Store | Holds |
|---|---|
| `projects` | One JSON document per project ([format](PROJECT_FORMAT.md)) |
| `snapshots` | Up to 20 earlier versions per project |
| `assets`, `chunks`, `peaks` | Audio metadata, PCM in chunks, waveform overview |
| `presets`, `goals`, `songs`, `exports` | What the names say |
| `sessions` | Practice history with reports |
| `evidence` | Single skill observations that make up the profile |
| `kv` | Small values such as the last synced revision |

Settings are in `localStorage` (`wanger-settings`), the error log in `wanger-errors`.

An asset is immutable. Edits point at it; processing writes a new one. Unused assets are removed when a project is deleted, from Settings, and at start-up once they are a day old.

## On the server

Audio is stored as files; the database keeps only metadata.

| Table | Purpose |
|---|---|
| `users`, `profiles`, `user_sessions` | Account, display name, hashed session tokens |
| `projects`, `project_revisions` | Head and the last 20 documents |
| `assets` | Owner, size, checksum, storage key. The key is (owner, id) |
| `project_assets` | Which revision uses which recording; this also decides who may read it |
| `project_members` | Viewer or editor |
| `practice_rows` | Sessions, evidence, goals and own presets as synced rows |
| `email_tokens` | Hashes of one-time reset and confirmation links |
| `shared_presets`, `preset_installs`, `preset_reports` | Community |
| `jobs` | Queue for stems and conversion |
| `ai_requests` | Count and length per request, never the text |
| `rate_events` | Rate limits |

### Compared with the requested entities

Instruments, guitar configurations and user preferences are settings on the device and are not sent to the server. Skill assessments are `evidence` rows inside `practice_rows`. Tracks, regions and effects are parts of the project document and not tables: they are always read and written together, and one JSON document keeps local and server projects identical. Exports stay on the device.

## Migrations

`api/migrations` is applied by `alembic upgrade head`, which the Docker image runs at start. A test fails when tables and models differ, on both SQLite and PostgreSQL.
