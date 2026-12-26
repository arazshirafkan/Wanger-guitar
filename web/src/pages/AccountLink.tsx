import { useEffect, useRef, useState } from 'react'
import { Link, Navigate, useParams } from 'react-router'
import { useT } from '@/i18n'
import type { Me } from '@/lib/api'
import { api, useServer } from '@/lib/api'
import { NewPassword } from '@/ui/Account'
import { Button, Notice, Page } from '@/ui/kit'
import { apiMessage } from './Projects'

/** Where links sent by email arrive. The token is in the fragment and leaves the address bar at once. */
export default function AccountLink() {
  const { purpose } = useParams()
  const [token] = useState(() => location.hash.slice(1))
  useEffect(() => history.replaceState(history.state, '', location.pathname), [])
  if (purpose === 'reset') return <Reset token={token} />
  if (purpose === 'verify') return <Verify token={token} />
  return <Navigate to="/profile" replace />
}

const Done = () => {
  const t = useT()
  return (
    <Link to="/profile" className="mt-4 inline-block text-accent underline">
      {t('account.toProfile')}
    </Link>
  )
}

function Reset({ token }: { token: string }) {
  const t = useT()
  const [password, setPassword] = useState('')
  const [error, setError] = useState<unknown>(null)
  const [done, setDone] = useState(false)
  return (
    <Page title={t('account.resetTitle')}>
      {done ? (
        <Notice>{t('account.passwordChanged')}</Notice>
      ) : (
        <form
          className="flex max-w-sm flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            setError(null)
            api<Me>('/auth/reset', { method: 'POST', json: { token, password } })
              .then(async (me) => {
                await useServer.getState().probe()
                useServer.setState({ me })
                setDone(true)
              })
              .catch(setError)
          }}
        >
          <NewPassword value={password} onChange={setPassword} />
          {error !== null && <Notice tone="error">{t(apiMessage(error))}</Notice>}
          <Button type="submit" variant="primary" className="self-start">
            {t('account.changePassword')}
          </Button>
        </form>
      )}
      <Done />
    </Page>
  )
}

function Verify({ token }: { token: string }) {
  const t = useT()
  const [state, setState] = useState<'busy' | 'ok' | { error: unknown }>('busy')
  const sent = useRef(false)
  useEffect(() => {
    if (sent.current) return
    sent.current = true
    api('/auth/verify', { method: 'POST', json: { token } })
      .then(async () => {
        await useServer.getState().refresh()
        setState('ok')
      })
      .catch((error: unknown) => setState({ error }))
  }, [token])
  return (
    <Page title={t('account.verifyTitle')}>
      {state === 'busy' ? (
        <p role="status">{t('common.loading')}</p>
      ) : state === 'ok' ? (
        <Notice>{t('account.verified')}</Notice>
      ) : (
        <Notice tone="error">{t(apiMessage(state.error))}</Notice>
      )}
      <Done />
    </Page>
  )
}
