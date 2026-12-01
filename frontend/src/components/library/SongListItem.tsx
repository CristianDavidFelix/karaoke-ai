import { motion } from 'framer-motion';
import { Play, Heart, Music2, Clock, Loader2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import type { Song } from '@/stores/playbackStore';
import { api } from '@/utils/api';
import { formatDuration } from '@/utils/format';
import { ProgressBar } from '@/components/ui/ProgressBar';
import { useSocketStore } from '@/stores/socketStore';

interface SongListItemProps {
  song: Song;
  onClick?: () => void;
  showStatus?: boolean;
}

const STATUS_COLORS: Record<string, string> = {
  pending: 'text-amber-400',
  processing: 'text-blue-400',
  ready: 'text-green-400',
  error: 'text-red-400',
};

const STATUS_LABELS: Record<string, string> = {
  pending: 'En espera',
  processing: 'Procesando…',
  ready: 'Lista',
  error: 'Error',
};

export function SongListItem({ song, onClick, showStatus }: SongListItemProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const live = useSocketStore((st) => st.progress[song.id]);

  async function toggleFavorite(e: React.MouseEvent) {
    e.stopPropagation();
    await api.patch(`/api/songs/${song.id}`, { is_favorite: !song.is_favorite });
    queryClient.invalidateQueries({ queryKey: ['songs'] });
  }

  const thumbnailSrc = song.thumbnail_local ? `/media/${song.id}/thumbnail.jpg` : song.thumbnail_url || null;

  return (
    <motion.div
      className="flex items-center gap-3 px-3 py-2.5 rounded-xl glass group cursor-pointer transition-all hover:bg-white/[0.06] hover:border-brand-500/20"
      onClick={onClick || (() => navigate(`/song/${song.id}`))}
      whileTap={{ scale: 0.99 }}
    >
      {/* Thumbnail */}
      <div className="w-10 h-10 rounded-lg overflow-hidden flex-shrink-0 relative">
        {thumbnailSrc ? (
          <img src={thumbnailSrc} alt={song.title} className="w-full h-full object-cover" />
        ) : (
          <div className="w-full h-full bg-white/10 flex items-center justify-center">
            <Music2 size={16} className="text-white/30" />
          </div>
        )}
        <div className="absolute inset-0 bg-black/50 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
          <Play size={14} className="text-white ml-0.5" />
        </div>
      </div>

      {/* Title / Artist */}
      <div className="flex-1 min-w-0">
        <div className="font-body font-medium text-sm text-white truncate">{song.title}</div>
        <div className="font-body text-xs text-white/40 truncate">{song.artist || 'Artista desconocido'}</div>
        {song.status === 'error' && song.processing_error && (
          <div className="mt-1 font-body text-[11px] text-red-400/70 truncate">
            {song.processing_error} — click to retry
          </div>
        )}
        {song.status === 'processing' && (
          <div className="mt-1.5 flex items-center gap-2">
            <ProgressBar value={live?.progress ?? 0} height={3} className="flex-1 max-w-[220px]" />
            <span className="font-body text-[10px] text-white/35 truncate">
              {live?.message ?? song.processing_error ?? 'Empezando…'}
            </span>
          </div>
        )}
      </div>

      {/* Status */}
      {showStatus && song.status !== 'ready' && (
        <div className={`flex items-center gap-1.5 text-xs font-body ${STATUS_COLORS[song.status] || 'text-white/40'}`}>
          {song.status === 'processing' && <Loader2 size={11} className="animate-spin" />}
          {song.status === 'processing' && live
            ? `${Math.round(live.progress * 100)}%`
            : STATUS_LABELS[song.status] || song.status}
        </div>
      )}

      {/* Duration */}
      {song.duration > 0 && (
        <div className="flex items-center gap-1 text-xs text-white/30 font-mono">
          <Clock size={10} />
          {formatDuration(song.duration)}
        </div>
      )}

      {/* Favorite */}
      <button
        onClick={toggleFavorite}
        className={`p-1.5 rounded-lg transition-all ${
          song.is_favorite ? 'text-pink-400' : 'text-white/0 group-hover:text-white/30 hover:!text-pink-400'
        }`}
      >
        <Heart size={13} fill={song.is_favorite ? 'currentColor' : 'none'} />
      </button>
    </motion.div>
  );
}
