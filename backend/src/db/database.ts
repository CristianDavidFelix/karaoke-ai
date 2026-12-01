import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';
import os from 'os';
import { logger } from '../utils/logger';

// process.env.HOME is unset on Windows, which put the database in a relative
// './.karaoke-ai' folder next to whatever cwd the server happened to start in.
const DB_DIR = process.env.DB_DIR || path.join(os.homedir(), '.karaoke-ai');
const DB_PATH = path.join(DB_DIR, 'karaoke.db');

let db: Database.Database;

export function getDatabase(): Database.Database {
  if (!db) {
    throw new Error('Database not initialized. Call initDatabase() first.');
  }
  return db;
}

// Before os.homedir() was used, a Windows run put the database and the library
// in a '.karaoke-ai' folder relative to whatever directory the server started
// in. Copy that data across once instead of showing an empty library.
function importLegacyDataDir(): void {
  const legacyDir = path.join(process.cwd(), '.karaoke-ai');
  if (fs.existsSync(DB_PATH)) return;
  if (path.resolve(legacyDir) === path.resolve(DB_DIR)) return;
  if (!fs.existsSync(path.join(legacyDir, 'karaoke.db'))) return;
  try {
    // copy, never move: the paths stored inside the database still point at the
    // old folder, so it has to stay where it is
    fs.cpSync(legacyDir, DB_DIR, { recursive: true });
    logger.info(`Imported previous library from ${legacyDir}`);
  } catch (e) {
    logger.error(`Could not import previous library from ${legacyDir}: ${e}`);
  }
}

export async function initDatabase(): Promise<void> {
  fs.mkdirSync(DB_DIR, { recursive: true });
  importLegacyDataDir();

  db = new Database(DB_PATH);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('cache_size = -64000'); // 64MB cache
  db.pragma('synchronous = NORMAL');

  runMigrations(db);
  addColumnIfMissing(db, 'profiles', 'archived', 'INTEGER DEFAULT 0');
  addColumnIfMissing(db, 'songs', 'lyrics_offset_ms', 'INTEGER');
  addColumnIfMissing(db, 'songs', 'key_shift', 'INTEGER DEFAULT 0');
  addColumnIfMissing(db, 'songs', 'requested_by', "TEXT DEFAULT ''");
  // duets: how the take was sung, whether it won (versus) and with whom
  addColumnIfMissing(db, 'song_scores', 'mode', "TEXT DEFAULT 'solo'");
  addColumnIfMissing(db, 'song_scores', 'won', 'INTEGER DEFAULT 0');
  addColumnIfMissing(db, 'song_scores', 'partner_id', "TEXT DEFAULT ''");
  logger.info(`Database opened at ${DB_PATH}`);
  backupDaily().catch((e) => logger.warn(`Database backup failed: ${e}`));
}

/**
 * One copy of the database per day in ~/.karaoke-ai/backups, keeping the last
 * BACKUPS_KEPT days. Every profile, score and ranking lives in this one file.
 * better-sqlite3's backup() copies it safely while the app is using it.
 */
const BACKUPS_KEPT = 7;

async function backupDaily(): Promise<void> {
  const dir = path.join(DB_DIR, 'backups');
  fs.mkdirSync(dir, { recursive: true });
  const day = new Date().toISOString().slice(0, 10);
  const target = path.join(dir, `karaoke-${day}.db`);
  if (fs.existsSync(target)) return;
  await db.backup(target);
  logger.info(`Database backed up to ${target}`);
  const old = fs
    .readdirSync(dir)
    .filter((f) => /^karaoke-\d{4}-\d{2}-\d{2}\.db$/.test(f))
    .sort();
  for (const f of old.slice(0, Math.max(0, old.length - BACKUPS_KEPT))) fs.rmSync(path.join(dir, f));
}

