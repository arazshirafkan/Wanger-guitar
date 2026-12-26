import { expect, test } from '@playwright/test'
import { file, ready } from './util'

test('record, edit, undo, reload and play back', async ({ page }) => {
  const errors = await ready(page)
  await page.goto('/studio')
  await page.getByRole('button', { name: 'Record an idea' }).click()
  await expect(page.getByRole('heading', { name: /Studio:/ })).toBeAttached()
  await page.getByRole('button', { name: 'Count-in' }).click()
  await page.getByRole('button', { name: 'Record', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Stop recording' })).toBeVisible()
  await page.waitForTimeout(4000)
  await page.getByRole('button', { name: 'Stop recording' }).click()
  const regions = page.getByRole('button', { name: /starts at/ })
  await expect(regions).toHaveCount(1)
  const length = Number(/([\d.]+) s long/.exec((await regions.first().getAttribute('aria-label'))!)![1])
  expect(length).toBeGreaterThan(3)
  expect(length).toBeLessThan(5.5)
  await page.waitForTimeout(300)
  await page.screenshot({ path: test.info().outputPath('recorded.png') })

  // split at the playhead, then undo and redo
  await regions.first().click({ position: { x: 60, y: 30 } })
  await page.getByRole('button', { name: 'Back to start' }).click()
  await page.keyboard.press('ArrowRight')
  await page.getByRole('slider', { name: 'Playhead' }).focus()
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight')
  await page.keyboard.press('s')
  await expect(regions).toHaveCount(2)
  await page.keyboard.press('Control+z')
  await expect(regions).toHaveCount(1)
  await page.keyboard.press('Control+Shift+z')
  await expect(regions).toHaveCount(2)

  await expect(page.getByText('Saved', { exact: true })).toBeVisible()
  await page.reload()
  await expect(regions).toHaveCount(2)
  await page.getByRole('button', { name: 'Play', exact: true }).click()
  await expect
    .poll(
      () =>
        page
          .getByRole('img', { name: 'Level' })
          .first()
          .evaluate((el) =>
            Number(/\(([\d.]+)/.exec((el.children[0]!.children[0] as HTMLElement).style.transform)?.[1] ?? 0),
          ),
      { timeout: 6000 },
    )
    .toBeGreaterThan(0.3)
  await page.getByRole('button', { name: 'Pause' }).click()
  expect(errors).toEqual([])
})

test('recording can be paused and continued without losing the first part', async ({ page }) => {
  await ready(page)
  await page.goto('/studio')
  await page.getByRole('button', { name: 'Record an idea' }).click()
  await page.getByRole('button', { name: 'Count-in' }).click()
  const regions = page.getByRole('button', { name: /starts at/ })
  for (const n of [1, 2, 3]) {
    await page.getByRole('button', { name: 'Record', exact: true }).click()
    await page.waitForTimeout(1500)
    await page.getByRole('button', { name: /Pause recording/ }).click()
    await expect(regions).toHaveCount(n)
  }
  const at = await regions.evaluateAll((l) =>
    l.map((e) => /([\d.]+) s long.*?([\d.]+)|starts at ([\d.]+)/.exec(e.getAttribute('aria-label')!)![0]),
  )
  expect(new Set(at).size).toBe(3)
})

test('panels open and work on an imported take', async ({ page }) => {
  const errors = await ready(page)
  await page.goto('/studio')
  await page.locator('input[type=file]').first().setInputFiles(file('mic.wav'))
  const region = page.getByRole('button', { name: /starts at/ })
  await expect(region).toHaveCount(1)
  await region.first().click()
  const panel = (name: string) => page.getByRole('button', { name, exact: true }).last()

  await panel('Pitch').click()
  await page.getByRole('button', { name: 'Single-note guitar' }).click()
  await page
    .getByRole('combobox', { name: /^Scale/ })
    .last()
    .selectOption('custom')
  await page.getByRole('button', { name: 'F#', exact: true }).click()
  await page.getByRole('button', { name: 'Find the notes' }).click()
  await expect(page.getByText(/\d+ notes\./)).toBeVisible({ timeout: 20_000 })
  await page.getByRole('button', { name: 'Make corrected version' }).click()
  await page.getByRole('button', { name: 'Use this version' }).click({ timeout: 20_000 })
  await panel('Clean up').click()
  await page.getByRole('button', { name: 'Check this region' }).click()
  await expect(page.getByText('Noise floor')).toBeVisible({ timeout: 20_000 })
  await panel('Mixer').click()
  await expect(page.getByText('Master').first()).toBeVisible()
  await panel('Effects').click()
  await page.getByRole('button', { name: 'Add effect' }).click()
  await page.getByRole('button', { name: 'Reverb', exact: true }).click()
  await expect(page.getByText('Pre-delay')).toBeVisible()
  await panel('Vocal').click()
  await panel('Takes').click()
  await panel('Notes').click()
  expect(errors).toEqual([])
})

test('backup, delete and restore a project', async ({ page }) => {
  await ready(page)
  await page.goto('/studio')
  await page.locator('input[type=file]').first().setInputFiles(file('mic.wav'))
  await expect(page.getByRole('button', { name: /starts at/ })).toHaveCount(1)
  await page.goto('/projects')
  const dl = page.waitForEvent('download')
  await page.getByRole('button', { name: /Save backup file/ }).click()
  const path = test.info().outputPath('p.wanger')
  await (await dl).saveAs(path)
  await page.getByRole('button', { name: /^Delete: mic/ }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click()
  await expect(page.getByText('No projects yet')).toBeVisible()
  await page.locator('input[type=file]').setInputFiles(path)
  await page.getByRole('link', { name: /mic/ }).click()
  await expect(page.getByRole('button', { name: /starts at/ })).toHaveCount(1)
  await expect(page.getByText(/missing from this device/)).toHaveCount(0)
})
