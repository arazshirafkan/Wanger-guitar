# API

Base path `/api`. A running server lists every field at `/api/docs`.

## Conventions

- JSON in camelCase. Audio is raw bytes.
- Session cookie `wanger_session`: HttpOnly, SameSite=Lax, Secure by default.
- Every request that changes something needs the header `X-Wanger: 1`, otherwise 403 `missing-header`.
- Errors are `{"detail": "<code>"}`. The client translates codes; validation errors name fields but never repeat values.
- Things you may not see answer 404, not 403.

## Endpoints

| Path | Methods | Purpose |
|---|---|---|
| `/meta`, `/health` | GET | Version and available features; database check |
| `/auth/register`, `/auth/login`, `/auth/logout` | POST | Session |
| `/auth/password` | PUT | Change it; signs out other devices |
| `/auth/forgot`, `/auth/reset` | POST | Reset by email; the first answers the same for unknown addresses |
| `/auth/verify`, `/auth/verify/send` | POST | Confirm the address |
| `/auth/me` | GET, DELETE | Account; deletion removes files too |
| `/auth/me/export` | GET | Everything stored about the account |
| `/projects` | GET | Own and shared |
| `/projects/{id}` | GET, PUT, DELETE | Document; `?revision=` for an older one |
| `/projects/{id}/revisions` | GET | History |
| `/projects/{id}/members` | GET, POST | Sharing |
| `/projects/{id}/members/{user}` | DELETE | End sharing or leave |
| `/assets/{id}` | GET, PUT | Audio. `/status` tells whether an upload is needed |
| `/usage` | GET | Storage used and allowed |
| `/practice/sync`, `/practice` | POST; DELETE | Merge two devices; erase |
| `/community/presets` | GET, POST | Search and publish |
| `/community/presets/{id}` | DELETE | Own presets; `/install` and `/report` with POST |
| `/community/moderation` | GET | Reported presets, moderators only; `/{id}/approve` with POST, `/{id}` with DELETE |
| `/jobs` | POST | `{"kind": "stems" \| "transcode", "assetId"}` |
| `/jobs/{id}` | GET, DELETE | Progress, cancel; `/results/{name}` for files |
| `/ai/chat` | POST | Text-only proxy to the configured model |

## Saving without losing work

The client uploads missing recordings first, then sends the document with the revision it started from. If the server has moved on it answers 409 `conflict`, and the player chooses: take the server's version or overwrite it. Nothing is merged silently, and the server keeps the last 20 revisions.

## Limits

Defaults, all configurable: 400 MB per upload, 8 MB per document, 2 GB per account, 10 sign-in attempts per minute, 3 open jobs and 50 AI requests per day for each account.
