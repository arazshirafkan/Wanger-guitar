# Development setup

Needed: Node 22+, and for the server Python 3.12, [uv](https://docs.astral.sh/uv/) and ffmpeg.

## Web app

```sh
cd web
npm ci
npm run dev          # http://localhost:5173, forwards /api to port 8000
```

| Command | Does |
|---|---|
| `npm run build` | Type check and production build into `dist/` |
| `npm run lint`, `npm run format` | ESLint; Prettier |
| `npm test` | Unit tests |
| `npx playwright install chromium` | Once, before the browser tests |
| `npm run e2e` | Browser tests; build first. Needs ffmpeg |
| `npm run e2e:server` | Browser tests with the server; build first and run `uv sync` in `api/` |
| `npm run e2e:browsers -- --project firefox` | The same tests in Firefox (`webkit` and `iphone` for WebKit). Install the engine first |
| `npm run measure:real` | Analysis of real guitar and voice, about 4 minutes. Run `python3 tests/real/prepare.py DIR` once (750 MB) and set `WG_REAL_DIR=DIR` |
| `npm run measure` | Audio measurements, about a minute |

Browsers allow microphones only on `localhost` or HTTPS.

## Server

```sh
cd api
uv sync                              # add --extra stems for Demucs (about 1 GB, not on Intel Macs)
mkdir -p data
export WANGER_SECURE_COOKIES=false   # only for http://localhost
uv run alembic upgrade head
uv run uvicorn --factory wanger.main:create_app --reload
```

SQLite is the default. For PostgreSQL set `WANGER_DATABASE_URL=postgresql+psycopg://user:password@host/database`.

Checks: `uv run ruff check .`, `uv run ruff format .`, `uv run mypy`, `uv run pytest`, `uv run bandit -q -r wanger`, `uv run pip-audit --skip-editable`. To test on PostgreSQL set `WANGER_TEST_DATABASE_URL` to an **empty throw-away database**: the tests erase it.

New migration: change `models.py`, run `uv run alembic revision --autogenerate -m "…"`, read the result, then run the tests.

## Settings

All start with `WANGER_` and may be in `api/.env`.

| Name | Default | Meaning |
|---|---|---|
| `DATABASE_URL` | `sqlite:///data/wanger.db` | Database |
| `STORAGE_DIR` | `data/assets` | Audio files |
| `WEB_DIR` | – | Serve a built web app from this directory |
| `ALLOWED_ORIGINS` | `[]` | JSON list, only when the web app is on another origin |
| `SECURE_COOKIES` | `true` | Must be true on HTTPS |
| `TRUST_PROXY` | `false` | Read client addresses from your reverse proxy |
| `REGISTRATION` | `true` | Allow new accounts |
| `SESSION_DAYS` | `30` | Sign-in lifetime |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURITY`, `SMTP_USER`, `SMTP_PASSWORD` | –, 587, `starttls` | Any mail provider, for password resets and address checks. Security is `starttls`, `tls` or `none` |
| `MAIL_FROM`, `PUBLIC_URL` | – | Sender, and the app's address for links. Without them no mail is sent |
| `ADMIN_EMAILS` | `[]` | JSON list of people who review reported presets; they must confirm their address first |
| `OPERATOR_NAME`, `OPERATOR_CONTACT` | – | Shown on the privacy page |
| `MAX_UPLOAD_BYTES`, `USER_QUOTA_BYTES` | 400 MB, 2 GB | Storage limits |
| `KEEP_REVISIONS` | `20` | Versions per project |
| `WORKER_THREADS` | `1` | 0 when `python -m wanger.worker` runs separately |
| `STEMS_MODEL` | `htdemucs` | Demucs model, downloaded on first use |
| `AI_BASE_URL`, `AI_MODEL`, `AI_API_KEY` | – | OpenAI-compatible endpoint |
| `AI_DAILY_LIMIT` | `50` | Requests per account and day |

The web build reads `VITE_API_URL` (server on another origin) and `WG_BASE` (path when the app is not at the root).

## Deploying

Nothing is deployed yet.

**Web app only, free, on GitHub Pages.** Everything except accounts, sync and community works.

1. In the repository: Settings → Pages → Source: **GitHub Actions**.
2. Actions → **Publish to GitHub Pages** → Run workflow, on `main`.

The page is then public at `https://<owner>.github.io/<repository>/`. To take it down, unpublish it in Settings → Pages. Any other static host works too if it serves `index.html` for unknown paths and uses HTTPS.

**With the server.** Use the Docker image behind an HTTPS reverse proxy. Before strangers sign up:

- [ ] HTTPS, with `WANGER_SECURE_COOKIES=true` and `WANGER_TRUST_PROXY=true`
- [ ] SMTP settings, and a password reset tried on yourself
- [ ] `WANGER_ADMIN_EMAILS`, `WANGER_OPERATOR_NAME` and `WANGER_OPERATOR_CONTACT`
- [ ] Encrypted disk and tested backups of the database and the file volume
- [ ] The privacy page read by someone who knows the law where you operate
