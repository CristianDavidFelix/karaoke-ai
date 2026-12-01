// ─── Song ─────────────────────────────────────────────────────────────────────
export type SongStatus = 'pending' | 'processing' | 'ready' | 'error' | 'archived';

export interface Song {
  id: string;
  title: string;
  artist: string;
  album: string;
  genre: string;
  duration: number;
  year?: number;
  language: string;
  thumbnail_url: string;
  thumbnail_local: string;
  bpm?: number;
  key?: string;
  youtube_id: string;
  source_url: string;
  original_file: string;
  vocals_file: string;
  instrumental_file: string;
  lyrics_file: string;
  pitch_file: string;
  status: SongStatus;
  created_at: string;
  updated_at: string;
  play_count: number;
  last_played: string | null;
  is_favorite: boolean;
  tags: string[];
  processing_error: string;
  lyrics_offset_ms: number | null; // this song's lyric timing fix, null = use Settings
  key_shift: number; // semitones the backing track is transposed
}

// ─── Lyrics ───────────────────────────────────────────────────────────────────
export interface LyricsWord {
  word: string;
  start: number;
  end: number;
  score: number;
}

export interface LyricsLine {
  text: string;
  start: number;
  end: number;
  words: LyricsWord[];
  /** Duet part: 1 = voice 1 (blue), 2 = voice 2 (red), 3 = both together */
  part?: 1 | 2 | 3;
}

export interface LyricsData {
  song_id: string;
  lines: LyricsLine[];
  language: string;
  source: 'lrclib' | 'lrclib-aligned' | 'whisper' | 'manual' | 'manual-lrc' | 'none';
  match_ratio?: number | null;
  /** duet: names of voice 1 and voice 2 */
  parts?: { 1: string; 2: string } | null;
}

// ─── Pitch ────────────────────────────────────────────────────────────────────
export interface PitchFrame {
  time: number;
  frequency: number;
  confidence: number;
  midi?: number;
  note?: string;
}

export interface PitchReference {
  frames: PitchFrame[];
  method: 'crepe' | 'pyin';
}

// ─── Profile ──────────────────────────────────────────────────────────────────
export interface Profile {
  id: string;
  name: string;
  avatar_url: string;
  color: string;
  created_at: string;
  total_score: number;
  songs_sung: number;
  best_grade: string;
  level: number;
  xp: number;
}

// ─── Score ────────────────────────────────────────────────────────────────────
export type Grade = 'S' | 'A' | 'B' | 'C' | 'D' | 'F';

export interface SongScore {
  id: string;
  song_id: string;
  profile_id: string;
  total_score: number;
  accuracy: number;
  max_combo: number;
  grade: Grade;
  played_at: string;
  duration: number;
  // joined
  profile_name?: string;
  profile_color?: string;
  avatar_url?: string;
  title?: string;
  artist?: string;
}

export interface LiveScoreState {
  total: number;
  combo: number;
  maxCombo: number;
  accuracy: number; // the blended result, 0-1
  pitchAccuracy: number; // pitch quality so far, averaged over the take
  recentAvg: number;
  // the three things the grade is made of
  pitchQuality: number; // how close to the note, in your own key
  contour: number; // did your melody follow the song's
  effort: number; // did you sing when the song asked for singing
  grade: string; // decided by the scorer, never recomputed here
}

// ─── Queue ────────────────────────────────────────────────────────────────────
export interface QueueItem {
  id: string;
  song_id: string;
  profile_id: string;
  position: number;
  status: 'waiting' | 'sung' | 'removed';
  added_at: string;
  // joined
  title?: string;
  artist?: string;
  thumbnail_local?: string;
  duration?: number;
  song_status?: SongStatus;
  profile_name?: string;
  profile_color?: string;
}

// ─── Playlist ─────────────────────────────────────────────────────────────────
export interface Playlist {
  id: string;
  name: string;
  description: string;
  cover_url: string;
  profile_id: string;
  created_at: string;
  is_system: boolean;
}

// ─── Settings ─────────────────────────────────────────────────────────────────
export interface AppSettings {
  scoring_enabled: boolean;
  lyrics_size: 'normal' | 'grande' | 'enorme';
  note_highway: boolean;
  high_contrast: boolean;
  /** measured round trip speaker → microphone, subtracted when scoring */
  mic_latency_ms: number;
  microphone_device: string;
  microphone_gain: number;
  audio_latency_ms: number;
  fullscreen_default: boolean;
  ai_model_whisper: 'tiny' | 'base' | 'small' | 'medium' | 'large-v3';
  ai_model_demucs: 'htdemucs' | 'htdemucs_ft' | 'mdx' | 'mdx_extra';
  lyrics_source_priority: string[];
  remote_enabled: boolean;
}

// ─── Library Stats ────────────────────────────────────────────────────────────
export interface LibraryStats {
  total: number;
  ready: number;
  processing: number;
  error: number;
  genres: Array<{ genre: string; count: number }>;
  artists: Array<{ artist: string; count: number }>;
  recentlyPlayed: Song[];
  recentlyAdded: Song[];
  favorites: Song[];
  mostPlayed: Song[];
}

// ─── API responses ────────────────────────────────────────────────────────────
export interface PaginatedSongs {
  songs: Song[];
  total: number;
  limit: number;
  offset: number;
}

export interface ProcessingEvent {
  songId: string;
  status: string;
  message: string;
  progress: number;
}

// ─── Leaderboard ─────────────────────────────────────────────────────────────
export interface LeaderboardEntry extends Profile {
  distinct_songs: number; // different songs with at least one take
  avg_accuracy: number; // average of the best take per song, 0-1
  best_combo: number;
  qualified: boolean; // sang enough songs to be placed
  min_songs: number;
}
