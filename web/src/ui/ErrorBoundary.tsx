import type { ErrorInfo, ReactNode } from 'react'
import { Component } from 'react'
import { translate } from '@/i18n'
import { logError } from '@/lib/errors'
import { useSettings } from '@/lib/settings'
import { Button } from './kit'

export class ErrorBoundary extends Component<
  { children: ReactNode; resetKey?: string },
  { error: Error | null; key?: string }
> {
  override state: { error: Error | null; key?: string } = { error: null }
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  static getDerivedStateFromProps(p: { resetKey?: string }, s: { error: Error | null; key?: string }) {
    return p.resetKey !== s.key ? { error: null, key: p.resetKey } : null
  }
  override componentDidCatch(error: Error, info: ErrorInfo) {
    logError(error, info.componentStack ?? undefined)
  }
  override render() {
    if (!this.state.error) return this.props.children
    const lang = useSettings.getState().lang
    return (
      <div role="alert" className="mx-auto max-w-lg px-5 py-16">
        <h1 className="text-xl">{translate(lang, 'error.title')}</h1>
        <p className="mt-2 text-muted">{translate(lang, 'error.body')}</p>
        <pre className="ltr mt-4 overflow-x-auto rounded-md bg-raised p-3 text-xs">
          {this.state.error.message}
        </pre>
        <Button className="mt-4" variant="primary" onClick={() => location.reload()}>
          {translate(lang, 'error.reload')}
        </Button>
      </div>
    )
  }
}
