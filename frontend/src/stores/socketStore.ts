import { create } from 'zustand';
import { io, Socket } from 'socket.io-client';

export interface SongProgress {
  progress: number;
  message: string;
}

interface SocketState {
  socket: Socket | null;
  connected: boolean;
  /** Live import progress per song. Empty after a reload until the next stage. */
  progress: Record<string, SongProgress>;
  setProgress: (songId: string, p: SongProgress) => void;
  clearProgress: (songId: string) => void;
  connect: () => void;
  disconnect: () => void;
  emit: (event: string, data?: unknown) => void;
}

export const useSocketStore = create<SocketState>((set, get) => ({
  socket: null,
  connected: false,
  progress: {},

  setProgress: (songId, p) => set((st) => ({ progress: { ...st.progress, [songId]: p } })),

  clearProgress: (songId) =>
    set((st) => {
      const { [songId]: _gone, ...rest } = st.progress;
      return { progress: rest };
    }),

  connect: () => {
    // a socket that exists but hasn't finished connecting is still a socket:
    // checking `.connected` opened a second one on every StrictMode re-run
    if (get().socket) return;

    const socket = io('/', {
      transports: ['websocket'],
      query: { client: 'desktop' },
    });

    socket.on('connect', () => {
      set({ connected: true });
    });

    socket.on('disconnect', () => {
      set({ connected: false });
    });

    set({ socket });
  },

  disconnect: () => {
    get().socket?.disconnect();
    set({ socket: null, connected: false });
  },

  emit: (event, data) => {
    get().socket?.emit(event, data);
  },
}));