function addColumnIfMissing(db: Database.Database, table: string, column: string, type: string): void {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!cols.some((c) => c.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
}

function runMigrations(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS songs (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      artist TEXT NOT NULL DEFAULT '',
      album TEXT DEFAULT '',
      genre TEXT DEFAULT '',
      duration REAL DEFAULT 0,
      year INTEGER,
      language TEXT DEFAULT 'en',
      thumbnail_url TEXT DEFAULT '',
      thumbnail_local TEXT DEFAULT '',
      bpm REAL,
      key TEXT,
      youtube_id TEXT DEFAULT '',
      source_url TEXT DEFAULT '',
      original_file TEXT DEFAULT '',
      vocals_file TEXT DEFAULT '',
      instrumental_file TEXT DEFAULT '',
      lyrics_file TEXT DEFAULT '',
      pitch_file TEXT DEFAULT '',
      status TEXT DEFAULT 'pending',
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      play_count INTEGER DEFAULT 0,
      last_played TEXT,
      is_favorite INTEGER DEFAULT 0,
      tags TEXT DEFAULT '[]',
      processing_error TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS profiles (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      avatar_url TEXT DEFAULT '',
      color TEXT DEFAULT '#8b5cf6',
      created_at TEXT DEFAULT (datetime('now')),
      total_score INTEGER DEFAULT 0,
      songs_sung INTEGER DEFAULT 0,
      best_grade TEXT DEFAULT '',
      level INTEGER DEFAULT 1,
      xp INTEGER DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS song_scores (
      id TEXT PRIMARY KEY,
      song_id TEXT NOT NULL REFERENCES songs(id) ON DELETE CASCADE,
      profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      total_score REAL NOT NULL,
      accuracy REAL NOT NULL,
      max_combo INTEGER NOT NULL,
      grade TEXT NOT NULL,
      played_at TEXT DEFAULT (datetime('now')),
      duration REAL DEFAULT 0,
      pitch_data TEXT DEFAULT '{}'
    );

    CREATE TABLE IF NOT EXISTS playlists (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      cover_url TEXT DEFAULT '',
      profile_id TEXT REFERENCES profiles(id) ON DELETE CASCADE,
      created_at TEXT DEFAULT (datetime('now')),
      is_system INTEGER DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS playlist_songs (
      playlist_id TEXT REFERENCES playlists(id) ON DELETE CASCADE,
      song_id TEXT REFERENCES songs(id) ON DELETE CASCADE,
      position INTEGER NOT NULL,
      added_at TEXT DEFAULT (datetime('now')),
      PRIMARY KEY (playlist_id, song_id)
    );

    CREATE TABLE IF NOT EXISTS queue (
      id TEXT PRIMARY KEY,
      song_id TEXT NOT NULL REFERENCES songs(id) ON DELETE CASCADE,
      profile_id TEXT REFERENCES profiles(id) ON DELETE SET NULL,
      position INTEGER NOT NULL,
      status TEXT DEFAULT 'waiting',
      added_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_songs_title ON songs(title);
    CREATE INDEX IF NOT EXISTS idx_songs_artist ON songs(artist);
    CREATE INDEX IF NOT EXISTS idx_songs_status ON songs(status);
    CREATE INDEX IF NOT EXISTS idx_songs_genre ON songs(genre);
    CREATE INDEX IF NOT EXISTS idx_songs_favorite ON songs(is_favorite);
    CREATE INDEX IF NOT EXISTS idx_scores_song ON song_scores(song_id);
    CREATE INDEX IF NOT EXISTS idx_scores_profile ON song_scores(profile_id);
    CREATE INDEX IF NOT EXISTS idx_queue_position ON queue(position);

    -- Default settings
    INSERT OR IGNORE INTO settings (key, value) VALUES
      ('scoring_enabled', 'true'),
      ('microphone_device', '"default"'),
      ('microphone_gain', '1.0'),
      ('audio_latency_ms', '50'),
      ('fullscreen_default', 'false'),
      ('ai_model_whisper', '"base"'),
      ('ai_model_demucs', '"htdemucs"'),
      ('lyrics_source_priority', '["lrclib", "whisper"]'),
      ('remote_enabled', 'true');

    -- Default profile
    INSERT OR IGNORE INTO profiles (id, name, color)
    VALUES ('default', 'Player 1', '#8b5cf6');

    -- level is derived from xp; recompute it so a bad value can't persist
    UPDATE profiles SET level = 1 + CAST(xp / 1000 AS INTEGER)
     WHERE level IS NOT 1 + CAST(xp / 1000 AS INTEGER);
  `);
}
