import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Cpu, Volume2, Wifi, Info, Check } from 'lucide-react';
import { useSettingsStore } from '@/stores/settingsStore';
import { RemoteQRCode } from '@/components/remote/RemoteQRCode';
import { MicrophoneSelector } from '@/components/settings/MicrophoneSelector';
import { SoundCheck } from '@/components/settings/SoundCheck';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import type { AppSettings } from '@/types';

export function SettingsPage() {
  const { settings, load, update, loaded } = useSettingsStore();
  const [soundCheck, setSoundCheck] = useState(false);

  useEffect(() => {
    if (!loaded) load();
  }, [loaded, load]);

  if (!loaded) {
    return (
      <div className="h-full flex items-center justify-center">
        <div className="w-8 h-8 rounded-full border-2 border-brand-500 border-t-transparent animate-spin" />
      </div>
    );
  }

  return (
    // The scroll area spans the whole window; the content is centred and, on a
    // wide screen, flows into two columns instead of one strip on the left.
    <div className="h-full overflow-y-auto no-scrollbar px-6 py-6">
      <SoundCheck open={soundCheck} onClose={() => setSoundCheck(false)} />
      <div className="max-w-6xl mx-auto">
        <h1 className="font-display font-bold text-3xl text-white mb-6">Ajustes</h1>

        <div className="xl:columns-2 gap-5">
          {/* ── AI Models ──────────────────────────────────────────────── */}
          <SettingsSection title="Modelos de IA" icon={<Cpu size={15} />}>
            <Row label="Modelo Whisper" hint="Más grande = entiende mejor la letra, pero es más lento">
              <Select
                value={settings.ai_model_whisper}
                options={['tiny', 'base', 'small', 'medium', 'large-v3']}
                onChange={(v) => update({ ai_model_whisper: v as AppSettings['ai_model_whisper'] })}
              />
            </Row>
            <Row label="Modelo Demucs" hint="htdemucs es el recomendado">
              <Select
                value={settings.ai_model_demucs}
                options={['htdemucs', 'htdemucs_ft', 'mdx', 'mdx_extra']}
                onChange={(v) => update({ ai_model_demucs: v as AppSettings['ai_model_demucs'] })}
              />
            </Row>
          </SettingsSection>

          {/* ── Audio ──────────────────────────────────────────────────── */}
          <SettingsSection title="Audio" icon={<Volume2 size={15} />}>
            <Row
              label="Prueba de sonido"
              hint={`Una vez antes de la fiesta. Retraso compensado: ${settings.mic_latency_ms} ms`}
            >
              <Button variant="primary" size="sm" onClick={() => setSoundCheck(true)}>
                Empezar
              </Button>
            </Row>
            <Row label="Puntaje" hint="Calificar el canto en vivo con el micrófono">
              <Toggle value={settings.scoring_enabled} onChange={(v) => update({ scoring_enabled: v })} />
            </Row>
            <Row label="Desfase de la letra" hint="Súbelo si la letra aparece antes que el audio">
              <div className="flex items-center gap-3">
                <input
                  type="range"
                  min={0}
                  max={500}
                  step={10}
                  value={settings.audio_latency_ms}
                  onChange={(e) => update({ audio_latency_ms: parseInt(e.target.value) })}
                  className="w-28 accent-brand-500"
                />
                <Badge>{settings.audio_latency_ms}ms</Badge>
              </div>
            </Row>
            <Row label="Ganancia del micrófono" hint="Súbela si la barra de abajo casi no se mueve">
              <div className="flex items-center gap-3">
                <input
                  type="range"
                  min={0.5}
                  max={3.0}
                  step={0.1}
                  value={settings.microphone_gain}
                  onChange={(e) => update({ microphone_gain: parseFloat(e.target.value) })}
                  className="w-28 accent-brand-500"
                />
                <Badge>×{settings.microphone_gain.toFixed(1)}</Badge>
              </div>
            </Row>
            <div className="pt-1">
              <div className="font-body text-sm text-white/80 mb-2">Micrófono</div>
              <MicrophoneSelector />
            </div>
          </SettingsSection>

          {/* ── Display ────────────────────────────────────────────────── */}
          <SettingsSection title="Pantalla" icon={<Check size={15} />}>
            <Row
              label="Pantalla completa"
              hint="Toda la app en pantalla completa. F11 la alterna en cualquier momento."
            >
              <Toggle value={settings.fullscreen_default} onChange={(v) => update({ fullscreen_default: v })} />
            </Row>
            <Row label="Tamaño de la letra" hint="Grande o enorme para leerla desde lejos en un TV">
              <Select
                value={settings.lyrics_size}
                options={['normal', 'grande', 'enorme']}
                onChange={(v) => update({ lyrics_size: v as AppSettings['lyrics_size'] })}
              />
            </Row>
            <Row
              label="Barra de notas"
              hint="Las notas de la canción avanzan y tu voz se dibuja encima, como en SingStar"
            >
              <Toggle value={settings.note_highway} onChange={(v) => update({ note_highway: v })} />
            </Row>
            <Row label="Alto contraste" hint="Letra blanca con borde negro y lo cantado en amarillo, sin brillos">
              <Toggle value={settings.high_contrast} onChange={(v) => update({ high_contrast: v })} />
            </Row>
          </SettingsSection>

          {/* ── Remote ─────────────────────────────────────────────────── */}
          <SettingsSection title="Control desde el celular" icon={<Wifi size={15} />}>
            <Row
              label="Permitir celulares"
              hint="Los invitados en el mismo Wi-Fi agregan canciones y controlan la reproducción"
            >
              <Toggle value={settings.remote_enabled} onChange={(v) => update({ remote_enabled: v })} />
            </Row>
            {settings.remote_enabled && (
              <div className="pt-1">
                <RemoteQRCode />
              </div>
            )}
          </SettingsSection>

          {/* ── Lyrics ─────────────────────────────────────────────────── */}
          <SettingsSection title="Letras" icon={<Info size={15} />}>
            <Row
              label="Fuentes de letra"
              hint="lrclib: letras publicadas. whisper: la IA la transcribe si no hay otra (puede equivocarse)"
            >
              <div className="flex gap-2">
                {['lrclib', 'whisper'].map((src) => {
                  const active = settings.lyrics_source_priority.includes(src);
                  return (
                    <button
                      key={src}
                      onClick={() => {
                        const cur = settings.lyrics_source_priority;
                        update({
                          lyrics_source_priority: active ? cur.filter((s) => s !== src) : [...cur, src],
                        });
                      }}
                      className={`px-3 py-1 rounded-lg text-xs font-body transition-all ${
                        active ? 'bg-brand-500/20 text-brand-300 border border-brand-500/30' : 'panel text-white/55'
                      }`}
                    >
                      {src}
                    </button>
                  );
                })}
              </div>
            </Row>
          </SettingsSection>

          {/* ── About ──────────────────────────────────────────────────── */}
          <SettingsSection title="Acerca de" icon={<Info size={15} />}>
            <div className="space-y-1 text-sm font-body text-white/55">
              <div className="flex items-center gap-2">
                <span>KaraokeAI</span>
                <Badge color="#2f6bff">v1.0.0</Badge>
              </div>
              <div>Hecho con Demucs · Whisper · torchcrepe · librosa</div>
              <div>Todo se procesa en tu PC: sin nube ni suscripciones.</div>
            </div>
          </SettingsSection>
        </div>
      </div>
    </div>
  );
}

