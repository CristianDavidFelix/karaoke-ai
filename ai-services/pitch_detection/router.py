"""
Real-time pitch detection and scoring service.
Uses CREPE and librosa for accurate pitch tracking.
"""

import asyncio
import logging
import math
import os
import statistics
import struct
import time
from collections import deque
from pathlib import Path
from typing import Optional

import librosa
import numpy as np
from fastapi import APIRouter, HTTPException, WebSocket, WebSocketDisconnect
from pydantic import BaseModel

logger = logging.getLogger(__name__)
router = APIRouter()

LIBRARY_DIR = Path(os.environ.get("LIBRARY_DIR", Path.home() / ".karaoke-ai" / "library"))

# Frame settings for real-time processing
SAMPLE_RATE = 16000
FRAME_SIZE = 1024
HOP_SIZE = 256
CHUNK_MS = 50  # Process 50ms chunks

# Live detection range and voicing gate (see _detect_pitch_frame)
PITCH_FMIN = 65.4  # C2
PITCH_FMAX = 1046.5  # C6
MIN_PERIODICITY = 0.30

# Level below which a chunk is not singing. Measured with speakers playing at
# karaoke volume and nobody singing: the backing track reached the microphone at
# 0.0008 RMS while the singer sat at 0.0388 — 48x louder. The old floor of 0.001
# let that bleed through, and since each chunk is normalized before analysis it
# got amplified to full scale and scored as wrong notes: 9.5% accuracy from an
# empty room. These bounds stay well clear of both.
SILENCE_FLOOR = 0.005
SILENCE_CEILING = 0.02


# Thresholds calibrated with the bench: a flawless take lands at ~0.90, so S has
# to sit below that or nobody would ever reach it.
GRADE_THRESHOLDS = [(0.85, "S"), (0.72, "A"), (0.58, "B"), (0.45, "C"), (0.30, "D")]


def grade_for(accuracy: float) -> str:
    for threshold, letter in GRADE_THRESHOLDS:
        if accuracy >= threshold:
            return letter
    return "F"


class PitchFrame(BaseModel):
    time: float
    frequency: float
    confidence: float
    midi_note: Optional[float] = None
    note_name: Optional[str] = None


class ScoreFrame(BaseModel):
    time: float
    pitch_accuracy: float  # 0-1
    timing_accuracy: float  # 0-1
    combo: int
    score_delta: float
    total_score: float


@router.get("/reference/{song_id}")
async def get_reference_pitch(song_id: str, refresh: bool = False):
    """Reference melody of a song, computed from its vocals on first use.

    refresh=true recomputes a curve made by an older method. The new curve is
    computed first and the old one kept beside it as
    pitch_reference.<method>.json, so a failed refresh never leaves the song
    without scoring.
    """
    import json

    song_dir = LIBRARY_DIR / song_id
    pitch_path = song_dir / "pitch_reference.json"

    old_method = None
    if pitch_path.exists():
        with open(pitch_path, encoding="utf-8") as f:
            current = json.load(f)
        old_method = current.get("method", "old")
        if not refresh or old_method == REFERENCE_METHOD:
            return current

    vocals_path = song_dir / "vocals.wav"
    if not vocals_path.exists():
        # a 200 with an error body made the caller believe it had succeeded
        raise HTTPException(status_code=404, detail="Vocals track not found. Run separation first.")

    loop = asyncio.get_event_loop()
    result = await loop.run_in_executor(None, _compute_reference_pitch, str(vocals_path))

    if old_method:
        os.replace(pitch_path, song_dir / f"pitch_reference.{old_method}.json")
    # temp file + rename: a half-written JSON would break scoring for this song
    tmp = pitch_path.with_suffix(".partial.json")
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(result, f)
    os.replace(tmp, pitch_path)
    return result


# Per-frame trace of one sung song, overwritten each session. Small (a few
# hundred KB) and the only way to see what the scorer actually received.
SCORING_DIR = Path(os.environ.get("LOG_DIR") or (Path.home() / ".karaoke-ai" / "logs"))


