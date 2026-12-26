import { useT } from '@/i18n'
import { useSettings } from '@/lib/settings'
import { noteName, parseNote, TUNINGS } from '@/lib/theory'
import { Field, Select } from './kit'

export function useTuning(): number[] {
  const id = useSettings((s) => s.tuningId)
  const custom = useSettings((s) => s.customTuning)
  return id === 'custom' ? custom : (TUNINGS.find((t) => t.id === id) ?? TUNINGS[0]!).notes
}

export function TuningPicker() {
  const t = useT()
  const s = useSettings()
  const tuning = useTuning()
  return (
    <div className="flex flex-wrap items-end gap-3">
      <Field label={t('fretboard.tuning')}>
        <Select
          value={s.tuningId}
          onChange={(tuningId) =>
            s.set({ tuningId, ...(tuningId === 'custom' ? { customTuning: tuning } : {}) })
          }
          options={[
            ...TUNINGS.map((x) => [x.id, x[s.lang]] as const),
            ['custom', t('fretboard.custom')] as const,
          ]}
        />
      </Field>
      {s.tuningId === 'custom' && (
        <>
          <Field label={t('fretboard.strings')}>
            <Select
              value={tuning.length}
              onChange={(n) =>
                s.set({
                  customTuning:
                    n > tuning.length
                      ? [
                          ...Array.from(
                            { length: n - tuning.length },
                            (_, i) => tuning[0]! - 5 * (n - tuning.length - i),
                          ),
                          ...tuning,
                        ]
                      : tuning.slice(tuning.length - n),
                })
              }
              options={[4, 5, 6, 7, 8, 9].map((n) => [n, String(n)] as const)}
            />
          </Field>
          <fieldset className="flex gap-1" dir="ltr">
            <legend className="mb-1 text-[13px] text-muted">{t('fretboard.lowToHigh')}</legend>
            {tuning.map((m, i) => (
              <input
                key={`${i}:${m}`}
                aria-label={`${t('fretboard.string')} ${tuning.length - i}`}
                defaultValue={noteName(m)}
                className="field w-14 px-1 text-center"
                onBlur={(e) => {
                  const v = parseNote(e.target.value)
                  if (v === null || v < 12 || v > 88) e.target.value = noteName(m)
                  else s.set({ customTuning: tuning.map((x, j) => (j === i ? v : x)) })
                }}
              />
            ))}
          </fieldset>
        </>
      )}
    </div>
  )
}
