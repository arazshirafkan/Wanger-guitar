import { Play, Repeat, Square } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import type { Exercise } from '@/content/exercises'
import type { MetricId, PerformanceReport } from '@/dsp/performance'
import { clock, useFormat, useT } from '@/i18n'
import { reportFindings } from '@/lib/assistant'
import type { AssetMeta } from '@/lib/db'
import { overallScore } from '@/lib/dna'
import { noteName } from '@/lib/theory'
import { projectFromAsset } from '@/pages/create'
import { Button, cx, Notice, Section, Segmented, Source } from './kit'
import { usePlayer } from './player'
import { TabView } from './TabView'
import { WaveOverview } from './Waveform'

const ORDER: MetricId[] = [
  'timingError',
  'timingSpread',
  'timingBias',
  'noteAccuracy',
  'missed',
  'extra',
  'pitchError',
  'pitchStability',
  'tempo',
  'tempoDrift',
  'dynamics',
  'transitions',
  'pauses',
  'durationRatio',
]
const COLOR = {
  timing: '--warn',
  pitch: '--info',
  missed: '--rec',
  pause: '--muted',
  dynamics: '--t5',
} as const

/** Performance Autopsy: what was measured, how sure it is, and the exact seconds worth replaying. */
export function Report({
  report,
  asset,
  title,
  exercise,
}: {
  report: PerformanceReport
  asset: AssetMeta | null
  title: string
  exercise?: Exercise
}) {
  const t = useT()
  const f = useFormat()
  const nav = useNavigate()
  const player = usePlayer(asset?.id)
  const [sel, setSel] = useState<number | null>(null)
  const overall = overallScore(report)
  const metrics = ORDER.flatMap((id) => (report.metrics[id] ? [[id, report.metrics[id]] as const] : []))
  const chosen = sel === null ? null : report.problems[sel]!
  const range = (i: number): [number, number] => [
    Math.max(0, report.problems[i]!.start - 1),
    Math.min(report.duration, report.problems[i]!.end + 0.6),
  ]

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-start gap-x-8 gap-y-3">
        <div>
          <p className="num text-5xl font-bold">{overall === null ? '–' : f.num(overall)}</p>
          <p className="text-[13px] text-muted">
            {overall === null ? t('report.noScore') : t('report.overall')}
          </p>
        </div>
        <ul className="max-w-2xl flex-1 list-disc space-y-1 ps-5 text-sm">
          {reportFindings(report, f.lang).map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ul>
      </div>
      {!report.usable && <Notice tone="warn">{t('report.unusable')}</Notice>}

      {asset && (
        <Section title={t('report.replay')} aside={t('report.replayHint')}>
          <WaveOverview
            assetId={asset.id}
            sampleRate={asset.sampleRate}
            duration={report.duration}
            position={player.position}
            selection={chosen}
            onSeek={player.seek}
            label={title}
            spans={report.problems.map((p) => ({ start: p.start, end: p.end, color: COLOR[p.kind] }))}
          />
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <Button size="sm" onClick={() => (player.playing ? player.stop() : void player.play())}>
              {player.playing ? <Square className="size-4" /> : <Play className="size-4" />}
              {player.playing ? t('common.stop') : t('report.playAll')}
            </Button>
            <Segmented
              label={t('player.speed')}
              value={player.speed}
              onChange={(v) => void player.setTransform(v, 0)}
              options={[
                [1, '100%'],
                [0.75, '75%'],
                [0.5, '50%'],
              ]}
            />
            {player.preparing !== null && (
              <span className="text-[13px] text-muted">
                {t('player.preparing', { n: Math.round(player.preparing * 100) })}
              </span>
            )}
            <span className="ltr num text-[13px] text-muted">
              {clock(player.position)} / {clock(report.duration)}
            </span>
          </div>
          {report.problems.length ? (
            <ol className="mt-4 divide-y divide-line border-y border-line">
              {report.problems.map((p, i) => (
                <li
                  key={i}
                  className={cx('flex flex-wrap items-center gap-3 py-2', sel === i && 'bg-raised')}
                >
                  <span className="size-2.5 rounded-full" style={{ background: `var(${COLOR[p.kind]})` }} />
                  <span className="flex-1 text-sm">
                    {t(`problem.${p.kind}`)}
                    <span className="ltr num ms-2 text-[13px] text-muted">
                      {clock(p.start)}–{clock(p.end)}
                    </span>
                  </span>
                  <span className="text-[13px] text-muted">
                    {t(
                      p.severity > 0.66
                        ? 'severity.high'
                        : p.severity > 0.33
                          ? 'severity.mid'
                          : 'severity.low',
                    )}
                  </span>
                  <Button
                    size="sm"
                    onClick={() => {
                      setSel(i)
                      void player.play(...range(i))
                    }}
                  >
                    <Play className="size-3.5" />
                    {t('report.hear')}
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => {
                      setSel(i)
                      void player.play(...range(i), true)
                    }}
                  >
                    <Repeat className="size-3.5" />
                    {t('report.loop')}
                  </Button>
                </li>
              ))}
            </ol>
          ) : (
            <p className="mt-3 text-sm text-muted">{t('report.noProblems')}</p>
          )}
        </Section>
      )}

      {exercise && report.notes.length > 0 && (
        <Section title={t('report.noteByNote')} aside={t('report.noteLegend')}>
          <TabView exercise={exercise} results={report.notes} label={exercise[f.lang]} />
        </Section>
      )}

      <Section title={t('report.numbers')} aside={t('report.numbersHint')}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[480px] text-sm">
            <thead className="text-start text-[13px] text-muted">
              <tr className="border-b border-line">
                <th className="py-1.5 text-start font-normal">{t('report.metric')}</th>
                <th className="py-1.5 text-start font-normal">{t('report.value')}</th>
                <th className="py-1.5 text-start font-normal">{t('report.score')}</th>
                <th className="py-1.5 text-start font-normal">{t('report.confidence')}</th>
                <th className="py-1.5 text-start font-normal">{t('report.source')}</th>
              </tr>
            </thead>
            <tbody>
              {metrics.map(([id, m]) => (
                <tr key={id} className="border-b border-line">
                  <td className="py-2">{t(`metric.${id}`)}</td>
                  <td className="py-2">
                    <span className="ltr num">
                      {m.value.toFixed(Math.abs(m.value) < 10 ? 1 : 0)} {m.unit}
                    </span>
                  </td>
                  <td className="num py-2">{m.score === null ? '–' : f.num(m.score)}</td>
                  <td className="num py-2">{f.num(Math.round(m.confidence * 100))}%</td>
                  <td className="py-2">
                    <Source kind={m.provenance} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {report.latencyMs !== 0 && (
          <p className="mt-2 text-[13px] text-muted">
            {t('report.latency', { n: Math.round(report.latencyMs) })}
          </p>
        )}
      </Section>

      {report.detected.length > 0 && report.monophonic && (
        <details className="mb-6">
          <summary className="text-sm text-accent">
            {t('report.detected', { n: report.detected.length })}
          </summary>
          <p className="ltr mt-2 flex flex-wrap gap-1.5 text-xs">
            {report.detected.slice(0, 200).map((d, i) => (
              <span key={i} className="rounded-sm bg-raised px-1.5 py-0.5">
                {noteName(Math.round(d.midi))}
              </span>
            ))}
          </p>
        </details>
      )}

      <Section title={t('report.video')}>
        <Notice>{t('report.videoBody')}</Notice>
      </Section>
      {asset && (
        <Button
          onClick={() =>
            void projectFromAsset(asset, 'solo', t, title, 'guitar', report.bpm).then((id) =>
              nav(`/studio/${id}`),
            )
          }
        >
          {t('report.toStudio')}
        </Button>
      )}
    </div>
  )
}
