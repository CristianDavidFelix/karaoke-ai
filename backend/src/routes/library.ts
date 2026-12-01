import { Router, Request, Response } from 'express';
import { getDatabase } from '../db/database';
import { achievements, type ScoreRow } from '../services/achievements';

// ─── Library Router ────────────────────────────────────────────────────────────
export const libraryRouter = Router();

libraryRouter.get('/stats', (req: Request, res: Response) => {
  const db = getDatabase();
  const stats = {
    total: (db.prepare("SELECT COUNT(*) as c FROM songs WHERE status != 'archived'").get() as any).c,
    ready: (db.prepare("SELECT COUNT(*) as c FROM songs WHERE status = 'ready'").get() as any).c,
    processing: (db.prepare("SELECT COUNT(*) as c FROM songs WHERE status = 'processing'").get() as any).c,
    error: (db.prepare("SELECT COUNT(*) as c FROM songs WHERE status = 'error'").get() as any).c,
    genres: db
      .prepare(
        "SELECT genre, COUNT(*) as count FROM songs WHERE genre != '' AND status != 'archived' GROUP BY genre ORDER BY count DESC",
      )
      .all(),
    artists: db
      .prepare(
        "SELECT artist, COUNT(*) as count FROM songs WHERE artist != '' AND status != 'archived' GROUP BY artist ORDER BY count DESC LIMIT 20",
      )
      .all(),
    recentlyPlayed: db
      .prepare(
        "SELECT * FROM songs WHERE last_played IS NOT NULL AND status != 'archived' ORDER BY last_played DESC LIMIT 10",
      )
      .all(),
    recentlyAdded: db.prepare("SELECT * FROM songs WHERE status != 'archived' ORDER BY created_at DESC LIMIT 10").all(),
    favorites: db
      .prepare("SELECT * FROM songs WHERE is_favorite = 1 AND status != 'archived' ORDER BY title ASC")
      .all(),
    mostPlayed: db
      .prepare("SELECT * FROM songs WHERE play_count > 0 AND status != 'archived' ORDER BY play_count DESC LIMIT 10")
      .all(),
  };
  res.json(stats);
});

// ─── Profiles Router ───────────────────────────────────────────────────────────
export const profilesRouter = Router();

profilesRouter.get('/', (req: Request, res: Response) => {
  const db = getDatabase();
  const profiles = db.prepare('SELECT * FROM profiles WHERE archived = 0 ORDER BY name ASC').all();
  res.json(profiles);
});

profilesRouter.post('/', (req: Request, res: Response) => {
  const db = getDatabase();
  const { name, color, avatarUrl } = req.body;
  if (!name) return res.status(400).json({ error: 'Falta el nombre' });
  const { v4: uuidv4 } = require('uuid');
  const id = uuidv4();
  db.prepare(`INSERT INTO profiles (id, name, color, avatar_url) VALUES (?, ?, ?, ?)`).run(
    id,
    name,
    color || '#8b5cf6',
    avatarUrl || '',
  );
  res.json(db.prepare('SELECT * FROM profiles WHERE id = ?').get(id));
});

profilesRouter.get('/:id', (req: Request, res: Response) => {
  const db = getDatabase();
  const profile = db.prepare('SELECT * FROM profiles WHERE id = ?').get(req.params.id);
  if (!profile) return res.status(404).json({ error: 'Profile not found' });
  const scores = db
    .prepare(
      `
    SELECT ss.*, s.title, s.artist, s.thumbnail_local
    FROM song_scores ss
    LEFT JOIN songs s ON ss.song_id = s.id
    WHERE ss.profile_id = ?
    ORDER BY ss.played_at DESC LIMIT 20
  `,
    )
    .all(req.params.id);
  res.json({ ...(profile as object), recentScores: scores });
});

