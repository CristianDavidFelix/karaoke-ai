import path from 'path';
import fs from 'fs';
import axios from 'axios';
import { logger } from '../utils/logger';
import { getDatabase } from '../db/database';
import { getAudioInfo } from '../utils/ffmpeg';
import { cleanYoutubeTitle } from '../utils/youtube';

export const AI_SERVICE_URL = process.env.AI_SERVICE_URL || 'http://127.0.0.1:8765';
const LIBRARY_DIR =
  process.env.LIBRARY_DIR || path.join(process.env.HOME || process.env.USERPROFILE || '', '.karaoke-ai', 'library');

// One song at a time, so Demucs never runs twice at once.
// This replaces p-queue: v8 is ESM-only and `require()` of it throws
// ERR_REQUIRE_ESM in the compiled CommonJS build, which crashed the backend on
// startup. tsx hid that in dev.
let queueTail: Promise<void> = Promise.resolve();
function enqueue(task: () => Promise<void>): void {
  // processSong already handles its own failures; this keeps one bad song from
  // breaking the chain for every song queued behind it
  queueTail = queueTail.then(() =>
    task().catch((e) => {
      logger.error(`Queue task failed: ${e}`);
    }),
  );
}

export interface ProcessingJob {
  songId: string;
  type: 'youtube' | 'upload';
  url?: string;
  filePath?: string;
  metadata?: Record<string, string | number>;
}

/** A value from the settings table, which is where the UI writes it. */
function setting(key: string, fallback: string): string {
  try {
    const row = getDatabase().prepare('SELECT value FROM settings WHERE key = ?').get(key) as
      { value: string } | undefined;
    return row ? String(JSON.parse(row.value)) : fallback;
  } catch {
    return fallback;
  }
}

function emitIO(event: string, data: unknown): void {
  try {
    const mod = require('../index');
    mod.io?.emit(event, data);
  } catch (_) {}
}

export async function initProcessingQueue(): Promise<void> {
  fs.mkdirSync(LIBRARY_DIR, { recursive: true });
  const db = getDatabase();
  // Anything left mid-flight by a crash or restart used to be flipped back to
  // 'pending' and then forgotten, so it never finished processing.
  const stale = db
    .prepare(
      "SELECT id, source_url, original_file FROM songs WHERE status IN ('pending','processing') ORDER BY created_at ASC",
    )
    .all() as { id: string; source_url: string; original_file: string }[];
  for (const s of stale) {
    if (!s.source_url && !s.original_file) {
      db.prepare("UPDATE songs SET status='error', processing_error=? WHERE id=?").run(
        'No audio source — add the song again',
        s.id,
      );
      continue;
    }
    await addToProcessingQueue({
      songId: s.id,
      type: s.source_url ? 'youtube' : 'upload',
      url: s.source_url || undefined,
      filePath: s.original_file || undefined,
    });
  }
  if (stale.length) logger.info(`Re-queued ${stale.length} unfinished song(s)`);
}

export async function addToProcessingQueue(job: ProcessingJob): Promise<void> {
  const db = getDatabase();
  db.prepare("UPDATE songs SET status='pending', updated_at=datetime('now') WHERE id=?").run(job.songId);
  enqueue(() => processSong(job));
}

/**
 * The AI service takes ~15 s to bind its port and load the models. The queue
 * re-runs unfinished songs the instant the backend starts, so every one of them
 * used to die on ECONNREFUSED before uvicorn was listening — a batch left
 * importing overnight would be all errors after a restart.
 */
async function waitForAiService(timeoutMs = 180_000): Promise<void> {
  const t0 = Date.now();
  let warned = false;
  while (Date.now() - t0 < timeoutMs) {
    try {
      await axios.get(`${AI_SERVICE_URL}/health`, { timeout: 5_000 });
      return;
    } catch {
      if (!warned) {
        logger.info('Waiting for the AI service to come up…');
        warned = true;
      }
      await new Promise((r) => setTimeout(r, 2_000));
    }
  }
  throw new Error('El servicio de IA no responde. Reinicia la app.');
}

