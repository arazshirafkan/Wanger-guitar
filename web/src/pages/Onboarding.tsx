import { useState } from 'react'
import type { Instrument, Level } from '@/content/exercises'
import { LANGS, useT } from '@/i18n'
import { useSettings } from '@/lib/settings'
import { Button, Field, Segmented } from '@/ui/kit'

export function Onboarding() {
  const t = useT()
  const s = useSettings()
  const [name, setName] = useState(s.name)
  return (
    <div className="mx-auto max-w-xl px-5 py-10 md:py-16">
      <h1 className="text-[28px] md:text-[34px]">{t('onboard.title')}</h1>
      <p className="mt-2 mb-7 text-muted">{t('onboard.lead')}</p>
      <form
        className="flex flex-col gap-5"
        onSubmit={(e) => {
          e.preventDefault()
          s.set({ name: name.trim(), onboarded: true })
        }}
      >
        <div>
          <p className="mb-1.5 text-[13px] text-muted">{t('settings.language')}</p>
          <Segmented
            label={t('settings.language')}
            value={s.lang}
            onChange={(lang) => s.set({ lang })}
            options={LANGS.map((l) => [l.id, l.name] as const)}
          />
        </div>
        <Field label={t('onboard.name')}>
          <input
            className="field max-w-xs"
            value={name}
            maxLength={40}
            autoComplete="given-name"
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <div>
          <p className="mb-1.5 text-[13px] text-muted">{t('profile.instrument')}</p>
          <Segmented<Instrument>
            label={t('profile.instrument')}
            value={s.instrument}
            onChange={(instrument) => s.set({ instrument })}
            options={(['electric', 'acoustic', 'classical', 'bass'] as const).map(
              (i) => [i, t(`instrument.${i}`)] as const,
            )}
          />
        </div>
        <div>
          <p className="mb-1.5 text-[13px] text-muted">{t('profile.level')}</p>
          <Segmented<Level>
            label={t('profile.level')}
            value={s.level}
            onChange={(level) => s.set({ level })}
            options={([1, 2, 3, 4] as const).map((l) => [l, t(`level.${l}`)] as const)}
          />
        </div>
        <p className="text-[13px] text-muted">{t('onboard.privacy')}</p>
        <Button type="submit" variant="primary" className="self-start">
          {t('onboard.start')}
        </Button>
      </form>
    </div>
  )
}