@router.websocket("/ws/live")
async def live_pitch_websocket(websocket: WebSocket):
    """WebSocket endpoint for real-time pitch detection during singing."""
    await websocket.accept()
    logger.info("Live pitch detection WebSocket connected")

    scorer = RealtimeScorer()
    # Rolling view of the room, so a quiet microphone or a phone held at arm's
    # length calibrates itself instead of scoring nothing all night.
    recent_levels: deque = deque(maxlen=200)  # ~25 s

    trace = None
    try:
        SCORING_DIR.mkdir(parents=True, exist_ok=True)
        # one file per take, so an earlier one is never lost
        trace_path = SCORING_DIR / f"scoring-{int(time.time())}.csv"
        trace = open(trace_path, "w", encoding="utf-8", buffering=1)  # line buffered
        trace.write(
            "wall_s,song_time,lag_s,rms,periodicity,detected_hz,n_ref,best_ref_hz,semitones,pitch_acc,accuracy\n"
        )
    except Exception as e:
        logger.warning(f"Could not open scoring trace: {e}")
    wall0 = time.monotonic()
    song0 = None

    try:
        while True:
            # Receive audio chunk as binary
            data = await websocket.receive_bytes()

            # Header: [song_time f32][n f32][n expected freqs][audio f32[]].
            # The browser sends several candidate reference pitches covering the
            # moments just before song_time: the captured chunk is 128 ms of
            # audio labelled with the time it was *dispatched*, and a singer
            # trails the backing track, so a single reference lands on the wrong
            # note most of the time.
            if len(data) < 8:
                continue

            song_time = struct.unpack_from("<f", data, 0)[0]
            n_expected = struct.unpack_from("<I", data, 4)[0]
            if n_expected > 64:
                continue
            head = 8 + 4 * n_expected
            if len(data) < head:
                continue
            expected_freqs = struct.unpack_from(f"<{n_expected}f", data, 8) if n_expected else ()

            audio_bytes = data[head:]
            if len(audio_bytes) < 4:
                continue

            audio_data = np.frombuffer(audio_bytes, dtype=np.float32)

            # Is anyone actually singing into this microphone?
            max_val = float(np.max(np.abs(audio_data)))
            recent_levels.append(max_val)
            if len(recent_levels) >= 20:
                floor = sorted(recent_levels)[len(recent_levels) // 10]
                gate = min(max(SILENCE_FLOOR, floor * 4), SILENCE_CEILING)
            else:
                gate = SILENCE_FLOOR
            if max_val < gate:
                # Silence or just background hiss, treat as no pitch
                pitch_result = {"frequency": 0.0, "confidence": 0.0, "midi": None}
            else:
                # Normalize audio to help pitch detection recognize quiet voices
                audio_data = audio_data / max_val
                # Detect pitch
                pitch_result = _detect_pitch_frame(audio_data, SAMPLE_RATE)

            # Score this frame
            score_frame = scorer.score_frame(
                song_time=song_time,
                detected_freq=pitch_result["frequency"],
                confidence=pitch_result["confidence"],
                expected_freqs=expected_freqs,
            )

            if trace is not None:
                if song0 is None:
                    song0 = song_time
                cands = [f for f in expected_freqs if f > 60]
                best = (
                    min(cands, key=lambda f: RealtimeScorer._distance(pitch_result["frequency"], f))
                    if cands and pitch_result["frequency"] > 60
                    else (cands[0] if cands else 0.0)
                )
                semis = (
                    RealtimeScorer._distance(pitch_result["frequency"], best)
                    if cands and pitch_result["frequency"] > 60 and best > 60
                    else -1.0
                )
                wall = time.monotonic() - wall0
                trace.write(
                    f"{wall:.3f},{song_time:.3f},{wall - (song_time - song0):.3f},"
                    f"{float(max_val):.5f},{pitch_result.get('confidence', 0):.3f},"
                    f"{pitch_result['frequency']:.1f},{len(cands)},{best:.1f},"
                    f"{semis:.2f},{score_frame['pitch_accuracy']:.3f},{score_frame['accuracy']:.3f}\n"
                )

            # Send back score
            response = {
                "pitch": pitch_result,
                "score": score_frame,
            }

            await websocket.send_json(response)

    except WebSocketDisconnect:
        logger.info("Live pitch WebSocket disconnected")
    except Exception as e:
        logger.error(f"WebSocket error: {e}", exc_info=True)
    finally:
        if trace is not None:
            try:
                trace.close()
                logger.info(f"Scoring trace written to {trace_path}")
            except Exception:
                pass


# Bumped whenever the reference changes, so stored curves can be recomputed.
REFERENCE_METHOD = "torchcrepe-tiny"
REF_HOP = 160  # 10 ms at 16 kHz
REF_VOICED = 0.3  # periodicity above which a frame counts as sung


def _compute_reference_pitch(vocals_path: str) -> dict:
    """The song's melody, from the separated vocals.

    torchcrepe (CREPE on the PyTorch that Demucs already needs) instead of
    pyin. pyin threw away processed or high voices as "not singing": on
    "Esto es eso" the English hook had a reference on 24% of its length, so 2
    of every 3 seconds sung there scored nothing. torchcrepe tiny covered 68%
    with the same Spanish accuracy, in ~40 s per song on a CPU. The old
    `crepe` package never ran here: it needs TensorFlow.
    """
    try:
        import torch
        import torchcrepe
    except ImportError:
        logger.warning("torchcrepe is not installed (pip install torchcrepe) - using pyin")
        return _compute_pyin_pitch(vocals_path)

    y, sr = librosa.load(vocals_path, sr=SAMPLE_RATE, mono=True)
    audio = torch.tensor(y)[None]
    device = "cuda" if torch.cuda.is_available() else "cpu"
    pitch, periodicity = torchcrepe.predict(
        audio,
        sr,
        REF_HOP,
        50.0,
        1100.0,
        "tiny",
        batch_size=1024,
        device=device,
        return_periodicity=True,
    )
    periodicity = torchcrepe.filter.median(periodicity, 3)
    # Demucs leaves faint bleed in the vocal stem; below -60 dB is not singing
    periodicity = torchcrepe.threshold.Silence(-60.0)(periodicity, audio, sr, REF_HOP)
    pitch = torchcrepe.filter.mean(pitch, 3)

    frames = []
    for i, (f, c) in enumerate(zip(pitch[0].tolist(), periodicity[0].tolist())):
        t = round(i * REF_HOP / sr, 3)
        if c > REF_VOICED and f > 60:
            midi = float(librosa.hz_to_midi(f))
            frames.append(
                {
                    "time": t,
                    "frequency": round(f, 2),
                    "confidence": round(c, 3),
                    "midi": round(midi, 2),
                    "note": librosa.midi_to_note(round(midi)),
                }
            )
        else:
            frames.append({"time": t, "frequency": 0.0, "confidence": round(c, 3), "midi": None, "note": None})
    return {"frames": frames, "method": REFERENCE_METHOD}


def _compute_pyin_pitch(vocals_path: str) -> dict:
    """Fallback pitch detection using librosa pyin."""
    y, sr = librosa.load(vocals_path, sr=SAMPLE_RATE, mono=True)

    f0, voiced_flag, voiced_probs = librosa.pyin(
        y,
        fmin=librosa.note_to_hz("C2"),
        fmax=librosa.note_to_hz("C7"),
        sr=sr,
        hop_length=HOP_SIZE,
    )

    times = librosa.frames_to_time(np.arange(len(f0)), sr=sr, hop_length=HOP_SIZE)

    frames = []
    for t, f, v, prob in zip(times, f0, voiced_flag, voiced_probs):
        if v and not np.isnan(f):
            midi = float(librosa.hz_to_midi(f))
            note = librosa.midi_to_note(round(midi))
            frames.append(
                {
                    "time": round(float(t), 3),
                    "frequency": round(float(f), 2),
                    "confidence": round(float(prob), 3),
                    "midi": round(midi, 2),
                    "note": note,
                }
            )
        else:
            frames.append(
                {
                    "time": round(float(t), 3),
                    "frequency": 0.0,
                    "confidence": 0.0,
                    "midi": None,
                    "note": None,
                }
            )

    return {"frames": frames, "method": "pyin"}


def _periodicity(audio: np.ndarray) -> float:
    """How periodic this chunk is, 0-1. Stands in for a voicing decision.

    yin always returns some frequency, even for silence or room noise, so the
    normalized autocorrelation peak is what separates a sung note from noise.
    """
    a = audio - float(np.mean(audio))
    n = len(a)
    spec = np.fft.rfft(a, 2 * n)
    ac = np.fft.irfft(spec * np.conj(spec))[:n]
    if ac[0] <= 0:
        return 0.0
    ac = ac / ac[0]
    lo = int(SAMPLE_RATE / PITCH_FMAX)
    hi = min(int(SAMPLE_RATE / PITCH_FMIN), n - 1)
    return float(ac[lo:hi].max()) if hi > lo else 0.0


def _detect_pitch_frame(audio: np.ndarray, sr: int) -> dict:
    """Detect the pitch of one captured chunk.

    librosa.pyin took ~170 ms for every 128 ms chunk on a normal laptop, so the
    scorer fell further behind the song with every frame and ended up comparing
    the singer against a part of the song that had already gone by. librosa.yin
    is ~100x faster and, measured against the reference curves of real songs,
    slightly more accurate (92.7% vs 90.9% of chunks within one semitone).
    """
    silent = {"frequency": 0.0, "confidence": 0.0, "midi": None, "note": None}
    if len(audio) < 512:
        return silent

    try:
        audio = audio.astype(np.float32)
        confidence = _periodicity(audio)
        if confidence < MIN_PERIODICITY:
            return {**silent, "confidence": round(confidence, 3)}

        f0 = librosa.yin(
            audio,
            fmin=PITCH_FMIN,
            fmax=PITCH_FMAX,
            sr=sr,
            frame_length=min(2048, len(audio)),
            hop_length=512,
        )
        f = float(np.nanmedian(f0))
        if not np.isfinite(f) or f <= 60:
            return {**silent, "confidence": round(confidence, 3)}

        midi = float(librosa.hz_to_midi(f))
        return {
            "frequency": round(f, 2),
            "confidence": round(confidence, 3),
            "midi": round(midi, 2),
            "note": librosa.midi_to_note(round(midi)),
        }
    except Exception:
        return silent


def _fold(semitones: float) -> float:
    """Into -6..+6: the same step whether sung up or down an octave."""
    return (semitones + 6) % 12 - 6


class RealtimeScorer:
    """Scores a karaoke performance on three axes instead of one.

    Measuring pitch alone against the master recording gave an F to anyone who
    is not a professional, which is useless for a party. Commercial systems
    (DAM's 精密採点, Performous) all blend several components, and Performous
    states outright that a perfect score is practically unreachable.

    - ENTREGA  (effort): did you actually sing, at the moments the song asks
      for singing? This is what separates giving it your all from mumbling,
      staying quiet, or coming in at the wrong time.
    - MELODIA  (contour): does your pitch rise and fall with the tune? Someone
      talking through the song scores ~0 here however loud they are; it is
      offset- and octave-independent, so your own register is fine.
    - AFINACION (pitch): how close to the note, judged in YOUR key. A singer
      who is consistently a tone low is singing in their range, not failing.
    """

    # Performous awards full credit for the correct semitone; partial credit
    # fades out from there.
    PITCH_FULL_CREDIT = 0.5
    PITCH_ZERO_CREDIT = 2.5
    # How far the singer's own key may sit from the recording before it stops
    # being forgiven. Measured on a real amateur take: -1.46 semitones.
    MAX_KEY_OFFSET = 3.0
    KEY_STEP = 0.02  # online median tracker, converges in ~15 s

    MIN_CONFIDENCE = 0.30

    # Frames of running median applied to both melodies before correlating
    # them. Live pitch detection jumps an octave on 24-65% of frames (measured
    # across 7 real takes), and that jitter dragged the correlation to ~0 even
    # for takes that clearly followed the tune. 9 frames is ~1.1 s: on the same
    # 7 takes the good ones rose (0.18 -> 0.38, 0.29 -> 0.40, 0.42 -> 0.62)
    # while the two weak ones stayed at or below zero, so it sharpens the
    # measurement instead of handing out points.
    CONTOUR_SMOOTH = 9

    # How you sang, when you sang.
    WEIGHT_PITCH = 0.65
    WEIGHT_CONTOUR = 0.35
    # Singing through about three quarters of the song's notes counts as giving
    # it everything; the original recording itself only reaches 89%, because
    # breaths and consonants have no pitch to detect.
    FULL_EFFORT = 0.75
    # Showing up and singing at the right moments is worth something on its own,
    # even when every note is wrong. Without it a party game only ever says F.
    PARTICIPATION_FLOOR = 0.15

    def __init__(self):
        self.total_score = 0.0
        self.combo = 0
        self.max_combo = 0
        self.frames_total = 0  # frames where the song expects singing
        self.frames_voiced = 0  # ...and the singer produced a note
        self.frames_hit = 0
        self.pitch_sum = 0.0
        self.key_offset = 0.0
        self._recent_accuracy = []
        # the two melodies in semitones, for the contour correlation
        self._sung = []
        self._written = []
        self._times = []
        self._contour_value = 0.0
        self._contour_len = -1
        self._sung_window: deque = deque(maxlen=self.CONTOUR_SMOOTH)
        self._written_window: deque = deque(maxlen=self.CONTOUR_SMOOTH)

    # ── the three components ────────────────────────────────────────────────
    @property
    def effort(self) -> float:
        return self.frames_voiced / self.frames_total if self.frames_total else 0.0

    @property
    def pitch(self) -> float:
        """Pitch quality while actually singing (silence is counted by effort)."""
        return self.pitch_sum / self.frames_voiced if self.frames_voiced else 0.0

    # Recomputing the correlation sorts and sums the whole song so far, and it
    # was done on every frame: ~1900 values, 8 times a second, by the end.
    CONTOUR_EVERY = 8

    @property
    def contour(self) -> float:
        n = len(self._sung)
        if n - self._contour_len >= self.CONTOUR_EVERY or n < 60:
            self._contour_value = self._compute_contour()
            self._contour_len = n
        return self._contour_value

    # How far apart (in voiced frames, ~1.5 s) the two notes of a "movement"
    # are, and the longest wall-clock span that still counts as one phrase.
    CONTOUR_LAG = 12
    CONTOUR_MAX_SPAN = CONTOUR_LAG * 0.128 + 1.3

    def _compute_contour(self) -> float:
        """Did your voice move with the tune, 0-1.

        Correlates movements, not positions: how far you went up or down over
        ~1.5 s against how far the song did, each folded to within an octave.
        Positions were folded onto one octave per track, which scrambled any
        song whose register changes by an octave between sections: "Vuelve"
        scored -0.18 for a take that followed it (+0.28 measured this way).
        Movements don't care about register, octave or detector octave jumps,
        and a monotone talker still scores ~0.
        """
        lag, n = self.CONTOUR_LAG, len(self._sung)
        xs, ys = [], []
        for i in range(lag, n):
            if self._times[i] - self._times[i - lag] > self.CONTOUR_MAX_SPAN:
                continue  # the two notes belong to different phrases
            xs.append(_fold(self._sung[i] - self._sung[i - lag]))
            ys.append(_fold(self._written[i] - self._written[i - lag]))
        if len(xs) < 20:
            return 0.0
        m = len(xs)
        sx, sy = sum(xs), sum(ys)
        num = m * sum(i * j for i, j in zip(xs, ys)) - sx * sy
        den = math.sqrt(max(m * sum(i * i for i in xs) - sx**2, 0.0)) * math.sqrt(
            max(m * sum(j * j for j in ys) - sy**2, 0.0)
        )
        if den <= 0:
            return 0.0
        return max(0.0, min(1.0, num / den))

    @property
    def quality(self) -> float:
        """How well it was sung, judged only on the moments singing happened."""
        return self.WEIGHT_PITCH * self.pitch + self.WEIGHT_CONTOUR * self.contour

    @property
    def accuracy(self) -> float:
        """Final 0-1 result.

        Effort MULTIPLIES quality rather than adding to it. Added, singing ten
        perfect seconds and then stopping beat singing the whole song badly,
        which is the opposite of what a karaoke night should reward.
        """
        if not self.frames_total:
            return 0.0
        participation = min(1.0, self.effort / self.FULL_EFFORT)
        return participation * (self.PARTICIPATION_FLOOR + (1 - self.PARTICIPATION_FLOOR) * self.quality)

    # ── helpers ─────────────────────────────────────────────────────────────
    @staticmethod
    def _signed_distance(detected: float, expected: float) -> float:
        """Semitones from expected to detected, folded into the nearest octave."""
        s = 12 * math.log2(detected / expected)
        while s > 6:
            s -= 12
        while s < -6:
            s += 12
        return s

    @staticmethod
    def _distance(detected: float, expected: float) -> float:
        return abs(RealtimeScorer._signed_distance(detected, expected))

    def score_frame(self, song_time: float, detected_freq: float, confidence: float, expected_freqs) -> dict:
        candidates = [f for f in expected_freqs if f > 60]

        # Instrumental break: skip the frame entirely so neither the score nor
        # the combo drifts upward on silence.
        if not candidates:
            return self._frame_result(song_time, 0.0, 0.0)

        self.frames_total += 1

        if detected_freq <= 60 or confidence < self.MIN_CONFIDENCE:
            self.combo = 0
            self._push_recent(0.0)
            return self._frame_result(song_time, 0.0, 0.0)

        self.frames_voiced += 1

        # closest candidate absorbs the capture delay and the singer's lag
        reference = min(candidates, key=lambda f: self._distance(detected_freq, f))
        signed = self._signed_distance(detected_freq, reference)

        # Track the key the singer is actually in (online median), bounded so a
        # genuinely wrong note cannot be absorbed.
        self.key_offset += self.KEY_STEP * (1 if signed > self.key_offset else -1)
        self.key_offset = max(-self.MAX_KEY_OFFSET, min(self.MAX_KEY_OFFSET, self.key_offset))

        error = abs(signed - self.key_offset)
        if error <= self.PITCH_FULL_CREDIT:
            pitch_accuracy = 1.0
        else:
            span = self.PITCH_ZERO_CREDIT - self.PITCH_FULL_CREDIT
            pitch_accuracy = max(0.0, 1.0 - (error - self.PITCH_FULL_CREDIT) / span)
        self.pitch_sum += pitch_accuracy

        # contour: the melody as written vs the melody as sung, in semitones,
        # each smoothed by a running median (see CONTOUR_SMOOTH)
        self._sung_window.append(12 * math.log2(detected_freq / 440.0))
        self._written_window.append(12 * math.log2(reference / 440.0))
        self._sung.append(statistics.median(self._sung_window))
        self._written.append(statistics.median(self._written_window))
        self._times.append(song_time)

        if pitch_accuracy > 0.6:
            self.combo += 1
            self.max_combo = max(self.max_combo, self.combo)
            self.frames_hit += 1
        else:
            self.combo = 0

        combo_multiplier = min(1.0 + self.combo * 0.02, 4.0)
        score_delta = pitch_accuracy * combo_multiplier * 10
        self.total_score += score_delta
        self._push_recent(pitch_accuracy)
        return self._frame_result(song_time, pitch_accuracy, score_delta)

    def _push_recent(self, value: float) -> None:
        self._recent_accuracy.append(value)
        if len(self._recent_accuracy) > 50:
            self._recent_accuracy.pop(0)

    def _frame_result(self, song_time: float, pitch_accuracy: float, score_delta: float) -> dict:
        return {
            "time": round(song_time, 3),
            "pitch_accuracy": round(pitch_accuracy, 3),
            "timing_accuracy": 1.0,
            "combo": self.combo,
            "score_delta": round(score_delta, 2),
            "total_score": round(self.total_score, 2),
            "accuracy": round(self.accuracy, 3),
            # the only place grades are decided; the app shows this as is
            "grade": grade_for(self.accuracy),
            "quality": round(self.quality, 3),
            "effort": round(self.effort, 3),
            "contour": round(self.contour, 3),
            "pitch": round(self.pitch, 3),
            "key_offset": round(self.key_offset, 2),
            "recent_avg": round(float(np.mean(self._recent_accuracy)), 3) if self._recent_accuracy else 0.0,
        }

    def get_final_score(self) -> dict:
        """Final performance statistics."""
        accuracy = self.accuracy
        return {
            "total_score": round(self.total_score, 0),
            "accuracy": round(accuracy * 100, 1),
            "pitch": round(self.pitch * 100, 1),
            "contour": round(self.contour * 100, 1),
            "effort": round(self.effort * 100, 1),
            "key_offset": round(self.key_offset, 2),
            "max_combo": self.max_combo,
            "frames_total": self.frames_total,
            "frames_hit": self.frames_hit,
            "grade": grade_for(accuracy),
        }
