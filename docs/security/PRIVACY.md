# Privacy

Wanger Guitar collects nothing about you. There are no analytics, advertisements, tracking cookies or third-party scripts. Fonts and code are served with the app.

## Where your data is

| Data | Place | Leaves the device |
|---|---|---|
| Recordings, projects, practice history, presets | Your browser's storage | Only when you upload, share or sync |
| Settings, including an AI key you enter | Your browser's storage | The key goes only to the address you entered |
| Error log | Your browser, last 30 entries | Only if you copy it yourself |

Other people who use the same browser profile can open this data. Clearing browser data deletes it. Keep backups.

## With a server

A server is run by you or someone you trust; the project operates none. It stores your email address, a name if you gave one, a password hash (Argon2id), and what you send: projects with their recordings, practice history and presets you publish. Its operator can technically read all of it, because recordings are not encrypted end to end.

| Data | Kept until |
|---|---|
| Projects and recordings | You delete them. Audio is deleted with the last version that uses it; the server keeps 20 versions |
| Uploads outside any project | The job that needed them ends; otherwise removed at the next clean-up after one day |
| Stem and conversion results | 24 hours |
| Sessions | 30 days |
| Reset and confirmation links | One hour and one day, stored as hashes |
| AI requests | Time, model and length only, never the text |

You can export everything as JSON, download each recording, and delete the account with all files at once. If the operator set up email, your address passes through their mail provider when a link is sent. Backups made by the operator are the operator's responsibility.

## AI

- The built-in assistant and all analysis run on your device.
- An AI model is used only after you choose one and agree. It receives your question, recent messages and a short text about the open workspace, such as tempo, track names and measured results. **It never receives audio.**
- Your recordings are not used to train anything.

## Stems

Splitting on the device uploads nothing. Splitting on a server uploads that one song, and the button says so.

## Microphone

Used only while you record, tune or measure latency. The browser shows when it is active.

The app shows this in short form under Settings → Privacy, with the operator's name when a server is connected.

*This page describes the software. It is not legal advice; whoever offers a public server needs their own privacy notice.*
