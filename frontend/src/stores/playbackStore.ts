import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Song, LyricsLine } from '@/types';
import type { MicChoice } from '@/hooks/usePitchDetection';
import type { DuetMode } from '@/utils/duet';

export interface DuetConfig {
  mode: DuetMode;
  players: [{ profileId: string; mic: MicChoice }, { profileId: string; mic: MicChoice }];
}

interface PlaybackStore {
  currentSong: Song | null;
  position: number;
  duration: number;
  playing: boolean;
  volume: number;
  muted: boolean;
  vocalsMuted: boolean;
  lyrics: LyricsLine[];
  currentLineIndex: number;
  currentWordIndex: number;
  profileId: string;
  /** set by the duet setup right before opening the player */
  duet: DuetConfig | null;
  setDuet: (d: DuetConfig | null) => void;

  setCurrentSong: (song: Song | null) => void;
  setPosition: (pos: number) => void;
  setDuration: (dur: number) => void;
  setPlaying: (p: boolean) => void;
  setVolume: (v: number) => void;
  toggleMute: () => void;
  toggleVocals: () => void;
  setLyrics: (lines: LyricsLine[]) => void;
  setCurrentLine: (lineIdx: number, wordIdx: number) => void;
  setProfileId: (id: string) => void;
  reset: () => void;
}

export const usePlaybackStore = create<PlaybackStore>()(
  persist(
    (set) => ({
      currentSong: null,
      position: 0,
      duration: 0,
      playing: false,
      volume: 0.85,
      muted: false,
      vocalsMuted: true,
      lyrics: [],
      currentLineIndex: -1,
      currentWordIndex: -1,
      profileId: 'default',
      duet: null,
      setDuet: (duet) => set({ duet }),

      setCurrentSong: (song) =>
        set({ currentSong: song, position: 0, lyrics: [], currentLineIndex: -1, currentWordIndex: -1 }),
      setPosition: (position) => set({ position }),
      setDuration: (duration) => set({ duration }),
      setPlaying: (playing) => set({ playing }),
      setVolume: (volume) => set({ volume }),
      toggleMute: () => set((s) => ({ muted: !s.muted })),
      toggleVocals: () => set((s) => ({ vocalsMuted: !s.vocalsMuted })),
      setLyrics: (lyrics) => set({ lyrics }),
      setCurrentLine: (li, wi) => set({ currentLineIndex: li, currentWordIndex: wi }),
      setProfileId: (id) => set({ profileId: id }),
      reset: () =>
        set({ currentSong: null, position: 0, playing: false, lyrics: [], currentLineIndex: -1, currentWordIndex: -1 }),
    }),
    // only the selected singer is persisted — scores used to be filed under
    // 'default' again after every reload
    { name: 'karaoke-playback', partialize: (s) => ({ profileId: s.profileId }) },
  ),
);

export type { Song, LyricsLine } from '@/types';
