# Security

## Report a problem

Use **Security → Report a vulnerability** on this repository's GitHub page. That keeps the report private until a fix is out. If the button is missing, open an issue that says only that you have a security report, without details.

Please include the version or commit, the steps, and what an attacker could reach. Do not test against other people's servers or data.

Only the latest commit on `main` receives fixes. This is a small volunteer project, so no response time is promised.

## Running a server

- Serve it over HTTPS and set `WANGER_SECURE_COOKIES=true`. Browsers also refuse microphones on plain HTTP, except on localhost.
- Set `WANGER_REGISTRATION=false` once the accounts you want exist.
- Set `WANGER_TRUST_PROXY=true` only behind your own reverse proxy. Otherwise clients can forge the address used for rate limits.
- Back up the database and the storage directory together.

The [threat model](docs/security/THREAT_MODEL.md) lists protections and known gaps.
