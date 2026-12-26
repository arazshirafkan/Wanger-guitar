import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { ready } from './util'

const ROUTES = [
  '/',
  '/learn',
  '/learn/lesson/hold-and-tune',
  '/learn/scales',
  '/learn/chords',
  '/learn/quiz/theory',
  '/learn/quiz/fretboard',
  '/learn/tuner',
  '/practice',
  '/intelligence',
  '/studio',
  '/cover',
  '/songs',
  '/projects',
  '/presets',
  '/community',
  '/profile',
  '/settings',
  '/privacy',
  '/account/reset',
  '/nowhere',
]

for (const [lang, theme] of [
  ['en', 'dark'],
  ['fa', 'light'],
] as const)
  test(`every page renders cleanly and passes axe: ${lang} ${theme}`, async ({ page }) => {
    test.setTimeout(120_000)
    const errors = await ready(page, { lang, theme })
    for (const r of ROUTES) {
      await page.goto(r)
      await expect(page.locator('h1').first(), r).toBeVisible()
      await expect(page.locator('html')).toHaveAttribute('dir', lang === 'fa' ? 'rtl' : 'ltr')
      const wide = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      )
      expect.soft(wide, `${r} scrolls sideways`).toBeLessThanOrEqual(0)
      const a = await new AxeBuilder({ page: page as never })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
        .analyze()
      expect
        .soft(
          a.violations.map(
            (v) =>
              `${r} ${v.id}: ${v.nodes
                .slice(0, 3)
                .map((n) => n.target.join(' ') + ' ' + (n.any[0]?.message ?? ''))
                .join(' | ')}`,
          ),
        )
        .toEqual([])
    }
    expect(errors).toEqual([])
  })
