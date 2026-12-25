import type { Page } from '@playwright/test'

export async function ready(page: Page, o: Record<string, unknown> = {}): Promise<string[]> {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  // the optional server is absent in these tests, so its probe is allowed to fail
  page.on(
    'console',
    (m) =>
      m.type() === 'error' &&
      !/api\/meta|Failed to load resource/.test(m.text() + m.location().url) &&
      errors.push(m.text()),
  )
  await page.addInitScript(
    (s) => {
      if (!localStorage.getItem('wanger-settings')) localStorage.setItem('wanger-settings', s)
    },
    JSON.stringify({ state: { onboarded: true, ...o }, version: 1 }),
  )
  return errors
}

export const file = (name: string): string => `${import.meta.dirname}/.tmp/${name}`
