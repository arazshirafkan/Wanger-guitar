# Audio engine

Measured results are in [MEASUREMENTS](../testing/MEASUREMENTS.md). This page explains the design.

## Real time

`engine/host.ts` owns the `AudioContext`. `studio.worklet.ts` runs `MixEngine` in 128-sample blocks. The project document is posted to the worklet on each edit; audio is posted once per asset.

Signal path: region (gain, fades, reverse) → track effects → volume and pan with automation → sends and output → buses → master effects → limiter if present.

- **Latency compensation.** Effects report their delay. Shorter paths are delayed to match, and automation is shifted with the audio.
- **Routing** is sorted topologically; a routing that would loop is refused.
- **Recording** stores raw floats without echo cancellation, noise suppression or automatic gain. Chunks go to IndexedDB while recording, so a crash loses at most the last chunk (16 384 samples, 0.34 s at 48 kHz).
- **Alignment of takes** uses the round trip measured on the user's own device: five chirps are played and found again by cross-correlation. Nothing is assumed when they are not heard clearly.

### Speed

- Filters add an inaudible offset of −360 dB, because numbers close to zero (denormals) made silent passages many times slower than loud ones.
- Per-channel effects compute a mono signal once. If the channels start to differ, the second one is warmed up with the last 8192 samples.
- Waveshapers run at four times the sample rate with 8th-order filters to limit aliasing.

## Offline

`workers/ops.ts` runs analysis, correction, separation and export off the main thread with progress and cancellation. Each result is a new asset; the region remembers its source, so any processing can be reverted.

## Analysis

| Task | Method |
|---|---|
| Pitch | YIN with an FFT difference function, 2.5 kHz pre-filter, octave clean-up |
| Notes and onsets | Voicing segments and spectral flux |
| Tempo and beats | Autocorrelation of onset strength, then dynamic programming |
| Key and chords | Tuned chroma, key profiles, chord templates with smoothing |
| Loudness | ITU-R BS.1770 / EBU R128 with true peak |
| Noise | Wiener filter with decision-directed SNR, learned from quiet moments |
| Stems on the device | Harmonic-percussive and stereo-position masks |

## Pitch correction

Three separate strategies, because one detector cannot serve all inputs:

1. **Voice and single-note guitar:** detect notes, choose targets, build a correction curve that respects strength, speed, humanise and vibrato, then resynthesise with pitch-synchronous overlap-add (PSOLA), which preserves formants. Parts without a shift are not touched.
2. **Chords:** measure how far each chord as a whole is from A440 and shift the whole chord. The interface says that single strings are not corrected.
3. **Live:** YIN on a rolling window with a crossfading delay line. It adds 12.7 ms at 48 kHz.

## Limits

- Lossless precision is 32-bit float; projects run at one sample rate.
- Two neighbouring notes a semitone apart that are both far off can be read as one note.
- Stereo recordings with different channels cost about twice as much as mono in amp and drive effects.
- Output device choice depends on the browser. Input gain is never available to web pages.
- Analysis and correction were measured on synthetic signals and on [real recordings](../testing/REAL_RECORDINGS.md). There has been no listening test.
- Firefox refuses a microphone whose rate differs from the context's. The app then runs the context at the device's rate.
