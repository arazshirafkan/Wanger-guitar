import { defaultParams } from '@/engine/effects'
import type { Preset } from '@/lib/db'

type Fx = [type: string, params?: Record<string, number>]
const mk = (id: string, name: string, target: Preset['target'], category: string, chain: Fx[]): Preset => ({
  id: `builtin:${id}`,
  name,
  target,
  category,
  builtin: true,
  createdAt: 0,
  effects: chain.map(([type, params]) => ({
    type,
    bypass: false,
    params: { ...defaultParams(type), ...params },
  })),
})

export const GUITAR_CATEGORIES = [
  'clean',
  'warmClean',
  'blues',
  'classicRock',
  'hardRock',
  'metal',
  'modernMetal',
  'ambient',
  'shoegaze',
  'indie',
  'funk',
  'acoustic',
] as const
export const VOCAL_CATEGORIES = [
  'cleanVocal',
  'softVocal',
  'popVocal',
  'rockVocal',
  'acousticCover',
  'studioVocal',
] as const

/** Voiced by ear and by measurement for this engine; not derived from any commercial product. */
export const BUILTIN_PRESETS: Preset[] = [
  mk('clean', 'Glass Morning', 'guitar', 'clean', [
    ['compressor', { threshold: -24, ratio: 2.5, makeup: 3 }],
    ['amp', { model: 0, gain: 22, treble: 2, master: -5 }],
    ['cabinet', { model: 1, mic: 20 }],
    ['chorus', { rate: 0.5, depth: 25, mix: 25 }],
    ['reverb', { decay: 1.4, mix: 16 }],
  ]),
  mk('warm', 'Amber Room', 'guitar', 'warmClean', [
    ['amp', { model: 1, gain: 24, bass: 2, treble: -3, master: -5 }],
    ['cabinet', { model: 0, mic: 55 }],
    ['reverb', { decay: 1.1, damping: 3000, mix: 18 }],
  ]),
  mk('blues', 'Late Train', 'guitar', 'blues', [
    ['overdrive', { drive: 35, tone: 3800, level: -6 }],
    ['amp', { model: 1, gain: 50, mid: 3, master: -9 }],
    ['cabinet', { model: 1, mic: 35 }],
    ['delay', { time: 130, feedback: 12, mix: 12 }],
    ['reverb', { decay: 1.3, mix: 15 }],
  ]),
  mk('classic', 'Stage Left 74', 'guitar', 'classicRock', [
    ['amp', { model: 2, gain: 52, mid: 3, treble: 2, master: -10 }],
    ['cabinet', { model: 2, mic: 30, air: 25 }],
    ['reverb', { decay: 1, mix: 10 }],
  ]),
  mk('hard', 'Redline', 'guitar', 'hardRock', [
    ['gate', { threshold: -58 }],
    ['overdrive', { drive: 25, tone: 5200, level: -3 }],
    ['amp', { model: 2, gain: 70, bass: 2, mid: 1, treble: 2, master: -11 }],
    ['cabinet', { model: 2, mic: 30 }],
    ['stereo', { double: 25 }],
  ]),
  mk('metal', 'Iron Weather', 'guitar', 'metal', [
    ['gate', { threshold: -48, release: 70 }],
    ['overdrive', { drive: 12, tone: 6000, level: 0 }],
    ['amp', { model: 3, gain: 72, bass: 3, mid: -4, treble: 3, presence: 2, master: -13 }],
    ['cabinet', { model: 2, mic: 22 }],
    ['eq', { hp: 75, lowmidFreq: 320, lowmidGain: -3 }],
  ]),
  mk('modern', 'Black Lattice', 'guitar', 'modernMetal', [
    ['gate', { threshold: -44, release: 40, hold: 25 }],
    ['overdrive', { drive: 6, tone: 7000, level: 3 }],
    ['amp', { model: 3, gain: 62, bass: 1, mid: 2, treble: 3, presence: 3, master: -12 }],
    ['cabinet', { model: 2, mic: 12 }],
    ['eq', { hp: 95, lowmidFreq: 280, lowmidGain: -4, highmidFreq: 4200, highmidGain: 2, lp: 9500 }],
  ]),
  mk('ambient', 'Slow Tide', 'guitar', 'ambient', [
    ['compressor', { threshold: -28, ratio: 3, makeup: 5 }],
    ['amp', { model: 0, gain: 18, master: -6 }],
    ['cabinet', { model: 1 }],
    ['delay', { time: 520, feedback: 55, tone: 2800, pingpong: 1, mix: 38 }],
    ['reverb', { size: 90, decay: 6.5, predelay: 40, mix: 48 }],
  ]),
  mk('shoegaze', 'Static Bloom', 'guitar', 'shoegaze', [
    ['fuzz', { drive: 60, tone: 3200, level: -14 }],
    ['amp', { model: 0, gain: 25, master: -7 }],
    ['cabinet', { model: 1 }],
    ['flanger', { rate: 0.1, depth: 55, feedback: 30, mix: 40 }],
    ['reverb', { size: 85, decay: 5, mix: 55 }],
    ['stereo', { width: 130, double: 35 }],
  ]),
  mk('indie', 'Rooftop Tape', 'guitar', 'indie', [
    ['compressor', { threshold: -22, ratio: 4, makeup: 3 }],
    ['amp', { model: 1, gain: 32, treble: 3, master: -6 }],
    ['cabinet', { model: 0 }],
    ['tremolo', { rate: 4.5, depth: 22 }],
    ['reverb', { decay: 2, mix: 22 }],
  ]),
  mk('funk', 'Quick Hands', 'guitar', 'funk', [
    ['compressor', { threshold: -30, ratio: 6, attack: 4, release: 80, makeup: 6 }],
    ['eq', { hp: 130, midGain: -2, highmidGain: 3 }],
    ['amp', { model: 0, gain: 15, treble: 3, master: -5 }],
    ['cabinet', { model: 1, mic: 10 }],
    ['phaser', { rate: 0.35, mix: 28 }],
  ]),
  mk('acoustic', 'Spruce and Air', 'guitar', 'acoustic', [
    [
      'eq',
      { hp: 75, lowmidFreq: 220, lowmidGain: -3, midFreq: 900, midGain: -1.5, highFreq: 9000, highGain: 3 },
    ],
    ['compressor', { threshold: -24, ratio: 2.2, attack: 25, makeup: 2 }],
    ['reverb', { decay: 1.5, mix: 14 }],
  ]),
  mk('v-clean', 'Plain Speech', 'vocal', 'cleanVocal', [
    ['eq', { hp: 85, lowmidGain: -2 }],
    ['deesser'],
    ['compressor', { threshold: -22, ratio: 2.5, attack: 10, makeup: 4 }],
  ]),
  mk('v-soft', 'Close Candle', 'vocal', 'softVocal', [
    ['eq', { hp: 75, lowGain: 1.5, highGain: 2 }],
    ['compressor', { threshold: -28, ratio: 3, attack: 18, makeup: 6 }],
    ['deesser', { amount: 7 }],
    ['reverb', { size: 60, decay: 2.2, predelay: 30, mix: 20 }],
  ]),
  mk('v-pop', 'Front Row', 'vocal', 'popVocal', [
    ['eq', { hp: 105, lowmidFreq: 300, lowmidGain: -3, highmidFreq: 3800, highmidGain: 2.5, highGain: 3.5 }],
    ['compressor', { threshold: -26, ratio: 4, attack: 6, release: 90, makeup: 7 }],
    ['deesser', { amount: 11 }],
    ['delay', { time: 250, feedback: 18, mix: 9 }],
    ['reverb', { decay: 1.6, predelay: 35, mix: 14 }],
    ['stereo', { double: 12 }],
  ]),
  mk('v-rock', 'Torn Poster', 'vocal', 'rockVocal', [
    ['eq', { hp: 115, midGain: 2, highmidGain: 3 }],
    ['compressor', { threshold: -28, ratio: 6, attack: 3, release: 70, makeup: 8 }],
    ['overdrive', { drive: 8, tone: 6000, level: -4, mix: 25 }],
    ['deesser'],
    ['delay', { time: 110, feedback: 10, mix: 14 }],
  ]),
  mk('v-acoustic', 'Kitchen Take', 'vocal', 'acousticCover', [
    ['eq', { hp: 90, lowmidGain: -1.5, highGain: 2 }],
    ['compressor', { threshold: -24, ratio: 2.5, attack: 14, makeup: 4 }],
    ['deesser', { amount: 6 }],
    ['reverb', { size: 40, decay: 1.2, mix: 16 }],
  ]),
  mk('v-studio', 'Final Pass', 'vocal', 'studioVocal', [
    ['gate', { threshold: -58, range: -18 }],
    ['eq', { hp: 95, lowmidFreq: 280, lowmidGain: -2.5, highmidGain: 1.5, highGain: 2.5 }],
    ['compressor', { threshold: -20, ratio: 3, attack: 8, makeup: 3 }],
    ['compressor', { threshold: -14, ratio: 2, attack: 30, release: 300, makeup: 1 }],
    ['deesser', { amount: 9 }],
    ['reverb', { decay: 1.8, predelay: 40, mix: 15 }],
  ]),
]
