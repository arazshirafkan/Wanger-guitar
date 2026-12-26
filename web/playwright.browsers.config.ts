import { defineConfig, devices } from '@playwright/test'
import base from './playwright.config'

/** The same tests in the engines behind Firefox and Safari: `npm run e2e:browsers -- --project firefox`. */
export default defineConfig({
  ...base,
  timeout: 90_000,
  use: { baseURL: base.use!.baseURL, trace: 'retain-on-failure' },
  projects: [
    {
      name: 'firefox',
      use: {
        ...devices['Desktop Firefox'],
        viewport: { width: 1440, height: 900 },
        launchOptions: {
          firefoxUserPrefs: {
            'media.navigator.streams.fake': true,
            'media.navigator.permission.disabled': true,
            'media.autoplay.default': 0,
          },
        },
      },
    },
    { name: 'webkit', use: { ...devices['Desktop Safari'], viewport: { width: 1440, height: 900 } } },
    { name: 'iphone', use: { ...devices['iPhone 15'] }, testMatch: /(pages|editor|learn)\.spec\.ts/ },
  ],
})
