/** One take of one song by one person, as stored in song_scores. */
export interface ScoreRow {
  song_id: string;
  accuracy: number; // 0-1
  grade: string;
  max_combo: number;
  played_at: string; // "YYYY-MM-DD HH:MM:SS", UTC
  mode: string; // solo | coop | versus
  won: number; // 1 when a versus was won
}

export interface Achievement {
  id: string;
  icon: string;
  name: string;
  desc: string;
  unlocked: boolean;
}

type Rule = { id: string; icon: string; name: string; desc: string; test: (r: ScoreRow[]) => boolean };

const songs = (r: ScoreRow[]) => new Set(r.map((x) => x.song_id)).size;

/** Takes in the busiest single night (a night runs 18:00 to 18:00 Ecuador time). */
function busiestNight(r: ScoreRow[]): number {
  const per = new Map<string, number>();
  for (const x of r) {
    const t = new Date(x.played_at.replace(' ', 'T') + 'Z').getTime() - 23 * 3600_000; // UTC-5, nights start at 18:00
    const key = new Date(t).toISOString().slice(0, 10);
    per.set(key, (per.get(key) ?? 0) + 1);
  }
  return Math.max(0, ...Array.from(per.values()));
}

/** Some song sung again at least 10 points better than its earlier best. */
function improved(r: ScoreRow[]): boolean {
  const best = new Map<string, number>();
  for (const x of [...r].sort((a, b) => a.played_at.localeCompare(b.played_at))) {
    const prev = best.get(x.song_id);
    if (prev !== undefined && x.accuracy - prev >= 0.1) return true;
    best.set(x.song_id, Math.max(prev ?? 0, x.accuracy));
  }
  return false;
}

const RULES: Rule[] = [
  { id: 'primera', icon: '🎤', name: 'Primer paso', desc: 'Canta tu primera canción', test: (r) => r.length >= 1 },
  { id: 'diez', icon: '🎶', name: 'Repertorio', desc: 'Canta 10 canciones distintas', test: (r) => songs(r) >= 10 },
  {
    id: 'veinticinco',
    icon: '📀',
    name: 'Rocola humana',
    desc: 'Canta 25 canciones distintas',
    test: (r) => songs(r) >= 25,
  },
  {
    id: 'nota_b',
    icon: '⭐',
    name: 'Buena voz',
    desc: 'Saca una B o mejor',
    test: (r) => r.some((x) => 'SAB'.includes(x.grade)),
  },
  {
    id: 'nota_a',
    icon: '🌟',
    name: 'Estrella',
    desc: 'Saca una A o mejor',
    test: (r) => r.some((x) => 'SA'.includes(x.grade)),
  },
  { id: 'nota_s', icon: '👑', name: 'Leyenda', desc: 'Saca una S', test: (r) => r.some((x) => x.grade === 'S') },
  {
    id: 'combo50',
    icon: '⚡',
    name: 'Imparable',
    desc: 'Logra un combo de 50',
    test: (r) => r.some((x) => x.max_combo >= 50),
  },
  {
    id: 'combo100',
    icon: '🔥',
    name: 'En llamas',
    desc: 'Logra un combo de 100',
    test: (r) => r.some((x) => x.max_combo >= 100),
  },
  {
    id: 'noche',
    icon: '🌙',
    name: 'Noche larga',
    desc: 'Canta 5 canciones en una misma noche',
    test: (r) => busiestNight(r) >= 5,
  },
  { id: 'mejora', icon: '📈', name: 'Superación', desc: 'Mejora 10 puntos tu récord en una canción', test: improved },
  {
    id: 'duo',
    icon: '🤝',
    name: 'A dúo',
    desc: 'Canta un dueto cooperativo',
    test: (r) => r.some((x) => x.mode === 'coop'),
  },
  {
    id: 'versus',
    icon: '🥊',
    name: 'Retador',
    desc: 'Gana un versus',
    test: (r) => r.some((x) => x.mode === 'versus' && x.won === 1),
  },
  {
    id: 'invicto',
    icon: '🏆',
    name: 'Invicto',
    desc: 'Gana 5 versus',
    test: (r) => r.filter((x) => x.mode === 'versus' && x.won === 1).length >= 5,
  },
];

export function achievements(rows: ScoreRow[]): Achievement[] {
  return RULES.map(({ test, ...a }) => ({ ...a, unlocked: test(rows) }));
}

/** Achievements that `after` has and `before` did not: the ones just earned. */
export function newlyUnlocked(before: ScoreRow[], after: ScoreRow[]): Achievement[] {
  const had = new Set(
    achievements(before)
      .filter((a) => a.unlocked)
      .map((a) => a.id),
  );
  return achievements(after).filter((a) => a.unlocked && !had.has(a.id));
}
