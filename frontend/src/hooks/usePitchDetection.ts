import { useRef, useState, useCallback } from 'react';
import { useSettingsStore } from '@/stores/settingsStore';
import type { LiveScoreState } from '@/types';

const AI_WS_URL = 'ws://localhost:8765/pitch/ws/live';
const SAMPLE_RATE = 16000;
/** Duet: below this share of the partner's level, this mic is only hearing them */
const CROSSTALK_RATIO = 0.35;

/** Seconds before the reported time to look for the note being sung. */
const REFERENCE_OFFSETS = [0, -0.05, -0.1, -0.15];

/** Which microphone a singer uses: a device, and optionally one channel of it. */
export interface MicChoice {
  deviceId?: string;
  /** a 2-mic receiver often delivers mic 1 on the left channel, mic 2 on the right */
  channel?: 'mix' | 'left' | 'right';
}

export interface PitchDetectionEngine {
  enabled: boolean;
  detectedFreq: number;
  voiceDetected: boolean;
  score: LiveScoreState;
  /** Waiting for the AI service to accept the connection. */
  connecting: boolean;
  /** The connection dropped mid-song: this take's score is incomplete. */
  scoringLost: boolean;
  /** Ref always pointing to latest score — use this in callbacks to avoid stale closures */
  scoreRef: React.MutableRefObject<LiveScoreState>;
  /** Recent detected pitch with the song time it belongs to, for the note highway */
  traceRef: React.MutableRefObject<{ t: number; f: number }[]>;
  start: (mic?: MicChoice) => Promise<void>;
  /** loudness of this mic's latest chunk; the duet partner reads it */
  levelRef: React.MutableRefObject<number>;
  stop: () => void;
  resetScore: () => void;
}

const EMPTY_SCORE: LiveScoreState = {
  total: 0,
  combo: 0,
  maxCombo: 0,
  accuracy: 0,
  pitchAccuracy: 0,
  recentAvg: 0,
  pitchQuality: 0,
  contour: 0,
  effort: 0,
  grade: 'F',
};

// AudioWorklet as inline Blob — avoids deprecated createScriptProcessor
// which crashes silently in Electron 28 / Chromium 120.
const WORKLET_CODE = `
class PitchCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._buf     = [];
    this._bufSize = 2048;
  }
  process(inputs) {
    const ch = inputs[0]?.[0];
    if (!ch) return true;
    for (let i = 0; i < ch.length; i++) this._buf.push(ch[i]);
    while (this._buf.length >= this._bufSize) {
      const chunk = this._buf.splice(0, this._bufSize);
      const fa    = new Float32Array(chunk);
      this.port.postMessage(fa, [fa.buffer]);
    }
    return true;
  }
}
registerProcessor('pitch-capture', PitchCaptureProcessor);
`;

