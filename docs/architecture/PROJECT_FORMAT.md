# Project format

Current version: 2 (`PROJECT_FORMAT_VERSION` in `web/src/engine/types.ts`).

A project is one JSON document. Times are seconds, gains are decibels.

```text
Project
├─ formatVersion, id, name, template, createdAt, updatedAt
├─ sampleRate, bpm, timeSignature, key, loop, metronome, notes
├─ masterDb, masterEffects[], markers[], exportConfig
└─ tracks[]
   ├─ kind (audio | instrument | bus), role, volume, pan, mute, solo, armed
   ├─ output, sends[], effects[], automation[]
   ├─ regions[]  start, duration, offset, fades, gain, reverse, assetId or notes[]
   └─ takes[]    alternative regions, kept but not played
```

A region never contains audio. `processing` records the original asset and the steps applied, so corrections can be undone after months.

## Reading

`parseProject()` is the only way in, for local data, backups and server documents. It fills in missing fields, limits numbers to safe ranges, drops unknown effects and refuses a document from a newer version instead of damaging it.

## Changing the format

1. Raise `PROJECT_FORMAT_VERSION`.
2. Add the upgrade step to `lib/projects.ts`; keep all earlier ones.
3. Add a test with a document in the old format (`tests/project.test.ts`).

## Backup file

`.wanger` is a ZIP with `project.json`, `assets.json` and `audio/<asset>.<channel>.f32` (raw little-endian 32-bit floats). It opens as a copy with new identifiers, so it cannot overwrite an existing project. Any ZIP tool can read it, and the audio can be imported elsewhere as raw data.