/* ── Sub-components ─────────────────────────────────────────────────────── */

function SettingsSection({
  title,
  icon,
  children,
}: {
  title: string;
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <motion.div
      className="panel rounded-2xl overflow-hidden break-inside-avoid mb-5"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
    >
      <div className="px-4 py-3 border-b border-white/5 flex items-center gap-2">
        <span className="text-brand-400">{icon}</span>
        <h2 className="font-display font-semibold text-white text-sm">{title}</h2>
      </div>
      <div className="p-4 space-y-4">{children}</div>
    </motion.div>
  );
}

function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-6">
      <div className="flex-1">
        <div className="font-body text-sm text-white/80">{label}</div>
        {hint && <div className="font-body text-xs text-white/55 mt-0.5">{hint}</div>}
      </div>
      <div className="flex-shrink-0">{children}</div>
    </div>
  );
}

function Toggle({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  return (
    <motion.button
      onClick={() => onChange(!value)}
      className={`w-11 h-6 rounded-full relative transition-colors ${value ? 'bg-brand-500' : 'bg-white/15'}`}
      aria-pressed={value}
    >
      <motion.div
        className="absolute top-1 w-4 h-4 bg-white rounded-full shadow"
        animate={{ left: value ? 'calc(100% - 1.25rem)' : '0.25rem' }}
        transition={{ type: 'spring', stiffness: 500, damping: 35 }}
      />
    </motion.button>
  );
}

function Select({ value, options, onChange }: { value: string; options: string[]; onChange: (v: string) => void }) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="panel rounded-lg px-3 py-1.5 text-sm text-white font-body outline-none cursor-pointer"
      style={{ background: 'rgba(255,255,255,0.06)' }}
    >
      {options.map((o) => (
        <option key={o} value={o} style={{ background: '#0f0f1a' }}>
          {o}
        </option>
      ))}
    </select>
  );
}
