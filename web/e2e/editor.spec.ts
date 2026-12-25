import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'
import { file, ready } from './util'

const audit = async (page: Page, where: string) => {
  // panels fade in; colours are only final afterwards
  await page.waitForTimeout(250)
  const r = await new AxeBuilder({ page: page as never })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  expect(
    r.violations.map((v) => `${where}: ${v.id} ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`),
  ).toEqual([])
}

for (const [lang, theme] of [
  ['en', 'dark'],
  ['fa', 'light'],
] as const)
  test(`editor panels, export, cover and song pass axe: ${lang} ${theme}`, async ({ page }) => {
    page.setDefaultTimeout(6000)
    const errors = await ready(page, { lang, theme })
    await page.goto('/studio')
    await page.locator('input[type=file]').first().setInputFiles(file('mic.wav'))
    await page.locator('[role=button][aria-label*="mic"]').first().click()
    const tabs = page
      .getByRole('group', { name: lang === 'fa' ? 'پنل‌ها' : 'Panels', exact: true })
      .getByRole('button')
    const n = await tabs.count()
    expect(n).toBeGreaterThan(5)
    for (let i = 0; i < n; i++) {
      await tabs.nth(i).click()
      await audit(page, `panel ${await tabs.nth(i).innerText()}`)
    }
    await page.locator('header button').last().click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await audit(page, 'export')

    await page.goto('/cover')
    await page.locator('input[type=file]').first().setInputFiles(file('mic.wav'))
    await expect(page).toHaveURL(/cover\//)
    await expect(page.locator('h1')).toHaveText('mic')
    await audit(page, 'cover')
    await page.goto('/songs')
    await page.locator('input[type=file]').first().setInputFiles(file('mic.wav'))
    await expect(page.locator('main input[value="mic"]')).toBeVisible()
    await audit(page, 'song')
    expect(errors).toEqual([])
  })
