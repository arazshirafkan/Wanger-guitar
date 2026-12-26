import { defineConfig, devices } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'

// The API serves the built app from its own origin, as the Docker image does, so cookies and CSP are tested too.
const data = process.env.WG_E2E_DATA ?? (process.env.WG_E2E_DATA = mkdtempSync(`${tmpdir()}/wanger-e2e-`))
export default defineConfig({
  testDir: 'e2e-server',
  globalSetup: './e2e/setup.ts',
  timeout: 60_000,
  workers: 1,
  reporter: process.env.CI ? 'github' : 'list',
  use: { ...devices['Desktop Chrome'], baseURL: 'http://localhost:8123' },
  webServer: {
    cwd: '../api',
    command:
      'uv run --no-sync alembic upgrade head && uv run --no-sync uvicorn --factory wanger.main:create_app --port 8123',
    url: 'http://localhost:8123/api/health',
    env: {
      WANGER_DATABASE_URL: `sqlite:///${data}/t.db`,
      WANGER_STORAGE_DIR: `${data}/files`,
      WANGER_WEB_DIR: '../web/dist',
      WANGER_SECURE_COOKIES: 'false',
      // the suite signs up more people per minute than one address may
      WANGER_LOGIN_ATTEMPTS_PER_MINUTE: '100',
      WANGER_SMTP_HOST: '127.0.0.1',
      WANGER_SMTP_PORT: '8125',
      WANGER_SMTP_SECURITY: 'none',
      WANGER_MAIL_FROM: 'app@example.com',
      WANGER_PUBLIC_URL: 'http://localhost:8123',
      WANGER_ADMIN_EMAILS: '["mod@example.com"]',
      WANGER_OPERATOR_NAME: 'Test Operator',
    },
  },
})
