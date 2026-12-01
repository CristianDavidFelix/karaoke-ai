import { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight } from 'lucide-react';

import { api } from '@/utils/api';
import { usePlaybackStore } from '@/stores/playbackStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useSocketStore } from '@/stores/socketStore';
import { referenceFreqAt, scorableLineRatio, voicedShareIn } from '@/utils/pitch';
import { trimLongLines } from '@/utils/lyrics';
import { useAudio } from '@/hooks/useAudio';
import { usePitchDetection } from '@/hooks/usePitchDetection';
import { usePlayerKeyboard } from '@/hooks/useKeyboard';

import { LyricsDisplay } from '@/components/player/LyricsDisplay';
import { PlayerControls } from '@/components/player/PlayerControls';
import { AudioVisualizer } from '@/components/player/AudioVisualizer';
import { ScoreHUD } from '@/components/scoring/ScoreHUD';
import { NoteHighway } from '@/components/scoring/NoteHighway';
import { ComboAnimation } from '@/components/scoring/ComboAnimation';
import { PostSongModal } from '@/components/scoring/PostSongModal';
import { TurnIntro } from '@/components/player/TurnIntro';
import { DuetResultModal, type DuetPlayerResult } from '@/components/scoring/DuetResultModal';
import { PART_COLORS } from '@/components/player/LyricsDisplay';
import { partAt, hasParts } from '@/utils/duet';
import type { PitchDetectionEngine } from '@/hooks/usePitchDetection';

import type { Song, LyricsLine, PitchReference, QueueItem, Profile, LiveScoreState } from '@/types';

