import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { useFormat, useT } from '@/i18n'
import { api, syncPractice, useServer } from '@/lib/api'
import { apiMessage } from '@/pages/Projects'
import { useSettings } from '@/lib/settings'
import { useLibrary } from '@/store/library'
import { Button, confirmDialog, Field, Notice, Progress, Segmented, toast } from './kit'

/** Sign-in and account controls. Explains itself when no server is connected. */
export function Account() {
  const t = useT()
  const f = useFormat()
  const { info, me, probe, login, register, logout } = useServer()
  const [mode, setMode] = useState<'login' | 'register' | 'forgot'>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const [changing, setChanging] = useState(false)
  useEffect(() => void probe(), [probe])
  if (info === undefined) return <p className="text-sm text-muted">{t('common.loading')}</p>
  if (info === null) return <Notice>{t('account.noServer')}</Notice>
  if (me)
    return (
      <div className="flex max-w-lg flex-col gap-4">
        <p>
          {t('account.signedIn')} <bdi className="font-medium">{me.email}</bdi>
        </p>
        {info.mail && !me.verified && (
          <Notice>
            <p>{t('account.unverified')}</p>
            <Button
              size="sm"
              className="mt-2"
              onClick={() =>
                api('/auth/verify/send', { method: 'POST', json: { lang: useSettings.getState().lang } })
                  .then(() => toast(t('account.resent')))
                  .catch((e: unknown) => toast(t(apiMessage(e)), 'error'))
              }
            >
              {t('account.resend')}
            </Button>
          </Notice>
        )}
        <div>
          <Progress value={me.storageUsed / me.storageQuota} label={t('studio.storage')} />
          <p className="mt-1 text-[13px] text-muted">
            {t('studio.storageUse', { a: f.bytes(me.storageUsed), b: f.bytes(me.storageQuota) })}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            disabled={busy}
            onClick={() => {
              setBusy(true)
              syncPractice()
                .then(async (n) => {
                  await useLibrary.getState().load()
                  toast(t('account.synced', { n }))
                })
                .catch((e: unknown) => toast(t(apiMessage(e)), 'error'))
                .finally(() => setBusy(false))
            }}
          >
            {t('account.sync')}
          </Button>
          <Button aria-expanded={changing} onClick={() => setChanging(!changing)}>
            {t('account.changePassword')}
          </Button>
          <Button onClick={() => void logout().catch((e: unknown) => toast(t(apiMessage(e)), 'error'))}>
            {t('account.logout')}
          </Button>
          <Button
            variant="danger"
            onClick={() =>
              void confirmDialog({
                title: t('account.delete'),
                body: t('account.deleteBody'),
                action: t('account.delete'),
                danger: true,
              }).then((ok) => {
                if (ok)
                  api('/auth/me', { method: 'DELETE' })
                    .then(() => {
                      useServer.setState({ me: null })
                      toast(t('account.deleted'))
                    })
                    .catch((e: unknown) => toast(t(apiMessage(e)), 'error'))
              })
            }
          >
            {t('account.delete')}
          </Button>
        </div>
        {changing && <ChangePassword onDone={() => setChanging(false)} />}
      </div>
    )
  if (mode === 'forgot') return <Forgot mail={info.mail} onBack={() => setMode('login')} />
  return (
    <form
      className="flex max-w-sm flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        setBusy(true)
        setError(null)
        ;(mode === 'login' ? login(email, password) : register(email, password, name))
          .catch(setError)
          .finally(() => setBusy(false))
      }}
    >
      {info.registration && (
        <Segmented
          label={t('account.title')}
          value={mode}
          onChange={setMode}
          options={[
            ['login', t('account.login')],
            ['register', t('account.register')],
          ]}
        />
      )}
      {mode === 'register' && (
        <Field label={t('onboard.name')}>
          <input
            className="field"
            maxLength={60}
            autoComplete="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
      )}
      <Field label={t('account.email')}>
        <input
          type="email"
          dir="ltr"
          required
          className="field"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </Field>
      <Field label={t('account.password')} hint={mode === 'register' ? t('account.passwordHint') : undefined}>
        <input
          type="password"
          dir="ltr"
          required
          minLength={mode === 'register' ? 10 : 1}
          className="field"
          autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </Field>
      {error !== null && <Notice tone="error">{t(apiMessage(error))}</Notice>}
      {mode === 'register' && (
        <p className="text-[13px] text-muted">
          {t('privacy.agree')}{' '}
          <Link to="/privacy" className="text-accent underline">
            {t('privacy.title')}
          </Link>
        </p>
      )}
      <div className="flex flex-wrap items-center gap-4">
        <Button type="submit" variant="primary" disabled={busy}>
          {mode === 'login' ? t('account.login') : t('account.register')}
        </Button>
        {mode === 'login' && (
          <button
            type="button"
            className="text-sm text-accent underline"
            onClick={() => {
              setError(null)
              setMode('forgot')
            }}
          >
            {t('account.forgot')}
          </button>
        )}
      </div>
    </form>
  )
}

function Forgot({ mail, onBack }: { mail: boolean; onBack: () => void }) {
  const t = useT()
  const [email, setEmail] = useState('')
  const [state, setState] = useState<'idle' | 'busy' | 'sent'>('idle')
  const [error, setError] = useState<unknown>(null)
  return (
    <form
      className="flex max-w-sm flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        setState('busy')
        setError(null)
        api('/auth/forgot', { method: 'POST', json: { email, lang: useSettings.getState().lang } })
          .then(() => setState('sent'))
          .catch((x: unknown) => {
            setError(x)
            setState('idle')
          })
      }}
    >
      {!mail ? (
        <Notice>{t('account.noMail')}</Notice>
      ) : state === 'sent' ? (
        <Notice>{t('account.forgotSent')}</Notice>
      ) : (
        <>
          <p className="text-sm">{t('account.forgotBody')}</p>
          <Field label={t('account.email')}>
            <input
              type="email"
              dir="ltr"
              required
              className="field"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>
          {error !== null && <Notice tone="error">{t(apiMessage(error))}</Notice>}
          <Button type="submit" variant="primary" disabled={state === 'busy'} className="self-start">
            {t('account.forgotSend')}
          </Button>
        </>
      )}
      <button type="button" className="self-start text-sm text-accent underline" onClick={onBack}>
        {t('account.backToLogin')}
      </button>
    </form>
  )
}

function ChangePassword({ onDone }: { onDone: () => void }) {
  const t = useT()
  const [current, setCurrent] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<unknown>(null)
  return (
    <form
      className="flex max-w-sm flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        setError(null)
        api('/auth/password', { method: 'PUT', json: { current, password } })
          .then(() => {
            toast(t('account.passwordChanged'))
            onDone()
          })
          .catch(setError)
      }}
    >
      <Field label={t('account.currentPassword')}>
        <input
          type="password"
          dir="ltr"
          required
          className="field"
          autoComplete="current-password"
          value={current}
          onChange={(e) => setCurrent(e.target.value)}
        />
      </Field>
      <NewPassword value={password} onChange={setPassword} />
      {error !== null && <Notice tone="error">{t(apiMessage(error))}</Notice>}
      <Button type="submit" variant="primary" className="self-start">
        {t('account.changePassword')}
      </Button>
    </form>
  )
}

export function NewPassword({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const t = useT()
  return (
    <Field label={t('account.newPassword')} hint={t('account.passwordHint')}>
      <input
        type="password"
        dir="ltr"
        required
        minLength={10}
        className="field"
        autoComplete="new-password"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </Field>
  )
}
