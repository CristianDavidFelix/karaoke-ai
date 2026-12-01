import { motion } from 'framer-motion';
import { Music2, ChevronUp } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { usePlaybackStore } from '@/stores/playbackStore';
import { formatDuration } from '@/utils/format';

export function MiniPlayer() {
  const navigate = useNavigate();
  const { currentSong, position } = usePlaybackStore();

  if (!currentSong) return null;

  const progress = currentSong.duration > 0 ? position / currentSong.duration : 0;
  const thumbnailSrc = currentSong.thumbnail_local
    ? `/media/${currentSong.id}/thumbnail.jpg`
    : currentSong.thumbnail_url || null;

  return (
    <motion.div
      className="absolute bottom-0 left-0 right-0 h-20 z-30"
      initial={{ y: 80 }}
      animate={{ y: 0 }}
      exit={{ y: 80 }}
      transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
    >
      {/* Progress bar */}
      <div className="h-0.5 bg-white/5">
        <motion.div
          className="h-full"
          style={{
            background: 'linear-gradient(90deg, #5050ff, #ff3d9a)',
            width: `${progress * 100}%`,
          }}
          transition={{ duration: 0.2 }}
        />
      </div>

      <div
        className="h-full px-4 flex items-center gap-4 cursor-pointer"
        style={{
          background: 'rgba(15, 15, 26, 0.95)',
          backdropFilter: 'blur(20px)',
          borderTop: '1px solid rgba(255,255,255,0.05)',
        }}
        onClick={() => navigate(`/play/${currentSong.id}`)}
      >
        {/* Art */}
        <div className="w-10 h-10 rounded-lg overflow-hidden flex-shrink-0">
          {thumbnailSrc ? (
            <img src={thumbnailSrc} alt={currentSong.title} className="w-full h-full object-cover" />
          ) : (
            <div className="w-full h-full gradient-brand flex items-center justify-center">
              <Music2 size={16} className="text-white/60" />
            </div>
          )}
        </div>

        {/* Info */}
        <div className="flex-1 min-w-0">
          <div className="font-body font-medium text-sm text-white truncate">{currentSong.title}</div>
          <div className="font-body text-xs text-white/40 truncate">{currentSong.artist}</div>
        </div>

        {/* Time */}
        <div className="text-xs font-mono text-white/30 flex-shrink-0">
          {formatDuration(position)} / {formatDuration(currentSong.duration)}
        </div>

        {/* Open player */}
        <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
          <button
            className="w-9 h-9 rounded-full gradient-brand flex items-center justify-center"
            onClick={(e) => {
              e.stopPropagation();
              navigate(`/play/${currentSong.id}`);
            }}
          >
            <ChevronUp size={16} className="text-white" />
          </button>
        </div>
      </div>
    </motion.div>
  );
}
