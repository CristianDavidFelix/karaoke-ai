import { motion, AnimatePresence } from 'framer-motion';
import type { LyricsLine } from '@/types';

export type LyricsSize = 'normal' | 'grande' | 'enorme';

interface LyricsDisplayProps {
  lyrics: LyricsLine[];
  currentLineIndex: number;
  currentWordIndex: number;
  position: number;
  /** Settings → Pantalla: readable from across the room on a TV */
  size?: LyricsSize;
  highContrast?: boolean;
  /** Duet: names of voice 1 (blue) and voice 2 (red); lines carry `part` */
  partNames?: [string, string] | null;
}

const VISIBLE_LINES_BEFORE = 1;
const VISIBLE_LINES_AFTER = 2;
const COUNT_IN_SECONDS = 3; // dots shown before the voice comes back in
const COUNT_IN_GAP = 4; // only after a pause at least this long

const SCALE: Record<LyricsSize, number> = { normal: 1, grande: 1.3, enorme: 1.65 };

/** The wipe colour and the lyric outline (see styles/globals.css). */
const SING = '#ffd23f';
const INK = '#0a1f8f';

/** Duet colours: voice 1 blue, voice 2 red, both together purple. */
export const PART_COLORS: Record<number, string> = { 1: '#5f8bff', 2: '#ff4d4d', 3: '#c58bff' };

export function LyricsDisplay({
  lyrics,
  currentLineIndex,
  currentWordIndex,
  position,
  size = 'normal',
  highContrast = false,
  partNames = null,
}: LyricsDisplayProps) {
  if (!lyrics.length) {
    return <div className="text-white/60 font-display text-2xl text-center select-none">Sin letra</div>;
  }

  // Between lines (an instrumental break) no line is current. The window used
  // to fall back to the top of the song and show its first two lines; it now
  // stays where the song is: the line just sung, then what comes next.
  const nextIdx = lyrics.findIndex((l) => l.start > position);
  const anchor = currentLineIndex >= 0 ? currentLineIndex : nextIdx === -1 ? lyrics.length - 1 : nextIdx - 1;
  const startIdx = Math.max(0, anchor - VISIBLE_LINES_BEFORE);
  const endIdx = Math.min(lyrics.length - 1, Math.max(anchor, 0) + VISIBLE_LINES_AFTER);
  const visibleLines = lyrics.slice(startIdx, endIdx + 1);

  // Count-in before singing resumes after a break of COUNT_IN_GAP seconds or
  // more, like commercial karaoke: one dot per second left, so nobody comes in late.
  const next = currentLineIndex === -1 && nextIdx >= 0 ? lyrics[nextIdx] : null;
  const prevEnd = nextIdx > 0 ? lyrics[nextIdx - 1].end : -Infinity;
  const wait = next ? next.start - position : 0;
  const countIn =
    next && wait > 0 && wait <= COUNT_IN_SECONDS && next.start - prevEnd >= COUNT_IN_GAP ? Math.ceil(wait) : 0;
  // in a duet the count-in takes the colour of whoever comes in next
  const countColor = partNames && next?.part ? PART_COLORS[next.part] : SING;

  const k = SCALE[size];
  const big = `clamp(${1.8 * k}rem, ${4 * k}vw, ${3.5 * k}rem)`;
  const small = `clamp(${1.2 * k}rem, ${2.5 * k}vw, ${2 * k}rem)`;
  // high contrast swaps the ink outline for black, for washed-out TVs
  const stroke = highContrast ? '#000000' : INK;

  function partLabel(line: LyricsLine) {
    if (!partNames || !line.part) return null;
    const name = line.part === 3 ? `${partNames[0]} y ${partNames[1]}` : partNames[line.part - 1];
    return (
      <div className="font-body text-sm font-bold mb-1" style={{ color: PART_COLORS[line.part] }}>
        {name}
      </div>
    );
  }

  /** 0..1: how much of the word has been sung, so the wipe crosses it in time. */
  function wordProgress(line: LyricsLine, wordIdx: number) {
    if (wordIdx < currentWordIndex) return 1;
    if (wordIdx > currentWordIndex) return 0;
    const w = line.words[wordIdx];
    const span = w.end - w.start;
    if (span <= 0) return position >= w.start ? 1 : 0;
    return Math.min(1, Math.max(0, (position - w.start) / span));
  }

  return (
    <div className="w-full max-w-5xl text-center select-none px-4">
      <div className="h-8 flex items-center justify-center gap-3 mb-2" aria-hidden>
        {countIn > 0 &&
          Array.from({ length: COUNT_IN_SECONDS }).map((_, i) => (
            <motion.span
              key={i}
              className="w-4 h-4 rounded-full"
              style={{ border: `3px solid ${INK}` }}
              animate={{
                opacity: i < countIn ? 1 : 0.25,
                scale: i < countIn ? 1 : 0.7,
                backgroundColor: i < countIn ? countColor : '#ffffff',
              }}
              transition={{ duration: 0.2 }}
            />
          ))}
      </div>
      <AnimatePresence mode="popLayout">
        {visibleLines.map((line, relIdx) => {
          const absIdx = startIdx + relIdx;
          const isCurrent = absIdx === currentLineIndex;
          const isPast = absIdx < currentLineIndex || (currentLineIndex === -1 && absIdx <= anchor);
          const fill = partNames && line.part ? PART_COLORS[line.part] : SING;

          return (
            <motion.div
              key={`${absIdx}-${line.start}`}
              layout
              initial={{ opacity: 0, y: 24 }}
              animate={{
                opacity: isCurrent ? 1 : isPast ? (highContrast ? 0.6 : 0.4) : highContrast ? 0.9 : 0.7,
                y: 0,
              }}
              exit={{ opacity: 0, y: -24 }}
              transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
              className="mb-5 leading-tight font-display font-extrabold karaoke-text"
              style={{ fontSize: isCurrent ? big : small, WebkitTextStrokeColor: stroke }}
            >
              {(isCurrent || !isPast) && partLabel(line)}
              {isCurrent ? (
                <span className="flex flex-wrap justify-center gap-x-[0.28em] gap-y-1">
                  {line.words.map((word, wordIdx) => {
                    const p = wordProgress(line, wordIdx);
                    return (
                      <span key={`${line.start}-${wordIdx}`} className="relative inline-block whitespace-pre">
                        <span style={{ color: '#ffffff' }}>{word.word}</span>
                        {/* the wipe: the same word in the fill colour, revealed left to right */}
                        <span
                          aria-hidden
                          className="absolute inset-0"
                          style={{
                            color: fill,
                            clipPath: `inset(-0.3em ${(1 - p) * 100}% -0.3em -0.3em)`,
                            transition: 'clip-path 45ms linear',
                          }}
                        >
                          {word.word}
                        </span>
                      </span>
                    );
                  })}
                </span>
              ) : (
                <span style={{ color: isPast ? fill : '#ffffff' }}>{line.text}</span>
              )}
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
