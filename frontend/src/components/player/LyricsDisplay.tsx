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

/** Duet colours: voice 1 blue, voice 2 red, both together purple. */
export const PART_COLORS: Record<number, string> = { 1: '#4f8cff', 2: '#ff4d6d', 3: '#c084fc' };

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
    return <div className="text-white/20 font-display text-2xl text-center select-none">Sin letra</div>;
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
  const countColor = partNames && next?.part ? PART_COLORS[next.part] : '#ff3d9a';

  const k = SCALE[size];
  const big = `clamp(${1.8 * k}rem, ${4 * k}vw, ${3.5 * k}rem)`;
  const small = `clamp(${1.2 * k}rem, ${2.5 * k}vw, ${2 * k}rem)`;
  // high contrast: thick dark outline instead of glow, so it reads on any TV
  const outline = '0 0 3px #000, 0 0 3px #000, 2px 2px 0 #000, -2px -2px 0 #000, 2px -2px 0 #000, -2px 2px 0 #000';

  function partLabel(line: LyricsLine) {
    if (!partNames || !line.part) return null;
    const name = line.part === 3 ? `${partNames[0]} y ${partNames[1]}` : partNames[line.part - 1];
    return (
      <div className="font-body text-sm font-semibold mb-1" style={{ color: PART_COLORS[line.part] }}>
        {name}
      </div>
    );
  }

  return (
    <div className="w-full max-w-5xl text-center select-none px-4">
      <div className="h-8 flex items-center justify-center gap-3 mb-2" aria-hidden>
        {countIn > 0 &&
          Array.from({ length: COUNT_IN_SECONDS }).map((_, i) => (
            <motion.span
              key={i}
              className="w-3.5 h-3.5 rounded-full"
              animate={{
                opacity: i < countIn ? 1 : 0.12,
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
          const accent = partNames && line.part ? PART_COLORS[line.part] : null;

          return (
            <motion.div
              key={`${absIdx}-${line.start}`}
              layout
              initial={{ opacity: 0, y: 30, scale: 0.9 }}
              animate={{
                opacity: isCurrent ? 1 : isPast ? (highContrast ? 0.5 : 0.25) : highContrast ? 0.85 : 0.45,
                y: 0,
                scale: isCurrent ? 1 : 0.88,
              }}
              exit={{ opacity: 0, y: -30, scale: 0.9 }}
              transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
              className={`mb-6 leading-tight ${isCurrent ? 'font-display font-bold' : 'font-display font-semibold'}`}
              style={{ fontSize: isCurrent ? big : small }}
            >
              {(isCurrent || !isPast) && partLabel(line)}
              {isCurrent ? (
                <span className="flex flex-wrap justify-center gap-x-[0.3em] gap-y-1">
                  {line.words.map((word, wordIdx) => {
                    const isCurrentWord = wordIdx === currentWordIndex;
                    const isSung = wordIdx < currentWordIndex;
                    const color = highContrast
                      ? isCurrentWord || isSung
                        ? (accent ?? '#ffe14d')
                        : '#ffffff'
                      : isCurrentWord
                        ? '#ffffff'
                        : isSung
                          ? accent
                            ? `${accent}cc`
                            : 'rgba(180, 160, 255, 0.7)'
                          : wordIdx === currentWordIndex + 1
                            ? 'rgba(255,255,255,0.8)'
                            : 'rgba(255,255,255,0.5)';
                    const glow = accent ?? 'rgba(80,80,255,1)';
                    return (
                      <motion.span
                        key={`${line.start}-${wordIdx}`}
                        className="inline-block relative"
                        animate={{ scale: isCurrentWord ? 1.04 : 1 }}
                        transition={{ duration: 0.1 }}
                      >
                        {isSung && !highContrast && (
                          <motion.span
                            className="absolute bottom-0 left-0 right-0 h-0.5 rounded-full"
                            style={{ background: accent ?? 'linear-gradient(90deg, #5050ff, #ff3d9a)' }}
                            initial={{ scaleX: 0, originX: 0 }}
                            animate={{ scaleX: 1 }}
                            transition={{ duration: 0.15 }}
                          />
                        )}
                        <span
                          style={{
                            color,
                            textShadow: highContrast
                              ? outline
                              : isCurrentWord
                                ? `0 0 20px ${glow}, 0 0 40px ${glow}99, 0 0 80px ${glow}4d`
                                : isSung
                                  ? `0 0 10px ${glow}66`
                                  : 'none',
                            transition: 'color 0.15s, text-shadow 0.15s',
                          }}
                        >
                          {word.word}
                        </span>
                      </motion.span>
                    );
                  })}
                </span>
              ) : (
                <span
                  style={{
                    color:
                      accent ??
                      (highContrast ? '#ffffff' : isPast ? 'rgba(180,160,255,0.4)' : 'rgba(255,255,255,0.45)'),
                    textShadow: highContrast ? outline : 'none',
                  }}
                >
                  {line.text}
                </span>
              )}
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
