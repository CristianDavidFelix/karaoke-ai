import { motion } from 'framer-motion';
import { useQuery } from '@tanstack/react-query';
import { Trophy, Music2, Crown, Zap } from 'lucide-react';
import { api } from '@/utils/api';
import { EmptyState } from '@/components/ui/EmptyState';
import { gradeColor } from '@/utils/format';
import type { LeaderboardEntry } from '@/types';

const MEDALS = ['#ffcc00', '#c0c0c0', '#cd7f32'];

export function LeaderboardPage() {
  const { data: leaders = [], isLoading } = useQuery<LeaderboardEntry[]>({
    queryKey: ['leaderboard'],
    queryFn: () => api.get('/api/profiles/leaderboard/global').then((r) => r.data),
    refetchInterval: 30_000,
  });
  const ranked = leaders.filter((l) => l.qualified);
  const pending = leaders.filter((l) => !l.qualified && l.distinct_songs > 0);
  const minSongs = leaders[0]?.min_songs ?? 3;

  return (
    <div className="h-full overflow-y-auto no-scrollbar px-6 py-6">
      <div className="max-w-4xl mx-auto">
        <div className="mb-8">
          <h1 className="font-display font-bold text-3xl text-white">Ranking</h1>
          <p className="text-white/40 text-sm font-body mt-0.5">
            Promedio de tu mejor intento en cada canción. Para entrar, canta al menos {minSongs} canciones distintas.
          </p>
        </div>

        {/* Podium */}
        {!isLoading && ranked.length >= 3 && (
          <div className="flex items-end justify-center gap-3 mb-10 h-48">
            <PodiumSlot leader={ranked[1]} rank={2} height={110} />
            <PodiumSlot leader={ranked[0]} rank={1} height={140} />
            <PodiumSlot leader={ranked[2]} rank={3} height={88} />
          </div>
        )}

        {isLoading ? (
          <div className="space-y-2">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="h-16 rounded-xl bg-white/5 animate-pulse" />
            ))}
          </div>
        ) : ranked.length === 0 && pending.length === 0 ? (
          <EmptyState
            icon={<Trophy size={28} />}
            title="Todavía no hay puntajes"
            description="¡Canta para aparecer en el ranking!"
          />
        ) : (
          <>
            <div className="space-y-2">
              {ranked.map((leader, idx) => (
                <Row key={leader.id} leader={leader} idx={idx} />
              ))}
            </div>

            {pending.length > 0 && (
              <div className="mt-8">
                <h2 className="font-display font-semibold text-white/70 text-sm mb-3">Clasificando</h2>
                <div className="space-y-2">
                  {pending.map((leader, idx) => (
                    <Row key={leader.id} leader={leader} idx={ranked.length + idx} pending />
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function Row({ leader, idx, pending = false }: { leader: LeaderboardEntry; idx: number; pending?: boolean }) {
  const missing = leader.min_songs - leader.distinct_songs;
  return (
    <motion.div
      className={`flex items-center gap-4 glass rounded-xl px-4 py-3 ${pending ? 'opacity-60' : ''}`}
      initial={{ opacity: 0, x: -16 }}
      animate={{ opacity: pending ? 0.6 : 1, x: 0 }}
      transition={{ delay: idx * 0.04 }}
    >
      <div className="w-8 flex justify-center">
        {!pending && idx < 3 ? (
          <Crown size={18} style={{ color: MEDALS[idx] }} />
        ) : (
          <span className="font-display font-bold text-sm text-white/30">{pending ? '–' : `#${idx + 1}`}</span>
        )}
      </div>

      <div
        className="w-10 h-10 rounded-xl flex items-center justify-center font-display font-bold text-sm text-white flex-shrink-0"
        style={{ background: leader.color }}
      >
        {leader.name[0].toUpperCase()}
      </div>

      <div className="flex-1 min-w-0">
        <div className="font-display font-semibold text-white text-sm truncate">{leader.name}</div>
        <div className="text-xs text-white/35 font-body flex items-center gap-1 mt-0.5">
          <Music2 size={10} />
          {leader.distinct_songs} {leader.distinct_songs === 1 ? 'canción' : 'canciones'}
          {pending && <span> · le {missing === 1 ? 'falta 1' : `faltan ${missing}`} para entrar</span>}
        </div>
      </div>

      <div className="flex items-center gap-5 text-right">
        {leader.best_grade && (
          <div className="hidden sm:block">
            <div className="text-xs text-white/30 font-body">Mejor nota</div>
            <div
              className="font-display font-black text-lg leading-tight"
              style={{ color: gradeColor(leader.best_grade) }}
            >
              {leader.best_grade}
            </div>
          </div>
        )}
        <div className="hidden md:block">
          <div className="text-xs text-white/30 font-body">Mejor combo</div>
          <div className="font-mono text-sm text-white flex items-center gap-1 justify-end">
            <Zap size={11} className="text-amber-400" />
            {leader.best_combo}×
          </div>
        </div>
        <div className="w-20">
          <div className="text-xs text-white/30 font-body">Promedio</div>
          <div
            className="font-display font-bold text-lg"
            style={{ color: !pending && idx < 3 ? MEDALS[idx] : 'white' }}
          >
            {Math.round(leader.avg_accuracy * 100)}%
          </div>
        </div>
      </div>
    </motion.div>
  );
}

function PodiumSlot({ leader, rank, height }: { leader: LeaderboardEntry; rank: number; height: number }) {
  const color = MEDALS[rank - 1];
  return (
    <motion.div
      className="flex flex-col items-center gap-2"
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: rank * 0.1 }}
    >
      {rank === 1 && <Crown size={20} style={{ color }} />}
      <div
        className="w-14 h-14 rounded-xl flex items-center justify-center font-display font-bold text-white text-xl"
        style={{ background: leader.color }}
      >
        {leader.name[0].toUpperCase()}
      </div>
      <div className="text-xs font-display font-semibold text-white text-center max-w-[80px] truncate">
        {leader.name}
      </div>
      <div className="text-xs font-mono text-white/60">{Math.round(leader.avg_accuracy * 100)}%</div>
      <div
        className="w-20 rounded-t-xl flex items-end justify-center pb-2"
        style={{ height, background: `${color}18`, border: `1px solid ${color}35`, borderBottom: 'none' }}
      >
        <span className="font-display font-black text-2xl" style={{ color }}>
          {rank}
        </span>
      </div>
    </motion.div>
  );
}
