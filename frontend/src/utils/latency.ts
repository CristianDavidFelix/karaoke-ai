/** Microphone samples captured in the same AudioContext that played the beeps. */
export interface CapturedBlock {
  t: number; // context time of the block's first sample
  d: Float32Array;
}

export interface LatencyResult {
  ms: number; // median delay speaker → microphone
  spreadMs: number; // how much the beeps disagreed
  heard: number; // beeps found
}

/**
 * Round-trip delay from the speakers to the microphone.
 *
 * The beeps are scheduled at known context times; each is looked for in the
 * recording as the first sample clearly above the room's noise floor. That
 * delay is output latency + input latency, exactly what makes a singer's voice
 * reach the scorer late: they sing with what they hear, and they hear the song
 * late (Bluetooth speakers ~250 ms).
 */
export function detectLatency(
  blocks: CapturedBlock[],
  sampleRate: number,
  beepTimes: number[],
  windowSec = 0.6,
): LatencyResult | null {
  if (!blocks.length || !beepTimes.length) return null;
  // noise floor from the silence before the first beep
  let sum = 0,
    n = 0;
  for (const b of blocks) {
    for (let i = 0; i < b.d.length; i++) {
      if (b.t + i / sampleRate >= beepTimes[0]) break;
      sum += b.d[i] * b.d[i];
      n++;
    }
  }
  const noise = n ? Math.sqrt(sum / n) : 0;
  const threshold = Math.max(noise * 8, 0.02);

  const delays: number[] = [];
  for (const bt of beepTimes) {
    let found: number | null = null;
    for (const b of blocks) {
      const end = b.t + b.d.length / sampleRate;
      if (end < bt || b.t > bt + windowSec) continue;
      for (let i = 0; i < b.d.length; i++) {
        const t = b.t + i / sampleRate;
        if (t < bt || t > bt + windowSec) continue;
        if (Math.abs(b.d[i]) > threshold) {
          found = t - bt;
          break;
        }
      }
      if (found !== null) break;
    }
    if (found !== null) delays.push(found);
  }
  if (delays.length < Math.ceil((beepTimes.length * 2) / 3)) return null;
  const sorted = [...delays].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  return {
    ms: Math.round(median * 1000),
    spreadMs: Math.round((sorted[sorted.length - 1] - sorted[0]) * 1000),
    heard: delays.length,
  };
}
