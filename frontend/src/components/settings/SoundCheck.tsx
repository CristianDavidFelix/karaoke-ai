import { useState } from 'react';
import { Volume2, Mic, Check, RotateCcw } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { MicrophoneSelector } from '@/components/settings/MicrophoneSelector';
import { useSettingsStore } from '@/stores/settingsStore';
import { detectLatency, type CapturedBlock, type LatencyResult } from '@/utils/latency';

const BEEPS = 6;
const BEEP_GAP = 0.7; // seconds between beeps

const RECORDER = `
class Rec extends AudioWorkletProcessor {
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) this.port.postMessage({ t: currentTime, d: ch.slice(0) });
    return true;
  }
}
registerProcessor('latency-recorder', Rec);
`;

/** Plays beeps through the speakers and listens for them with the microphone. */
async function measure(deviceId: string): Promise<LatencyResult | null> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      ...(deviceId && deviceId !== 'default' ? { deviceId: { exact: deviceId } } : {}),
      // the beep must reach the recording untouched: no echo cancelling it away
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
    },
  });
  const ctx = new AudioContext({ latencyHint: 'interactive' });
  const url = URL.createObjectURL(new Blob([RECORDER], { type: 'application/javascript' }));
  try {
    await ctx.resume();
    await ctx.audioWorklet.addModule(url);
    const node = new AudioWorkletNode(ctx, 'latency-recorder');
    const blocks: CapturedBlock[] = [];
    node.port.onmessage = (e: MessageEvent<CapturedBlock>) => blocks.push(e.data);
    ctx.createMediaStreamSource(stream).connect(node);

    const t0 = ctx.currentTime + 0.8;
    const beepTimes = Array.from({ length: BEEPS }, (_, i) => t0 + i * BEEP_GAP);
    for (const t of beepTimes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = 1000;
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(0.8, t + 0.003);
      gain.gain.setValueAtTime(0.8, t + 0.04);
      gain.gain.linearRampToValueAtTime(0, t + 0.05);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.06);
    }
    const until = (t0 + BEEPS * BEEP_GAP + 0.6 - ctx.currentTime) * 1000;
    await new Promise((r) => setTimeout(r, until));
    return detectLatency(blocks, ctx.sampleRate, beepTimes);
  } finally {
    stream.getTracks().forEach((t) => t.stop());
    URL.revokeObjectURL(url);
    ctx.close().catch(() => {});
  }
}

/**
 * Sound check, done once before the party (never between songs): pick the
 * microphone, check its level, and measure how late the singer's voice
 * reaches the scorer so scoring can make up for it.
 */
export function SoundCheck({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { settings, update } = useSettingsStore();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<LatencyResult | null | 'error' | 'unheard'>(null);

  async function runMeasure() {
    setBusy(true);
    setResult(null);
    try {
      const r = await measure(settings.microphone_device);
      setResult(r ?? 'unheard');
      if (r && r.spreadMs <= 40) update({ mic_latency_ms: r.ms });
    } catch {
      setResult('error');
    } finally {
      setBusy(false);
    }
  }

  const measured = result && result !== 'error' && result !== 'unheard' ? result : null;
  const good = !!measured && measured.spreadMs <= 40;

  return (
    <Modal
      open={open}
      onClose={
        busy
          ? () => {}
          : () => {
              setStep(1);
              setResult(null);
              onClose();
            }
      }
      title="Prueba de sonido"
      maxWidth="max-w-xl"
    >
      <div className="flex gap-2 mb-5 text-xs font-body">
        {['Micrófono', 'Retraso', 'Listo'].map((label, i) => (
          <div
            key={label}
            className={`flex-1 h-1.5 rounded-full ${i + 1 <= step ? 'bg-brand-500' : 'bg-white/10'}`}
            title={label}
          />
        ))}
      </div>

      {step === 1 && (
        <div className="space-y-4">
          <p className="text-sm font-body text-white/70 flex gap-2">
            <Mic size={16} className="text-brand-400 shrink-0 mt-0.5" />
            Elige el micrófono que se va a usar y canta algo: la barra debe pasar bien la mitad sin ponerse roja.
          </p>
          <MicrophoneSelector />
          <div className="flex justify-end">
            <Button variant="primary" onClick={() => setStep(2)}>
              Siguiente
            </Button>
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="space-y-4">
          <p className="text-sm font-body text-white/70 flex gap-2">
            <Volume2 size={16} className="text-brand-400 shrink-0 mt-0.5" />
            Pon el parlante al volumen de la fiesta y acerca el micrófono al parlante. Al pulsar Medir sonarán 6
            pitidos: la app mide cuánto tardan en volver al micrófono, sobre todo si el parlante es Bluetooth.
          </p>
          <div className="glass rounded-xl px-4 py-3 text-sm font-body" role="status">
            {busy && 'Midiendo… no hables durante los pitidos.'}
            {!busy && result === null && `Retraso guardado ahora: ${settings.mic_latency_ms} ms`}
            {!busy && result === 'error' && <span className="text-red-300">No se pudo usar el micrófono.</span>}
            {!busy && result !== null && result !== 'error' && !good && (
              <span className="text-amber-300">
                {measured ? 'Los pitidos no salieron parejos (hubo ruido). ' : 'El micrófono no escuchó los pitidos. '}
                Sube el volumen, acerca el micrófono y vuelve a medir.
              </span>
            )}
            {!busy && good && measured && (
              <span className="text-emerald-300">
                Retraso medido: <b>{measured.ms} ms</b>. El puntaje ya lo compensa.
                {measured.ms > 150 && ' Es alto: típico de un parlante Bluetooth.'}
              </span>
            )}
          </div>
          <div className="flex flex-wrap gap-2 justify-between">
            <Button
              variant="ghost"
              icon={<RotateCcw size={14} />}
              disabled={busy}
              onClick={() => {
                update({ mic_latency_ms: 0 });
                setResult(null);
              }}
            >
              Poner en 0
            </Button>
            <div className="flex gap-2">
              <Button variant="secondary" loading={busy} onClick={runMeasure}>
                Medir
              </Button>
              <Button variant="primary" disabled={busy} onClick={() => setStep(3)}>
                Siguiente
              </Button>
            </div>
          </div>
        </div>
      )}

      {step === 3 && (
        <div className="space-y-4 text-center">
          <Check size={36} className="text-emerald-400 mx-auto" />
          <p className="text-sm font-body text-white/70">
            Listo. No hace falta repetir esto entre canciones: solo si cambias de parlante o de micrófono.
          </p>
          <Button
            variant="primary"
            onClick={() => {
              setStep(1);
              setResult(null);
              onClose();
            }}
          >
            Cerrar
          </Button>
        </div>
      )}
    </Modal>
  );
}
