import { uid } from '@/engine/factory'
import type { AssetMeta, Song } from '@/lib/db'
import { db } from '@/lib/db'
import { runRemoteJob, uploadAsset, useServer } from '@/lib/api'
import { saveAsset } from '@/lib/db'
import { decodeWav } from '@/lib/wav'
import type { StemName } from '@/dsp/stems'
import { STEM_NAMES } from '@/dsp/stems'
import { runJob } from '@/workers/client'

export async function addSong(a: AssetMeta): Promise<Song> {
  const s: Song = {
    id: uid(),
    title: a.name,
    assetId: a.id,
    createdAt: Date.now(),
    analysis: null,
    notes: '',
  }
  await (await db()).put('songs', s)
  return s
}

export type StemEngine = 'device' | 'server'
/** The server model is only offered when a server is connected, signed in, and reports one. */
export const serverStems = (): string | null => {
  const s = useServer.getState()
  return s.me && s.info?.stems ? s.info.stems : null
}

export async function separate(
  asset: AssetMeta,
  engine: StemEngine,
  onProgress: (p: number) => void,
  signal: AbortSignal,
): Promise<Partial<Record<StemName, AssetMeta>>> {
  if (engine === 'device') return runJob('stems', { clip: { assetId: asset.id } }, { onProgress, signal })
  await uploadAsset(asset.id, signal)
  const r = await runRemoteJob({ kind: 'stems', assetId: asset.id }, onProgress, signal)
  const out: Partial<Record<StemName, AssetMeta>> = {}
  for (const n of STEM_NAMES) {
    if (!r[n]) continue
    const w = decodeWav(r[n])
    out[n] = await saveAsset(w.channels, {
      name: `${asset.name} – ${n}`,
      sampleRate: w.sampleRate,
      kind: 'derived',
    })
  }
  return out
}
