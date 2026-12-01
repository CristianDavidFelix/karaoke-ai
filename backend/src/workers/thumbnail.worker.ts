/**
 * Thumbnail worker — downloads and caches album art for songs
 * that have a thumbnail_url but no local file yet.
 */
import fs from 'fs';
import path from 'path';
import os from 'os';
import axios from 'axios';
import { getDatabase } from '../db/database';
import { logger } from '../utils/logger';

const LIBRARY_DIR = process.env.LIBRARY_DIR || path.join(os.homedir(), '.karaoke-ai', 'library');

export async function backfillThumbnails(): Promise<void> {
  const db = getDatabase();
  const songs = db
    .prepare(
      "SELECT id, thumbnail_url FROM songs WHERE thumbnail_url != '' AND (thumbnail_local IS NULL OR thumbnail_local = '') AND status = 'ready'",
    )
    .all() as { id: string; thumbnail_url: string }[];

  if (!songs.length) return;
  logger.info(`Backfilling thumbnails for ${songs.length} songs`);

  for (const song of songs) {
    try {
      const songDir = path.join(LIBRARY_DIR, song.id);
      fs.mkdirSync(songDir, { recursive: true });
      const dest = path.join(songDir, 'thumbnail.jpg');

      if (fs.existsSync(dest)) {
        db.prepare('UPDATE songs SET thumbnail_local = ? WHERE id = ?').run(dest, song.id);
        continue;
      }

      const r = await axios.get(song.thumbnail_url, {
        responseType: 'arraybuffer',
        timeout: 10_000,
      });
      fs.writeFileSync(dest, r.data);
      db.prepare("UPDATE songs SET thumbnail_local = ?, updated_at = datetime('now') WHERE id = ?").run(dest, song.id);

      logger.info(`Thumbnail saved for song ${song.id}`);
    } catch (e) {
      logger.warn(`Thumbnail backfill failed for ${song.id}: ${e}`);
    }
  }
}
