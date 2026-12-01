import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Trophy, RotateCcw, Home, Star, Zap, MicOff, SkipForward } from 'lucide-react';
import confetti from 'canvas-confetti';
import { api } from '@/utils/api';
import { formatScore, gradeColor } from '@/utils/format';
import type { Song } from '@/types';

interface PostSongModalProps {
  song: Song;
  score: {
    totalScore: number;
    accuracy: number; // 0–100, the blended result
    maxCombo: number;
    grade: string;
    pitch: number; // 0–100, how close to the note in your own key
    contour: number; // 0–100, did your melody follow the song's
    effort: number; // 0–100, did you sing when the song asked
    /** Why this take is shown but kept out of the ranking, if it is. */
    notSaved?: string;
  };
  profileId: string;
  /** The next song in the queue, when this one was started from it. */
  next?: { label: string; onGo: () => void };
  onClose: () => void;
  onPlayAgain: () => void;
}

const GRADE_MESSAGES: Record<string, string> = {
  S: '¡LEGENDARIO! Perfecto.',
  A: '¡INCREÍBLE! Gran interpretación.',
  B: '¡MUY BIEN! La clavaste.',
  C: '¡BIEN! Sigue practicando.',
  D: '¡SIGUE ASÍ! Ya casi.',
  F: '¡La práctica hace al maestro!',
};

/** One line telling the singer which of the three things to work on. */
function coachingTip(s: { pitch: number; contour: number; effort: number }): string {
  if (s.effort < 55) return 'Canta más partes de la canción: buena parte de la nota es atreverse.';
  if (s.contour < 45) return 'Sigue la melodía hacia arriba y abajo en vez de quedarte en una nota.';
  if (s.pitch < 55) return 'Ya tienes la melodía: ahora afina más cada nota.';
  if (s.pitch < 80) return 'Bien. Sostén firme las notas largas y subirás de nota.';
  return 'Nada que corregir. Elige una canción más difícil.';
}

function Breakdown({ label, value, color, hint }: { label: string; value: number; color: string; hint: string }) {
  return (
    <div>
      <div className="flex items-baseline justify-between mb-1">
        <span className="font-body text-sm text-white/70">{label}</span>
        <span className="font-mono text-sm" style={{ color }}>
          {value}%
        </span>
      </div>
      <div className="h-1.5 rounded-full overflow-hidden bg-white/10">
        <motion.div
          className="h-full rounded-full"
          style={{ background: color }}
          initial={{ width: 0 }}
          animate={{ width: `${Math.max(0, Math.min(100, value))}%` }}
          transition={{ delay: 0.5, duration: 0.9, ease: 'easeOut' }}
        />
      </div>
      <div className="font-body text-xs text-white/25 mt-1">{hint}</div>
    </div>
  );
}

const AUTO_NEXT_SECONDS = 15;