async function processSong(job: ProcessingJob): Promise<void> {
  const { songId } = job;
  const db = getDatabase();
  const songDir = path.join(LIBRARY_DIR, songId);
  fs.mkdirSync(songDir, { recursive: true });

  function upd(status: string, message: string, progress: number): void {
    db.prepare("UPDATE songs SET status=?, processing_error=?, updated_at=datetime('now') WHERE id=?").run(
      status,
      message,
      songId,
    );
    emitIO('song:processing', { songId, status, message, progress });
    logger.info(`[${songId}] ${message}`);
  }

  try {
    upd('processing', 'Empezando…', 0.05);
    await waitForAiService();

    let audioFile: string;
    let metadata: Record<string, string | number> = job.metadata || {};

    // A reprocess or a restart already has the audio on disk. Downloading it
    // again was slow, and when YouTube asked for verification it turned a song
    // that played fine into an error.
    if (job.filePath && fs.existsSync(job.filePath)) {
      audioFile = job.filePath;
    } else if (job.type === 'youtube' && job.url) {
      upd('processing', 'Descargando de YouTube…', 0.1);
      const dl = await ytDownload(songId, job.url);
      audioFile = dl.filePath;
      metadata = { ...metadata, ...dl.metadata };
    } else {
      throw new Error('Falta el audio original de esta canción. Vuelve a agregarla.');
    }

    const existing = db.prepare('SELECT * FROM songs WHERE id=?').get(songId) as Record<string, string>;
    if (!existing?.title || existing.title === 'Descargando…' || existing.title === 'Loading...') {
      // "Artist - Song (Video Oficial)" split into title and artist, so the
      // LrcLib lyrics lookup that runs next can find it
      const clean = cleanYoutubeTitle(String(metadata.title || existing?.title || ''), String(metadata.artist || ''));
      db.prepare("UPDATE songs SET title=?, artist=?, updated_at=datetime('now') WHERE id=?").run(
        clean.title,
        existing?.artist || clean.artist,
        songId,
      );
    }
    db.prepare("UPDATE songs SET original_file=?, updated_at=datetime('now') WHERE id=?").run(audioFile, songId);

    // Duration, artwork and the youtube id were fetched but never stored, which
    // is why the UI showed 0:00, no cover art and an empty progress bar.
    let duration = Number(metadata.duration || 0);
    if (!duration) {
      try {
        duration = (await getAudioInfo(audioFile)).duration;
      } catch (e) {
        logger.warn(`[${songId}] ffprobe unavailable: ${e}`);
      }
    }
    db.prepare("UPDATE songs SET duration=?, updated_at=datetime('now') WHERE id=?").run(duration || 0, songId);
    if (metadata.youtube_id) {
      db.prepare('UPDATE songs SET youtube_id=? WHERE id=?').run(String(metadata.youtube_id), songId);
    }
    if (metadata.thumbnail) {
      db.prepare('UPDATE songs SET thumbnail_url=? WHERE id=?').run(String(metadata.thumbnail), songId);
    }

    const song = db.prepare('SELECT * FROM songs WHERE id=?').get(songId) as Record<string, string>;

    upd('processing', 'IA: separando la voz…', 0.25);
    const sep = await vocalSeparate(songId, audioFile);
    db.prepare("UPDATE songs SET vocals_file=?, instrumental_file=?, updated_at=datetime('now') WHERE id=?").run(
      sep.vocals,
      sep.instrumental,
      songId,
    );

    upd('processing', 'IA: preparando la letra…', 0.55);
    const lr = await lyricsSync(songId, sep.vocals, {
      title: song?.title || String(metadata.title || ''),
      artist: song?.artist || String(metadata.artist || ''),
      duration, // a real duration lets LrcLib match the right version
    });
    // Only record the files that actually exist — pointing at missing files made
    // the player fetch lyrics/pitch that were never written.
    const lyricsPath = path.join(songDir, 'lyrics.json');
    db.prepare("UPDATE songs SET lyrics_file=?, language=?, updated_at=datetime('now') WHERE id=?").run(
      fs.existsSync(lyricsPath) ? lyricsPath : '',
      lr.language,
      songId,
    );

    upd('processing', 'Analizando la melodía…', 0.8);
    await pitchExtract(songId);
    const pitchPath = path.join(songDir, 'pitch_reference.json');
    if (fs.existsSync(pitchPath)) {
      db.prepare("UPDATE songs SET pitch_file=?, updated_at=datetime('now') WHERE id=?").run(pitchPath, songId);
    } else {
      logger.warn(`[${songId}] no pitch reference — scoring will be unavailable`);
    }

    upd('processing', 'Bajando la portada…', 0.92);
    if (metadata.thumbnail) await thumbDownload(songId, String(metadata.thumbnail), songDir);

    db.prepare("UPDATE songs SET status='ready', processing_error='', updated_at=datetime('now') WHERE id=?").run(
      songId,
    );
    emitIO('song:ready', { songId });
    logger.info(`✅ Song ${songId} ready`);

    // asked for from a phone: it goes into the queue for that guest now
    const req = db.prepare('SELECT requested_by FROM songs WHERE id = ?').get(songId) as
      { requested_by?: string } | undefined;
    if (req?.requested_by) {
      db.prepare("UPDATE songs SET requested_by = '' WHERE id = ?").run(songId);
      require('../routes/library').queueSong(songId, req.requested_by);
    }
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    logger.error(`Song ${songId} failed: ${msg}`);
    db.prepare("UPDATE songs SET status='error', processing_error=?, updated_at=datetime('now') WHERE id=?").run(
      msg,
      songId,
    );
    emitIO('song:error', { songId, error: msg });
  }
}

