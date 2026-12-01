import type { LyricsLine, PitchFrame } from '@/types';

export type DuetMode = 'coop' | 'versus';

/** Part of the line being sung at time t: 1, 2, 3 (both) or 0 when none is set. */
export function partAt(lines: LyricsLine[], t: number): number {
  let lo = 0,
    hi = lines.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].end < t) lo = mid + 1;
    else if (lines[mid].start > t) hi = mid - 1;
    else return lines[mid].part ?? 0;
  }
  return 0;
}

/** True when at least one line has a part assigned. */
export const hasParts = (lines: LyricsLine[]) => lines.some((l) => !!l.part);

/**
 * Who sings each line, guessed from how high the original voice is: a duet
 * between a man and a woman sits in two registers. Each line's median note is
 * split into a low (voice 1) and a high (voice 2) group with 2-means; when the
 * two groups are less than MIN_SPLIT semitones apart the guess would be noise
 * (two men, say) and null is returned.
 */
const MIN_SPLIT = 4;

export function suggestParts(lines: LyricsLine[], frames: PitchFrame[]): (1 | 2 | undefined)[] | null {
  const med = lines.map((l) => {
    const m = frames
      .filter((f) => f.frequency > 0 && f.time >= l.start && f.time <= l.end)
      .map((f) => 69 + 12 * Math.log2(f.frequency / 440))
      .sort((a, b) => a - b);
    return m.length >= 5 ? m[m.length >> 1] : null;
  });
  const vals = med.filter((v): v is number => v !== null);
  if (vals.length < 4) return null;
  let a = Math.min(...vals),
    b = Math.max(...vals);
  for (let it = 0; it < 20; it++) {
    const lowG = vals.filter((v) => Math.abs(v - a) <= Math.abs(v - b));
    const highG = vals.filter((v) => Math.abs(v - a) > Math.abs(v - b));
    if (!lowG.length || !highG.length) return null;
    a = lowG.reduce((s, v) => s + v, 0) / lowG.length;
    b = highG.reduce((s, v) => s + v, 0) / highG.length;
  }
  if (b - a < MIN_SPLIT) return null;
  return med.map((v) => (v === null ? undefined : Math.abs(v - a) <= Math.abs(v - b) ? 1 : 2));
}
