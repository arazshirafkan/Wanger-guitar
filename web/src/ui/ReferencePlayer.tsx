import { Pause, Play, Repeat } from 'lucide-react'
import { useState } from 'react'
import type { SongAnalysis } from '@/workers/ops'
import { clock, useT } from '@/i18n'
import type { AssetMeta } from '@/lib/db'
import type { PlayerState } from './player'
import { Button, cx, IconButton, Select, Slider } from './kit'
import type { Span } from './Waveform'
import { WaveOverview } from './Waveform'

/** Practice player for a recording: A–B loop, speed and transposition without changing the file. */
export function ReferencePlayer({
  asset,
  player,
  analysis,
  loop,
  onLoop,
  spans,
}: {
  asset: AssetMeta
  player: PlayerState
  analysis: SongAnalysis | null
  loop: { start: number; end: number } | null
  onLoop: (l: { start: number; end: number } | null) => void
  spans?: Span[]
}) {
  const t = useT()
  const [speed, setSpeed] = useState(100)
  const [semi, setSemi] = useState(0)
  const dur = asset.length / asset.sampleRate
  const pending = speed / 100 !== player.speed || semi !== player.semitones
  const go = () =>
    player.playing ? player.stop() : loop ? void player.play(loop.start, loop.end, true) : void player.play()
  return (
    <div className="flex flex-col gap-3">
      <WaveOverview
        assetId={asset.id}
        sampleRate={asset.sampleRate}
        duration={dur}
        position={player.position}
        selection={loop}
        spans={spans}
        onSeek={player.seek}
        label={t('player.position')}
        height={96}
      />
      <div className="flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          aria-label={player.playing ? t('transport.pause') : t('transport.play')}
          onClick={go}
          className="inline-flex size-10 items-center justify-center rounded-full bg-accent text-accent-ink"
        >
          {player.playing ? (
            <Pause className="size-5 fill-current" />
          ) : (
            <Play className="ms-0.5 size-5 fill-current" />
          )}
        </button>
        <span className="ltr num text-sm">
          {clock(player.position)} / {clock(dur)}
        </span>
        <div className="flex items-center gap-1" dir="ltr">
          <Button
            size="sm"
            title={t('player.setA')}
            onClick={() =>
              onLoop({
                start: player.position,
                end: Math.max(player.position + 1, loop?.end ?? Math.min(dur, player.position + 8)),
              })
            }
          >
            A
          </Button>
          <Button
            size="sm"
            title={t('player.setB')}
            onClick={() =>
              onLoop({
                start: Math.min(loop?.start ?? 0, Math.max(0, player.position - 0.5)),
                end: Math.max(0.5, player.position),
              })
            }
          >
            B
          </Button>
          <IconButton
            label={t('player.clearLoop')}
            active={!!loop}
            disabled={!loop}
            onClick={() => onLoop(null)}
          >
            <Repeat />
          </IconButton>
          {loop && (
            <span className="num text-[13px] text-muted">
              {clock(loop.start)}–{clock(loop.end)}
            </span>
          )}
        </div>
        {analysis && analysis.sections.length > 1 && (
          <Select
            aria-label={t('song.sections')}
            className="h-8!"
            value=""
            onChange={(v) => {
              const s = analysis.sections[Number(v)]
              if (s) onLoop({ start: s.start, end: s.end })
            }}
            options={[
              ['', t('player.loopSection')] as const,
              ...analysis.sections.map(
                (s, i) => [String(i), `${s.label} · ${clock(s.start)}–${clock(s.end)}`] as const,
              ),
            ]}
          />
        )}
      </div>
      <div className="flex flex-wrap items-end gap-5">
        <div className="w-44">
          <Slider
            label={t('player.speed')}
            value={speed}
            min={50}
            max={150}
            step={5}
            suffix="%"
            onChange={setSpeed}
          />
        </div>
        <div className="w-44">
          <Slider label={t('player.semitones')} value={semi} min={-7} max={7} onChange={setSemi} />
        </div>
        <Button
          size="sm"
          disabled={!pending || player.preparing !== null}
          onClick={() => void player.setTransform(speed / 100, semi)}
        >
          {player.preparing !== null
            ? t('player.preparing', { n: Math.round(player.preparing * 100) })
            : t('common.apply')}
        </Button>
        <span className={cx('text-[13px] text-muted', !pending && 'invisible')}>{t('player.applyHint')}</span>
      </div>
    </div>
  )
}