export function PostSongModal({ song, score, profileId, next, onClose, onPlayAgain }: PostSongModalProps) {
  // seconds until the queue moves on by itself; 0 = stopped
  const [autoNext, setAutoNext] = useState(next ? AUTO_NEXT_SECONDS : 0);
  // `next` is a new object on every render of the player (30 per second); as
  // an effect dependency it restarted the countdown before it ever ticked
  const nextRef = useRef(next);
  nextRef.current = next;
  const hasNext = !!next;
  useEffect(() => {
    if (!hasNext || autoNext <= 0) return;
    const t = setTimeout(() => (autoNext === 1 ? nextRef.current?.onGo() : setAutoNext(autoNext - 1)), 1000);
    return () => clearTimeout(t);
  }, [autoNext, hasNext]);

  const hasFired = useRef(false);
  const micWasUsed = score.totalScore > 0 || score.maxCombo > 0;
  // this singer's best on this song before this take: undefined while loading,
  // null when it is their first time
  const [previousBest, setPreviousBest] = useState<number | null | undefined>(undefined);
  const [unlocked, setUnlocked] = useState<{ icon: string; name: string; desc: string }[]>([]);

  useEffect(() => {
    if (hasFired.current) return;
    hasFired.current = true;

    // Only persist meaningful, complete scores. The previous best is read
    // first, so this take is not compared with itself.
    if (micWasUsed && !score.notSaved) {
      api
        .get(`/api/songs/${song.id}/best`, { params: { profileId } })
        .then((r) => setPreviousBest(r.data.best === null ? null : Math.round(r.data.best * 100)))
        .catch(() => {})
        .finally(() => {
          api
            .post(`/api/songs/${song.id}/score`, {
              profileId,
              totalScore: score.totalScore,
              accuracy: score.accuracy / 100,
              maxCombo: score.maxCombo,
              grade: score.grade,
              duration: song.duration,
            })
            .then((r) => setUnlocked(r.data.unlocked ?? []))
            .catch(console.error);
        });
    }

    // Confetti only for good grades with real scores
    if (micWasUsed && ['S', 'A', 'B'].includes(score.grade)) {
      const colors =
        score.grade === 'S'
          ? ['#ffcc00', '#ffffff', '#ffaa00']
          : score.grade === 'A'
            ? ['#00ff88', '#00d4ff', '#ffffff']
            : ['#5050ff', '#b845ff', '#ffffff'];

      confetti({
        particleCount: score.grade === 'S' ? 200 : 120,
        spread: 100,
        origin: { y: 0.5 },
        colors,
        startVelocity: 35,
        gravity: 0.8,
        ticks: 200,
      });

      if (score.grade === 'S') {
        setTimeout(() => {
          confetti({ particleCount: 80, angle: 60, spread: 60, origin: { x: 0, y: 0.5 }, colors });
          confetti({ particleCount: 80, angle: 120, spread: 60, origin: { x: 1, y: 0.5 }, colors });
        }, 500);
      }
    }
  }, []);

  const color = gradeColor(score.grade);

  return (
    <motion.div
      className="fixed inset-0 z-50 flex items-center justify-center p-6"
      style={{ background: 'rgba(8,8,15,0.88)', backdropFilter: 'blur(24px)' }}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
    >
      <motion.div
        className="glass-strong rounded-3xl p-8 max-w-md w-full text-center"
        initial={{ scale: 0.82, y: 40 }}
        animate={{ scale: 1, y: 0 }}
        exit={{ scale: 0.82, y: 40 }}
        transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
      >
        {/* Grade */}
        <motion.div
          className="font-display font-black mb-2"
          style={{
            fontSize: '5.5rem',
            lineHeight: 1,
            color,
            textShadow: `0 0 40px ${color}80, 0 0 80px ${color}30`,
          }}
          initial={{ scale: 0, rotate: -15 }}
          animate={{ scale: 1, rotate: 0 }}
          transition={{ delay: 0.15, duration: 0.5, type: 'spring', stiffness: 180 }}
        >
          {score.grade}
        </motion.div>

        <motion.div
          className="font-display font-bold text-lg text-white mb-1"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.3 }}
        >
          {GRADE_MESSAGES[score.grade] ?? '¡Canción terminada!'}
        </motion.div>

        <div className="text-white/40 font-body text-sm mb-3">
          {song.title} · {song.artist}
        </div>

        {/* Personal best */}
        <div className="h-6 mb-3 font-body text-sm">
          {previousBest === null && (
            <span className="text-brand-300">Primera vez con esta canción: ya tienes récord.</span>
          )}
          {typeof previousBest === 'number' && score.accuracy > previousBest && (
            <motion.span className="text-amber-300 font-semibold" initial={{ scale: 0.8 }} animate={{ scale: 1 }}>
              ¡Nuevo récord! Antes tenías {previousBest}%
            </motion.span>
          )}
          {typeof previousBest === 'number' && score.accuracy === previousBest && (
            <span className="text-white/60">Igualaste tu récord: {previousBest}%</span>
          )}
          {typeof previousBest === 'number' && score.accuracy < previousBest && (
            <span className="text-white/50">
              Tu récord es {previousBest}%: te faltaron {previousBest - score.accuracy} puntos
            </span>
          )}
        </div>

        {score.notSaved && (
          <div
            className="mb-5 px-4 py-3 rounded-xl text-sm font-body text-left text-red-300"
            style={{ background: 'rgba(255,60,60,0.10)', border: '1px solid rgba(255,60,60,0.25)' }}
          >
            {score.notSaved}
          </div>
        )}

        {/* No-mic notice */}
        {!micWasUsed && !score.notSaved && (
          <motion.div
            className="flex items-center gap-2 mb-5 px-4 py-3 rounded-xl"
            style={{ background: 'rgba(255,180,0,0.10)', border: '1px solid rgba(255,180,0,0.22)' }}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.4 }}
          >
            <MicOff size={16} className="text-amber-400 flex-shrink-0" />
            <span className="text-amber-300 text-sm font-body text-left">
              Activa el micrófono antes de cantar para tener puntaje.
            </span>
          </motion.div>
        )}

        {/* Stats */}
        <motion.div
          className="grid grid-cols-3 gap-3 mb-5"
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.4 }}
        >
          <StatCard label="Puntos" value={formatScore(score.totalScore)} icon={<Trophy size={16} />} color="#5050ff" />
          <StatCard label="Resultado" value={`${score.accuracy}%`} icon={<Star size={16} />} color="#00ff88" />
          <StatCard label="Combo máximo" value={`${score.maxCombo}×`} icon={<Zap size={16} />} color="#ffcc00" />
        </motion.div>

        {/* What the grade is made of */}
        {micWasUsed && (
          <motion.div
            className="mb-6 space-y-3 text-left"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.5 }}
          >
            <Breakdown
              label="Entrega"
              value={score.effort}
              color="#ffcc00"
              hint="Cuánto de la canción cantaste de verdad"
            />
            <Breakdown
              label="Melodía"
              value={score.contour}
              color="#00d4ff"
              hint="Si tu voz siguió la melodía hacia arriba y abajo"
            />
            <Breakdown
              label="Afinación"
              value={score.pitch}
              color="#00ff88"
              hint="Qué tan cerca de cada nota, en tu propio tono"
            />
            <div
              className="mt-4 rounded-xl px-3 py-2.5 font-body text-sm text-white/70"
              style={{ background: 'rgba(255,255,255,0.05)' }}
            >
              {coachingTip(score)}
            </div>
          </motion.div>
        )}

        {/* Achievements earned with this take */}
        {unlocked.length > 0 && (
          <motion.div className="mb-4 space-y-2" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
            {unlocked.map((a) => (
              <div
                key={a.name}
                className="flex items-center gap-3 rounded-xl px-4 py-2 text-left"
                style={{ background: 'rgba(255,204,0,0.10)', border: '1px solid rgba(255,204,0,0.3)' }}
              >
                <span className="text-2xl" aria-hidden>
                  {a.icon}
                </span>
                <div>
                  <div className="font-display font-bold text-amber-200 text-sm">¡Logro desbloqueado: {a.name}!</div>
                  <div className="font-body text-xs text-white/50">{a.desc}</div>
                </div>
              </div>
            ))}
          </motion.div>
        )}

        {/* Up next, from the queue: goes on by itself unless someone stays */}
        {next && (
          <div className="mb-3">
            <button onClick={next.onGo} className="w-full btn-primary justify-center relative overflow-hidden">
              {autoNext > 0 && (
                <motion.span
                  className="absolute inset-y-0 left-0 bg-white/15"
                  initial={{ width: '0%' }}
                  animate={{ width: '100%' }}
                  transition={{ duration: AUTO_NEXT_SECONDS, ease: 'linear' }}
                />
              )}
              <SkipForward size={16} className="relative" />
              <span className="truncate relative">
                Siguiente: {next.label}
                {autoNext > 0 ? ` (${autoNext})` : ''}
              </span>
            </button>
            {autoNext > 0 && (
              <button
                onClick={() => setAutoNext(0)}
                className="mt-2 text-xs font-body text-white/40 hover:text-white/70"
              >
                Quedarme aquí
              </button>
            )}
          </div>
        )}

        {/* Actions */}
        <motion.div
          className="flex gap-3"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.55 }}
        >
          <button onClick={onPlayAgain} className="flex-1 btn-primary justify-center">
            <RotateCcw size={16} /> Otra vez
          </button>
          <button onClick={onClose} className="flex-1 btn-secondary justify-center">
            <Home size={16} /> Salir
          </button>
        </motion.div>
      </motion.div>
    </motion.div>
  );
}

function StatCard({
  label,
  value,
  icon,
  color,
}: {
  label: string;
  value: string;
  icon: React.ReactNode;
  color: string;
}) {
  return (
    <div className="rounded-2xl p-3 text-center" style={{ background: `${color}12`, border: `1px solid ${color}28` }}>
      <div className="flex justify-center mb-1" style={{ color }}>
        {icon}
      </div>
      <div className="font-display font-bold text-lg text-white leading-tight">{value}</div>
      <div className="text-white/40 text-xs font-body">{label}</div>
    </div>
  );
}