export function usePitchDetection(
  getCurrentTime: () => number,
  getReferenceFreq: (t: number) => number,
  /** Duet: the other singer's mic level. When this mic is much quieter than
   *  the other one, what it hears is the partner's voice bleeding in, and it
   *  is sent as silence so nobody scores the other one's singing. */
  peerLevelRef?: React.MutableRefObject<number>,
): PitchDetectionEngine {
  const wsRef = useRef<WebSocket | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const nodeRef = useRef<AudioWorkletNode | null>(null);
  const blobUrlRef = useRef<string | null>(null);

  const [enabled, setEnabled] = useState(false);
  const [detectedFreq, setDetectedFreq] = useState(0);
  const [voiceDetected, setVoiceDetected] = useState(false);
  const [score, setScore] = useState<LiveScoreState>(EMPTY_SCORE);
  const [connecting, setConnecting] = useState(false);
  const [scoringLost, setScoringLost] = useState(false);
  // set while we close the socket ourselves, so that close is not a failure
  const closingRef = useRef(false);
  const retryRef = useRef<ReturnType<typeof setTimeout>>();
  const startingRef = useRef(false); // blocks a second start() while the first is still opening the mic

  // ── THE KEY FIX: a ref that always holds the latest score value ─────────
  // React state updates are asynchronous — closures created before the update
  // will see stale values. The ref is mutated synchronously on every update,
  // so it always holds the current value when read from any callback.
  const scoreRef = useRef<LiveScoreState>(EMPTY_SCORE);
  const traceRef = useRef<{ t: number; f: number }[]>([]);
  const levelRef = useRef(0);

  // ── Cleanup (safe to call multiple times) ───────────────────────────────
  function _cleanup() {
    closingRef.current = true;
    clearTimeout(retryRef.current);
    try {
      nodeRef.current?.port.close();
    } catch (_) {}
    try {
      nodeRef.current?.disconnect();
    } catch (_) {}
    nodeRef.current = null;

    try {
      ctxRef.current?.close();
    } catch (_) {}
    ctxRef.current = null;

    try {
      wsRef.current?.close();
    } catch (_) {}
    wsRef.current = null;

    streamRef.current?.getTracks().forEach((t) => {
      try {
        t.stop();
      } catch (_) {}
    });
    streamRef.current = null;

    if (blobUrlRef.current) {
      URL.revokeObjectURL(blobUrlRef.current);
      blobUrlRef.current = null;
    }
  }

  // ── Start ───────────────────────────────────────────────────────────────
  const start = useCallback(
    async (mic?: MicChoice) => {
      if (enabled || startingRef.current) return;
      startingRef.current = true;

      try {
        // 1. Mic — the device chosen in Settings, or whatever Windows defaults to.
        // noiseSuppression and autoGainControl are tuned for speech: they gate and
        // level sustained vowels, which is exactly the signal the pitch detector
        // needs. Echo cancellation stays on so the backing track coming out of the
        // speakers doesn't get scored as singing.
        const saved = useSettingsStore.getState().settings;
        const deviceId = mic?.deviceId ?? saved.microphone_device;
        const micGain = saved.microphone_gain;
        const oneChannel = mic?.channel === 'left' || mic?.channel === 'right';
        const constraints: MediaTrackConstraints = {
          // echo cancellation mixes down to mono, so it has to go when one
          // channel of a stereo receiver is wanted
          echoCancellation: !oneChannel,
          noiseSuppression: false,
          autoGainControl: false,
          sampleRate: SAMPLE_RATE,
          ...(oneChannel ? { channelCount: 2 } : {}),
        };

        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: deviceId && deviceId !== 'default' ? { ...constraints, deviceId: { exact: deviceId } } : constraints,
            video: false,
          });
        } catch (err) {
          // the saved mic may have been unplugged since; don't leave the singer
          // with a dead mic and no explanation
          console.warn('[PitchDetection] saved microphone unavailable, using the default:', err);
          stream = await navigator.mediaDevices.getUserMedia({ audio: constraints, video: false });
        }
        streamRef.current = stream;

        // 2. AudioContext
        const ctx = new AudioContext({ sampleRate: SAMPLE_RATE, latencyHint: 'interactive' });
        ctxRef.current = ctx;

        // 3. AudioWorklet via Blob URL
        const blob = new Blob([WORKLET_CODE], { type: 'application/javascript' });
        const blobUrl = URL.createObjectURL(blob);
        blobUrlRef.current = blobUrl;
        await ctx.audioWorklet.addModule(blobUrl);

        // 4. Connect: mic → gain → worklet (NOT to destination — avoids feedback)
        const source = ctx.createMediaStreamSource(stream);
        const gainNode = ctx.createGain();
        gainNode.gain.value = Math.max(0.1, Math.min(4, micGain || 1));
        const node = new AudioWorkletNode(ctx, 'pitch-capture');
        nodeRef.current = node;
        if (oneChannel) {
          const split = ctx.createChannelSplitter(2);
          source.connect(split);
          split.connect(gainNode, mic?.channel === 'right' ? 1 : 0);
        } else {
          source.connect(gainNode);
        }
        gainNode.connect(node);

        // Chromium creates the context suspended, and the click that called
        // start() was already spent on the getUserMedia await — the permission
        // prompt, the first time. Without this the worklet never runs and the mic
        // looks dead until the singer toggles it off and on.
        if (ctx.state === 'suspended') await ctx.resume();

        // 5. WebSocket. The AI service takes ~15 s to come up after launch, and
        // a song started before that used to play with the mic "on" and score
        // nothing. Keep retrying until it answers; once scoring has begun, a
        // drop is reported instead, since a new connection starts from zero.
        closingRef.current = false;
        traceRef.current = [];
        setScoringLost(false);
        setConnecting(true);
        let attempts = 0;
        let opened = false;
        const openSocket = () => {
          const ws = new WebSocket(AI_WS_URL);
          ws.binaryType = 'arraybuffer';
          ws.onopen = () => {
            opened = true;
            setConnecting(false);
          };
          ws.onclose = () => {
            // a replaced or stale socket closing must not flag the live one as lost
            if (closingRef.current || ws !== wsRef.current) return;
            if (!opened && ++attempts < 30) {
              retryRef.current = setTimeout(openSocket, 2000);
              return;
            }
            setConnecting(false);
            setScoringLost(true);
          };

          ws.onmessage = (evt) => {
            try {
              const data = JSON.parse(evt.data as string) as Record<string, unknown>;

              // Detected pitch
              const p = data.pitch as Record<string, unknown> | undefined;
              if (p && typeof p.frequency === 'number') {
                setDetectedFreq(p.frequency);
                setVoiceDetected(p.frequency >= 60);
                const t = (data.score as Record<string, unknown> | undefined)?.time;
                if (typeof t === 'number') {
                  traceRef.current.push({ t, f: p.frequency });
                  if (traceRef.current.length > 300) traceRef.current.splice(0, 100);
                }
              }

              // Score update — update BOTH state (for rendering) AND ref (for callbacks)
              const s = data.score as Record<string, unknown> | undefined;
              if (s) {
                setScore((prev) => {
                  const next: LiveScoreState = {
                    total: typeof s.total_score === 'number' ? s.total_score : prev.total,
                    combo: typeof s.combo === 'number' ? s.combo : prev.combo,
                    maxCombo: Math.max(prev.maxCombo, typeof s.combo === 'number' ? s.combo : 0),
                    // cumulative hit rate for the whole song; recent_avg is only the
                    // last ~50 frames and used to decide the final grade
                    accuracy: typeof s.accuracy === 'number' ? s.accuracy : prev.accuracy,
                    pitchAccuracy: typeof s.pitch === 'number' ? s.pitch : prev.pitchAccuracy,
                    recentAvg: typeof s.recent_avg === 'number' ? s.recent_avg : prev.recentAvg,
                    pitchQuality: typeof s.pitch === 'number' ? s.pitch : prev.pitchQuality,
                    contour: typeof s.contour === 'number' ? s.contour : prev.contour,
                    effort: typeof s.effort === 'number' ? s.effort : prev.effort,
                    grade: typeof s.grade === 'string' ? s.grade : prev.grade,
                  };
                  // Synchronously update the ref — always current, no stale closure
                  scoreRef.current = next;
                  return next;
                });
              }
            } catch (_) {}
          };

          ws.onerror = (e) => console.warn('[PitchWS] error', e);
          wsRef.current = ws;
        };
        openSocket();

        // 6. Worklet → WS binary frames
        node.port.onmessage = (evt: MessageEvent<ArrayBuffer>) => {
          if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;

          const samples = new Float32Array(evt.data);
          let sq = 0;
          for (let i = 0; i < samples.length; i++) sq += samples[i] * samples[i];
          const level = Math.sqrt(sq / samples.length);
          levelRef.current = level;
          if (peerLevelRef && level < peerLevelRef.current * CROSSTALK_RATIO) samples.fill(0);
          const songTime = getCurrentTime();
          // This chunk is 128 ms of audio that already happened, and a singer
          // trails the backing track, so one reference taken at songTime lands on
          // the wrong note most of the time. Send the notes just before it and let
          // the scorer match the closest. Measured: a flawless take went from 73%
          // to 90% with this alone.
          const expected = REFERENCE_OFFSETS.map((o) => getReferenceFreq(songTime + o));

          // [songTime:f32][count:u32][expected:f32*count][samples:f32*N]
          const head = 8 + 4 * expected.length;
          const buf = new ArrayBuffer(head + samples.byteLength);
          const view = new DataView(buf);
          view.setFloat32(0, songTime, true);
          view.setUint32(4, expected.length, true);
          expected.forEach((f, i) => view.setFloat32(8 + 4 * i, f, true));
          new Float32Array(buf, head).set(samples);
          wsRef.current.send(buf);
        };

        setEnabled(true);
      } catch (err) {
        console.error('[PitchDetection] start failed:', err);
        _cleanup();
      } finally {
        startingRef.current = false;
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [enabled, getCurrentTime, getReferenceFreq],
  );

  // ── Stop ────────────────────────────────────────────────────────────────
  const stop = useCallback(() => {
    _cleanup();
    setEnabled(false);
    setConnecting(false);
    setDetectedFreq(0);
    setVoiceDetected(false);
    // NOTE: do NOT reset scoreRef or score state here.
    // The caller needs to read scoreRef.current AFTER calling stop().
  }, []);

  const resetScore = useCallback(() => {
    scoreRef.current = EMPTY_SCORE;
    setScore(EMPTY_SCORE);
  }, []);

  return {
    enabled,
    detectedFreq,
    voiceDetected,
    score,
    connecting,
    scoringLost,
    scoreRef,
    traceRef,
    levelRef,
    start,
    stop,
    resetScore,
  };
}
