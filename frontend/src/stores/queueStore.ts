import { create } from 'zustand';
import { api } from '@/utils/api';
import type { QueueItem } from '@/types';

interface QueueStore {
  items: QueueItem[];
  loading: boolean;
  fetch: () => Promise<void>;
  add: (songId: string, profileId?: string) => Promise<void>;
  remove: (id: string) => Promise<void>;
  clear: () => void;
}

export const useQueueStore = create<QueueStore>((set, get) => ({
  items: [],
  loading: false,

  fetch: async () => {
    set({ loading: true });
    try {
      const r = await api.get('/api/queue');
      set({ items: r.data });
    } catch (e) {
      console.error('Queue fetch failed:', e);
    } finally {
      set({ loading: false });
    }
  },

  add: async (songId, profileId = 'default') => {
    try {
      await api.post('/api/queue', { songId, profileId });
      get().fetch();
    } catch (e) {
      console.error('Queue add failed:', e);
    }
  },

  remove: async (id) => {
    try {
      await api.delete(`/api/queue/${id}`);
      set((s) => ({ items: s.items.filter((i) => i.id !== id) }));
    } catch (e) {
      console.error('Queue remove failed:', e);
    }
  },

  clear: () => set({ items: [] }),
}));
