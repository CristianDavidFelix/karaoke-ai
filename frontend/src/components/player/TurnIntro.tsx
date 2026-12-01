import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Mic2, Play } from 'lucide-react';

const SECONDS = 8;

/**
 * "Le toca a Rodri": shown before a queued song starts, so the mic can change
 * hands without anyone touching the PC. Starts by itself after SECONDS.
 */
export function TurnIntro({
  singer,
  color,
  title,
  artist,
  onStart,
}: {
  singer?: string | null;
  color?: string | null;
  title: string;
  artist: string;
  onStart: () => void;
}) {
  const [left, setLeft] = useState(SECONDS);
  useEffect(() => {
    if (left <= 0) {
      onStart();
      return;
    }
    const t = setTimeout(() => setLeft((s) => s - 1), 1000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [left]);

  return (
    <motion.div
      className="fixed inset-0 z-40 flex flex-col items-center justify-center text-center px-8"
      style={{ background: 'rgba(8,8,15,0.92)', backdropFilter: 'blur(20px)' }}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      role="status"
      aria-live="polite"
    >
      <Mic2 size={42} style={{ color: color || '#8b5cf6' }} className="mb-4" />
      <div className="font-body text-white/50 text-lg">Le toca a</div>
      <motion.div
        className="font-display font-black text-6xl md:text-7xl mt-1 mb-6"
        style={{ color: color || '#ffffff' }}
        initial={{ scale: 0.8 }}
        animate={{ scale: 1 }}
        transition={{ type: 'spring', stiffness: 200 }}
      >
        {singer || '¡Siguiente canción!'}
      </motion.div>
      <div className="font-display font-bold text-2xl text-white">{title}</div>
      <div className="font-body text-white/50 text-lg mb-10">{artist}</div>
      <div className="font-display font-black text-5xl text-white/80 mb-6 tabular-nums">{left}</div>
      <button onClick={onStart} className="btn-primary px-6 py-3 flex items-center gap-2">
        <Play size={18} className="fill-white" /> Empezar ya
      </button>
    </motion.div>
  );
}
