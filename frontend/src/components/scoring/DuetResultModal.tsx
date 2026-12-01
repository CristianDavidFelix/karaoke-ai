import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Crown, RotateCcw, Home, Users } from 'lucide-react';
import confetti from 'canvas-confetti';
import { api } from '@/utils/api';
import { gradeColor } from '@/utils/format';
import { PART_COLORS } from '@/components/player/LyricsDisplay';
import type { DuetMode } from '@/utils/duet';
import type { Song } from '@/types';

export interface DuetPlayerResult {
  profileId: string;
  name: string;
  totalScore: number;
  accuracy: number;
  maxCombo: number;
  grade: string;
  pitch: number;
  contour: number;
  effort: number;
}

interface Props {
  song: Song;
  mode: DuetMode;
  players: [DuetPlayerResult, DuetPlayerResult];
  /** why the takes are shown but kept out of the ranking, if they are */
  notSaved?: string;
  onClose: () => void;
  onPlayAgain: () => void;
}

/** Results of a duet: the winner in versus, the team in cooperative. */
export function DuetResultModal({ song, mode, players, notSaved, onClose, onPlayAgain }: Props) {
  const saved = useRef(false);
  const [unlocked, setUnlocked] = useState<{ who: string; icon: string; name: string }[]>([]);
  const [a, b] = players;
  const winner = mode === 'versus' && a.accuracy !== b.accuracy ? (a.accuracy > b.accuracy ? 0 : 1) : null;
  const team = Math.round((a.accuracy + b.accuracy) / 2);
  const sang = (p: DuetPlayerResult) => p.totalScore > 0 || p.maxCombo > 0;

  useEffect(() => {
    if (saved.current) return;
    saved.current = true;
    if (!notSaved) {
      players.forEach((p, i) => {
        if (!sang(p)) return;
        api
          .post(`/api/songs/${song.id}/score`, {
            profileId: p.profileId,
            totalScore: p.totalScore,
            accuracy: p.accuracy / 100,
            maxCombo: p.maxCombo,
            grade: p.grade,
            duration: song.duration,
            mode,
            won: winner === i,
            partnerId: players[1 - i].profileId,
          })
          .then((r) => {
            const got = (r.data.unlocked ?? []) as { icon: string; name: string }[];
            if (got.length) setUnlocked((u) => [...u, ...got.map((a) => ({ who: p.name, ...a }))]);
          })
          .catch(console.error);
      });
    }
    if (winner !== null || (mode === 'coop' && team >= 58)) {
      confetti({
        particleCount: 150,
        spread: 110,
        origin: { y: 0.5 },
        colors: winner !== null ? [PART_COLORS[winner + 1], '#ffffff'] : [PART_COLORS[1], PART_COLORS[2], '#ffffff'],
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <motion.div
      className="fixed inset-0 z-50 flex items-center justify-center p-6"
      style={{ background: 'rgba(8,8,15,0.9)', backdropFilter: 'blur(24px)' }}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
    >
      <motion.div
        className="glass-strong rounded-3xl p-8 max-w-2xl w-full text-center"
        initial={{ scale: 0.85, y: 30 }}
        animate={{ scale: 1, y: 0 }}
      >
        <div className="font-display font-black text-3xl text-white mb-1">
          {mode === 'versus' ? (winner === null ? '¡Empate!' : `¡Gana ${players[winner].name}!`) : `Juntos: ${team}%`}
        </div>
        <div className="text-white/40 font-body text-sm mb-6">
          {mode === 'versus' ? 'Versus' : 'Cooperativo'} · {song.title}
        </div>

        <div className="grid grid-cols-2 gap-4 mb-6">
          {players.map((p, i) => (
            <div
              key={p.profileId}
              className="rounded-2xl p-4 relative"
              style={{ background: `${PART_COLORS[i + 1]}14`, border: `1px solid ${PART_COLORS[i + 1]}55` }}
            >
              {winner === i && <Crown size={22} className="absolute -top-3 left-1/2 -translate-x-1/2 text-amber-300" />}
              <div className="font-display font-bold truncate" style={{ color: PART_COLORS[i + 1] }}>
                {p.name}
              </div>
              <div className="font-display font-black text-6xl my-1" style={{ color: gradeColor(p.grade) }}>
                {sang(p) ? p.grade : '–'}
              </div>
              <div className="font-mono text-white text-lg">{p.accuracy}%</div>
              <div className="text-xs font-body text-white/40 mt-2 space-y-0.5">
                <div>
                  Entrega {p.effort}% · Melodía {p.contour}%
                </div>
                <div>
                  Afinación {p.pitch}% · Combo {p.maxCombo}×
                </div>
              </div>
              {!sang(p) && <div className="text-xs text-amber-300 font-body mt-2">No se escuchó este micrófono</div>}
            </div>
          ))}
        </div>

        {unlocked.length > 0 && (
          <div className="mb-5 flex flex-wrap justify-center gap-2">
            {unlocked.map((a, i) => (
              <span
                key={i}
                className="rounded-full px-3 py-1 text-xs font-body text-amber-200"
                style={{ background: 'rgba(255,204,0,0.10)', border: '1px solid rgba(255,204,0,0.3)' }}
              >
                {a.icon} {a.who}: {a.name}
              </span>
            ))}
          </div>
        )}

        {notSaved && (
          <div
            className="mb-5 px-4 py-3 rounded-xl text-sm font-body text-left text-red-300"
            style={{ background: 'rgba(255,60,60,0.10)', border: '1px solid rgba(255,60,60,0.25)' }}
          >
            {notSaved}
          </div>
        )}

        <div className="flex gap-3">
          <button onClick={onPlayAgain} className="flex-1 btn-primary justify-center">
            <RotateCcw size={16} /> Revancha
          </button>
          <button onClick={onClose} className="flex-1 btn-secondary justify-center">
            {mode === 'coop' ? <Users size={16} /> : <Home size={16} />} Salir
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}
