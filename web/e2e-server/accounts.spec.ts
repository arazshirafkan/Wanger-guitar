import AxeBuilder from '@axe-core/playwright'
import type { Browser, Page } from '@playwright/test'
import { expect, test } from '@playwright/test'
import { ready } from '../e2e/util'
import { mailbox } from './mail'

let box: ReturnType<typeof mailbox>
test.beforeAll(() => {
  box = mailbox(8125)
})
test.afterAll(() => box.close())
const mail = async (n: number) => {
  await expect.poll(() => box.links.length).toBe(n)
  return box.links[n - 1]!
}

async function join(browser: Browser, email: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage()
  await ready(page)
  await page.goto('/profile')
  await page.getByRole('button', { name: 'Create account' }).first().click()
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill('correct horse battery')
  await page.getByRole('button', { name: 'Create account' }).last().click()
  await expect(page.getByText('Signed in as')).toBeVisible()
  return page
}

test('confirm the address, change the password, then recover a forgotten one by email', async ({
  browser,
}) => {
  const from = box.links.length
  const page = await join(browser, 'eve@example.com')
  await expect(page.getByText('not confirmed yet')).toBeVisible()
  await page.goto(await mail(from + 1))
  await expect(page.getByText('Your email address is confirmed.')).toBeVisible()
  expect(page.url()).not.toContain('#')
  await page.goto('/profile')
  await expect(page.getByText('Signed in as')).toBeVisible()
  await expect(page.getByText('not confirmed yet')).toHaveCount(0)

  await page.getByRole('button', { name: 'Change password' }).click()
  await page.getByLabel('Current password').fill('correct horse battery')
  await page.getByLabel('New password').fill('second password here')
  await page.getByRole('button', { name: 'Change password' }).last().click()
  await expect(page.getByText(/Password changed/)).toBeVisible()
  await page.getByRole('button', { name: 'Sign out' }).click()

  // a visitor who opens the link on another device has never seen the app before
  await page.getByRole('button', { name: 'Forgot your password?' }).click()
  await page.getByLabel('Email').fill('eve@example.com')
  await page.getByRole('button', { name: 'Send link' }).click()
  await expect(page.getByText(/a link is on its way/)).toBeVisible()
  const link = await mail(from + 2)
  const other = await (await browser.newContext()).newPage()
  await other.goto(link)
  await other.getByLabel('New password').fill('third password here')
  await other.getByRole('button', { name: 'Change password' }).click()
  await expect(other.getByText(/Password changed/)).toBeVisible()
  await other.getByRole('link', { name: 'Go to your profile' }).click()
  await expect(other.getByText('eve@example.com')).toBeVisible()
  await other.goto(link)
  await other.getByLabel('New password').fill('fourth password here')
  await other.getByRole('button', { name: 'Change password' }).click()
  await expect(other.getByText(/expired or was already used/)).toBeVisible()
  await other.goto('/privacy')
  await expect(other.getByText('This server is run by Test Operator.')).toBeVisible()
})

test('a reported preset reaches the moderator, who can keep or delete it', async ({ browser }) => {
  const from = box.links.length
  const mod = await join(browser, 'mod@example.com')
  await mod.goto(await mail(from + 1))
  await expect(mod.getByText('Your email address is confirmed.')).toBeVisible()
  const author = await join(browser, 'fay@example.com')
  await author.evaluate(() =>
    fetch('/api/community/presets', {
      method: 'POST',
      headers: { 'X-Wanger': '1', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Too Loud',
        category: 'mine',
        target: 'guitar',
        effects: [{ type: 'reverb', params: { mix: 30 } }],
      }),
    }),
  )
  const reader = await join(browser, 'gus@example.com')
  const report = async () => {
    await reader.goto('/community')
    await reader
      .getByRole('listitem')
      .filter({ hasText: 'Too Loud' })
      .getByRole('button', { name: 'Report' })
      .click()
    await reader.getByRole('button', { name: /dangerously loud/ }).click()
    await expect(reader.getByText('Reported. Thank you.')).toBeVisible()
  }
  await report()
  await expect(reader.getByText('Reported presets')).toHaveCount(0)
  await mod.goto('/community')
  await expect(mod.getByText(/dangerously loud: 1/)).toBeVisible()
  const axe = await new AxeBuilder({ page: mod as never }).withTags(['wcag2a', 'wcag2aa']).analyze()
  expect(axe.violations.map((v) => v.id)).toEqual([])
  await mod.getByRole('button', { name: /Keep and clear reports: Too Loud/ }).click()
  await expect(mod.getByText('No open reports.')).toBeVisible()
  await report()
  await mod.reload()
  await mod
    .getByRole('listitem')
    .filter({ hasText: /dangerously loud/ })
    .getByRole('button', { name: 'Delete' })
    .click()
  await mod.getByRole('dialog').getByRole('button', { name: 'Delete' }).click()
  await expect(mod.getByText('No open reports.')).toBeVisible()
  await expect(mod.getByText('Too Loud')).toHaveCount(0)
})
