# System architecture

```mermaid
flowchart LR
  subgraph Browser
    UI["React interface"] --> Stores["Zustand stores"]
    Stores --> DB[("IndexedDB<br/>projects, audio, practice")]
    Stores --> Host["Audio host"]
    Host <--> WL["AudioWorklet<br/>mix engine"]
    Stores --> W["Worker<br/>analysis, stems, export"]
  end
  UI -. optional .-> API["FastAPI server"]
  API --> PG[("PostgreSQL or SQLite")]
  API --> FS[("Audio files on disk")]
  API --> Jobs["Job threads<br/>Demucs, ffmpeg"]
  API -. optional .-> AI["AI model you choose"]
```

## Shape

A local-first web app and an optional modular monolith. The web app is complete without the server; `useServer.probe()` asks `/api/meta` once, and features that need a server explain themselves when none answers.

| Part | Technology | Why |
|---|---|---|
| Interface | React 19, TypeScript, Vite, Tailwind 4, React Router | Requested stack |
| State | Zustand | Small, and usable outside React, which the audio host needs |
| Local storage | IndexedDB through `idb` | The only browser store that holds hours of audio |
| Signal processing | TypeScript, no libraries | One implementation runs in the worklet, the worker and the tests |
| Encoding | Mediabunny with LAME, libFLAC and AAC in WebAssembly | Loaded only on export |
| Server | FastAPI, SQLAlchemy 2, Alembic, PostgreSQL or SQLite | Requested stack; SQLite makes a one-person server trivial |
| Jobs | Database-backed queue with threads | Survives restarts without Redis or Celery |

## Decisions

- **No TanStack Query.** Almost all data is local. The few server calls go through one 90-line client in `lib/api.ts`.
- **No NumPy, SciPy or librosa on the server.** Analysis happens on the device, so recordings do not have to be uploaded.
- **Preview equals export.** The worklet and the export worker run the same `MixEngine`.
- **Demucs is an optional extra.** It is MIT-licensed and far better than the on-device separator, but needs about 1 GB of packages. Releases are rare (4.1.0 in July 2026, the one before in 2023), so it sits behind a small adapter (`separate()` in `worker.py`, `StemEngine` in `songTools.ts`).
- **One origin.** In production the server also serves the built app, which keeps cookies `SameSite` and avoids CORS.

## Code map

`web/src`: `dsp` signal processing · `engine` mixing, effects, edits, worklet · `workers` long jobs · `lib` storage, theory, practice logic, assistant, API client · `content` lessons, exercises, presets · `store` state · `pages`, `ui` interface · `i18n` text.

`api/wanger`: `routes` endpoints by area · `models` tables · `worker` jobs · `storage` files · `deps` sessions, rate limits · `config` settings.

## Scaling, if it is ever needed

Run `python -m wanger.worker` in its own container with `WANGER_WORKER_THREADS=0` on the web process; both need the same database and storage volume. `Storage` is a small class, so object storage can replace the directory. Neither has been needed or load-tested.