// GET /api/profiles/:id/stats — numbers and achievements for one singer
profilesRouter.get('/:id/stats', (req: Request, res: Response) => {
  const db = getDatabase();
  const profile = db.prepare('SELECT id, name, color, best_grade FROM profiles WHERE id = ?').get(req.params.id) as any;
  if (!profile) return res.status(404).json({ error: 'Profile not found' });
  const rows = db
    .prepare('SELECT song_id, accuracy, grade, max_combo, played_at, mode, won FROM song_scores WHERE profile_id = ?')
    .all(req.params.id) as ScoreRow[];
  const best = db
    .prepare(
      `
    SELECT s.title, s.artist, MAX(ss.accuracy) AS accuracy FROM song_scores ss JOIN songs s ON s.id = ss.song_id
    WHERE ss.profile_id = ? GROUP BY ss.song_id ORDER BY accuracy DESC
  `,
    )
    .all(req.params.id) as { title: string; artist: string; accuracy: number }[];
  const recent = db
    .prepare(
      `
    SELECT ss.accuracy, ss.grade, ss.played_at, ss.mode, ss.won, s.title FROM song_scores ss
    JOIN songs s ON s.id = ss.song_id WHERE ss.profile_id = ? ORDER BY ss.played_at DESC LIMIT 10
  `,
    )
    .all(req.params.id);
  res.json({
    profile,
    songs: best.length,
    takes: rows.length,
    average: best.length ? best.reduce((t, b) => t + b.accuracy, 0) / best.length : 0,
    bestSong: best[0] ?? null,
    topSongs: best.slice(0, 5),
    versusWins: rows.filter((r) => r.mode === 'versus' && r.won === 1).length,
    duets: rows.filter((r) => r.mode !== 'solo').length,
    recent,
    achievements: achievements(rows),
  });
});

profilesRouter.patch('/:id', (req: Request, res: Response) => {
  const db = getDatabase();
  const { name, color, avatarUrl } = req.body;
  const updates: string[] = [];
  const params: string[] = [];
  if (name) {
    updates.push('name = ?');
    params.push(name);
  }
  if (color) {
    updates.push('color = ?');
    params.push(color);
  }
  if (avatarUrl !== undefined) {
    updates.push('avatar_url = ?');
    params.push(avatarUrl);
  }
  if (updates.length === 0) return res.status(400).json({ error: 'No updates' });
  params.push(req.params.id);
  db.prepare(`UPDATE profiles SET ${updates.join(', ')} WHERE id = ?`).run(...params);
  res.json(db.prepare('SELECT * FROM profiles WHERE id = ?').get(req.params.id));
});

// Archived, not deleted: a DELETE cascaded into song_scores and wiped every
// score that person ever sang from the song rankings.
profilesRouter.delete('/:id', (req: Request, res: Response) => {
  const db = getDatabase();
  if (req.params.id === 'default') return res.status(400).json({ error: 'El perfil principal no se puede archivar' });
  db.prepare('UPDATE profiles SET archived = 1 WHERE id = ?').run(req.params.id);
  db.prepare("UPDATE queue SET status = 'removed' WHERE profile_id = ? AND status = 'waiting'").run(req.params.id);
  res.json({ success: true });
});

/**
 * Ranked by how well people sing, not how much. It used to sort by the sum of
 * all points, so ten bad songs beat three great ones. Now: each person's best
 * take per song, averaged, and only people with MIN_SONGS different songs are
 * placed; the rest are listed as still qualifying.
 */
const MIN_SONGS = 3;

/** Ranking rows; `sinceHours` limits it to recent takes (tonight's party). */
function ranking(sinceHours?: number): Record<string, number | string>[] {
  const since = sinceHours ? `WHERE played_at >= datetime('now', '-${Math.round(sinceHours)} hours')` : '';
  return getDatabase()
    .prepare(
      `
    WITH best AS (
      SELECT profile_id, song_id, MAX(accuracy) AS acc, MAX(max_combo) AS combo
      FROM song_scores ${since} GROUP BY profile_id, song_id
    )
    SELECT p.id, p.name, p.color, p.avatar_url, p.total_score, p.songs_sung, p.level, p.xp, p.best_grade,
      COUNT(b.song_id) AS distinct_songs,
      COALESCE(AVG(b.acc), 0) AS avg_accuracy,
      COALESCE(MAX(b.combo), 0) AS best_combo
    FROM profiles p
    LEFT JOIN best b ON b.profile_id = p.id
    WHERE p.archived = 0
    GROUP BY p.id
    ORDER BY (COUNT(b.song_id) >= ${MIN_SONGS}) DESC, avg_accuracy DESC, distinct_songs DESC
  `,
    )
    .all() as Record<string, number | string>[];
}

profilesRouter.get('/leaderboard/global', (req: Request, res: Response) => {
  res.json(ranking().map((r) => ({ ...r, qualified: Number(r.distinct_songs) >= MIN_SONGS, min_songs: MIN_SONGS })));
});

