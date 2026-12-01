import { useEffect, useMemo, useRef } from 'react';
import type { PitchFrame } from '@/types';
import { buildNoteBars, noteRange, foldTo, toMidi, type NoteBar } from '@/utils/notes';

export interface Trace {
  ref: React.MutableRefObject<{ t: number; f: number }[]>;
  color: string;
}

interface Props {
  frames: PitchFrame[];
  /** song time the bars are drawn at (already corrected for mic latency) */
  getTime: () => number;
  traces: Trace[];
  /** duet: colour of the part sung at time t, or null for the default */
  barColor?: (t: number) => string | null;
}

const BEHIND = 1.5; // seconds of past shown left of the line
const AHEAD = 5; // seconds of what is coming
// a pitch reading covers the 128 ms before the time it is stamped with
const CHUNK_CENTER = 0.064;

/**
 * SingStar-style note lane: the song's notes scroll towards a "now" line, and
 * the singer's voice is drawn over them, so going sharp or flat is visible
 * before the note is lost. Drawn on a canvas in its own animation loop, so it
 * costs React nothing.
 */
export function NoteHighway({ frames, getTime, traces, barColor }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const bars = useMemo(() => buildNoteBars(frames), [frames]);
  const range = useMemo(() => noteRange(bars), [bars]);
  const barColorRef = useRef(barColor);
  barColorRef.current = barColor;
  const tracesRef = useRef(traces);
  tracesRef.current = traces;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    let raf = 0;

    // index of the first bar that may still be visible; moves forward only
    let first = 0;

    const draw = () => {
      raf = requestAnimationFrame(draw);
      const dpr = window.devicePixelRatio || 1;
      const W = canvas.clientWidth,
        H = canvas.clientHeight;
      if (canvas.width !== W * dpr || canvas.height !== H * dpr) {
        canvas.width = W * dpr;
        canvas.height = H * dpr;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);

      const now = getTime();
      const pps = W / (BEHIND + AHEAD);
      const xNow = BEHIND * pps;
      const [lo, hi] = range;
      const rowH = H / (hi - lo + 1);
      const y = (m: number) => H - (m - lo + 0.5) * rowH;
      const x = (t: number) => xNow + (t - now) * pps;

      // faint lane lines every semitone, stronger on each C
      for (let m = Math.ceil(lo); m <= hi; m++) {
        ctx.fillStyle = m % 12 === 0 ? 'rgba(255,255,255,0.07)' : 'rgba(255,255,255,0.025)';
        ctx.fillRect(0, y(m) - 0.5, W, 1);
      }

      // the song's notes
      while (first < bars.length && bars[first].end < now - BEHIND) first++;
      while (first > 0 && bars[first - 1].end >= now - BEHIND) first--; // after a seek back
      let current: NoteBar | null = null;
      for (let i = first; i < bars.length && bars[i].start < now + AHEAD; i++) {
        const b = bars[i];
        const active = b.start <= now && now <= b.end;
        if (active) current = b;
        const base = barColorRef.current?.((b.start + b.end) / 2) ?? '#8b5cf6';
        ctx.fillStyle = base;
        ctx.globalAlpha = b.end < now ? 0.3 : active ? 1 : 0.65;
        const h = rowH * 0.7;
        roundRect(ctx, x(b.start), y(b.midi) - h / 2, Math.max(3, (b.end - b.start) * pps), h, h / 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // the "now" line
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.fillRect(xNow - 1, 0, 2, H);

      // each singer's voice, folded onto the octave of the nearby note
      for (const tr of tracesRef.current) {
        const pts = tr.ref.current;
        ctx.strokeStyle = tr.color;
        ctx.lineWidth = 3;
        ctx.lineCap = 'round';
        ctx.shadowColor = tr.color;
        ctx.shadowBlur = 10;
        ctx.beginPath();
        let prev: { t: number; m: number } | null = null;
        for (const raw of pts) {
          const p = { t: raw.t - CHUNK_CENTER, f: raw.f };
          if (p.t < now - BEHIND || p.t > now + 0.3 || p.f < 60) {
            prev = null;
            continue;
          }
          const target = nearestMidi(bars, p.t, first) ?? current?.midi ?? (lo + hi) / 2;
          const m = foldTo(toMidi(p.f), target);
          if (m < lo - 1 || m > hi + 1) {
            prev = null;
            continue;
          }
          // a jump of several semitones is a new note, not a slide: no line across it
          if (prev && p.t - prev.t < 0.35 && Math.abs(m - prev.m) < 3) ctx.lineTo(x(p.t), y(m));
          else ctx.moveTo(x(p.t), y(m));
          prev = { t: p.t, m };
        }
        ctx.stroke();
        ctx.shadowBlur = 0;
      }
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [bars, range, getTime]);

  return (
    <canvas
      ref={canvasRef}
      className="w-full h-full rounded-2xl"
      style={{ background: 'linear-gradient(180deg, rgba(255,255,255,0.03), rgba(255,255,255,0.01))' }}
      aria-hidden
    />
  );
}

/** The note of the song at time t (or the closest one within half a second). */
function nearestMidi(bars: NoteBar[], t: number, from: number): number | null {
  let best: NoteBar | null = null,
    dist = 0.5;
  for (let i = Math.max(0, from - 2); i < bars.length && bars[i].start <= t + 0.5; i++) {
    const b = bars[i];
    const d = t < b.start ? b.start - t : t > b.end ? t - b.end : 0;
    if (d < dist) {
      dist = d;
      best = b;
    }
  }
  return best ? best.midi : null;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}
