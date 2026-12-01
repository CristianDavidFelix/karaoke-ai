import { useQuery } from '@tanstack/react-query';
import { Modal } from '@/components/ui/Modal';
import { api } from '@/utils/api';
import { formatRelative, gradeColor } from '@/utils/format';

interface Stats {
  profile: { id: string; name: string; color: string; best_grade: string };
  songs: number;
  takes: number;
  average: number;
  versusWins: number;
  duets: number;
  bestSong: { title: string; artist: string; accuracy: number } | null;
  topSongs: { title: string; artist: string; accuracy: number }[];
  recent: { accuracy: number; grade: string; played_at: string; mode: string; won: number; title: string }[];
  achievements: { id: string; icon: string; name: string; desc: string; unlocked: boolean }[];
}

const MODE = { solo: '', coop: ' · dueto', versus: ' · versus' } as Record<string, string>;

/** One singer's numbers, best songs, recent takes and achievements. */
export function ProfileStats({ profileId, onClose }: { profileId: string | null; onClose: () => void }) {
  const { data } = useQuery<Stats>({
    queryKey: ['profile-stats', profileId],
    queryFn: () => api.get(`/api/profiles/${profileId}/stats`).then((r) => r.data),
    enabled: !!profileId,
  });
  const got = data?.achievements.filter((a) => a.unlocked).length ?? 0;

  return (
    <Modal open={!!profileId} onClose={onClose} title={data ? data.profile.name : 'Estadísticas'} maxWidth="max-w-2xl">
      {!data ? (
        <div className="h-40 animate-pulse rounded-xl bg-white/5" />
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {[
              ['Canciones', String(data.songs)],
              ['Promedio', `${Math.round(data.average * 100)}%`],
              ['Mejor nota', data.profile.best_grade || '–'],
              ['Versus ganados', String(data.versusWins)],
            ].map(([k, v]) => (
              <div key={k} className="panel rounded-xl p-3 text-center">
                <div
                  className="font-display font-bold text-xl text-white"
                  style={k === 'Mejor nota' ? { color: gradeColor(v) } : undefined}
                >
                  {v}
                </div>
                <div className="text-xs font-body text-white/60">{k}</div>
              </div>
            ))}
          </div>

          <div>
            <div className="font-display font-semibold text-white text-sm mb-2">
              Logros · {got}/{data.achievements.length}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {data.achievements.map((a) => (
                <div
                  key={a.id}
                  className={`rounded-xl p-2.5 flex items-center gap-2 ${a.unlocked ? '' : 'opacity-35 grayscale'}`}
                  style={{
                    background: a.unlocked ? 'rgba(255,204,0,0.08)' : 'rgba(255,255,255,0.04)',
                    border: `1px solid ${a.unlocked ? 'rgba(255,204,0,0.25)' : 'rgba(255,255,255,0.06)'}`,
                  }}
                  title={a.desc}
                >
                  <span className="text-xl" aria-hidden>
                    {a.icon}
                  </span>
                  <div className="min-w-0">
                    <div className="font-body text-xs font-semibold text-white truncate">{a.name}</div>
                    <div className="font-body text-[10px] text-white/60 leading-tight">{a.desc}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {data.topSongs.length > 0 && (
            <div>
              <div className="font-display font-semibold text-white text-sm mb-2">Sus mejores canciones</div>
              <div className="space-y-1">
                {data.topSongs.map((s) => (
                  <div
                    key={s.title}
                    className="flex items-center justify-between text-sm font-body panel rounded-lg px-3 py-1.5"
                  >
                    <span className="truncate text-white/80">
                      {s.title} <span className="text-white/55">· {s.artist}</span>
                    </span>
                    <span className="font-mono text-white">{Math.round(s.accuracy * 100)}%</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {data.recent.length > 0 && (
            <div>
              <div className="font-display font-semibold text-white text-sm mb-2">Últimas tomas</div>
              <div className="space-y-1">
                {data.recent.map((r, i) => (
                  <div key={i} className="flex items-center gap-3 text-xs font-body px-1">
                    <span className="font-display font-black text-base w-5" style={{ color: gradeColor(r.grade) }}>
                      {r.grade}
                    </span>
                    <span className="flex-1 truncate text-white/70">
                      {r.title}
                      {MODE[r.mode] ?? ''}
                      {r.mode === 'versus' && r.won ? ' 🏆' : ''}
                    </span>
                    <span className="font-mono text-white/60">{Math.round(r.accuracy * 100)}%</span>
                    <span className="text-white/55 w-20 text-right">{formatRelative(r.played_at)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
