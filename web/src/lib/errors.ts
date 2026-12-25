export interface LoggedError {
  at: number
  message: string
  stack?: string
  where: string
}
const KEY = 'wanger-errors'
const MAX = 30

/** Errors are kept on the device only; the user can copy them from Settings into a bug report. */
export function logError(e: unknown, extra?: string): void {
  const err = e instanceof Error ? e : new Error(String(e))
  console.error(err)
  try {
    const list = readErrors()
    list.unshift({
      at: Date.now(),
      message: err.message,
      stack: (err.stack ?? '') + (extra ?? ''),
      where: location.pathname,
    })
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX)))
  } catch {
    // storage full or blocked: the console still has it
  }
}
export function readErrors(): LoggedError[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]') as LoggedError[]
  } catch {
    return []
  }
}
export const clearErrors = (): void => localStorage.removeItem(KEY)

export function installErrorLog(): void {
  window.addEventListener('error', (e) => logError(e.error ?? e.message))
  window.addEventListener('unhandledrejection', (e) => {
    if (!(e.reason instanceof DOMException && e.reason.name === 'AbortError')) logError(e.reason)
  })
}
