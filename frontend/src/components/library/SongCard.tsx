import { useState } from 'react';
import { motion } from 'framer-motion';
import { Play, Heart, Star, Music2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import type { Song } from '@/stores/playbackStore';
import { api } from '@/utils/api';
import { useQueryClient } from '@tanstack/react-query';

interface SongCardProps {
  song: Song;
  onClick?: () => void;
}

const THUMBNAIL_COLORS = [
  'from-purple-600 to-blue-600',
  'from-pink-600 to-rose-600',
  'from-cyan-600 to-blue-600',
  'from-green-600 to-teal-600',
  'from-amber-600 to-orange-600',
  'from-violet-600 to-purple-600',
];

function getGradient(id: string): string {
  const idx = id.charCodeAt(0) % THUMBNAIL_COLORS.length;
  return THUMBNAIL_COLORS[idx];
}

export function SongCard({ song, onClick }: SongCardProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [isHovered, setIsHovered] = useState(false);
  const [imgError, setImgError] = useState(false);
  const gradient = getGradient(song.id);

  async function toggleFavorite(e: React.MouseEvent) {
    e.stopPropagation();
    await api.patch(`/api/songs/${song.id}`, { is_favorite: !song.is_favorite });
    queryClient.invalidateQueries({ queryKey: ['songs'] });
    queryClient.invalidateQueries({ queryKey: ['library-stats'] });
  }

  const thumbnailSrc = song.thumbnail_local ? `/media/${song.id}/thumbnail.jpg` : song.thumbnail_url || null;

  return (
    <motion.div
      className="song-card group relative cursor-pointer"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onClick={onClick || (() => navigate(`/song/${song.id}`))}
      whileTap={{ scale: 0.97 }}
    >
      {/* Thumbnail */}
      <div className="aspect-square relative overflow-hidden">
        {thumbnailSrc && !imgError ? (
          <img
            src={thumbnailSrc}
            alt={song.title}
            className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-110"
            onError={() => setImgError(true)}
          />
        ) : (
          <div className={`w-full h-full bg-gradient-to-br ${gradient} flex items-center justify-center`}>
            <Music2 size={32} className="text-white/50" />
          </div>
        )}

        {/* Overlay */}
        <motion.div
          className="absolute inset-0 bg-black/60 flex items-center justify-center"
          initial={{ opacity: 0 }}
          animate={{ opacity: isHovered ? 1 : 0 }}
          transition={{ duration: 0.2 }}
        >
          <motion.div
            className="w-12 h-12 rounded-full gradient-brand flex items-center justify-center neon-glow-purple"
            initial={{ scale: 0.8 }}
            animate={{ scale: isHovered ? 1 : 0.8 }}
            transition={{ duration: 0.2 }}
          >
            <Play size={20} className="text-white ml-0.5" />
          </motion.div>
        </motion.div>

        {/* Favorite button */}
        <button
          onClick={toggleFavorite}
          className={`absolute top-2 right-2 p-1.5 rounded-full transition-all ${
            song.is_favorite
              ? 'text-pink-400 bg-pink-500/20 opacity-100'
              : 'text-white/0 bg-black/40 opacity-0 group-hover:opacity-100'
          }`}
        >
          <Heart size={12} fill={song.is_favorite ? 'currentColor' : 'none'} />
        </button>
      </div>

      {/* Info */}
      <div className="p-3">
        <h3 className="font-body font-semibold text-sm text-white truncate leading-tight">{song.title}</h3>
        <p className="font-body text-xs text-white/40 truncate mt-0.5">{song.artist || 'Artista desconocido'}</p>

        {song.play_count > 0 && (
          <div className="flex items-center gap-1 mt-1.5">
            <Star size={10} className="text-amber-400" />
            <span className="text-xs text-white/30">{song.play_count}x played</span>
          </div>
        )}
      </div>
    </motion.div>
  );
}
