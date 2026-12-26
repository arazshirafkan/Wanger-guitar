import { describe, expect, it } from 'vitest'
import { GUITAR_CATEGORIES, VOCAL_CATEGORIES } from '@/content/presets'
import { EFFECTS } from '@/engine/effects'
import { TEMPLATES } from '@/engine/factory'
import { translate } from '@/i18n'
import { messages } from '@/i18n/messages'
import { INTERVAL_IDS } from '@/lib/theory'

const has = (k: string) => expect(messages, k).toHaveProperty([k])
describe('interface strings', () => {
  it('covers keys that are built at run time', () => {
    for (const e of EFFECTS) {
      has(`fx.${e.type}`)
      for (const p of e.params) has(`param.${p.id}`)
    }
    for (const c of [...GUITAR_CATEGORIES, ...VOCAL_CATEGORIES]) has(`preset.${c}`)
    for (const i of INTERVAL_IDS) has(`interval.${i}`)
    for (const x of TEMPLATES) {
      has(`template.${x}`)
      has(`template.${x}.hint`)
    }
    for (const m of ['clarity', 'steady', 'ess', 'double', 'echo', 'room']) has(`vocal.${m}`)
  })
  it('has both languages with the same variables', () => {
    const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()
    for (const [k, [en, fa]] of Object.entries(messages)) {
      if (k === 'rest.none') continue
      expect(en, k).not.toBe('')
      expect(fa, k).not.toBe('')
      expect(vars(fa), k).toEqual(vars(en))
    }
  })
  it('formats numbers for the language', () => {
    expect(translate('fa', 'common.minutes', { n: 25 })).toBe('۲۵ دقیقه')
    expect(translate('en', 'common.minutes', { n: 25 })).toBe('25 min')
  })
})
