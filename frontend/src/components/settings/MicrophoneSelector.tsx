import { useCallback, useEffect, useRef, useState } from 'react';
import { Mic2, MicOff, RefreshCw } from 'lucide-react';
import { useSettingsStore } from '@/stores/settingsStore';

/**
 * Pick the input device and see its level, the way Discord does it.
 *
 * Browsers only reveal device labels once microphone permission has been
 * granted, so the list stays anonymous ("Microphone 1") until the meter has
 * opened a stream at least once.
 */
export function MicrophoneSelector() {
  const { settings, update } = useSettingsStore();
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [level, setLevel] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const streamRef = useRef<MediaStream | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef(0);
  const levelRef = useRef(0);

  const stop = useCallback(() => {
    cancelAnimationFrame(rafRef.current);
    streamRef.current?.getTracks().forEach((t) => {
      try {
        t.stop();
      } catch {
        /* ignore */
      }
    });
    streamRef.current = null;
    try {
      ctxRef.current?.close();
    } catch {
      /* ignore */
    }
    ctxRef.current = null;
    levelRef.current = 0;
    setLevel(0);
  }, []);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      stop();
      const id = settings.microphone_device;
      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: id && id !== 'default' ? { deviceId: { exact: id } } : true,
          });
        } catch {
          // the saved device may have been unplugged — fall back to the default
          stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          if (id && id !== 'default') update({ microphone_device: 'default' });
        }
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        setError(null);

        // labels are only readable after permission is granted
        const all = await navigator.mediaDevices.enumerateDevices();
        if (!cancelled) setDevices(all.filter((d) => d.kind === 'audioinput'));

        const ctx = new AudioContext();
        ctxRef.current = ctx;
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 1024;
        ctx.createMediaStreamSource(stream).connect(analyser);
        const buf = new Float32Array(analyser.fftSize);

        const tick = () => {
          analyser.getFloatTimeDomainData(buf);
          let sum = 0;
          for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
          const gain = useSettingsStore.getState().settings.microphone_gain;
          const rms = Math.sqrt(sum / buf.length) * gain;
          // fast attack, slow release, so a peak stays readable
          levelRef.current = Math.max(Math.min(rms * 4, 1), levelRef.current * 0.88);
          setLevel(levelRef.current);
          rafRef.current = requestAnimationFrame(tick);
        };
        tick();
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      }
    })();

    return () => {
      cancelled = true;
      stop();
    };
  }, [settings.microphone_device, stop, update]);

  const loud = level > 0.02;

  return (
    <div className="space-y-3">
      <select
        value={settings.microphone_device}
        onChange={(e) => update({ microphone_device: e.target.value })}
        className="w-full panel rounded-lg px-3 py-2 text-sm text-white font-body outline-none cursor-pointer"
        style={{ background: 'rgba(255,255,255,0.06)' }}
      >
        <option value="default" style={{ background: '#0f0f1a' }}>
          Predeterminado del sistema
        </option>
        {devices
          .filter((d) => d.deviceId && d.deviceId !== 'default')
          .map((d, i) => (
            <option key={d.deviceId} value={d.deviceId} style={{ background: '#0f0f1a' }}>
              {d.label || `Micrófono ${i + 1}`}
            </option>
          ))}
      </select>

      {/* Level meter */}
      <div className="flex items-center gap-2.5">
        {loud ? (
          <Mic2 size={14} className="text-green-400 flex-shrink-0" />
        ) : (
          <MicOff size={14} className="text-white/50 flex-shrink-0" />
        )}
        <div className="flex-1 h-2 rounded-full overflow-hidden bg-white/8">
          <div
            className="h-full rounded-full transition-[width] duration-75"
            style={{
              width: `${Math.round(level * 100)}%`,
              background:
                level > 0.85
                  ? '#ff3d3d' // clipping
                  : 'linear-gradient(90deg, #00ff88, #ffcc00)',
            }}
          />
        </div>
        <span className="text-xs font-mono text-white/55 w-9 text-right">{Math.round(level * 100)}%</span>
      </div>

      <p className="text-xs font-body text-white/55 leading-snug">
        {error
          ? `No se pudo usar el micrófono: ${error}`
          : loud
            ? 'Habla o canta: la barra debe pasar bien la mitad sin ponerse roja.'
            : 'Di algo para probar. Si la barra casi no se mueve, sube la ganancia.'}
      </p>

      <button
        onClick={async () => {
          const all = await navigator.mediaDevices.enumerateDevices();
          setDevices(all.filter((d) => d.kind === 'audioinput'));
        }}
        className="flex items-center gap-1.5 text-xs font-body text-white/55 hover:text-white/60 transition-colors"
      >
        <RefreshCw size={11} /> Actualizar lista
      </button>
    </div>
  );
}
