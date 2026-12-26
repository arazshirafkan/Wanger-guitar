import { useEffect } from 'react'
import { useT } from '@/i18n'
import { useServer } from '@/lib/api'
import { Page, Section } from '@/ui/kit'

export default function Privacy() {
  const t = useT()
  const { info, probe } = useServer()
  useEffect(() => void probe(), [probe])
  return (
    <Page title={t('privacy.title')} lead={t('privacy.lead')}>
      <div className="max-w-2xl">
        <Section title={t('privacy.deviceT')}>
          <p>{t('privacy.device')}</p>
          <p className="mt-2">{t('privacy.deviceDelete')}</p>
        </Section>
        <Section title={t('privacy.micT')}>
          <p>{t('privacy.mic')}</p>
        </Section>
        <Section title={t('privacy.aiT')}>
          <p>{t('privacy.ai')}</p>
        </Section>
        <Section title={t('privacy.serverT')}>
          {info ? (
            <>
              <p>{t('privacy.server')}</p>
              <p className="mt-2">{t('privacy.retention')}</p>
              <p className="mt-2">
                {info.operator ? t('privacy.operator', { n: info.operator }) : t('privacy.noOperator')}{' '}
                {info.contact && t('privacy.contact', { c: info.contact })}
              </p>
            </>
          ) : (
            <p>{t('privacy.noServer')}</p>
          )}
        </Section>
      </div>
    </Page>
  )
}
