import { Server as SocketIOServer, Socket } from 'socket.io';
import { logger } from '../utils/logger';

export function setupSocketIO(io: SocketIOServer): void {
  io.on('connection', (socket: Socket) => {
    const clientType = (socket.handshake.query.client as string) || 'unknown';
    logger.info(`Socket connected: ${socket.id} (${clientType})`);

    socket.emit('connected', { socketId: socket.id });

    // Remote control events from phone
    socket.on('remote:play', () => {
      io.emit('playback:play');
    });
    socket.on('remote:pause', () => {
      io.emit('playback:pause');
    });
    socket.on('remote:skip', () => {
      io.emit('playback:skip');
    });
    socket.on('remote:queue', (data) => {
      io.emit('queue:add', data);
    });
    socket.on('remote:volume', (data) => {
      io.emit('playback:volume', data);
    });

    // Scoring events
    socket.on('score:frame', (data) => {
      // Broadcast score frames to display screens
      socket.broadcast.emit('score:frame', data);
    });

    socket.on('score:final', (data) => {
      io.emit('score:final', data);
    });

    socket.on('disconnect', () => {
      logger.info(`Socket disconnected: ${socket.id}`);
    });
  });
}
