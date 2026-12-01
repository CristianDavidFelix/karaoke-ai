import { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Zap, Flame, Star } from 'lucide-react';

interface ComboAnimationProps {
  combo: number;
}

const MILESTONES = [10, 25, 50, 100, 200];

function getMilestone(combo: number): number | null {
  return MILESTONES.find((m) => combo === m) ?? null;
}

function getComboTier(combo: number): { label: string; color: string; icon: typeof Zap } {
  if (combo >= 100) return { label: '¡LEGENDARIO!', color: '#ffcc00', icon: Star };
  if (combo >= 50) return { label: '¡EN LLAMAS!', color: '#ff6b35', icon: Flame };
  if (combo >= 25) return { label: '¡INCREÍBLE!', color: '#ff4d4d', icon: Zap };
  if (combo >= 10) return { label: '¡BIEN!', color: '#00ff88', icon: Zap };
  return { label: 'COMBO', color: '#5f8bff', icon: Zap };
}

export function ComboAnimation({ combo }: ComboAnimationProps) {
  // `combo === milestone` is true for one single score frame (~0.1s), so the
  // banner flashed and vanished without ever animating. Hold it in state.
  const [shown, setShown] = useState<number | null>(null);
  // The timer must outlive this effect: the next combo tick re-runs it, and an
  // effect cleanup would cancel the hide and leave the banner on screen forever.
  const timer = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => {
    const m = getMilestone(combo);
    if (!m) return;
    setShown(m);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setShown(null), 1800);
  }, [combo]);

  useEffect(() => () => clearTimeout(timer.current), []);

  const tier = getComboTier(shown ?? 0);
  const Icon = tier.icon;

  return (
    <AnimatePresence>
      {shown !== null && (
        <motion.div
          key={shown}
          className="fixed top-[13%] left-1/2 -translate-x-1/2 z-30 pointer-events-none text-center"
          initial={{ opacity: 0, scale: 0.5, y: 20 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 1.3, y: -30 }}
          transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
        >
          <div
            className="font-display font-black text-5xl"
            style={{ color: tier.color, textShadow: `0 0 30px ${tier.color}aa` }}
          >
            {shown}×
          </div>
          <div className="flex items-center justify-center gap-2 mt-1">
            <Icon size={14} style={{ color: tier.color }} />
            <span className="font-display font-bold text-sm tracking-widest uppercase" style={{ color: tier.color }}>
              {tier.label}
            </span>
            <Icon size={14} style={{ color: tier.color }} />
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
