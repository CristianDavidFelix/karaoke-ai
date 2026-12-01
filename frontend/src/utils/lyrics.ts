import type { LyricsLine } from '@/types';

/** Longest a line plausibly takes to sing; same rule as ai-services' _parse_lrc. */
export function maxLineSeconds(words: number): number {
  return 8 + 0.6 * words;
}

/**
 * Lines end where the singing stops, not where the next line starts. LRC
 * files only give start times, so a line followed by an instrumental break
 * stayed lit through the whole break and the count-in never showed.
 * Applied on load, so lyrics saved before this fix behave the same.
 */
export function trimLongLines(lines: LyricsLine[]): LyricsLine[] {
  return lines.map((l) => {
    const cap = l.start + maxLineSeconds(l.words.length || l.text.split(/\s+/).length);
    if (l.end <= cap) return l;
    // squeeze every word into the shorter span; none may be dropped
    const k = (cap - l.start) / (l.end - l.start);
    const at = (t: number) => l.start + (t - l.start) * k;
    return { ...l, end: cap, words: l.words.map((w) => ({ ...w, start: at(w.start), end: at(w.end) })) };
  });
}