export function poll(url: string, timeout: number): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const t0 = Date.now();
    let failures = 0;
    const iv = setInterval(async () => {
      // the timeout used to be checked only after a successful poll, so a job
      // that stopped answering hung forever
      if (Date.now() - t0 > timeout) {
        clearInterval(iv);
        reject(new Error('El proceso tardó demasiado'));
        return;
      }
      try {
        const r = await axios.get(url, { timeout: 10_000 });
        failures = 0;
        if (r.data.status === 'done') {
          clearInterval(iv);
          resolve(r.data as Record<string, unknown>);
          return;
        }
        if (r.data.status === 'error') {
          clearInterval(iv);
          reject(new Error(r.data.message));
          return;
        }
      } catch (e) {
        // one hiccup (service still booting, GPU busy) shouldn't kill a 30-min job
        if (++failures >= 5) {
          clearInterval(iv);
          reject(e);
        }
      }
    }, 2000);
  });
}

async function ytDownload(
  id: string,
  url: string,
): Promise<{ filePath: string; metadata: Record<string, string | number> }> {
  const r = await axios.post(`${AI_SERVICE_URL}/download/youtube`, { url, song_id: id });
  const d = await poll(`${AI_SERVICE_URL}/download/status/${r.data.job_id}`, 600_000);
  return { filePath: d.file_path as string, metadata: (d.metadata || {}) as Record<string, string | number> };
}

async function vocalSeparate(id: string, file: string): Promise<{ vocals: string; instrumental: string }> {
  const r = await axios.post(`${AI_SERVICE_URL}/vocals/separate`, {
    song_id: id,
    input_file: file,
    model: setting('ai_model_demucs', 'htdemucs'),
  });
  if (r.data.cached) return { vocals: r.data.vocals_path, instrumental: r.data.instrumental_path };
  const d = await poll(`${AI_SERVICE_URL}/vocals/status/${r.data.job_id}`, 1_800_000);
  return { vocals: d.vocals_path as string, instrumental: d.instrumental_path as string };
}

async function lyricsSync(
  id: string,
  vocals: string,
  meta: { title: string; artist: string; duration: number },
): Promise<{ language: string }> {
  const r = await axios.post(`${AI_SERVICE_URL}/lyrics/sync`, {
    song_id: id,
    audio_file: vocals,
    ...meta,
    whisper_model: setting('ai_model_whisper', 'base'),
    // Settings -> Lyrics -> Source Priority. It was stored and shown but never
    // sent, so turning Whisper off did nothing. String(['a','b']) is 'a,b'.
    sources: setting('lyrics_source_priority', 'lrclib,whisper').split(',').filter(Boolean),
  });
  if (r.data.cached) return { language: r.data.result?.language || 'en' };
  const d = await poll(`${AI_SERVICE_URL}/lyrics/status/${r.data.job_id}`, 900_000);
  return { language: (d.result as Record<string, string>)?.language || 'en' };
}

/**
 * Recompute melody references made by an older detector (pyin), one song at a
 * time behind any import. pyin dropped processed or high voices: the English
 * hook of "Esto es eso" had a reference on 24% of its length. If the AI service
 * still answers with the old method (torchcrepe not installed) it stops, rather
 * than redo every song on every launch.
 */
export const REFERENCE_METHOD = 'torchcrepe-tiny';

export function refreshPitchReferences(): void {
  const songs = getDatabase()
    .prepare("SELECT id, pitch_file FROM songs WHERE status = 'ready' AND pitch_file != ''")
    .all() as { id: string; pitch_file: string }[];
  const stale = songs.filter((s) => {
    try {
      return JSON.parse(fs.readFileSync(s.pitch_file, 'utf-8')).method !== REFERENCE_METHOD;
    } catch {
      return true;
    }
  });
  if (!stale.length) return;
  logger.info(`Updating the melody reference of ${stale.length} song(s)`);
  enqueue(async () => {
    await waitForAiService();
    for (const s of stale) {
      const r = await axios.get(`${AI_SERVICE_URL}/pitch/reference/${s.id}`, {
        params: { refresh: true },
        timeout: 600_000,
      });
      if (r.data?.method !== REFERENCE_METHOD) {
        logger.warn('Melody references not updated: run "pip install torchcrepe" and restart');
        return;
      }
      logger.info(`[${s.id}] melody reference updated`);
    }
  });
}

async function pitchExtract(id: string): Promise<void> {
  try {
    await axios.get(`${AI_SERVICE_URL}/pitch/reference/${id}`, { timeout: 300_000 });
  } catch (e) {
    logger.warn(`Pitch skip: ${e}`);
  }
}

async function thumbDownload(id: string, url: string, dir: string): Promise<void> {
  try {
    const r = await axios.get(url, { responseType: 'arraybuffer', timeout: 15_000 });
    const p = path.join(dir, 'thumbnail.jpg');
    fs.writeFileSync(p, r.data);
    getDatabase().prepare("UPDATE songs SET thumbnail_local=?, updated_at=datetime('now') WHERE id=?").run(p, id);
  } catch (e) {
    logger.warn(`Thumb skip: ${e}`);
  }
}