// Tonight's party on the phones: the last 12 hours, everyone who sang counts.
profilesRouter.get('/leaderboard/tonight', (req: Request, res: Response) => {
  res.json(
    ranking(12)
      .filter((r) => Number(r.distinct_songs) > 0)
      .sort((a, b) => Number(b.avg_accuracy) - Number(a.avg_accuracy))
      .slice(0, 10)
      .map(({ name, color, avg_accuracy, distinct_songs }) => ({ name, color, avg_accuracy, distinct_songs })),
  );
});

// ─── Queue Router ──────────────────────────────────────────────────────────────
export const queueRouter = Router();

queueRouter.get('/', (req: Request, res: Response) => {
  const db = getDatabase();
  const items = db
    .prepare(
      `
    SELECT q.*, s.title, s.artist, s.thumbnail_local, s.duration, s.status as song_status,
      p.name as profile_name, p.color as profile_color
    FROM queue q
    LEFT JOIN songs s ON q.song_id = s.id
    LEFT JOIN profiles p ON q.profile_id = p.id
    WHERE q.status = 'waiting'
    ORDER BY q.position ASC
  `,
    )
    .all();
  res.json(items);
});

/**
 * The singer for a new queue entry: an existing profile id, or a name typed on
 * a phone, which reuses the profile with that name or creates it. The phone
 * used to send no singer at all, so every song was filed under "Player 1".
 */
export function resolveSinger(profileId: unknown, profileName: unknown): string {
  const db = getDatabase();
  if (typeof profileId === 'string' && db.prepare('SELECT 1 FROM profiles WHERE id = ?').get(profileId)) {
    return profileId;
  }
  const name = typeof profileName === 'string' ? profileName.trim().slice(0, 40) : '';
  if (!name) return 'default';
  const found = db.prepare('SELECT id FROM profiles WHERE lower(name) = lower(?)').get(name) as
    { id: string } | undefined;
  if (found) {
    // someone archived returning to the party gets their history back
    db.prepare('UPDATE profiles SET archived = 0 WHERE id = ?').run(found.id);
    return found.id;
  }
  const { v4: uuidv4 } = require('uuid');
  const id = uuidv4();
  const palette = ['#8b5cf6', '#ff3d9a', '#00d4ff', '#00ff88', '#ffcc00', '#ff8800'];
  db.prepare('INSERT INTO profiles (id, name, color) VALUES (?, ?, ?)').run(
    id,
    name,
    palette[Math.floor(Math.random() * palette.length)],
  );
  return id;
}

queueRouter.post('/', (req: Request, res: Response) => {
  const db = getDatabase();
  const { songId, profileId, profileName } = req.body;
  if (!songId) return res.status(400).json({ error: 'songId required' });
  if (!db.prepare("SELECT 1 FROM songs WHERE id = ? AND status = 'ready'").get(songId)) {
    return res.status(400).json({ error: 'Esa canción todavía no está lista' });
  }

  res.json(queueSong(songId, resolveSinger(profileId, profileName)));
});

/** Put a ready song at the end of the queue for this singer, and tell everyone. */
export function queueSong(songId: string, profileId: string): unknown {
  const db = getDatabase();
  const { v4: uuidv4 } = require('uuid');
  const maxPos = (db.prepare('SELECT MAX(position) as m FROM queue').get() as any)?.m || 0;
  const id = uuidv4();
  db.prepare('INSERT INTO queue (id, song_id, profile_id, position) VALUES (?, ?, ?, ?)').run(
    id,
    songId,
    profileId,
    maxPos + 1,
  );
  const item = db
    .prepare(
      `
    SELECT q.*, s.title, s.artist, p.name as profile_name, p.color as profile_color
    FROM queue q LEFT JOIN songs s ON q.song_id = s.id LEFT JOIN profiles p ON q.profile_id = p.id
    WHERE q.id = ?
  `,
    )
    .get(id);
  require('../index').io?.emit('queue:updated', { action: 'add', item });
  return item;
}

// Entries are marked, never deleted, so the night's history stays readable.
queueRouter.delete('/:id', (req: Request, res: Response) => {
  const db = getDatabase();
  db.prepare("UPDATE queue SET status = 'removed' WHERE id = ? AND status = 'waiting'").run(req.params.id);
  require('../index').io?.emit('queue:updated', { action: 'remove', id: req.params.id });
  res.json({ success: true });
});

