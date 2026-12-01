import { Router, Request, Response } from 'express';
import multer from 'multer';
import { v4 as uuidv4 } from 'uuid';
import path from 'path';
import fs from 'fs';
import os from 'os';
import { z } from 'zod';
import { getDatabase } from '../db/database';
import axios from 'axios';
import { addToProcessingQueue, poll, AI_SERVICE_URL } from '../services/processing-queue';
import { queueSong, resolveSinger } from './library';
import { cleanYoutubeTitle, youtubeId } from '../utils/youtube';
import { newlyUnlocked, type ScoreRow } from '../services/achievements';
import { logger } from '../utils/logger';

const router = Router();
// process.env.HOME is unset on Windows: uploads landed in a relative folder
// while /media was served from the real home dir, so their audio 404'd.
const LIBRARY_DIR = process.env.LIBRARY_DIR || path.join(os.homedir(), '.karaoke-ai', 'library');

const upload = multer({
  dest: path.join(LIBRARY_DIR, '_uploads'),
  limits: { fileSize: 500 * 1024 * 1024 }, // 500MB
  fileFilter: (req, file, cb) => {
    const allowed = ['.mp3', '.flac', '.wav', '.m4a', '.aac', '.ogg'];
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, allowed.includes(ext));
  },
});

const AddYouTubeSchema = z.object({
  url: z.string().url(),
  title: z.string().max(200).optional(),
  artist: z.string().max(200).optional(),
  // a guest asking from the phone: the song joins the queue for them once ready
  queueFor: z.string().max(40).optional(),
});

const AddUploadSchema = z.object({
  title: z.string().min(1),
  artist: z.string().optional(),
  album: z.string().optional(),
  genre: z.string().optional(),
});

// GET /api/songs/youtube/search?q= — pick songs by name instead of pasting links
router.get('/youtube/search', async (req: Request, res: Response) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 120) : '';
  if (!q) return res.json({ results: [] });
  try {
    const r = await axios.get(`${AI_SERVICE_URL}/download/search`, { params: { q }, timeout: 30_000 });
    const db = getDatabase();
    res.json({
      results: (r.data.results as any[]).map((v) => {
        const have = db
          .prepare("SELECT id, status FROM songs WHERE (youtube_id = ? OR source_url LIKE ?) AND status != 'archived'")
          .get(v.id, `%${v.id}%`) as { id: string; status: string } | undefined;
        return { ...v, ...cleanYoutubeTitle(v.title, v.channel), rawTitle: v.title, inLibrary: have ?? null };
      }),
    });
  } catch (e: any) {
    res.status(502).json({ error: e?.response?.data?.detail || 'YouTube no respondió a la búsqueda' });
  }
});

// GET /api/songs - List all songs with search/filter
router.get('/', (req: Request, res: Response) => {
  const db = getDatabase();
  const {
    q,
    genre,
    status,
    artist,
    favorite,
    limit = '50',
    offset = '0',
    sort = 'created_at',
    order = 'DESC',
  } = req.query as Record<string, string>;

  const allowedSorts = ['title', 'artist', 'created_at', 'play_count', 'last_played'];
  const sortCol = allowedSorts.includes(sort) ? sort : 'created_at';
  const sortOrder = order === 'ASC' ? 'ASC' : 'DESC';

  // archived songs stay in the database for their scores, out of every list
  let where = status ? '1=1' : "status != 'archived'";
  const params: (string | number)[] = [];

  if (q) {
    where += ` AND (title LIKE ? OR artist LIKE ? OR album LIKE ?)`;
    const search = `%${q}%`;
    params.push(search, search, search);
  }
  if (genre) {
    where += ` AND genre = ?`;
    params.push(genre);
  }
  if (status) {
    where += ` AND status = ?`;
    params.push(status);
  }
  if (artist) {
    where += ` AND artist = ?`;
    params.push(artist);
  }
  if (favorite === 'true') {
    where += ` AND is_favorite = 1`;
  }

  const total = (db.prepare(`SELECT COUNT(*) as count FROM songs WHERE ${where}`).get(...params) as any).count;
  const songs = db
    .prepare(
      `
    SELECT * FROM songs WHERE ${where}
    ORDER BY ${sortCol} ${sortOrder}
    LIMIT ? OFFSET ?
  `,
    )
    .all(...params, parseInt(limit), parseInt(offset));

  res.json({ songs, total, limit: parseInt(limit), offset: parseInt(offset) });
});

