import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Users, Swords } from 'lucide-react';
import { api } from '@/utils/api';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { PART_COLORS } from '@/components/player/LyricsDisplay';
import { usePlaybackStore } from '@/stores/playbackStore';
import { useSettingsStore } from '@/stores/settingsStore';
import type { MicChoice } from '@/hooks/usePitchDetection';
import type { DuetMode } from '@/utils/duet';
import type { Profile, Song } from '@/types';

interface Slot {
  profileId: string;
  deviceId: string;
  channel: NonNullable<MicChoice['channel']>;
}

const sameMic = (a: Slot, b: Slot) =>
  a.deviceId === b.deviceId && (a.channel === 'mix' || b.channel === 'mix' || a.channel === b.channel);

/**
 * Two singers at once: cooperative (each sings their own blue or red lines,
 * one team score) or versus (both sing everything, best one wins). Each needs
 * a microphone of their own: two USB mics, or the two channels of one receiver.
 */
export function DuetSetup({
  song,
  open,
  onClose,
  hasParts,
}: {
  song: Song;
  open: boolean;
  onClose: () => void;
  hasParts: boolean;
}) {
  const navigate = useNavigate();
  const { profileId, setDuet } = usePlaybackStore();
  const savedMic = useSettingsStore((s) => s.settings.microphone_device);
  const [mode, setMode] = useState<DuetMode>(hasParts ? 'coop' : 'versus');
  const [mics, setMics] = useState<MediaDeviceInfo[]>([]);
  const [slots, setSlots] = useState<[Slot, Slot]>([
    { profileId, deviceId: savedMic || 'default', channel: 'mix' },
    { profileId: '', deviceId: '', channel: 'mix' },
  ]);

  const { data: profiles = [] } = useQuery<Profile[]>({
    queryKey: ['profiles'],
    queryFn: () => api.get('/api/profiles').then((r) => r.data),
    enabled: open,
  });

  useEffect(() => {
    if (!open) return;
    setMode(hasParts ? 'coop' : 'versus');
    (async () => {
      // device names are only listed once microphone permission was granted
      try {
        (await navigator.mediaDevices.getUserMedia({ audio: true })).getTracks().forEach((t) => t.stop());
      } catch {
        /* listed without names */
      }
      const all = (await navigator.mediaDevices.enumerateDevices()).filter(
        (d) => d.kind === 'audioinput' && d.deviceId !== 'communications',
      );
      setMics(all);
      setSlots(([a, b]) => {
        const other = all.find((d) => d.deviceId !== a.deviceId && d.deviceId !== 'default');
        return [a, { ...b, deviceId: b.deviceId || other?.deviceId || a.deviceId, channel: other ? 'mix' : 'right' }];
      });
    })();
  }, [open, hasParts]);

  useEffect(() => {
    if (!profiles.length) return;
    setSlots(([a, b]) => [
      a.profileId ? a : { ...a, profileId: profiles[0].id },
      b.profileId ? b : { ...b, profileId: profiles.find((p) => p.id !== (a.profileId || profiles[0].id))?.id ?? '' },
    ]);
  }, [profiles]);

  const problem =
    !slots[0].profileId || !slots[1].profileId
      ? 'Elige quién canta en cada lado.'
      : slots[0].profileId === slots[1].profileId
        ? 'Tienen que ser dos personas distintas.'
        : sameMic(slots[0], slots[1])
          ? 'Cada uno necesita su micrófono: otro dispositivo, o el canal izquierdo y el derecho del mismo receptor.'
          : null;

  function start() {
    if (problem) return;
    setDuet({
      mode,
      players: [
        { profileId: slots[0].profileId, mic: { deviceId: slots[0].deviceId, channel: slots[0].channel } },
        { profileId: slots[1].profileId, mic: { deviceId: slots[1].deviceId, channel: slots[1].channel } },
      ],
    });
    onClose();
    navigate(`/play/${song.id}?duet=1`);
  }

  const update = (i: 0 | 1, patch: Partial<Slot>) =>
    setSlots((s) => (i === 0 ? [{ ...s[0], ...patch }, s[1]] : [s[0], { ...s[1], ...patch }]));

  const select =
    'w-full bg-white/5 border border-white/10 rounded-lg px-2 py-1.5 text-sm text-white font-body outline-none';

  return (
    <Modal open={open} onClose={onClose} title="Dueto" maxWidth="max-w-2xl">
      <div className="grid grid-cols-2 gap-3 mb-5">
        {(
          [
            [
              'coop',
              <Users key="c" size={18} />,
              'Cooperativo',
              hasParts
                ? 'Cada uno canta sus líneas (azul y rojo). Suman en equipo.'
                : 'Los dos cantan todo y suman en equipo. Asigna partes en Letra → Dueto para turnarse.',
            ],
            ['versus', <Swords key="v" size={18} />, 'Versus', 'Los dos cantan todo. Gana el que afine mejor.'],
          ] as const
        ).map(([id, icon, label, desc]) => (
          <button
            key={id}
            onClick={() => setMode(id)}
            aria-pressed={mode === id}
            className={`text-left rounded-xl p-3 border transition-all ${
              mode === id ? 'border-brand-500/60 bg-brand-500/15' : 'border-white/10 bg-white/5 hover:bg-white/10'
            }`}
          >
            <div className="flex items-center gap-2 font-display font-semibold text-white">
              {icon}
              {label}
            </div>
            <div className="text-xs font-body text-white/50 mt-1">{desc}</div>
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-4 mb-4">
        {([0, 1] as const).map((i) => (
          <div
            key={i}
            className="rounded-xl p-3 border"
            style={{ borderColor: `${PART_COLORS[i + 1]}66`, background: `${PART_COLORS[i + 1]}12` }}
          >
            <div className="font-display font-semibold text-sm mb-2" style={{ color: PART_COLORS[i + 1] }}>
              {i === 0 ? 'Voz 1 · azul' : 'Voz 2 · rojo'}
            </div>
            <label className="block text-xs font-body text-white/50 mb-1">Quién canta</label>
            <select
              className={select}
              value={slots[i].profileId}
              onChange={(e) => update(i, { profileId: e.target.value })}
            >
              <option value="" style={{ background: '#0f0f1a' }}>
                —
              </option>
              {profiles.map((p) => (
                <option key={p.id} value={p.id} style={{ background: '#0f0f1a' }}>
                  {p.name}
                </option>
              ))}
            </select>
            <label className="block text-xs font-body text-white/50 mt-2 mb-1">Micrófono</label>
            <select
              className={select}
              value={slots[i].deviceId}
              onChange={(e) => update(i, { deviceId: e.target.value })}
            >
              {mics.map((m, k) => (
                <option key={m.deviceId} value={m.deviceId} style={{ background: '#0f0f1a' }}>
                  {m.label || `Micrófono ${k + 1}`}
                </option>
              ))}
            </select>
            <label className="block text-xs font-body text-white/50 mt-2 mb-1">Canal</label>
            <select
              className={select}
              value={slots[i].channel}
              onChange={(e) => update(i, { channel: e.target.value as Slot['channel'] })}
            >
              <option value="mix" style={{ background: '#0f0f1a' }}>
                Normal
              </option>
              <option value="left" style={{ background: '#0f0f1a' }}>
                Izquierdo (mic 1 del receptor)
              </option>
              <option value="right" style={{ background: '#0f0f1a' }}>
                Derecho (mic 2 del receptor)
              </option>
            </select>
          </div>
        ))}
      </div>

      <p className="text-xs font-body text-white/60 mb-4">
        Consejo: canten con el micrófono cerca de la boca. Si los micrófonos están muy separados en volumen, el más bajo
        puede no detectarse cuando el otro canta fuerte.
      </p>
      {problem && (
        <p className="text-sm font-body text-amber-300 mb-3" role="alert">
          {problem}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose}>
          Cancelar
        </Button>
        <Button variant="primary" disabled={!!problem} onClick={start}>
          ¡A cantar!
        </Button>
      </div>
    </Modal>
  );
}
