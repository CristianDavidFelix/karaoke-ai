import type { PitchFrame } from '@/types';

export interface NoteBar {
  start: number;
  end: number;
  midi: number;
}

export const toMidi = (hz: number) => 69 + 12 * Math.log2(hz / 440);

/**
 * The reference melody as note bars, like SingStar. Frames are smoothed with a
 * short median, and a note holds while the pitch stays within HOLD semitones
 * of it (hysteresis): rounding every frame on its own split real notes into
 * dots wherever the singer's pitch wobbled around a semitone boundary.
 */
const HOLD = 0.7;

export function buildNoteBars(frames: PitchFrame[], minLen = 0.1, maxGap = 0.1): NoteBar[] {
  const voiced = frames.filter((f) => f.frequency > 0);
  const bars: NoteBar[] = [];
  const W = 7;
  let cur: NoteBar | null = null;
  for (let i = 0; i < voiced.length; i++) {
    const win = voiced
      .slice(Math.max(0, i - (W >> 1)), i + (W >> 1) + 1)
      .filter((f) => Math.abs(f.time - voiced[i].time) <= 0.08)
      .map((f) => toMidi(f.frequency))
      .sort((a, b) => a - b);
    const m = win[win.length >> 1];
    const t = voiced[i].time;
    if (cur && Math.abs(m - cur.midi) < HOLD && t - cur.end <= maxGap) {
      cur.end = t;
    } else {
      if (cur && cur.end - cur.start >= minLen) bars.push(cur);
      cur = { start: t, end: t, midi: Math.round(m) };
    }
  }
  if (cur && cur.end - cur.start >= minLen) bars.push(cur);
  return bars;
}

/** Vertical range for the highway: the song's usual notes, padded. */
export function noteRange(bars: NoteBar[]): [number, number] {
  if (!bars.length) return [48, 72];
  const m = bars.map((b) => b.midi).sort((a, b) => a - b);
  const lo = m[Math.floor(m.length * 0.05)];
  const hi = m[Math.floor(m.length * 0.95)];
  const pad = Math.max(2, (12 - (hi - lo)) / 2); // never squeeze below an octave
  return [lo - pad, hi + pad];
}

/** A sung pitch placed in the octave of the note it is compared with. */
export function foldTo(sungMidi: number, targetMidi: number): number {
  return sungMidi + 12 * Math.round((targetMidi - sungMidi) / 12);
}
