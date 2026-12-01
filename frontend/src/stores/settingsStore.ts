import { create } from 'zustand';
import { api } from '@/utils/api';
import type { AppSettings } from '@/types';

const DEFAULTS: AppSettings = {
  lyrics_size: 'normal',
  note_highway: true,
  high_contrast: false,
  mic_latency_ms: 0,
  scoring_enabled: true,
  microphone_device: 'default',
  microphone_gain: 1.0,
  audio_latency_ms: 50,
  fullscreen_default: false,
  ai_model_whisper: 'base',
  ai_model_demucs: 'htdemucs',
  lyrics_source_priority: ['lrclib', 'whisper'],
  remote_enabled: true,
};

interface SettingsStore {
  settings: AppSettings;
  loaded: boolean;
  load: () => Promise<void>;
  update: (patch: Partial<AppSettings>) => Promise<void>;
}

export const useSettingsStore = create<SettingsStore>((set, get) => ({
  settings: DEFAULTS,
  loaded: false,

  load: async () => {
    try {
      const r = await api.get('/api/settings');
      set({ settings: { ...DEFAULTS, ...r.data }, loaded: true });
    } catch (e) {
      console.error('Settings load failed:', e);
      set({ loaded: true });
    }
  },

  update: async (patch) => {
    const next = { ...get().settings, ...patch };
    set({ settings: next });
    try {
      await api.patch('/api/settings', patch);
    } catch (e) {
      console.error('Settings save failed:', e);
    }
  },
}));
