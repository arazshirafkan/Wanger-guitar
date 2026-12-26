import { uid } from '@/engine/factory'
import { translate } from '@/i18n'
import { api, runRemoteJob, useServer } from '@/lib/api'
import { useSettings } from '@/lib/settings'
import { confirmDialog } from './kit'

/** Offer the connected server's ffmpeg for a format this browser cannot decode. Asks first, because the file is uploaded. */
export async function serverConvert(file: File): Promise<ArrayBuffer | null> {
  const s = useServer.getState()
  await s.probe()
  const { me, info } = useServer.getState()
  if (!me || !info?.transcode || file.size > info.maxUploadBytes) return null
  const { lang } = useSettings.getState()
  if (
    !(await confirmDialog({
      title: translate(lang, 'convert.title'),
      body: translate(lang, 'convert.body', { name: file.name }),
      action: translate(lang, 'convert.do'),
    }))
  )
    return null
  const id = uid()
  await api(`/assets/${id}?name=${encodeURIComponent(file.name)}`, { method: 'PUT', body: file })
  const r = await runRemoteJob({ kind: 'transcode', assetId: id }, () => undefined)
  return r.audio ?? null
}
