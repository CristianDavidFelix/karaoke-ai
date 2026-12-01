import 'dotenv/config';

import express from 'express';
import compression from 'compression';
import helmet from 'helmet';
import morgan from 'morgan';
import { createServer } from 'http';
import { Server as SocketIOServer } from 'socket.io';
import path from 'path';
import fs from 'fs';
import os from 'os';

import { logger } from './utils/logger';
import { initDatabase } from './db/database';
import { guardRequests, socketAllowed } from './utils/guard';
import { initProcessingQueue, refreshPitchReferences } from './services/processing-queue';
import { setupSocketIO } from './services/socket-manager';
import { backfillMetadata } from './workers/metadata.worker';
import { backfillThumbnails } from './workers/thumbnail.worker';

import songsRouter from './routes/songs';
import {
  libraryRouter,
  profilesRouter,
  queueRouter,
  settingsRouter,
  playbackRouter,
  remoteRouter,
  mediaRouter,
} from './routes/library';

const PORT = parseInt(process.env.BACKEND_PORT || '3001', 10);
const LIBRARY_DIR = process.env.LIBRARY_DIR || path.join(os.homedir(), '.karaoke-ai', 'library');
fs.mkdirSync(LIBRARY_DIR, { recursive: true });

const app = express();
const httpServer = createServer(app);
// No CORS: the app, the phone remote and the Vite dev proxy are all same-origin.
// The old `origin: '*'` let any web page open in a browser call this API.
export const io = new SocketIOServer(httpServer);
io.use((socket, next) => (socketAllowed(socket.handshake.address) ? next() : next(new Error('remote disabled'))));

app.use(compression());
app.use(helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false }));
app.use(guardRequests);
app.use(morgan('combined', { stream: { write: (m) => logger.info(m.trim()) } }));
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

app.use(
  '/media',
  express.static(LIBRARY_DIR, {
    setHeaders: (res, fp) => {
      if (/\.(wav|flac|mp3|m4a)$/i.test(fp)) {
        res.setHeader('Accept-Ranges', 'bytes');
        res.setHeader('Cache-Control', 'public, max-age=86400');
      }
    },
  }),
);

// remote.html sits in src/ during dev and is copied into dist/ by the build,
// so __dirname is the right base in both cases ('../remote.html' was neither).
app.get('/remote', (req, res) => {
  const p = [path.join(__dirname, 'remote.html'), path.join(__dirname, '../src/remote.html')].find(fs.existsSync);
  if (p) res.sendFile(p);
  else res.status(404).send('remote.html not found');
});

app.use('/api/songs', songsRouter);
app.use('/api/library', libraryRouter);
app.use('/api/profiles', profilesRouter);
app.use('/api/queue', queueRouter);
app.use('/api/settings', settingsRouter);
app.use('/api/playback', playbackRouter);
app.use('/api/remote', remoteRouter);
app.use('/api/media', mediaRouter);
app.get('/api/health', (req, res) => res.json({ status: 'ok', version: '1.0.0' }));

// Built frontend. Electron's production window loads http://127.0.0.1:PORT
// instead of file://, where every /api, /media and /socket.io request resolved
// against the filesystem and failed.
const RENDERER_DIR = path.join(__dirname, '../../electron/renderer');
if (fs.existsSync(RENDERER_DIR)) {
  app.use(express.static(RENDERER_DIR));
  // SPA fallback for react-router deep links
  app.get(/^\/(?!api\/|media\/|socket\.io\/|remote$).*/, (_req, res) =>
    res.sendFile(path.join(RENDERER_DIR, 'index.html')),
  );
  logger.info(`Serving frontend from ${RENDERER_DIR}`);
}

app.use((req, res) => res.status(404).json({ error: 'Not found' }));
app.use((err: Error, req: express.Request, res: express.Response, _next: express.NextFunction) => {
  logger.error('Error:', err);
  res.status(500).json({ error: err.message });
});

async function bootstrap() {
  try {
    logger.info('🎵 KaraokeAI Backend starting...');
    await initDatabase();
    await initProcessingQueue();
    setupSocketIO(io);
    httpServer.listen(PORT, '0.0.0.0', () => {
      logger.info(`✅ Backend on http://0.0.0.0:${PORT}`);
      // These workers existed but were never called, so songs imported before
      // duration/artwork were stored kept showing 0:00 and no cover.
      backfillMetadata().catch((e) => logger.warn(`metadata backfill: ${e}`));
      backfillThumbnails().catch((e) => logger.warn(`thumbnail backfill: ${e}`));
      refreshPitchReferences();
    });
  } catch (err) {
    logger.error('Startup failed:', err);
    process.exit(1);
  }
}

bootstrap();
