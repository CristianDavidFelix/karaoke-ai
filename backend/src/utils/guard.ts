import type { Request, Response, NextFunction } from 'express';
import { getDatabase } from '../db/database';

/**
 * Who may do what. This PC can do everything. Other devices on the Wi-Fi (the
 * phone remote) may read and manage the queue, and nothing at all when the
 * remote is switched off in Settings; before this a guest could delete songs.
 * A write that comes from another web page's origin is refused too.
 */
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const DEV_ORIGINS = new Set(['localhost:5173', '127.0.0.1:5173']);
const PHONE_WRITES = [/^\/api\/queue\/?$/, /^\/api\/queue\/[\w-]+$/, /^\/api\/songs\/youtube$/];

function remoteEnabled(): boolean {
  try {
    const row = getDatabase().prepare("SELECT value FROM settings WHERE key = 'remote_enabled'").get() as
      { value: string } | undefined;
    return row ? JSON.parse(row.value) !== false : true;
  } catch {
    return true;
  }
}

export function guardRequests(req: Request, res: Response, next: NextFunction) {
  const write = !['GET', 'HEAD', 'OPTIONS'].includes(req.method);
  const origin = req.headers.origin;
  if (write && origin) {
    let host = '';
    try {
      host = new URL(origin).host;
    } catch {
      /* malformed origin is refused below */
    }
    if (host !== req.headers.host && !DEV_ORIGINS.has(host)) {
      return res.status(403).json({ error: 'Cross-origin request refused' });
    }
  }
  if (LOOPBACK.has(req.socket.remoteAddress || '')) return next();
  if (!remoteEnabled()) return res.status(403).send('El control desde el celular está apagado en Ajustes.');
  if (write && !PHONE_WRITES.some((r) => r.test(req.path))) {
    return res.status(403).json({ error: 'Eso solo se puede hacer desde la PC del karaoke' });
  }
  next();
}

/** Phones may open the live socket only while the remote is switched on. */
export function socketAllowed(address: string): boolean {
  return LOOPBACK.has(address) || remoteEnabled();
}
