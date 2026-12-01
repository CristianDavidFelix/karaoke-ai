/**
 * Metadata worker — uses ffprobe to fill missing duration/BPM info
 */
import { execFile } from 'child_process';
import { promisify } from 'util';
import { getDatabase } from '../db/database';
import { logger } from '../utils/logger';

const execFileAsync = promisify(execFile);

export async function backfillMetadata(): Promise<void> {
  const db = getDatabase();
  const songs = db
    .prepare(
      "SELECT id, original_file FROM songs WHERE (duration IS NULL OR duration = 0) AND original_file != '' AND status = 'ready'",
    )
    .all() as { id: string; original_file: string }[];

  if (!songs.length) return;
  logger.info(`Backfilling metadata for ${songs.length} songs`);

  for (const song of songs) {
    try {
      const { stdout } = await execFileAsync('ffprobe', [
        '-v',
        'quiet',
        '-print_format',
        'json',
        '-show_format',
        '-show_streams',
        song.original_file,
      ]);

      const info = JSON.parse(stdout);
      const duration = parseFloat(info.format?.duration ?? '0');

      if (duration > 0) {
        db.prepare("UPDATE songs SET duration = ?, updated_at = datetime('now') WHERE id = ?").run(duration, song.id);
        logger.info(`Duration updated for song ${song.id}: ${duration}s`);
      }
    } catch (e) {
      logger.warn(`Metadata backfill failed for ${song.id}: ${e}`);
    }
  }
}
