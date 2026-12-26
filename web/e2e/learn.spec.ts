import { expect, test } from '@playwright/test'
import { file, ready } from './util'

test('record an exercise and get a report', async ({ page }) => {
  const errors = await ready(page)
  await page.goto('/practice')
  await page.locator('#exercises a[href^="/practice/"]').first().click()
  await page.getByRole('button', { name: 'Record and analyse' }).click()
  await page.waitForTimeout(9000)
  await page.getByRole('button', { name: 'Stop' }).click()
  await expect(page.getByText(/Overall score|Not enough to score/)).toBeVisible({ timeout: 20_000 })
  await page.goto('/intelligence')
  await expect(page.getByRole('button', { name: /BPM|\d{4}/ }).filter({ hasText: /\d:\d\d/ })).toHaveCount(1)
  expect(errors).toEqual([])
})

test('song explorer finds key, tempo and chords', async ({ page }) => {
  const errors = await ready(page)
  await page.goto('/songs')
  await page.locator('input[type=file]').setInputFiles(file('song.wav'))
  await page.getByRole('button', { name: 'Analyse song' }).click()
  await expect(page.getByText('C major')).toBeVisible({ timeout: 30_000 })
  await expect(page.getByText(/\b(120|60|240) BPM/).first()).toBeVisible()
  const chords = await page.getByRole('list', { name: 'Chords' }).getByRole('button').allInnerTexts()
  for (const c of ['C', 'G', 'Am', 'F'])
    expect(
      chords.some((x) => x.startsWith(`${c}\n`)),
      `${c} in ${chords.join()}`,
    ).toBe(true)
  expect(errors).toEqual([])
})

test('cover: analyse, split, line up on approval, check', async ({ page }) => {
  test.setTimeout(120_000)
  const errors = await ready(page)
  await page.goto('/cover')
  await page.locator('input[type=file]').setInputFiles(file('song.wav'))
  const step = (n: string) =>
    page.getByRole('navigation', { name: 'Cover steps' }).getByRole('button', { name: n }).click()
  await page.getByRole('button', { name: 'Analyse song' }).click()
  await page.getByRole('button', { name: /Use this tempo/ }).click({ timeout: 30_000 })
  await step('Backing')
  await page.getByRole('button', { name: 'Split the song' }).click()
  await expect(page.getByText('Vocals', { exact: true })).toBeVisible({ timeout: 40_000 })
  await step('Record')
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Import audio' }).first().click()
  await (await chooser).setFiles(file('song.wav'))
  await expect(page.getByText('1 recording', { exact: true })).toBeVisible()
  await step('Line up')
  await page.getByRole('button', { name: 'Suggest a shift' }).first().click()
  await expect(page.getByText(/% confidence/)).toBeVisible({ timeout: 30_000 })
  await step('Check')
  await page.getByRole('button', { name: 'Check the mix' }).click()
  await expect(page.getByText(/LUFS/).first()).toBeVisible({ timeout: 40_000 })
  await step('Export')
  await expect(page.getByRole('button', { name: 'YouTube 16:9' })).toBeVisible()
  expect(errors).toEqual([])
})

test('assistant answers without a server', async ({ page }) => {
  await ready(page)
  await page.goto('/')
  const more = page.getByRole('button', { name: 'More' })
  await expect(more.or(page.getByRole('button', { name: 'Assistant' })).first()).toBeVisible()
  if (await more.isVisible()) await more.click()
  await page.getByRole('button', { name: 'Assistant' }).click()
  await page.getByRole('button', { name: 'Which chords fit A minor?' }).click()
  await expect(page.getByText('Built-in advice')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('complementary', { name: 'Assistant' })).toHaveCount(0)
})
