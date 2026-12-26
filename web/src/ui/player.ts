import { useCallback, useEffect, useRef, useState } from 'react'
import { db, loadPcm } from '@/lib/db'
import { runJob } from '@/workers/client'
import { auditionContext } from './audio'

export interface PlayerState {
  playing: boolean
  /** Seconds in the original recording, whatever the speed. */
  position: number
  /** 0..1 while a slowed or transposed copy is being made. */
  preparing: number | null
  speed: number
  semitones: number
  play: (from?: number, to?: number, loop?: boolean) => Promise<void>
  stop: () => void
  seek: (t: number) => void
  setTransform: (speed: number, semitones: number) => Promise<void>
}

const toBuffer = async (id: string): Promise<AudioBuffer> => {
  const m = (await (await db()).get('assets', id))!
  const ch = await loadPcm(id)
  const b = auditionContext().createBuffer(ch.length, Math.max(1, ch[0]!.length), m.sampleRate)
  ch.forEach((c, i) => b.copyToChannel(c as Float32Array<ArrayBuffer>, i))
  return b
}

/** Plays one stored recording with looping and pitch-preserving speed change, outside the studio engine. */
export function usePlayer(assetId: string | undefined): PlayerState {
  const [playing, setPlaying] = useState(false)
  const [position, setPosition] = useState(0)
  const [preparing, setPreparing] = useState<number | null>(null)
  const [tr, setTr] = useState({ speed: 1, semitones: 0 })
  const node = useRef<AudioBufferSourceNode | null>(null)
  const raf = useRef(0)
  const live = useRef({ speed: 1, position: 0, token: 0 })
  const buffer = useRef<{ key: string; b: Promise<AudioBuffer> } | null>(null)
  const job = useRef<AbortController | null>(null)

  const stop = useCallback(() => {
    live.current.token++
    cancelAnimationFrame(raf.current)
    try {
      node.current?.stop()
    } catch {
      // not started
    }
    node.current = null
    setPlaying(false)
  }, [])
  useEffect(
    () => () => {
      stop()
      job.current?.abort()
      buffer.current = null
    },
    [assetId, stop],
  )

  const play = useCallback(
    async (from?: number, to?: number, loop = false) => {
      if (!assetId) return
      stop()
      const token = live.current.token
      if (!buffer.current || !buffer.current.key.startsWith(assetId))
        buffer.current = { key: `${assetId}:1:0`, b: toBuffer(assetId) }
      const c = auditionContext()
      const b = await buffer.current.b
      if (token !== live.current.token) return
      const sp = live.current.speed
      const total = b.duration * sp
      let a = from ?? live.current.position
      if (a >= total - 0.05) a = 0
      const z = Math.min(total, to ?? total)
      const s = c.createBufferSource()
      s.buffer = b
      s.connect(c.destination)
      const at = c.currentTime + 0.03
      const la = loop && to !== undefined ? (from ?? 0) : a
      if (loop) {
        s.loop = true
        s.loopStart = la / sp
        s.loopEnd = z / sp
        s.start(at, a / sp)
      } else s.start(at, a / sp, (z - a) / sp)
      s.onended = () => {
        if (node.current === s) stop()
      }
      node.current = s
      setPlaying(true)
      let last = 0
      const tick = (now: number) => {
        raf.current = requestAnimationFrame(tick)
        const el = Math.max(0, c.currentTime - at) * sp
        const len = z - la
        const pos = loop ? (a + el < z ? a + el : la + ((a + el - la) % len)) : Math.min(z, a + el)
        live.current.position = pos
        if (now - last > 50) {
          last = now
          setPosition(pos)
        }
      }
      raf.current = requestAnimationFrame(tick)
    },
    [assetId, stop],
  )
  const seek = useCallback(
    (t: number) => {
      const was = node.current !== null
      live.current.position = t
      setPosition(t)
      if (was) void play(t)
    },
    [play],
  )
  const setTransform = useCallback(
    async (speed: number, semitones: number) => {
      if (!assetId) return
      stop()
      job.current?.abort()
      const ac = (job.current = new AbortController())
      const key = `${assetId}:${speed}:${semitones}`
      if (speed === 1 && semitones === 0) buffer.current = { key, b: toBuffer(assetId) }
      else {
        setPreparing(0)
        try {
          const a = await runJob(
            'stretch',
            { clip: { assetId }, rate: speed, semitones },
            { signal: ac.signal, onProgress: setPreparing },
          )
          buffer.current = { key, b: toBuffer(a.id) }
        } catch {
          return
        } finally {
          if (job.current === ac) setPreparing(null)
        }
      }
      live.current.speed = speed
      setTr({ speed, semitones })
    },
    [assetId, stop],
  )
  return { playing, position, preparing, ...tr, play, stop, seek, setTransform }
}
