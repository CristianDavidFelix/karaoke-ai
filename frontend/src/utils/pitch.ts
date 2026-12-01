import type { LyricsLine, PitchFrame } from '@/types';

/**
 * Reference frequency at time `t`, or 0 when the reference is silent there.
 *
 * Frames are time-sorted and a 4-minute song holds tens of thousands of them,
 * so this binary-searches. The previous Array.find() scan ran on every
 * animation frame and every captured mic chunk.
 */
export function referenceFreqAt(frames: PitchFrame[] | undefined, t: number, tolerance = 0.08): number {
  if (!frames || frames.length === 0) return 0;

  let lo = 0;
  let hi = frames.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (frames[mid].time < t) lo = mid + 1;
    else hi = mid;
  }

  let best = frames[lo];
  if (lo > 0 && Math.abs(frames[lo - 1].time - t) < Math.abs(best.time - t)) {
    best = frames[lo - 1];
  }
  return Math.abs(best.time - t) <= tolerance ? best.frequency : 0;
}

/**
 * Fraction of the lyric lines that actually have a reference pitch to sing
 * against (0–1).
 *
 * A karaoke or instrumental source separates into a SILENT vocals track, so the
 * reference ends up empty exactly where the words are. The player then scores
 * every frame as silence and the singer sits on 0 points with no explanation.
 * Measured on real libraries: a karaoke source scores ~0.44, real recordings 1.0.
 */
export function scorableLineRatio(frames: PitchFrame[] | undefined, lines: LyricsLine[]): number {
  if (!frames?.length || !lines?.length) return 1;
  const SAMPLES = 8;
  let scorable = 0;
  for (const line of lines) {
    const span = Math.max(line.end - line.start, 0.001);
    let hits = 0;
    for (let i = 0; i < SAMPLES; i++) {
      if (referenceFreqAt(frames, line.start + (span * (i + 0.5)) / SAMPLES) > 0) hits++;
    }
    if (hits >= SAMPLES / 4) scorable++;
  }
  return scorable / lines.length;
}

/**
 * Share (0-1) of the song's sung moments that fall inside the given time
 * ranges. Used for skipped stretches: jumping over a long intro skips no
 * singing and is fine; jumping over the verses is not.
 */
export function voicedShareIn(frames: PitchFrame[] | undefined, ranges: Array<[number, number]>): number {
  if (!frames?.length || !ranges.length) return 0;
  let voiced = 0,
    inside = 0;
  for (const f of frames) {
    if (f.frequency <= 0) continue;
    voiced++;
    if (ranges.some(([a, b]) => f.time >= a && f.time < b)) inside++;
  }
  return voiced ? inside / voiced : 0;
}