export function PlayerPage() {
  const { songId } = useParams<{ songId: string }>();
  const navigate = useNavigate();
  // set when this song was started from the queue: it says who is singing
  const [searchParams] = useSearchParams();
  const queueId = searchParams.get('queue');

  const {
    setCurrentSong,
    setPosition,
    setDuration,
    setPlaying,
    volume,
    setVolume,
    muted,
    toggleMute,
    vocalsMuted,
    toggleVocals,
    lyrics,
    setLyrics,
    currentLineIndex,
    currentWordIndex,
    setCurrentLine,
    profileId,
    duet: duetConfig,
  } = usePlaybackStore();
  // two singers at once; only when opened from the duet setup
  const duet = searchParams.get('duet') && duetConfig ? duetConfig : null;
  const duetRef = useRef(duet);
  duetRef.current = duet;
  const linesRef = useRef<LyricsLine[]>([]);

  const { settings } = useSettingsStore();

  const [pitchRef, setPitchRef] = useState<PitchReference | null>(null);
  const [showPost, setShowPost] = useState(false);
  const [showControls, setShowControls] = useState(true);
  const [finalScore, setFinalScore] = useState<Record<string, unknown> | null>(null);
  const [duetResult, setDuetResult] = useState<{
    players: [DuetPlayerResult, DuetPlayerResult];
    notSaved?: string;
  } | null>(null);
  const controlTimerRef = useRef<ReturnType<typeof setTimeout>>();

  const { data: song } = useQuery<Song>({
    queryKey: ['song', songId],
    queryFn: () => api.get(`/api/songs/${songId}`).then((r) => r.data),
    enabled: !!songId,
  });

  // Transposed songs play the backing track rendered in their key. The URL
  // waits for the song record, or the original key would start first.
  const keyShift = song?.key_shift ?? 0;
  const instrumentalUrl = song
    ? `/media/${song.id}/${keyShift ? `instrumental.shift${keyShift > 0 ? '+' : ''}${keyShift}.wav` : 'instrumental.wav'}`
    : '';
  const vocalsUrl = song ? `/media/${song.id}/vocals.wav` : '';

  // ── Pitch reference helper (stable refs to avoid stale closures) ─────────
  const pitchRefData = useRef<PitchReference | null>(null);
  const currentTimeRef = useRef(0);
  // Stretches of the song jumped over. The scorer only judges what it heard,
  // so skipping to the last chorus and singing that well used to earn an A.
  const skippedRef = useRef<Array<[number, number]>>([]);
  function seekTo(t: number) {
    const from = currentTimeRef.current;
    if (t > from) skippedRef.current.push([from, t]);
    audio.seek(t);
    setPosition(t);
  }

  // The singer hears the song late (speakers) and their voice reaches us late
  // (microphone); Settings → Prueba de sonido measures that round trip.
  const getCurrentTime = useCallback(
    () => currentTimeRef.current - (useSettingsStore.getState().settings.mic_latency_ms || 0) / 1000,
    [],
  );
  // In a cooperative duet each singer is only judged on their own lines (and
  // the ones both sing); outside them their scorer sees no reference and
  // skips the moment, as in an instrumental break.
  const refFor = (who: 1 | 2) => (t: number) => {
    const f = referenceFreqAt(pitchRefData.current?.frames, t);
    if (!f || duetRef.current?.mode !== 'coop') return f;
    const p = partAt(linesRef.current, t);
    return p === 0 || p === 3 || p === who ? f : 0;
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const getReferenceFreq = useCallback(refFor(1), []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const getReferenceFreq2 = useCallback(refFor(2), []);

  // ── Pitch / scoring ───────────────────────────────────────────────────────
  // scoreRef is ALWAYS current — safe to read from any closure without staleness
  // Each duet mic is told how loud the other one is, to ignore the partner's
  // voice bleeding into it (see usePitchDetection).
  const engines = useRef<[PitchDetectionEngine | null, PitchDetectionEngine | null]>([null, null]);
  const peerOf = (i: 0 | 1) => ({
    get current() {
      return duetRef.current ? (engines.current[1 - i]?.levelRef.current ?? 0) : 0;
    },
    set current(_v: number) {
      /* read-only view of the partner's level */
    },
  });
  const peerOfA = useMemo(() => peerOf(0), []);
  const peerOfB = useMemo(() => peerOf(1), []);
  const pitch = usePitchDetection(getCurrentTime, getReferenceFreq, peerOfA);
  const pitch2 = usePitchDetection(getCurrentTime, getReferenceFreq2, peerOfB);
  engines.current = [pitch, pitch2];

  const { data: profiles = [] } = useQuery<Profile[]>({
    queryKey: ['profiles'],
    queryFn: () => api.get('/api/profiles').then((r) => r.data),
    enabled: !!duet,
  });
  const nameOf = (id: string) => profiles.find((p) => p.id === id)?.name ?? '…';

  // ── Audio engine ──────────────────────────────────────────────────────────
  const audio = useAudio({
    instrumentalUrl,
    vocalsUrl,
    initialVolume: volume,
    initialLyricsOffsetMs: settings.audio_latency_ms ?? 0,
    onEnded: handleSongEnd, // handleSongEnd defined below via hoisting
    // A ref only: writing the shared store here re-rendered the whole player
    // every animation frame, for a value only the mini player reads, and the
    // mini player is not on screen while singing. It gets the time on exit.
    onTimeUpdate: (t) => {
      currentTimeRef.current = t;
    },
  });
  useEffect(() => () => setPosition(currentTimeRef.current), []);

  // Sync lyrics to lyricsTime (offset-corrected)
  useEffect(() => {
    syncLyricsToTime(audio.lyricsTime);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [audio.lyricsTime, lyrics]);

  function syncLyricsToTime(t: number) {
    if (!lyrics.length) return;
    const li = lyrics.findIndex((l) => t >= l.start && t <= l.end);
    if (li === -1) {
      setCurrentLine(-1, -1);
      return;
    }
    const line = lyrics[li];
    let wi = -1;
    for (let i = line.words.length - 1; i >= 0; i--) {
      if (t >= line.words[i].start) {
        wi = i;
        break;
      }
    }
    setCurrentLine(li, wi);
  }

  // Volume sync
  useEffect(() => {
    audio.setVolume(muted ? 0 : volume);
    // the guide voice is not transposed, so it would clash in a shifted key
    audio.setVocalsVolume(muted || vocalsMuted || keyShift ? 0 : volume * 0.3);
  }, [volume, muted, vocalsMuted, keyShift]);

  // ── Queries ───────────────────────────────────────────────────────────────

  const { data: lyricsData } = useQuery<{ lines: LyricsLine[]; source?: string }>({
    queryKey: ['lyrics', songId],
    queryFn: () => api.get(`/api/media/lyrics/${songId}`).then((r) => r.data),
    enabled: !!songId,
  });

  const { data: pitchData, isFetched: pitchFetched } = useQuery<PitchReference>({
    queryKey: ['pitch-ref', songId],
    queryFn: () => api.get(`/api/media/pitch/${songId}`).then((r) => r.data),
    enabled: !!songId,
  });

  // The queue, kept fresh by the socket's queue:updated invalidation.
  const { data: queueItems } = useQuery<QueueItem[]>({
    queryKey: ['queue'],
    queryFn: () => api.get('/api/queue').then((r) => r.data),
    enabled: !!queueId,
  });
  // Held once found: marking the entry as sung drops it from the list, and the
  // score must still be filed under the person who sang it.
  const queueItemRef = useRef<QueueItem | null>(null);
  if (!queueItemRef.current && queueId) {
    queueItemRef.current = queueItems?.find((i) => i.id === queueId) ?? null;
  }
  const queueItem = queueItemRef.current;
  const singerId = queueItem?.profile_id ?? profileId;
  const nextItem = queueId ? (queueItems?.find((i) => i.id !== queueId) ?? null) : null;

  function goNext() {
    if (nextItem) navigate(`/play/${nextItem.song_id}?queue=${nextItem.id}`, { replace: true });
  }

  // Lyrics timing: this song's own correction if one was saved, else the
  // general one from Settings. The ± buttons used to be forgotten on exit, so
  // a song with late lyrics had to be fixed again every time.
  useEffect(() => {
    if (!song) return;
    audio.setLyricsOffset(song.lyrics_offset_ms ?? settings.audio_latency_ms ?? 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [song?.id, song?.lyrics_offset_ms, settings.audio_latency_ms]);

  const saveOffsetTimer = useRef<ReturnType<typeof setTimeout>>();
  function nudgeLyrics(deltaMs: number) {
    const next = audio.lyricsOffset + deltaMs;
    audio.setLyricsOffset(next);
    clearTimeout(saveOffsetTimer.current);
    saveOffsetTimer.current = setTimeout(() => {
      api.patch(`/api/songs/${songId}`, { lyrics_offset_ms: next }).catch(() => {});
    }, 600);
  }

  // ── Side effects ──────────────────────────────────────────────────────────
  useEffect(() => {
    if (song) {
      setCurrentSong(song);
      setDuration(song.duration);
    }
  }, [song]);
  useEffect(() => {
    if (lyricsData?.lines) setLyrics(trimLongLines(lyricsData.lines));
  }, [lyricsData]);
  linesRef.current = lyrics;
  useEffect(() => {
    if (pitchData && song) {
      // in a transposed key the notes to hit move by the same amount
      const k = 2 ** ((song.key_shift ?? 0) / 12);
      const ref =
        k === 1
          ? pitchData
          : { ...pitchData, frames: pitchData.frames.map((f) => ({ ...f, frequency: f.frequency * k })) };
      setPitchRef(ref);
      pitchRefData.current = ref; // keep ref in sync for getReferenceFreq closure
    }
  }, [pitchData, song?.key_shift]);

  // ── Auto-start ────────────────────────────────────────────────────────────
  // "Start Singing" was already the gesture; nobody should have to press play
  // and the mic button again for every song at a party.
  const autoStarted = useRef(false);
  // A queued song first shows whose turn it is, so the mic can change hands
  const [introDone, setIntroDone] = useState(!queueId);
  useEffect(() => {
    if (autoStarted.current || !audio.ready || !pitchFetched || !introDone) return;
    autoStarted.current = true;
    // mic first, so the opening line is scored; a dead mic still starts the song
    startTake();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [audio.ready, pitchFetched, introDone]);

  // Tell the phones what is on, so guests see the song and who is singing.
  // Cleared when the player closes.
  useEffect(() => {
    if (!song) return;
    api
      .post('/api/playback/state', {
        songId: song.id,
        title: song.title,
        artist: song.artist,
        singer: duet
          ? `${nameOf(duet.players[0].profileId)} y ${nameOf(duet.players[1].profileId)} (${duet.mode === 'versus' ? 'versus' : 'dueto'})`
          : (queueItem?.profile_name ?? null),
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [song?.id, queueItem?.profile_name, profiles.length]);
  useEffect(
    () => () => {
      // names the song it clears, so a late arrival can't blank the next one
      api.post('/api/playback/state', { songId: null, clears: songId }).catch(() => {});
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  /** Start the music, and the scoring too unless it is switched off in Settings. */
  function startTake() {
    const play = () => audio.play().then(() => setPlaying(true));
    if (!settings.scoring_enabled) play();
    else if (duet) Promise.all([pitch.start(duet.players[0].mic), pitch2.start(duet.players[1].mic)]).finally(play);
    else pitch.start().finally(play);
  }

  // ── Song end handler ──────────────────────────────────────────────────────
  // IMPORTANT: reads from pitch.scoreRef (a ref, always current)
  // NOT from pitch.score (React state, can be stale inside onEnded closure)
  function handleSongEnd() {
    setPlaying(false);
    if (queueId) api.post(`/api/queue/${queueId}/done`).catch(() => {});

    // Read the final score from the ref BEFORE calling stop().
    // stop() does not reset scoreRef, so it's safe to read after too,
    // but reading before is cleaner.
    const s = pitch.scoreRef.current;
    const s2 = pitch2.scoreRef.current;

    pitch.stop(); // stop mic + WS — does NOT reset scoreRef
    pitch2.stop();

    const accuracy = s.accuracy; // cumulative average pitch accuracy, 0–1

    // singing that was never played: jumped over, or left when it stopped early
    const songLength = audio.duration || song?.duration || 0;
    const missedShare = voicedShareIn(pitchRefData.current?.frames, [
      ...skippedRef.current,
      [currentTimeRef.current, songLength + 1],
    ]);
    const skippedTooMuch = missedShare > 0.15;

    const notSaved = !settings.scoring_enabled
      ? 'El puntaje está apagado en Ajustes.'
      : pitch.scoringLost || pitch2.scoringLost
        ? 'La conexión con el puntaje se cortó a mitad de la canción, así que esta toma no entra al ranking.'
        : skippedTooMuch
          ? `Se saltó el ${Math.round(missedShare * 100)}% de la parte cantada, así que esta toma no entra al ranking. Cántenla completa para que cuente.`
          : undefined;

    if (duet) {
      const pack = (id: string, x: LiveScoreState): DuetPlayerResult => ({
        profileId: id,
        name: nameOf(id),
        totalScore: Math.round(x.total),
        accuracy: Math.round(x.accuracy * 100),
        maxCombo: x.maxCombo,
        grade: x.grade,
        pitch: Math.round(x.pitchQuality * 100),
        contour: Math.round(x.contour * 100),
        effort: Math.round(x.effort * 100),
      });
      setDuetResult({ players: [pack(duet.players[0].profileId, s), pack(duet.players[1].profileId, s2)], notSaved });
      return;
    }

    setFinalScore({
      totalScore: Math.round(s.total),
      accuracy: Math.round(accuracy * 100),
      maxCombo: s.maxCombo,
      grade: s.grade,
      pitch: Math.round(s.pitchQuality * 100),
      contour: Math.round(s.contour * 100),
      effort: Math.round(s.effort * 100),
      notSaved,
    });

    setShowPost(true);
  }

  // the remote's listeners are registered once, so they read these through refs
  const showPostRef = useRef(false);
  showPostRef.current = showPost;
  const goNextRef = useRef(goNext);
  goNextRef.current = goNext;
  const handleSongEndRef = useRef(handleSongEnd);
  handleSongEndRef.current = handleSongEnd;

  // ── Phone remote ──────────────────────────────────────────────────────────
  // The server rebroadcasts remote:play/pause as playback:play/pause, but
  // nothing ever listened, so the phone buttons did nothing.
  useEffect(() => {
    const socket = useSocketStore.getState().socket;
    if (!socket) return;
    const onRemotePlay = () => {
      audio.play().then(() => setPlaying(true));
    };
    const onRemotePause = () => {
      audio.pause();
      setPlaying(false);
    };
    const onRemoteVolume = (d: { volume?: number }) => {
      if (typeof d?.volume === 'number') setVolume(Math.max(0, Math.min(1, d.volume)));
    };
    // skip ends the song and shows the score; pressed again on the score
    // screen, it starts the next song in the queue
    const onRemoteSkip = () => {
      if (showPostRef.current) {
        goNextRef.current();
        return;
      }
      audio.pause();
      handleSongEndRef.current();
    };

    socket.on('playback:play', onRemotePlay);
    socket.on('playback:pause', onRemotePause);
    socket.on('playback:volume', onRemoteVolume);
    socket.on('playback:skip', onRemoteSkip);
    return () => {
      socket.off('playback:play', onRemotePlay);
      socket.off('playback:pause', onRemotePause);
      socket.off('playback:volume', onRemoteVolume);
      socket.off('playback:skip', onRemoteSkip);
    };
    // every handler only touches stable callbacks, refs and setters
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [audio.play, audio.pause]);

  // ── Controls auto-hide ────────────────────────────────────────────────────
  function resetControlsTimer() {
    setShowControls(true);
    clearTimeout(controlTimerRef.current);
    controlTimerRef.current = setTimeout(() => setShowControls(false), 4000);
  }
  useEffect(() => {
    resetControlsTimer();
    return () => clearTimeout(controlTimerRef.current);
  }, []);

  // ── Keyboard shortcuts ────────────────────────────────────────────────────
  usePlayerKeyboard({
    togglePlay: () => (audio.playing ? (audio.pause(), setPlaying(false)) : audio.play().then(() => setPlaying(true))),
    seekBack: () => {
      seekTo(Math.max(0, audio.currentTime - 5));
    },
    seekForward: () => {
      seekTo(audio.currentTime + 5);
    },
    toggleMic: () => (pitch.enabled ? pitch.stop() : pitch.start()),
    volumeUp: () => setVolume(Math.min(1, volume + 0.05)),
    volumeDown: () => setVolume(Math.max(0, volume - 0.05)),
  });

  const showHighway = settings.note_highway && settings.scoring_enabled;
  // a cooperative duet on a song whose lines say who sings them
  const duetParts = duet?.mode === 'coop' && hasParts(lyrics);

  // A karaoke/instrumental source leaves a silent vocals track, so there is no
  // reference to score against and the singer would just sit on 0 points.
  const noReference = useMemo(
    () => !!pitchRef && lyrics.length > 0 && scorableLineRatio(pitchRef.frames, lyrics) < 0.7,
    [pitchRef, lyrics],
  );

  const thumbSrc = song?.thumbnail_local ? `/media/${songId}/thumbnail.jpg` : song?.thumbnail_url || null;

  // Without this the player mounted on a song whose instrumental/lyrics don't
  // exist yet and just showed a silent black screen.
  if (song && song.status !== 'ready') {
    return (
      <div className="fixed inset-0 bg-surface-950 flex flex-col items-center justify-center gap-4 px-8 text-center">
        <div className="font-display font-bold text-xl text-white">{song.title}</div>
        <p className="font-body text-sm text-white/40 max-w-sm">
          {song.status === 'archived'
            ? 'Esta canción está archivada y ya no tiene audio. Vuelve a agregarla para cantarla.'
            : song.status === 'error'
              ? song.processing_error || 'No se pudo procesar esta canción.'
              : 'Todavía se está procesando: la pista y la letra aún no están listas.'}
        </p>
        <button onClick={() => navigate(`/song/${songId}`)} className="btn-secondary">
          Volver a la canción
        </button>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 bg-surface-950 overflow-hidden flex flex-col select-none"
      onMouseMove={resetControlsTimer}
      onClick={resetControlsTimer}
    >
      {/* Ambient background */}
      <div className="absolute inset-0 z-0">
        {thumbSrc && (
          <img src={thumbSrc} alt="" className="w-full h-full object-cover scale-110 blur-3xl opacity-[0.08]" />
        )}
        <div className="absolute inset-0 bg-surface-950/88" />
      </div>

      {/* Hidden audio elements */}
      <audio ref={audio.instrumentalRef} src={instrumentalUrl || undefined} preload="auto" crossOrigin="anonymous" />
      <audio ref={audio.vocalsRef} src={vocalsUrl || undefined} preload="auto" crossOrigin="anonymous" />

      {/* Score HUD — top left */}
      <div className="absolute top-4 left-4 z-20 max-w-[220px] space-y-2">
        <ScoreHUD
          scoreData={pitch.score}
          micEnabled={pitch.enabled}
          voiceDetected={pitch.voiceDetected}
          {...(duet ? { name: nameOf(duet.players[0].profileId), color: PART_COLORS[1] } : {})}
        />
        {pitch.enabled && pitch.connecting && (
          <div
            className="rounded-xl px-3 py-2 text-xs font-body leading-snug text-white/60"
            style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.12)' }}
          >
            Preparando el puntaje… la IA todavía está arrancando.
          </div>
        )}
        {pitch.scoringLost && (
          <div
            className="rounded-xl px-3 py-2 text-xs font-body leading-snug text-red-300"
            style={{ background: 'rgba(255,60,60,0.10)', border: '1px solid rgba(255,60,60,0.25)' }}
          >
            Se perdió la conexión con el puntaje. Esta toma no se guardará.
          </div>
        )}
        {lyricsData?.source === 'whisper' && showControls && (
          <div
            className="rounded-xl px-3 py-2 text-[11px] font-body leading-snug text-white/45"
            style={{ background: 'rgba(255,255,255,0.05)' }}
          >
            Letra transcrita por la IA. Si está mal, corrígela en la canción → Letra.
          </div>
        )}
        {noReference && (
          <div
            className="rounded-xl px-3 py-2 text-xs font-body leading-snug text-amber-300"
            style={{ background: 'rgba(255,180,0,0.10)', border: '1px solid rgba(255,180,0,0.22)' }}
          >
            Esta pista no tiene voz original con qué comparar: parece una versión karaoke. Puedes cantar, pero no habrá
            puntaje.
          </div>
        )}
      </div>

      {/* Song info — top right */}
      <AnimatePresence>
        {showControls && (
          <motion.div
            className="absolute top-4 right-16 z-20 text-right"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          >
            <div className="font-display font-bold text-white text-lg leading-tight drop-shadow-lg">{song?.title}</div>
            <div className="font-body text-white/50 text-sm">{song?.artist}</div>
            {queueItem?.profile_name && (
              <div className="font-body text-sm mt-1" style={{ color: queueItem.profile_color || '#fff' }}>
                🎤 {queueItem.profile_name}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Lyrics offset nudge — top right corner */}
      <div className="absolute top-4 right-4 z-20 flex flex-col gap-1 items-center">
        <button
          onClick={(e) => {
            e.stopPropagation();
            nudgeLyrics(100);
          }}
          className="w-7 h-7 glass rounded-lg flex items-center justify-center text-white/30 hover:text-white/70 transition-colors"
          title="Letra antes (+100 ms). Se guarda para esta canción."
        >
          <ChevronLeft size={13} />
        </button>
        <span className="text-white/20 text-xs font-mono leading-none">
          {audio.lyricsOffset > 0 ? `+${audio.lyricsOffset}` : audio.lyricsOffset}
        </span>
        <button
          onClick={(e) => {
            e.stopPropagation();
            nudgeLyrics(-100);
          }}
          className="w-7 h-7 glass rounded-lg flex items-center justify-center text-white/30 hover:text-white/70 transition-colors"
          title="Letra después (−100 ms). Se guarda para esta canción."
        >
          <ChevronRight size={13} />
        </button>
      </div>

      {/* Duet: voice 2's score, top right under the song info */}
      {duet && (
        <div className="absolute top-28 right-4 z-20 max-w-[220px]">
          <ScoreHUD
            scoreData={pitch2.score}
            micEnabled={pitch2.enabled}
            voiceDetected={pitch2.voiceDetected}
            name={nameOf(duet.players[1].profileId)}
            color={PART_COLORS[2]}
          />
        </div>
      )}

      {/* Note highway (SingStar style) — top band */}
      {showHighway && pitchRef && (
        <div
          className={`absolute z-10 left-[250px] top-24 h-[24vh] min-h-[140px] ${duet ? 'right-[250px]' : 'right-20'}`}
        >
          <NoteHighway
            frames={pitchRef.frames}
            getTime={getCurrentTime}
            traces={
              duet
                ? [
                    { ref: pitch.traceRef, color: PART_COLORS[1] },
                    { ref: pitch2.traceRef, color: PART_COLORS[2] },
                  ]
                : [{ ref: pitch.traceRef, color: '#22d3ee' }]
            }
            barColor={duetParts ? (t) => PART_COLORS[partAt(linesRef.current, t)] ?? null : undefined}
          />
        </div>
      )}

      {/* Combo animation */}
      <ComboAnimation combo={pitch.score.combo} />

      {/* Lyrics */}
      <div className={`flex-1 flex items-center justify-center z-10 px-20 pb-44 ${showHighway ? 'pt-[30vh]' : ''}`}>
        <LyricsDisplay
          lyrics={lyrics}
          currentLineIndex={currentLineIndex}
          currentWordIndex={currentWordIndex}
          position={audio.lyricsTime}
          size={settings.lyrics_size}
          highContrast={settings.high_contrast}
          partNames={duetParts && duet ? [nameOf(duet.players[0].profileId), nameOf(duet.players[1].profileId)] : null}
        />
      </div>

      {/* Visualizer */}
      <div className="absolute bottom-28 left-0 right-0 h-14 z-10 px-8">
        <AudioVisualizer playing={audio.playing} audioRef={audio.instrumentalRef} />
      </div>

      {/* Controls bar */}
      <AnimatePresence>
        {showControls && (
          <motion.div
            className="absolute bottom-0 left-0 right-0 z-20 p-4"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 20 }}
            transition={{ duration: 0.3 }}
          >
            <PlayerControls
              playing={audio.playing}
              position={audio.currentTime}
              duration={audio.duration}
              volume={volume}
              muted={muted}
              vocalsMuted={vocalsMuted}
              micEnabled={pitch.enabled}
              onPlayPause={() =>
                audio.playing ? (audio.pause(), setPlaying(false)) : audio.play().then(() => setPlaying(true))
              }
              onSeek={seekTo}
              onVolumeChange={setVolume}
              onToggleMute={toggleMute}
              onToggleVocals={toggleVocals}
              onToggleMic={() => (pitch.enabled ? pitch.stop() : pitch.start(duet?.players[0].mic))}
              onBack={() => {
                pitch.stop();
                pitch2.stop();
                navigate(-1);
              }}
            />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Whose turn it is (queue) */}
      <AnimatePresence>
        {!introDone && song && (
          <TurnIntro
            singer={queueItem?.profile_name}
            color={queueItem?.profile_color}
            title={song.title}
            artist={song.artist}
            onStart={() => setIntroDone(true)}
          />
        )}
      </AnimatePresence>

      {/* Duet results */}
      <AnimatePresence>
        {duetResult && duet && song && (
          <DuetResultModal
            song={song}
            mode={duet.mode}
            players={duetResult.players}
            notSaved={duetResult.notSaved}
            onClose={() => {
              setDuetResult(null);
              navigate(`/song/${songId}`);
            }}
            onPlayAgain={() => {
              setDuetResult(null);
              pitch.resetScore();
              pitch2.resetScore();
              skippedRef.current = [];
              audio.seek(0);
              startTake();
            }}
          />
        )}
      </AnimatePresence>

      {/* Post-song modal */}
      <AnimatePresence>
        {showPost && finalScore && song && (
          <PostSongModal
            song={song}
            score={
              finalScore as unknown as {
                totalScore: number;
                accuracy: number;
                maxCombo: number;
                grade: string;
                pitch: number;
                contour: number;
                effort: number;
                notSaved?: string;
              }
            }
            profileId={singerId}
            next={
              nextItem
                ? {
                    label: `${nextItem.title ?? 'Siguiente canción'}${nextItem.profile_name ? ' · ' + nextItem.profile_name : ''}`,
                    onGo: goNext,
                  }
                : undefined
            }
            onClose={() => {
              setShowPost(false);
              navigate(queueId ? '/queue' : `/song/${songId}`);
            }}
            onPlayAgain={() => {
              setShowPost(false);
              pitch.resetScore();
              skippedRef.current = [];
              audio.seek(0);
              // the mic and the scorer were shut down when the song ended; without
              // restarting them the second take played but scored nothing
              startTake();
            }}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
