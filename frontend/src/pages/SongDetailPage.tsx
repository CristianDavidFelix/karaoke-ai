import { useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import {
  Play,
  ArrowLeft,
  Heart,
  Music2,
  Clock,
  BarChart3,
  ListPlus,
  RefreshCw,
  Trash2,
  Star,
  FileText,
  Minus,
  Plus,
  Users,
} from 'lucide-react';
import { LyricsEditor } from '@/components/player/LyricsEditor';
import { DuetSetup } from '@/components/player/DuetSetup';
import { hasParts } from '@/utils/duet';
import type { LyricsData } from '@/types';

import { api } from '@/utils/api';
import { useSong } from '@/hooks/useLibrary';
import { useQueueStore } from '@/stores/queueStore';
import { usePlaybackStore } from '@/stores/playbackStore';
import { useToast } from '@/components/ui/Toaster';
import { SongStatusBadge } from '@/components/ui/SongStatusBadge';
import { ProgressBar } from '@/components/ui/ProgressBar';
import { useSocketStore } from '@/stores/socketStore';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { formatDuration, formatRelative, formatScore, gradeColor } from '@/utils/format';
import type { SongScore } from '@/types';

export function SongDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const queue = useQueueStore();
  const { profileId } = usePlaybackStore();

  const { data: song, isLoading } = useSong(id);
  const [lyricsOpen, setLyricsOpen] = useState(false);
  const [duetOpen, setDuetOpen] = useState(false);
  const { data: lyricsData } = useQuery<LyricsData | null>({
    queryKey: ['lyrics', id],
    queryFn: () =>
      api
        .get(`/api/media/lyrics/${id}`)
        .then((r) => r.data)
        .catch(() => null),
    enabled: !!id,
  });
  const live = useSocketStore((st) => (id ? st.progress[id] : undefined));

  const { data: scores = [] } = useQuery<SongScore[]>({
    queryKey: ['song-scores', id],
    queryFn: () => api.get(`/api/songs/${id}/scores`).then((r) => r.data),
    enabled: song?.status === 'ready',
  });

  const toggleFav = useMutation({
    mutationFn: () => api.patch(`/api/songs/${id}`, { is_favorite: !song?.is_favorite }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['song', id] });
      queryClient.invalidateQueries({ queryKey: ['songs'] });
      toast.success(song?.is_favorite ? 'Quitada de favoritas' : 'Agregada a favoritas');
    },
  });

  const deleteSong = useMutation({
    mutationFn: () => api.delete(`/api/songs/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['songs'] });
      navigate('/library');
      toast.success('Canción archivada: sus puntajes se conservan');
    },
  });

  // Transpose the backing track; the first time in a key it takes a few seconds
  const setKey = useMutation({
    mutationFn: (semitones: number) =>
      api.put(`/api/songs/${id}/key`, { semitones }, { timeout: 5 * 60_000 }).then((r) => r.data),
    onSuccess: (r: { key_shift: number }) => {
      queryClient.invalidateQueries({ queryKey: ['song', id] });
      toast.success(r.key_shift === 0 ? 'Tono original' : `Tono ${r.key_shift > 0 ? '+' : ''}${r.key_shift}`);
    },
    onError: (e: any) => toast.error(e?.response?.data?.error || 'No se pudo cambiar el tono'),
  });

  const reprocess = useMutation({
    mutationFn: (step?: 'lyrics') => api.post(`/api/songs/${id}/reprocess`, step ? { step } : {}),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['song', id] });
      toast.info('Procesando de nuevo…');
    },
  });

  async function handleAddToQueue() {
    if (!id) return;
    await queue.add(id, profileId);
    toast.success('Agregada a la cola');
  }

  async function handleDelete() {
    if (
      !confirm(
        '¿Quitar esta canción de la biblioteca?\n\nSe borra su audio (libera espacio), pero sus puntajes se quedan en el ranking.',
      )
    )
      return;
    deleteSong.mutate();
  }

  if (isLoading) {
    return (
      <div className="h-full flex items-center justify-center">
        <div className="w-8 h-8 rounded-full border-2 border-brand-500 border-t-transparent animate-spin" />
      </div>
    );
  }

  if (!song) {
    return (
      <div className="h-full flex items-center justify-center text-white/40 font-body">No se encontró la canción.</div>
    );
  }

  const thumbSrc = song.thumbnail_local ? `/media/${song.id}/thumbnail.jpg` : song.thumbnail_url || null;

  return (
    <div className="h-full overflow-y-auto no-scrollbar">
      {/* ── Hero ─────────────────────────────────────────────────────── */}
      <div className="relative">
        {/* Blurred background */}
        <div className="absolute inset-0 overflow-hidden">
          {thumbSrc ? (
            <img src={thumbSrc} alt="" className="w-full h-full object-cover scale-110 blur-2xl opacity-20" />
          ) : (
            <div className="w-full h-full bg-gradient-to-br from-brand-900 to-surface-900" />
          )}
          <div className="absolute inset-0 bg-gradient-to-b from-transparent via-surface-950/80 to-surface-950" />
        </div>

        <div className="relative px-6 pt-6 pb-8">
          {/* Back button */}
          <button
            onClick={() => navigate(-1)}
            className="flex items-center gap-2 text-white/50 hover:text-white transition-colors mb-6 font-body text-sm"
          >
            <ArrowLeft size={16} /> Volver
          </button>

          <div className="flex gap-6 items-end flex-wrap sm:flex-nowrap">
            {/* Artwork */}
            <motion.div
              className="w-40 h-40 rounded-2xl overflow-hidden flex-shrink-0 shadow-2xl"
              initial={{ opacity: 0, scale: 0.88 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.4 }}
            >
              {thumbSrc ? (
                <img src={thumbSrc} alt={song.title} className="w-full h-full object-cover" />
              ) : (
                <div className="w-full h-full gradient-brand flex items-center justify-center">
                  <Music2 size={48} className="text-white/50" />
                </div>
              )}
            </motion.div>

            {/* Metadata */}
            <motion.div
              className="flex-1 min-w-0"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4, delay: 0.1 }}
            >
              <SongStatusBadge status={song.status} />
              <h1 className="font-display font-bold text-3xl text-white mt-2 leading-tight break-words">
                {song.title}
              </h1>
              <p className="text-white/60 font-body text-lg mt-1">{song.artist || 'Artista desconocido'}</p>
              {song.album && <p className="text-white/30 font-body text-sm mt-0.5">{song.album}</p>}

              {/* Meta chips */}
              <div className="flex flex-wrap items-center gap-3 mt-3 text-sm text-white/40 font-body">
                {song.duration > 0 && (
                  <span className="flex items-center gap-1.5">
                    <Clock size={13} />
                    {formatDuration(song.duration)}
                  </span>
                )}
                {song.play_count > 0 && (
                  <span className="flex items-center gap-1.5">
                    <Star size={13} />
                    {song.play_count}× cantada
                  </span>
                )}
                {song.last_played && <span>Última vez: {formatRelative(song.last_played)}</span>}
                {song.genre && <Badge>{song.genre}</Badge>}
                {song.language && song.language !== 'en' && <Badge>{song.language.toUpperCase()}</Badge>}
              </div>
            </motion.div>
          </div>

          {/* Action buttons */}
          <motion.div
            className="flex items-center gap-3 mt-6 flex-wrap"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.2 }}
          >
            {song.status === 'ready' ? (
              <Button
                variant="primary"
                size="lg"
                icon={<Play size={18} className="fill-white" />}
                onClick={() => navigate(`/play/${song.id}`)}
              >
                Cantar
              </Button>
            ) : null}

            {song.status === 'ready' ? (
              <Button variant="secondary" size="lg" icon={<Users size={18} />} onClick={() => setDuetOpen(true)}>
                Dueto
              </Button>
            ) : song.status === 'processing' || song.status === 'pending' ? (
              <div className="px-5 py-3 glass rounded-xl text-white/50 font-body text-sm min-w-[260px]">
                <div className="flex items-center gap-2">
                  <div className="w-4 h-4 rounded-full border-2 border-brand-400 border-t-transparent animate-spin" />
                  <span className="flex-1 truncate">
                    {song.status === 'pending'
                      ? 'Esperando turno para procesarse…'
                      : (live?.message ?? song.processing_error ?? 'Empezando…')}
                  </span>
                  {song.status === 'processing' && live && (
                    <span className="font-mono text-xs text-white/40">{Math.round(live.progress * 100)}%</span>
                  )}
                </div>
                {song.status === 'processing' && (
                  <ProgressBar value={live?.progress ?? 0} height={4} className="mt-2" />
                )}
              </div>
            ) : song.status === 'archived' ? (
              <div className="px-5 py-3 glass rounded-xl text-white/50 font-body text-sm">
                Archivada: su audio se borró. Para cantarla, vuelve a agregarla.
              </div>
            ) : (
              <Button
                variant="primary"
                icon={<RefreshCw size={16} />}
                loading={reprocess.isPending}
                onClick={() => reprocess.mutate(undefined)}
              >
                Reintentar
              </Button>
            )}

            <Button variant="secondary" icon={<ListPlus size={16} />} onClick={handleAddToQueue}>
              Agregar a la cola
            </Button>

            {song.status === 'ready' && (
              <Button variant="secondary" icon={<FileText size={16} />} onClick={() => setLyricsOpen(true)}>
                Letra
              </Button>
            )}

            {song.status === 'ready' && (
              <div
                className="flex items-center gap-1 glass rounded-xl px-2 py-1"
                title="Baja el tono si la canción te queda aguda, súbelo si te queda grave. El puntaje se ajusta solo."
              >
                <button
                  onClick={() => setKey.mutate((song.key_shift ?? 0) - 1)}
                  disabled={setKey.isPending || (song.key_shift ?? 0) <= -4}
                  className="p-1.5 rounded-lg text-white/50 hover:text-white hover:bg-white/10 disabled:opacity-30"
                  aria-label="Bajar un semitono"
                >
                  <Minus size={14} />
                </button>
                <span className="font-body text-sm text-white/80 w-20 text-center" aria-live="polite">
                  {setKey.isPending
                    ? 'Preparando…'
                    : (song.key_shift ?? 0) === 0
                      ? 'Tono original'
                      : `Tono ${song.key_shift > 0 ? '+' : ''}${song.key_shift}`}
                </span>
                <button
                  onClick={() => setKey.mutate((song.key_shift ?? 0) + 1)}
                  disabled={setKey.isPending || (song.key_shift ?? 0) >= 4}
                  className="p-1.5 rounded-lg text-white/50 hover:text-white hover:bg-white/10 disabled:opacity-30"
                  aria-label="Subir un semitono"
                >
                  <Plus size={14} />
                </button>
              </div>
            )}

            <button
              onClick={() => toggleFav.mutate()}
              className={`p-3 rounded-xl glass transition-all ${
                song.is_favorite ? 'text-pink-400' : 'text-white/30 hover:text-pink-400'
              }`}
            >
              <Heart size={18} fill={song.is_favorite ? 'currentColor' : 'none'} />
            </button>

            {song.status !== 'archived' && (
              <button
                onClick={handleDelete}
                className="p-3 rounded-xl glass text-white/20 hover:text-red-400 transition-colors ml-auto"
              >
                <Trash2 size={16} />
              </button>
            )}
          </motion.div>
        </div>
      </div>

      {song.status === 'ready' && (
        <>
          <LyricsEditor song={song} open={lyricsOpen} onClose={() => setLyricsOpen(false)} />
          <DuetSetup
            song={song}
            open={duetOpen}
            onClose={() => setDuetOpen(false)}
            hasParts={hasParts(lyricsData?.lines ?? [])}
          />
        </>
      )}

      {/* ── Error ──────────────────────────────────────────────────── */}
      {song.status === 'error' && song.processing_error && (
        <div className="mx-6 mb-4 p-4 rounded-xl bg-red-500/10 border border-red-500/20">
          <p className="text-red-400 text-sm font-body">{song.processing_error}</p>
        </div>
      )}

      {/* ── Scores ─────────────────────────────────────────────────── */}
      {scores.length > 0 && (
        <div className="px-6 pb-8">
          <div className="flex items-center gap-2 mb-4">
            <BarChart3 size={16} className="text-brand-400" />
            <h2 className="font-display font-semibold text-white">Mejores puntajes</h2>
          </div>

          <div className="space-y-2">
            {scores.slice(0, 10).map((score, idx) => (
              <motion.div
                key={score.id}
                className="flex items-center gap-3 px-4 py-3 glass rounded-xl"
                initial={{ opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: idx * 0.04 }}
              >
                <span className="font-display font-bold text-sm w-6 text-white/30">#{idx + 1}</span>

                <div
                  className="w-8 h-8 rounded-lg flex items-center justify-center font-display font-bold text-xs text-white flex-shrink-0"
                  style={{ background: score.profile_color || '#5050ff' }}
                >
                  {(score.profile_name || '?')[0].toUpperCase()}
                </div>

                <div className="flex-1 min-w-0">
                  <div className="font-body text-sm text-white">{score.profile_name || 'Player'}</div>
                  <div className="font-body text-xs text-white/30">{formatRelative(score.played_at)}</div>
                </div>

                {/* Accuracy bar */}
                <div className="w-20 hidden sm:block">
                  <ProgressBar value={score.accuracy} height={3} color={gradeColor(score.grade)} animated={false} />
                  <div className="text-xs text-white/30 font-mono mt-0.5 text-right">
                    {Math.round(score.accuracy * 100)}%
                  </div>
                </div>

                <div
                  className="font-display font-black text-2xl w-8 text-center"
                  style={{ color: gradeColor(score.grade) }}
                >
                  {score.grade}
                </div>

                <div className="text-right">
                  <div className="font-display font-semibold text-white text-sm">{formatScore(score.total_score)}</div>
                  <div className="text-xs text-white/30 font-mono">{score.max_combo}× combo</div>
                </div>
              </motion.div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