queueRouter.post('/:id/done', (req: Request, res: Response) => {
  const db = getDatabase();
  db.prepare("UPDATE queue SET status = 'sung' WHERE id = ? AND status = 'waiting'").run(req.params.id);
  require('../index').io?.emit('queue:updated', { action: 'done', id: req.params.id });
  res.json({ success: true });
});

queueRouter.post('/reorder', (req: Request, res: Response) => {
  const db = getDatabase();
  const { items } = req.body as { items: { id: string; position: number }[] };
  const update = db.prepare('UPDATE queue SET position = ? WHERE id = ?');
  db.transaction(() => {
    for (const item of items) update.run(item.position, item.id);
  })();
  res.json({ success: true });
});

// ─── Settings Router ───────────────────────────────────────────────────────────
export const settingsRouter = Router();

settingsRouter.get('/', (req: Request, res: Response) => {
  const db = getDatabase();
  const rows = db.prepare('SELECT key, value FROM settings').all() as { key: string; value: string }[];
  const settings: Record<string, unknown> = {};
  for (const row of rows) {
    try {
      settings[row.key] = JSON.parse(row.value);
    } catch {
      settings[row.key] = row.value;
    }
  }
  res.json(settings);
});

settingsRouter.patch('/', (req: Request, res: Response) => {
  const db = getDatabase();
  const update = db.prepare(`
    INSERT INTO settings (key, value, updated_at) VALUES (?, ?, datetime('now'))
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `);
  db.transaction(() => {
    for (const [key, value] of Object.entries(req.body)) {
      update.run(key, JSON.stringify(value));
    }
  })();
  res.json({ success: true });
});

// ─── Playback Router ───────────────────────────────────────────────────────────
export const playbackRouter = Router();
let _currentState: Record<string, unknown> = { songId: null, position: 0, playing: false, profileId: 'default' };

playbackRouter.get('/state', (req: Request, res: Response) => res.json(_currentState));

playbackRouter.post('/state', (req: Request, res: Response) => {
  const { clears, ...update } = req.body ?? {};
  // Moving to the next song in the queue sends "stopped" for the old one and
  // "playing" for the new one; if they arrive swapped, the stale stop is ignored.
  if (clears && _currentState.songId !== clears) return res.json(_currentState);
  _currentState = clears ? { songId: null } : { ..._currentState, ...update };
  require('../index').io?.emit('playback:state', _currentState);
  res.json(_currentState);
});

// ─── Remote Router (phone) ─────────────────────────────────────────────────────
export const remoteRouter = Router();

remoteRouter.get('/qr', async (req: Request, res: Response) => {
  const QRCode = require('qrcode');
  const { networkInterfaces } = require('os');

  let ip = '127.0.0.1';
  const nets = networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        ip = net.address;
        break;
      }
    }
  }

  const port = process.env.BACKEND_PORT || 3001;
  const url = `http://${ip}:${port}/remote`;
  const qr = await QRCode.toDataURL(url);
  res.json({ url, qr });
});

// ─── Media Router ─────────────────────────────────────────────────────────────
export const mediaRouter = Router();

mediaRouter.get('/lyrics/:songId', (req: Request, res: Response) => {
  const db = getDatabase();
  const song = db.prepare('SELECT lyrics_file FROM songs WHERE id = ?').get(req.params.songId) as any;
  if (!song?.lyrics_file) return res.status(404).json({ error: 'Lyrics not found' });
  if (!require('fs').existsSync(song.lyrics_file)) return res.status(404).json({ error: 'Lyrics file missing' });
  const lyrics = JSON.parse(require('fs').readFileSync(song.lyrics_file, 'utf-8'));
  res.json(lyrics);
});

mediaRouter.get('/pitch/:songId', (req: Request, res: Response) => {
  const db = getDatabase();
  const song = db.prepare('SELECT pitch_file FROM songs WHERE id = ?').get(req.params.songId) as any;
  if (!song?.pitch_file) return res.status(404).json({ error: 'Pitch data not found' });
  if (!require('fs').existsSync(song.pitch_file)) return res.status(404).json({ error: 'Pitch file missing' });
  const pitch = JSON.parse(require('fs').readFileSync(song.pitch_file, 'utf-8'));
  res.json(pitch);
});
