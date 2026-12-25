import type { TemplateId } from '@/engine/factory'
import { makeProject, makeRegion } from '@/engine/factory'
import type { Project } from '@/engine/types'
import type { T } from '@/i18n'
import type { AssetMeta } from '@/lib/db'
import { saveProject } from '@/lib/projects'
import { useSettings } from '@/lib/settings'

export const trackNames = (t: T) => ({
  reference: t('track.reference'),
  guitar: t('track.guitar'),
  guitarL: t('track.guitarL'),
  guitarR: t('track.guitarR'),
  lead: t('track.lead'),
  vocal: t('track.vocal'),
  bass: t('track.bass'),
  drums: t('track.drums'),
  keys: t('track.keys'),
  backing: t('track.backing'),
  reverbBus: t('track.reverb'),
})

/** Create and store a project from a template. `idea` gives a one-track sketch ready to record. */
export async function createProject(
  template: TemplateId,
  t: T,
  idea = false,
  adjust?: (p: Project) => Project,
): Promise<string> {
  const { sampleRate } = useSettings.getState()
  const name = idea ? t('project.ideaName') : `${t(`template.${template}`)}`
  let p = makeProject(name, idea ? 'practice' : template, trackNames(t), sampleRate)
  if (idea) p = { ...p, metronome: false }
  if (adjust) p = adjust(p)
  await saveProject(p, 'manual')
  return p.id
}

/** Turn stored audio into a project: used by practice takes, songs and stems. */
export function projectFromAsset(
  a: AssetMeta,
  template: TemplateId,
  t: T,
  name: string,
  role: 'guitar' | 'reference',
  bpm?: number | null,
): Promise<string> {
  return createProject(template, t, false, (p) => {
    const i = p.tracks.findIndex((k) => k.role === role)
    const at = i < 0 ? 0 : i
    return {
      ...p,
      name,
      bpm: bpm ? Math.round(bpm * 100) / 100 : p.bpm,
      metronome: false,
      tracks: p.tracks.map((k, j) =>
        j === at
          ? {
              ...k,
              regions: [
                makeRegion({ start: 0, duration: a.length / a.sampleRate, assetId: a.id, name: a.name }),
              ],
            }
          : k,
      ),
    }
  })
}
