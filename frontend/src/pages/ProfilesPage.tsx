import { useState } from 'react';
import { motion } from 'framer-motion';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, X, Trophy, Music2, Check, Crown } from 'lucide-react';
import { api } from '@/utils/api';
import { usePlaybackStore } from '@/stores/playbackStore';
import { useToast } from '@/components/ui/Toaster';
import { ProfileAvatar } from '@/components/profiles/ProfileAvatar';
import { ProfileStats } from '@/components/profiles/ProfileStats';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { EmptyState } from '@/components/ui/EmptyState';
import { formatScore } from '@/utils/format';
import type { Profile } from '@/types';

const COLORS = [
  '#5050ff',
  '#ff3d9a',
  '#00d4ff',
  '#00ff88',
  '#ffcc00',
  '#ff8800',
  '#b845ff',
  '#ff4444',
  '#00bcd4',
  '#4caf50',
];

export function ProfilesPage() {
  const [statsFor, setStatsFor] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const toast = useToast();
  const { profileId, setProfileId } = usePlaybackStore();

  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState('');
  const [newColor, setNewColor] = useState(COLORS[0]);

  const { data: profiles = [], isLoading } = useQuery<Profile[]>({
    queryKey: ['profiles'],
    queryFn: () => api.get('/api/profiles').then((r) => r.data),
  });

  const createProfile = useMutation({
    mutationFn: (data: { name: string; color: string }) => api.post('/api/profiles', data).then((r) => r.data),
    onSuccess: (p: Profile) => {
      queryClient.invalidateQueries({ queryKey: ['profiles'] });
      setShowCreate(false);
      setNewName('');
      setProfileId(p.id);
      toast.success(`¡Perfil "${p.name}" creado!`);
    },
  });

  const deleteProfile = useMutation({
    mutationFn: (id: string) => api.delete(`/api/profiles/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['profiles'] });
      toast.success('Perfil archivado: sus puntajes se conservan');
    },
  });

  function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    createProfile.mutate({ name: newName.trim(), color: newColor });
  }

  if (isLoading) {
    return (
      <div className="h-full flex items-center justify-center">
        <div className="w-8 h-8 rounded-full border-2 border-brand-500 border-t-transparent animate-spin" />
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto no-scrollbar px-6 py-6">
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="font-display font-bold text-3xl text-white">Profiles</h1>
          <p className="text-white/60 text-sm font-body mt-0.5">Elige quién canta para guardar sus puntajes</p>
        </div>
        <Button variant="primary" size="sm" icon={<Plus size={14} />} onClick={() => setShowCreate(true)}>
          Nuevo perfil
        </Button>
      </div>

      {/* Profile grid */}
      {profiles.length === 0 ? (
        <EmptyState
          icon={<Crown size={28} />}
          title="Todavía no hay perfiles"
          description="Crea un perfil para empezar a guardar puntajes"
          action={
            <Button variant="primary" icon={<Plus size={16} />} onClick={() => setShowCreate(true)}>
              Crear perfil
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
          {profiles.map((profile) => {
            const active = profile.id === profileId;
            return (
              <motion.div
                key={profile.id}
                layout
                className={`panel rounded-2xl p-5 cursor-pointer transition-all ${
                  active ? '' : 'hover:bg-white/[0.06]'
                }`}
                style={active ? { border: '1px solid rgba(47,107,255,0.6)', background: 'rgba(47,107,255,0.16)' } : {}}
                onClick={() => {
                  setProfileId(profile.id);
                  toast.info(`Ahora canta ${profile.name}`);
                }}
                whileTap={{ scale: 0.97 }}
              >
                {/* Avatar */}
                <div className="mb-3">
                  <ProfileAvatar profile={profile} size="lg" active={active} />
                </div>

                <div className="font-display font-semibold text-white text-sm mb-0.5">{profile.name}</div>
                <div className="text-white/55 text-xs font-body mb-3">Nivel {profile.level}</div>

                {/* Stats */}
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2 text-xs text-white/60">
                    <Trophy size={11} className="text-amber-400" />
                    <span>{formatScore(profile.total_score)} pts</span>
                  </div>
                  <div className="flex items-center gap-2 text-xs text-white/60">
                    <Music2 size={11} className="text-brand-400" />
                    <span>
                      {profile.songs_sung} {profile.songs_sung === 1 ? 'canción cantada' : 'canciones cantadas'}
                    </span>
                  </div>
                </div>

                {/* XP bar */}
                <div className="mt-3">
                  <div className="flex justify-between text-xs text-white/50 font-mono mb-1">
                    <span>XP</span>
                    <span>{profile.xp % 1000}/1000</span>
                  </div>
                  <div className="h-1 rounded-full bg-white/8 overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{ width: `${(profile.xp % 1000) / 10}%`, background: profile.color }}
                    />
                  </div>
                </div>

                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setStatsFor(profile.id);
                  }}
                  className="mt-3 w-full text-xs font-body text-brand-300 hover:text-white panel rounded-lg py-1.5 transition-colors"
                >
                  🏅 Logros y estadísticas
                </button>

                {/* Delete (except default) */}
                {profile.id !== 'default' && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      if (
                        !confirm(
                          `¿Archivar el perfil "${profile.name}"?\n\nDeja de aparecer, pero sus puntajes se conservan. Si vuelve a anotarse con el mismo nombre, recupera su historial.`,
                        )
                      )
                        return;
                      if (profileId === profile.id) setProfileId('default');
                      deleteProfile.mutate(profile.id);
                    }}
                    className="mt-3 text-white/50 hover:text-red-400 transition-colors text-xs font-body flex items-center gap-1"
                  >
                    <X size={10} /> Archivar
                  </button>
                )}
              </motion.div>
            );
          })}
        </div>
      )}

      <ProfileStats profileId={statsFor} onClose={() => setStatsFor(null)} />

      {/* Create profile modal */}
      <Modal open={showCreate} onClose={() => setShowCreate(false)} title="Nuevo perfil">
        <form onSubmit={handleCreate} className="space-y-4">
          <Input
            label="Nombre"
            placeholder="Nombre del perfil"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            required
            autoFocus
          />

          <div>
            <div className="text-sm text-white/60 font-body mb-2">Color</div>
            <div className="flex flex-wrap gap-2">
              {COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setNewColor(c)}
                  className="w-9 h-9 rounded-xl transition-all relative"
                  style={{ background: c }}
                >
                  {newColor === c && <Check size={14} className="text-white absolute inset-0 m-auto" />}
                </button>
              ))}
            </div>
          </div>

          {/* Preview */}
          <div className="flex items-center gap-3 p-3 panel rounded-xl">
            <div
              className="w-12 h-12 rounded-xl flex items-center justify-center font-display font-black text-xl text-white"
              style={{ background: newColor }}
            >
              {newName ? newName[0].toUpperCase() : '?'}
            </div>
            <div>
              <div className="font-display font-semibold text-white">{newName || 'Nombre del perfil'}</div>
              <div className="text-white/55 text-xs">Nivel 1 · 0 pts</div>
            </div>
          </div>

          <div className="flex gap-3 pt-2">
            <Button variant="secondary" className="flex-1" type="button" onClick={() => setShowCreate(false)}>
              Cancelar
            </Button>
            <Button
              variant="primary"
              className="flex-1"
              type="submit"
              loading={createProfile.isPending}
              icon={<Check size={14} />}
            >
              Crear
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
