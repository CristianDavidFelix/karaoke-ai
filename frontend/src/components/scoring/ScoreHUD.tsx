import { motion, AnimatePresence } from 'framer-motion';
import { Mic2, MicOff, Flame } from 'lucide-react';
import { formatScore } from '@/utils/format';
import type { LiveScoreState } from '@/types';

interface ScoreHUDProps {
  scoreData: LiveScoreState;
  micEnabled: boolean;
  voiceDetected?: boolean;
  /** duet: the singer's name and colour */
  name?: string;
  color?: string;
}

function AccuracyBar({ value, label, color }: { value: number; label: string; color: string }) {
  const pct = Math.round(Math.max(0, Math.min(1, value)) * 100);
  return (
    <div className="flex items-center gap-2">
      <span className="text-white/40 text-xs font-body w-12">{label}</span>
      <div className="flex-1 h-1.5 bg-white/10 rounded-full overflow-hidden">
        <motion.div
          className="h-full rounded-full"
          style={{ backgroundColor: color }}
          animate={{ width: `${pct}%` }}
          transition={{ duration: 0.25 }}
        />
      </div>
      <span className="text-white/60 text-xs font-mono w-8 text-right">{pct}%</span>
    </div>
  );
}

export function ScoreHUD({ scoreData, micEnabled, voiceDetected = false, name, color }: ScoreHUDProps) {
  const { total, combo, recentAvg, pitchAccuracy } = scoreData;
  const isCombo = combo >= 5;

  const micColor = !micEnabled ? 'text-white/20' : voiceDetected ? 'text-green-400' : 'text-amber-400';
  const dotColor = !micEnabled ? 'bg-white/10' : voiceDetected ? 'bg-green-400 animate-pulse' : 'bg-amber-400';
  const micLabel = !micEnabled ? 'Micrófono apagado' : voiceDetected ? 'Cantando…' : 'Escuchando…';

  return (
    <motion.div
      className="glass-strong rounded-2xl p-4 min-w-[180px]"
      style={color ? { borderTop: `3px solid ${color}` } : undefined}
      initial={{ opacity: 0, x: -20 }}
      animate={{ opacity: 1, x: 0 }}
    >
      {name && (
        <div className="font-display font-bold text-sm mb-2 truncate" style={{ color }}>
          {name}
        </div>
      )}
      {/* Score */}
      <div className="mb-3">
        <div className="text-white/30 text-xs font-body uppercase tracking-wider mb-0.5">Puntos</div>
        <motion.div
          key={Math.floor(total / 500)}
          className="font-display font-bold text-2xl text-white tabular-nums"
          initial={{ scale: 1.12, color: '#a0a0ff' }}
          animate={{ scale: 1, color: '#ffffff' }}
          transition={{ duration: 0.2 }}
        >
          {formatScore(total)}
        </motion.div>
      </div>

      {/* Combo */}
      <AnimatePresence>
        {isCombo && micEnabled && (
          <motion.div
            className="flex items-center gap-1.5 mb-3 px-2 py-1 rounded-lg"
            style={{ background: 'rgba(255,180,0,0.15)', border: '1px solid rgba(255,180,0,0.3)' }}
            initial={{ opacity: 0, scale: 0.8 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.8 }}
          >
            <Flame size={13} className="text-amber-400" />
            <span className="font-display font-bold text-amber-300 text-sm">{combo}× COMBO</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Accuracy bars */}
      {micEnabled && (
        <div className="space-y-1.5 mb-3">
          <AccuracyBar value={recentAvg} label="Ahora" color="#5050ff" />
          <AccuracyBar value={pitchAccuracy} label="Afinación" color="#00ff88" />
        </div>
      )}

      {/* Mic status */}
      <div className={`flex items-center gap-1.5 text-xs font-body ${micColor} transition-colors`}>
        <div className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${dotColor}`} />
        {micEnabled ? <Mic2 size={10} /> : <MicOff size={10} />}
        <span>{micLabel}</span>
      </div>

      {/* Hint when mic is on but score is still 0 */}
      {micEnabled && !voiceDetected && total === 0 && (
        <div className="mt-2 text-white/25 text-xs font-body leading-tight">
          Points count when
          <br />
          you sing notes
        </div>
      )}
    </motion.div>
  );
}