// GET /api/songs/:id
router.get('/:id', (req: Request, res: Response) => {
  const db = getDatabase();
  const song = db.prepare('SELECT * FROM songs WHERE id = ?').get(req.params.id);
  if (!song) return res.status(404).json({ error: 'Song not found' });
  res.json(song);
});

// POST /api/songs/youtube - Add from YouTube
router.post('/youtube', async (req: Request, res: Response) => {
  try {
    const parsed = AddYouTubeSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

    const { url, title, artist, queueFor } = parsed.data;
    const db = getDatabase();
    const singer = queueFor ? resolveSinger(undefined, queueFor) : '';

    // Asking twice for the same video (two guests, or a double tap) used to
    // download and separate it twice. Reuse the song that is already here.
    const vid = youtubeId(url);
    const have = vid
      ? (db
          .prepare("SELECT id, status FROM songs WHERE (youtube_id = ? OR source_url LIKE ?) AND status != 'archived'")
          .get(vid, `%${vid}%`) as { id: string; status: string } | undefined)
      : undefined;
    if (have) {
      if (singer && have.status === 'ready') queueSong(have.id, singer);
      else if (singer) db.prepare('UPDATE songs SET requested_by = ? WHERE id = ?').run(singer, have.id);
      return res.json({ songId: have.id, status: have.status === 'ready' ? 'exists' : 'processing' });
    }

    const songId = uuidv4();
    db.prepare(
      `
      INSERT INTO songs (id, title, artist, source_url, status, requested_by, created_at)
      VALUES (?, ?, ?, ?, 'pending', ?, datetime('now'))
    `,
    ).run(songId, title || 'Descargando…', artist || '', url, singer);

    await addToProcessingQueue({
      songId,
      type: 'youtube',
      url,
      metadata: { title: title || '', artist: artist || '' },
    });

    res.json({ songId, status: 'queued' });
  } catch (err: any) {
    logger.error('YouTube add error:', err);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/songs/upload - Upload audio file
router.post('/upload', upload.single('file'), async (req: Request, res: Response) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No llegó ningún archivo, o el formato no es compatible' });

    const parsed = AddUploadSchema.safeParse(req.body);
    if (!parsed.success) {
      fs.unlinkSync(req.file.path); // don't leave the temp upload behind
      return res.status(400).json({ error: parsed.error.flatten() });
    }

    const { title, artist, album, genre } = parsed.data;
    const songId = uuidv4();
    const db = getDatabase();

    // Move file to song directory
    const songDir = path.join(LIBRARY_DIR, songId);
    fs.mkdirSync(songDir, { recursive: true });
    const ext = path.extname(req.file.originalname);
    const destPath = path.join(songDir, `original${ext}`);
    fs.renameSync(req.file.path, destPath);

    db.prepare(
      `
      INSERT INTO songs (id, title, artist, album, genre, original_file, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 'pending', datetime('now'))
    `,
    ).run(songId, title, artist || '', album || '', genre || '', destPath);

    await addToProcessingQueue({
      songId,
      type: 'upload',
      filePath: destPath,
    });

    res.json({ songId, status: 'queued' });
  } catch (err: any) {
    logger.error('Upload error:', err);
    res.status(500).json({ error: err.message });
  }
});

// PATCH /api/songs/:id - Update song metadata
router.patch('/:id', (req: Request, res: Response) => {
  const db = getDatabase();
  const { title, artist, album, genre, is_favorite, tags, lyrics_offset_ms } = req.body;

  const updates: string[] = [];
  const params: (string | number)[] = [];

  if (title !== undefined) {
    updates.push('title = ?');
    params.push(title);
  }
  if (artist !== undefined) {
    updates.push('artist = ?');
    params.push(artist);
  }
  if (album !== undefined) {
    updates.push('album = ?');
    params.push(album);
  }
  if (genre !== undefined) {
    updates.push('genre = ?');
    params.push(genre);
  }
  if (is_favorite !== undefined) {
    updates.push('is_favorite = ?');
    params.push(is_favorite ? 1 : 0);
  }
  if (tags !== undefined) {
    updates.push('tags = ?');
    params.push(JSON.stringify(tags));
  }
  if (lyrics_offset_ms === null) updates.push('lyrics_offset_ms = NULL');
  else if (lyrics_offset_ms !== undefined) {
    const ms = Math.round(Number(lyrics_offset_ms));
    if (!Number.isFinite(ms) || Math.abs(ms) > 10_000) return res.status(400).json({ error: 'Desfase inválido' });
    updates.push('lyrics_offset_ms = ?');
    params.push(ms);
  }

  if (updates.length === 0) return res.status(400).json({ error: 'No updates provided' });

  updates.push("updated_at = datetime('now')");
  params.push(req.params.id);

  db.prepare(`UPDATE songs SET ${updates.join(', ')} WHERE id = ?`).run(...params);
  const song = db.prepare('SELECT * FROM songs WHERE id = ?').get(req.params.id);
  res.json(song);
});

// DELETE /api/songs/:id — archive the song.
// The row used to be deleted, which cascaded into song_scores and erased the
// song's whole ranking. Now the record and its scores, lyrics and pitch stay;
// only the audio goes, since that is what takes the disk space (~100 MB).
const HEAVY_AUDIO = /^(original\.\w+|vocals\.wav|instrumental(\.shift[+-]\d+)?\.wav)$/;

router.delete('/:id', (req: Request, res: Response) => {
  const db = getDatabase();
  const song = db.prepare('SELECT * FROM songs WHERE id = ?').get(req.params.id) as any;
  if (!song) return res.status(404).json({ error: 'Song not found' });

  db.prepare(
    `UPDATE songs SET status = 'archived', original_file = '', vocals_file = '',
              instrumental_file = '', is_favorite = 0, key_shift = 0, updated_at = datetime('now') WHERE id = ?`,
  ).run(song.id);
  db.prepare("UPDATE queue SET status = 'removed' WHERE song_id = ? AND status = 'waiting'").run(song.id);

  const songDir = path.join(LIBRARY_DIR, song.id);
  if (fs.existsSync(songDir)) {
    for (const f of fs.readdirSync(songDir)) {
      if (HEAVY_AUDIO.test(f)) fs.rmSync(path.join(songDir, f), { force: true });
    }
  }
  res.json({ success: true });
});

// POST /api/songs/:id/reprocess
router.post('/:id/reprocess', async (req: Request, res: Response) => {
  const db = getDatabase();
  const song = db.prepare('SELECT * FROM songs WHERE id = ?').get(req.params.id) as any;
  if (!song) return res.status(404).json({ error: 'Song not found' });

  if (song.status === 'archived')
    return res.status(409).json({ error: 'Una canción archivada ya no tiene audio que procesar' });
  const step = req.body.step; // 'vocals' | 'lyrics' | 'pitch' | 'all'

  // The AI service returns the cached lyrics.json whenever it exists, so a
  // reprocess kept whatever Whisper had invented. Removing it is what makes
  // the lyrics actually get fetched again; the separated vocals and the pitch
  // reference stay cached, so this takes seconds instead of re-running Demucs.
  if (step === 'lyrics' || step === 'all' || !step) {
    archiveLyrics(song.id);
    db.prepare("UPDATE songs SET lyrics_file='' WHERE id = ?").run(song.id);
  }

  if (step === 'all' || step === 'lyrics' || !step) {
    db.prepare("UPDATE songs SET status='pending', processing_error='' WHERE id = ?").run(song.id);
    await addToProcessingQueue({
      songId: song.id,
      type: song.source_url ? 'youtube' : 'upload',
      url: song.source_url || undefined,
      filePath: song.original_file || undefined,
    });
  }

  res.json({ success: true, songId: song.id });
});

// GET /api/songs/:id/lyrics/search?q= — every LrcLib version, to pick the right one
router.get('/:id/lyrics/search', async (req: Request, res: Response) => {
  const song = getDatabase().prepare('SELECT title, artist, duration FROM songs WHERE id = ?').get(req.params.id) as
    { title: string; artist: string; duration: number } | undefined;
  if (!song) return res.status(404).json({ error: 'Song not found' });
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  try {
    const r = await axios.get(`${AI_SERVICE_URL}/lyrics/search`, {
      // a typed search replaces the stored title, which may be the wrong one
      params: q ? { q, duration: song.duration } : { title: song.title, artist: song.artist, duration: song.duration },
      timeout: 30_000,
    });
    res.json(r.data);
  } catch {
    res.status(502).json({ error: 'LrcLib no respondió. Revisa la conexión a internet.' });
  }
});

/**
 * PUT /api/songs/:id/lyrics — lyrics chosen or pasted by the user.
 *   { text }         LRC is used as is; plain lyrics are timed against the audio
 *   { none: true }   play this song with no lyrics on screen
 * The old lyrics are archived, never deleted, and only once the new ones exist.
 */
router.put('/:id/lyrics', async (req: Request, res: Response) => {
  const db = getDatabase();
  const song = db.prepare('SELECT * FROM songs WHERE id = ?').get(req.params.id) as any;
  if (!song) return res.status(404).json({ error: 'Song not found' });

  let result: Record<string, unknown>;
  if (req.body?.none === true) {
    result = { song_id: song.id, lines: [], language: song.language || '', source: 'none' };
  } else {
    const text = typeof req.body?.text === 'string' ? req.body.text : '';
    if (!text.trim()) return res.status(400).json({ error: 'Pega la letra primero.' });
    if (text.length > 20_000) return res.status(400).json({ error: 'Esa letra es demasiado larga.' });
    if (!song.vocals_file || !fs.existsSync(song.vocals_file)) {
      return res.status(409).json({ error: 'La canción todavía no tiene la voz separada.' });
    }
    try {
      const r = await axios.post(`${AI_SERVICE_URL}/lyrics/custom`, {
        song_id: song.id,
        audio_file: song.vocals_file,
        text,
        duration: song.duration,
        whisper_model: settingValue('ai_model_whisper', 'base'),
      });
      const d = await poll(`${AI_SERVICE_URL}/lyrics/status/${r.data.job_id}`, 900_000);
      result = d.result as Record<string, unknown>;
    } catch (e: any) {
      const msg = e?.response?.data?.detail || e?.message || String(e);
      return res.status(422).json({ error: msg });
    }
  }

  archiveLyrics(song.id);
  const lyricsPath = path.join(LIBRARY_DIR, song.id, 'lyrics.json');
  fs.writeFileSync(`${lyricsPath}.partial`, JSON.stringify(result, null, 2), 'utf-8');
  fs.renameSync(`${lyricsPath}.partial`, lyricsPath);
  db.prepare("UPDATE songs SET lyrics_file = ?, updated_at = datetime('now') WHERE id = ?").run(lyricsPath, song.id);
  require('../index').io?.emit('lyrics:updated', { songId: song.id });
  res.json({
    source: result.source,
    lines: Array.isArray(result.lines) ? result.lines.length : 0,
    match_ratio: result.match_ratio ?? null,
  });
});

/**
 * PUT /api/songs/:id/lyrics/parts { parts: (0|1|2|3)[], names: [string, string] }
 * Who sings each line in a duet: 1 and 2 are the two voices, 3 both, 0 unset.
 * The lyrics themselves don't change; the previous file is archived as usual.
 */
router.put('/:id/lyrics/parts', (req: Request, res: Response) => {
  const db = getDatabase();
  const song = db.prepare('SELECT id, lyrics_file FROM songs WHERE id = ?').get(req.params.id) as any;
  if (!song?.lyrics_file || !fs.existsSync(song.lyrics_file))
    return res.status(404).json({ error: 'La canción no tiene letra' });
  const data = JSON.parse(fs.readFileSync(song.lyrics_file, 'utf-8'));
  const parts = req.body?.parts;
  const names = req.body?.names;
  if (
    !Array.isArray(parts) ||
    parts.length !== data.lines.length ||
    !parts.every((p: unknown) => [0, 1, 2, 3].includes(p as number))
  ) {
    return res.status(400).json({ error: 'Partes inválidas' });
  }
  if (
    !Array.isArray(names) ||
    names.length !== 2 ||
    !names.every((n: unknown) => typeof n === 'string' && n.length <= 40)
  ) {
    return res.status(400).json({ error: 'Nombres inválidos' });
  }
  data.lines = data.lines.map((l: Record<string, unknown>, i: number) => ({ ...l, part: parts[i] || null }));
  data.parts = { 1: names[0].trim() || 'Voz 1', 2: names[1].trim() || 'Voz 2' };
  archiveLyrics(song.id);
  const lyricsPath = path.join(LIBRARY_DIR, song.id, 'lyrics.json');
  fs.writeFileSync(`${lyricsPath}.partial`, JSON.stringify(data, null, 2), 'utf-8');
  fs.renameSync(`${lyricsPath}.partial`, lyricsPath);
  db.prepare("UPDATE songs SET lyrics_file = ?, updated_at = datetime('now') WHERE id = ?").run(lyricsPath, song.id);
  res.json({ ok: true });
});

function settingValue(key: string, fallback: string): string {
  const row = getDatabase().prepare('SELECT value FROM settings WHERE key = ?').get(key) as
    { value: string } | undefined;
  try {
    return row ? String(JSON.parse(row.value)) : fallback;
  } catch {
    return fallback;
  }
}

// PUT /api/songs/:id/key { semitones } — transpose the backing track.
// The shifted track is rendered once per key and cached; 0 goes back to the original.
router.put('/:id/key', async (req: Request, res: Response) => {
  const db = getDatabase();
  const song = db.prepare('SELECT id, status FROM songs WHERE id = ?').get(req.params.id) as any;
  if (!song) return res.status(404).json({ error: 'Song not found' });
  if (song.status !== 'ready') return res.status(409).json({ error: 'La canción todavía no está lista' });
  const semitones = Math.round(Number(req.body?.semitones));
  if (!Number.isFinite(semitones) || Math.abs(semitones) > 4) {
    return res.status(400).json({ error: 'El tono va de -4 a +4' });
  }
  if (semitones !== 0) {
    try {
      const r = await axios.post(`${AI_SERVICE_URL}/vocals/shift`, { song_id: song.id, semitones });
      if (!r.data.cached) await poll(`${AI_SERVICE_URL}/vocals/status/${r.data.job_id}`, 300_000);
    } catch (e: any) {
      return res.status(422).json({ error: e?.response?.data?.detail || e?.message || String(e) });
    }
  }
  db.prepare("UPDATE songs SET key_shift = ?, updated_at = datetime('now') WHERE id = ?").run(semitones, song.id);
  res.json({ key_shift: semitones });
});

// GET /api/songs/:id/best?profileId= — this singer's best result on this song
router.get('/:id/best', (req: Request, res: Response) => {
  const row = getDatabase()
    .prepare('SELECT MAX(accuracy) AS best FROM song_scores WHERE song_id = ? AND profile_id = ?')
    .get(req.params.id, String(req.query.profileId || 'default')) as { best: number | null };
  res.json({ best: row.best });
});

// GET /api/songs/:id/scores
router.get('/:id/scores', (req: Request, res: Response) => {
  const db = getDatabase();
  const scores = db
    .prepare(
      `
    SELECT ss.*, p.name as profile_name, p.avatar_url, p.color
    FROM song_scores ss
    LEFT JOIN profiles p ON ss.profile_id = p.id
    WHERE ss.song_id = ?
    ORDER BY ss.total_score DESC
    LIMIT 20
  `,
    )
    .all(req.params.id);
  res.json(scores);
});

/**
 * Moves the current lyrics.json aside as lyrics.<timestamp>.json instead of
 * deleting it, so a lyric that got replaced can always be looked at again.
 */
function archiveLyrics(songId: string): void {
  const current = path.join(LIBRARY_DIR, songId, 'lyrics.json');
  if (!fs.existsSync(current)) return;
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  fs.renameSync(current, path.join(LIBRARY_DIR, songId, `lyrics.${stamp}.json`));
}

const GRADES = ['S', 'A', 'B', 'C', 'D', 'F'];

// POST /api/songs/:id/score - Save a score
router.post('/:id/score', (req: Request, res: Response) => {
  const db = getDatabase();
  if (!db.prepare('SELECT id FROM songs WHERE id = ?').get(req.params.id)) {
    return res.status(404).json({ error: 'Song not found' });
  }

  const totalScore = Number(req.body.totalScore);
  if (!Number.isFinite(totalScore) || totalScore < 0) {
    return res.status(400).json({ error: 'totalScore must be a number >= 0' });
  }

  // The rest is NOT NULL in the schema; an undefined field used to abort the
  // insert with a raw SQLite error and silently lose the score.
  const accuracy = Math.min(1, Math.max(0, Number(req.body.accuracy) || 0));
  const maxCombo = Math.max(0, Math.round(Number(req.body.maxCombo) || 0));
  const duration = Math.max(0, Number(req.body.duration) || 0);
  const grade = GRADES.includes(req.body.grade) ? req.body.grade : 'F';
  const profileId = typeof req.body.profileId === 'string' && req.body.profileId ? req.body.profileId : 'default';
  const xpGain = Math.round(totalScore / 10);
  const mode = ['solo', 'coop', 'versus'].includes(req.body.mode) ? req.body.mode : 'solo';
  const won = mode === 'versus' && req.body.won === true ? 1 : 0;
  const partnerId = mode !== 'solo' && typeof req.body.partnerId === 'string' ? req.body.partnerId.slice(0, 64) : '';

  if (!db.prepare('SELECT id FROM profiles WHERE id = ?').get(profileId)) {
    return res.status(400).json({ error: 'Unknown profile' });
  }

  const takesOf = () =>
    db
      .prepare('SELECT song_id, accuracy, grade, max_combo, played_at, mode, won FROM song_scores WHERE profile_id = ?')
      .all(profileId) as ScoreRow[];
  const before = takesOf();

  const scoreId = uuidv4();
  db.transaction(() => {
    db.prepare(
      `
      INSERT INTO song_scores (id, song_id, profile_id, total_score, accuracy, max_combo, grade, duration, pitch_data, mode, won, partner_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
    ).run(
      scoreId,
      req.params.id,
      profileId,
      totalScore,
      accuracy,
      maxCombo,
      grade,
      duration,
      JSON.stringify(req.body.pitchData || {}),
      mode,
      won,
      partnerId,
    );

    db.prepare(
      `
      UPDATE songs SET play_count = play_count + 1, last_played = datetime('now'), updated_at = datetime('now')
      WHERE id = ?
    `,
    ).run(req.params.id);

    // level and best_grade were never recalculated, so every profile stayed Lv 1
    db.prepare(
      `
      UPDATE profiles SET
        total_score = total_score + ?,
        songs_sung  = songs_sung + 1,
        xp          = xp + ?,
        level       = 1 + CAST((xp + ?) / 1000 AS INTEGER),
        best_grade  = CASE
          WHEN best_grade = '' OR best_grade IS NULL
               OR instr('SABCDF', ?) < instr('SABCDF', best_grade)
          THEN ? ELSE best_grade END
      WHERE id = ?
    `,
    ).run(totalScore, xpGain, xpGain, grade, grade, profileId);
  })();

  // the phones show who just sang and how it went
  const who = db
    .prepare(`SELECT p.name AS singer, s.title FROM profiles p, songs s WHERE p.id = ? AND s.id = ?`)
    .get(profileId, req.params.id) as { singer: string; title: string } | undefined;
  const unlocked = newlyUnlocked(before, takesOf()).map(({ icon, name, desc }) => ({ icon, name, desc }));
  require('../index').io?.emit('score:saved', { ...who, grade, accuracy, unlocked });

  res.json({ scoreId, unlocked });
});

export default router;
