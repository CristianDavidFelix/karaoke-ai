import { useRef, useEffect, useCallback, useState } from 'react';

export interface AudioEngine {
  instrumentalRef: React.RefObject<HTMLAudioElement>;
  vocalsRef: React.RefObject<HTMLAudioElement>;
  play: () => Promise<void>;
  pause: () => void;
  seek: (seconds: number) => void;
  setVolume: (v: number) => void;
  setVocalsVolume: (v: number) => void;
  currentTime: number; // audio position (raw)
  lyricsTime: number; // currentTime + lyricsOffset (use this for lyric sync)
  duration: number;
  playing: boolean;
  ready: boolean;
  lyricsOffset: number;
  setLyricsOffset: (ms: number) => void;
}

interface UseAudioOptions {
  instrumentalUrl: string;
  vocalsUrl: string;
  initialVolume?: number;
  /** Positive = lyrics appear earlier, negative = later. Default 0. */
  initialLyricsOffsetMs?: number;
  onEnded?: () => void;
  onTimeUpdate?: (t: number) => void;
}

export function useAudio({
  instrumentalUrl,
  initialVolume = 0.8,
  initialLyricsOffsetMs = 0,
  onEnded,
  onTimeUpdate,
}: UseAudioOptions): AudioEngine {
  const instrumentalRef = useRef<HTMLAudioElement>(null);
  const vocalsRef = useRef<HTMLAudioElement>(null);
  const rafRef = useRef<number>(0);
  const lastRafTime = useRef<number>(0);

  const [currentTime, setCurrentTime] = useState(0);
  const [lyricsOffset, setLyricsOffsetState] = useState(initialLyricsOffsetMs);
  const [duration, setDuration] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [ready, setReady] = useState(false);

  // Keep offset in a ref so the RAF loop always has the latest value without re-creating
  const offsetRef = useRef(initialLyricsOffsetMs);

  // The RAF loop and the audio listeners below are created once, so they have to
  // read the callbacks through refs. They used to call the props captured on the
  // first render, which went stale as soon as the caller re-rendered.
  const onTimeUpdateRef = useRef(onTimeUpdate);
  onTimeUpdateRef.current = onTimeUpdate;
  const onEndedRef = useRef(onEnded);
  onEndedRef.current = onEnded;
  const setLyricsOffset = useCallback((ms: number) => {
    offsetRef.current = ms;
    setLyricsOffsetState(ms);
  }, []);

  // ── RAF loop: high-precision position tracking ──────────────────────────
  // Instead of relying solely on the HTML audio element's currentTime
  // (which updates at ~4Hz on Windows), we interpolate between samples
  // using performance.now() delta to get smooth 60fps position updates.
  useEffect(() => {
    let lastAudioTime = 0;
    let lastPerfTime = 0;
    let interpolated = 0;

    function tick(perfNow: number) {
      const inst = instrumentalRef.current;
      if (inst && !inst.paused) {
        const audioNow = inst.currentTime;

        // Detect a new audio sample (currentTime changed)
        if (audioNow !== lastAudioTime) {
          lastAudioTime = audioNow;
          lastPerfTime = perfNow;
          interpolated = audioNow;
        } else {
          // Interpolate: estimate position using wall-clock delta
          const wallDelta = (perfNow - lastPerfTime) / 1000;
          interpolated = lastAudioTime + Math.min(wallDelta, 0.25); // cap drift
        }

        // The scorer's clock gets every frame; React re-renders the whole
        // player at ~30 fps instead of 60, which still looks smooth.
        onTimeUpdateRef.current?.(interpolated);
        if (perfNow - lastRafTime.current >= 33) {
          lastRafTime.current = perfNow;
          setCurrentTime(interpolated);
        }

        // Sync vocals drift (keep them within 80ms)
        const voc = vocalsRef.current;
        if (voc && !voc.paused) {
          const drift = Math.abs(voc.currentTime - inst.currentTime);
          if (drift > 0.08) voc.currentTime = inst.currentTime;
        }
      }

      rafRef.current = requestAnimationFrame(tick);
    }

    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  }, []); // runs once; the callbacks are read through refs

  // ── Wire audio events ───────────────────────────────────────────────────
  useEffect(() => {
    const inst = instrumentalRef.current;
    if (!inst) return;

    const onLoaded = () => {
      setDuration(inst.duration || 0);
      setReady(true);
    };
    const onEnd = () => {
      setPlaying(false);
      onEndedRef.current?.();
    };
    const onPlay = () => setPlaying(true);
    const onPause = () => setPlaying(false);

    inst.addEventListener('loadedmetadata', onLoaded);
    inst.addEventListener('ended', onEnd);
    inst.addEventListener('play', onPlay);
    inst.addEventListener('pause', onPause);
    inst.volume = initialVolume;

    return () => {
      inst.removeEventListener('loadedmetadata', onLoaded);
      inst.removeEventListener('ended', onEnd);
      inst.removeEventListener('play', onPlay);
      inst.removeEventListener('pause', onPause);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [instrumentalUrl]);

  // ── Controls ────────────────────────────────────────────────────────────
  const play = useCallback(async () => {
    const inst = instrumentalRef.current;
    const voc = vocalsRef.current;
    if (!inst) return;
    try {
      await inst.play();
      if (voc) {
        voc.currentTime = inst.currentTime;
        await voc.play().catch(() => {});
      }
      setPlaying(true);
    } catch (e) {
      console.error('[Audio] play failed:', e);
    }
  }, []);

  const pause = useCallback(() => {
    instrumentalRef.current?.pause();
    vocalsRef.current?.pause();
    setPlaying(false);
  }, []);

  const seek = useCallback((seconds: number) => {
    const inst = instrumentalRef.current;
    const voc = vocalsRef.current;
    if (!inst) return;
    const t = Math.max(0, seconds);
    inst.currentTime = t;
    if (voc) voc.currentTime = t;
    setCurrentTime(t);
  }, []);

  const setVolume = useCallback((v: number) => {
    if (instrumentalRef.current) instrumentalRef.current.volume = Math.max(0, Math.min(1, v));
  }, []);

  const setVocalsVolume = useCallback((v: number) => {
    if (vocalsRef.current) vocalsRef.current.volume = Math.max(0, Math.min(1, v));
  }, []);

  // lyricsTime is what you feed to lyric highlighter.
  // offsetRef.current is in ms → convert to seconds. Positive offset = show lyrics earlier.
  const lyricsTime = currentTime + offsetRef.current / 1000;

  return {
    instrumentalRef,
    vocalsRef,
    play,
    pause,
    seek,
    setVolume,
    setVocalsVolume,
    currentTime,
    lyricsTime,
    duration,
    playing,
    ready,
    lyricsOffset,
    setLyricsOffset,
  };
}
