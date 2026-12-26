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
  if (process.env.CI)
    page.on('console', (m) => m.type() === 'error' && console.warn('page:', m.text(), m.location().url))
  // Playwright's WebKit has no microphone, so there the page is given a generated one; everything after the
  // permission prompt is the app's own code. Chromium and Firefox use their built-in fake devices.
  if (page.context().browser()?.browserType().name() === 'webkit') await page.addInitScript(fakeMicrophone)
  await page.addInitScript(
    (s) => {
      if (!localStorage.getItem('wanger-settings')) localStorage.setItem('wanger-settings', s)
    },
    JSON.stringify({ state: { onboarded: true, ...o }, version: 1 }),
  )
  return errors
}

export const file = (name: string): string => `${import.meta.dirname}/.tmp/${name}`

function fakeMicrophone(): void {
  const media = (navigator.mediaDevices ?? {}) as MediaDevices
  media.getUserMedia = async () => {
    const c = new AudioContext()
    const out = c.createMediaStreamDestination()
    const osc = c.createOscillator()
    const gain = c.createGain()
    osc.type = 'triangle'
    osc.frequency.value = 220
    gain.gain.value = 0
    for (let t = 0; t < 60; t += 0.5) {
      gain.gain.setValueAtTime(0.5, c.currentTime + t)
      gain.gain.exponentialRampToValueAtTime(0.01, c.currentTime + t + 0.45)
    }
    osc.connect(gain).connect(out)
    osc.start()
    await c.resume()
    return out.stream
  }
}
