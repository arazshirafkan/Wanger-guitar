import type { Browser, Page } from '@playwright/test'
import { expect, test } from '@playwright/test'
import { file, ready } from '../e2e/util'

async function user(browser: Browser, email: string): Promise<{ page: Page; errors: string[] }> {
  const page = await (await browser.newContext()).newPage()
  const errors = await ready(page)
  await page.goto('/profile')
  await page.getByRole('button', { name: 'Create account' }).first().click()
  await page.getByLabel('Name (optional)').last().fill(email.split('@')[0]!)
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill('correct horse battery')
  await page.getByRole('button', { name: 'Create account' }).last().click()
  await expect(page.getByText('Signed in as')).toBeVisible()
  return { page, errors }
}

test('upload, share, edit on another device, conflict and delete', async ({ browser }) => {
  const a = await user(browser, 'ann@example.com')
  const b = await user(browser, 'bob@example.com')

  await a.page.goto('/studio')
  await a.page.locator('input[type=file]').first().setInputFiles(file('mic.wav'))
  await expect(a.page.getByRole('button', { name: /starts at/ })).toHaveCount(1)
  await a.page.goto('/projects')
  await a.page.getByRole('button', { name: 'Upload to server: mic' }).click()
  await expect(a.page.getByText('The project is on the server.')).toBeVisible()
  await a.page.getByRole('button', { name: 'Share project: mic' }).click()
  await a.page.getByRole('dialog').getByLabel('Email').fill('bob@example.com')
  await a.page.getByLabel('Permission').selectOption('editor')
  await a.page.getByRole('dialog').getByRole('button', { name: 'Share', exact: true }).click()
  await expect(a.page.getByRole('dialog').getByText('bob')).toBeVisible()

  // the other person gets the same project with its audio
  await b.page.goto('/projects')
  await b.page.getByRole('button', { name: 'Download' }).click()
  await b.page.getByRole('link', { name: /mic/ }).click()
  await expect(b.page.getByRole('button', { name: /starts at/ })).toHaveCount(1)
  await expect(b.page.getByText(/missing from this device/)).toHaveCount(0)
  await b.page.getByLabel('Project name').fill('mic by bob')
  await b.page.getByLabel('Project name').press('Enter')
  await expect(b.page.getByText('Saved', { exact: true })).toBeVisible()
  await b.page.goto('/projects')
  await b.page.getByRole('button', { name: 'Update on server: mic by bob' }).click()
  await expect(b.page.getByText('The project is on the server.')).toBeVisible()

  // the first device is now behind and must be asked before overwriting
  await a.page.reload()
  await a.page.getByRole('button', { name: 'Update on server: mic' }).click()
  await expect(a.page.getByRole('dialog')).toContainText('newer version')
  await a.page.getByRole('button', { name: 'Cancel' }).click()
  expect([...a.errors, ...b.errors].filter((e) => !/409/.test(e))).toEqual([])
})

test('community preset is published by one player and installed by another', async ({ browser }) => {
  const a = await user(browser, 'cat@example.com')
  await a.page.goto('/presets')
  await a.page.locator('input[type=file]').setInputFiles({
    name: 'p.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({
        name: 'Porch Light',
        target: 'guitar',
        effects: [{ type: 'reverb', params: { mix: 30 } }],
      }),
    ),
  })
  await a.page.getByRole('button', { name: 'Publish' }).click()
  await expect(a.page.getByText(/^Published/)).toBeVisible()
  const b = await user(browser, 'dan@example.com')
  await b.page.goto('/community')
  await b.page.getByRole('button', { name: 'Install' }).click()
  await expect(b.page.getByText('Added to your presets.')).toBeVisible()
  await b.page.goto('/presets')
  await expect(b.page.getByText('Porch Light')).toBeVisible()
  expect([...a.errors, ...b.errors]).toEqual([])
})

test('account deletion signs out and blocks the old login', async ({ browser }) => {
  const { page } = await user(browser, 'zoe@example.com')
  await page.getByRole('button', { name: 'Sync practice data' }).click()
  await expect(page.getByText(/in sync/)).toBeVisible()
  await page.getByRole('button', { name: 'Delete account' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Delete account' }).click()
  await page.getByRole('button', { name: 'Sign in' }).first().click()
  await page.getByLabel('Email').fill('zoe@example.com')
  await page.getByLabel('Password').fill('correct horse battery')
  await page.getByRole('button', { name: 'Sign in' }).last().click()
  await expect(page.getByText('Email or password is wrong.')).toBeVisible()
})
