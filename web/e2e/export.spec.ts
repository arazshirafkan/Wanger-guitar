import { execFileSync } from 'node:child_process'
import { expect, test } from '@playwright/test'
import { file, ready } from './util'

interface Probe {
  format: { duration: string }
  streams: {
    codec_type: string
    codec_name: string
    sample_rate?: string
    width?: number
    height?: number
    bits_per_raw_sample?: string
  }[]
}
const probe = (path: string) =>
  JSON.parse(
    execFileSync('ffprobe', ['-v', 'error', '-of', 'json', '-show_format', '-show_streams', path]).toString(),
  ) as Probe
const loudness = (path: string) => {
  const out = execFileSync('sh', [
    '-c',
    'ffmpeg -hide_banner -nostats -i "$0" -map 0:a -af ebur128=peak=true -f null - 2>&1',
    path,
  ]).toString()
  const all = [...out.matchAll(/I:\s+(-?[\d.]+) LUFS/g)]
  return Number(all[all.length - 1]![1])
}

// ffprobe is an independent reader: it proves that other software can open what the browser wrote
test('audio formats are valid files at the requested loudness', async ({ page }) => {
  test.setTimeout(120_000)
  const errors = await ready(page)
  await page.goto('/studio')
  await page.locator('input[type=file]').first().setInputFiles(file('song.wav'))
  await expect(page.getByRole('button', { name: /starts at/ })).toHaveCount(1)
  await page.getByRole('button', { name: 'Export' }).click()
  const box = page.getByRole('dialog')
  await box.getByRole('switch', { name: 'Match loudness' }).click()
  for (const [format, codec] of [
    ['wav24', 'pcm_s24le'],
    ['wav16', 'pcm_s16le'],
    ['flac', 'flac'],
    ['mp3', 'mp3'],
    ['m4a', 'aac'],
    ['opus', 'opus'],
  ] as const) {
    await box.getByLabel('Format').selectOption(format)
    const dl = page.waitForEvent('download')
    await box.getByRole('button', { name: 'Export', exact: true }).click()
    const path = test.info().outputPath(`x.${format}`)
    await (await dl).saveAs(path)
    const p = probe(path)
    expect(p.streams[0]!.codec_name).toBe(codec)
    expect(Number(p.format.duration)).toBeGreaterThan(24)
    expect(Number(p.format.duration)).toBeLessThan(27)
    expect(Math.abs(loudness(path) + 14), `${format} loudness`).toBeLessThan(0.7)
  }
  expect(errors).toEqual([])
})

test('video export has the right size, picture and sound', async ({ page }) => {
  test.setTimeout(150_000)
  await ready(page)
  await page.goto('/studio')
  await page.locator('input[type=file]').first().setInputFiles(file('mic.wav'))
  await expect(page.getByRole('button', { name: /starts at/ })).toHaveCount(1)
  await page.getByRole('button', { name: 'Export' }).click()
  const box = page.getByRole('dialog')
  await box.getByRole('button', { name: 'Square 1:1' }).click()
  const dl = page.waitForEvent('download', { timeout: 120_000 })
  await box.getByRole('button', { name: 'Export', exact: true }).click()
  const d = await dl
  const path = test.info().outputPath(d.suggestedFilename())
  await d.saveAs(path)
  const p = probe(path)
  const v = p.streams.find((s) => s.codec_type === 'video')!
  expect([v.width, v.height]).toEqual([1080, 1080])
  expect(p.streams.some((s) => s.codec_type === 'audio')).toBe(true)
  expect(Math.abs(Number(p.format.duration) - 8)).toBeLessThan(2.5)
})
