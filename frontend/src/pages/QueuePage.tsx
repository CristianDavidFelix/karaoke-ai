import { useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ListMusic, X, Play, Music2, User } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useQueueStore } from '@/stores/queueStore';
import { EmptyState } from '@/components/ui/EmptyState';
import { Button } from '@/components/ui/Button';
import { formatDuration } from '@/utils/format';

export function QueuePage() {
  const navigate = useNavigate();
  const queue = useQueueStore();

  useEffect(() => {
    queue.fetch();
  }, []);

  return (
    <div className="h-full overflow-y-auto no-scrollbar px-6 py-6">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="font-display font-bold text-3xl text-white">Cola</h1>
          <p className="text-white/60 text-sm font-body mt-0.5">
            {queue.items.length} {queue.items.length === 1 ? 'canción en espera' : 'canciones en espera'}
          </p>
        </div>
        {queue.items.length > 0 && (
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                queue.items.forEach((i) => queue.remove(i.id));
              }}
            >
              Vaciar
            </Button>
            <Button
              variant="primary"
              icon={<Play size={16} className="fill-white" />}
              onClick={() => {
                const first = queue.items[0];
                navigate(`/play/${first.song_id}?queue=${first.id}`);
              }}
            >
              Empezar
            </Button>
          </div>
        )}
      </div>

      {queue.loading && !queue.items.length ? (
        <div className="space-y-2">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-16 rounded-xl bg-white/5 animate-pulse" />
          ))}
        </div>
      ) : queue.items.length === 0 ? (
        <EmptyState
          icon={<ListMusic size={28} />}
          title="La cola está vacía"
          description="Agrega canciones desde la biblioteca o desde el celular"
          action={
            <Button variant="primary" onClick={() => navigate('/library')}>
              Ir a la biblioteca
            </Button>
          }
        />
      ) : (
        <motion.div className="space-y-2" layout>
          <AnimatePresence>
            {queue.items.map((item, idx) => {
              const thumb = item.thumbnail_local ? `/media/${item.song_id}/thumbnail.jpg` : null;

              return (
                <motion.div
                  key={item.id}
                  layout
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, x: 40 }}
                  transition={{ delay: idx * 0.03 }}
                  className="flex items-center gap-3 panel rounded-xl px-3 py-2.5 group"
                >
                  {/* Position */}
                  <span className="w-6 text-center text-sm font-mono text-white/50">{idx + 1}</span>

                  {/* Thumbnail */}
                  <div className="w-10 h-10 rounded-lg overflow-hidden flex-shrink-0 relative">
                    {thumb ? (
                      <img src={thumb} alt={item.title} className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full bg-white/8 flex items-center justify-center">
                        <Music2 size={16} className="text-white/55" />
                      </div>
                    )}
                    <button
                      onClick={() => navigate(`/play/${item.song_id}?queue=${item.id}`)}
                      className="absolute inset-0 bg-black/60 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
                    >
                      <Play size={14} className="text-white ml-0.5" />
                    </button>
                  </div>

                  {/* Title / artist */}
                  <div className="flex-1 min-w-0">
                    <div className="font-body font-medium text-sm text-white truncate">
                      {item.title || 'Sin título'}
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-white/55 font-body truncate">{item.artist || ''}</span>
                      {item.profile_name && (
                        <span
                          className="text-xs font-body px-1.5 py-0.5 rounded-full flex items-center gap-1"
                          style={{ background: `${item.profile_color}20`, color: item.profile_color }}
                        >
                          <User size={9} />
                          {item.profile_name}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Duration */}
                  {(item.duration ?? 0) > 0 && (
                    <span className="text-xs font-mono text-white/50">{formatDuration(item.duration!)}</span>
                  )}

                  {/* Remove */}
                  <button
                    onClick={() => queue.remove(item.id)}
                    className="text-white/50 hover:text-red-400 transition-colors p-1"
                  >
                    <X size={14} />
                  </button>
                </motion.div>
              );
            })}
          </AnimatePresence>
        </motion.div>
      )}
    </div>
  );
}
