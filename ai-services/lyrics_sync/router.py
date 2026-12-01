"""
Lyrics synchronization service.
Uses Whisper for transcription + forced alignment for word-level timestamps.
Also fetches lyrics from online sources when available.
"""

import asyncio
import json
import logging
import os
import re
import uuid
from pathlib import Path
from typing import List, Optional

import requests
from fastapi import APIRouter, BackgroundTasks, HTTPException
from lyrics_sync.align import align, looks_like_lrc
from pydantic import BaseModel
from utils.model_loader import get_or_load_whisper

logger = logging.getLogger(__name__)
router = APIRouter()

LIBRARY_DIR = Path(os.environ.get("LIBRARY_DIR", Path.home() / ".karaoke-ai" / "library"))

_jobs: dict = {}


class LyricsWord(BaseModel):
    word: str
    start: float
    end: float
    score: float = 1.0


class LyricsLine(BaseModel):
    text: str
    start: float
    end: float
    words: List[LyricsWord]
    part: Optional[int] = None  # duet: 1, 2, or 3 for both


class LyricsResult(BaseModel):
    song_id: str
    lines: List[LyricsLine]
    language: str
    source: str  # lrclib | lrclib-aligned | whisper | none | manual-lrc | manual
    # share of the pasted words Whisper recognised, for manual lyrics
    match_ratio: Optional[float] = None
    # duet: names of voice 1 and voice 2, from the section headers
    parts: Optional[dict] = None


class SyncRequest(BaseModel):
    song_id: str
    audio_file: str
    title: Optional[str] = None
    artist: Optional[str] = None
    duration: Optional[float] = None
    whisper_model: Optional[str] = None  # from the app's Settings page
    # Settings -> Lyrics -> Source Priority. Dropping "whisper" from it means
    # no lyrics at all rather than invented ones, which is what you want on a
    # song Whisper mishears (reggaeton, heavy autotune, two voices at once).
    sources: Optional[List[str]] = None


class SyncStatus(BaseModel):
    job_id: str
    status: str
    progress: float
    message: str
    result: Optional[LyricsResult] = None


@router.post("/sync")
async def sync_lyrics(request: SyncRequest, background_tasks: BackgroundTasks):
    """Start lyrics synchronization job."""
    song_dir = LIBRARY_DIR / request.song_id
    lyrics_path = song_dir / "lyrics.json"

    if lyrics_path.exists():
        with open(lyrics_path) as f:
            result = json.load(f)
        return {"cached": True, "result": result}

    job_id = str(uuid.uuid4())
    _jobs[job_id] = SyncStatus(
        job_id=job_id,
        status="pending",
        progress=0.0,
        message="Queued for lyrics sync...",
    )
    background_tasks.add_task(_sync_task, job_id, request)
    return {"job_id": job_id}


class CustomRequest(BaseModel):
    song_id: str
    audio_file: str  # the separated vocals: cleanest signal for timing
    text: str  # LRC, or plain lyrics one sung line per line
    duration: Optional[float] = None
    whisper_model: Optional[str] = None


@router.post("/custom")
async def custom_lyrics(request: CustomRequest, background_tasks: BackgroundTasks):
    """Lyrics the user supplied. LRC is parsed as is; plain text is timed by
    aligning it to what Whisper hears. The result is returned, not written:
    the backend archives the old lyrics only once this one succeeded."""
    if not request.text.strip():
        raise HTTPException(status_code=400, detail="La letra está vacía.")
    job_id = str(uuid.uuid4())
    _jobs[job_id] = SyncStatus(job_id=job_id, status="pending", progress=0.0, message="Preparando la letra...")
    background_tasks.add_task(_custom_task, job_id, request)
    return {"job_id": job_id}


async def _custom_task(job_id: str, request: CustomRequest):
    try:
        _jobs[job_id].status = "processing"
        if looks_like_lrc(request.text):
            lines = _parse_lrc(request.text)
            if not lines:
                raise ValueError("No encontré líneas con tiempo en ese LRC.")
            result = LyricsResult(
                song_id=request.song_id, lines=lines, language="auto", source="manual-lrc", match_ratio=1.0
            )
        else:
            _jobs[job_id].message = "Escuchando la canción para sincronizar tu letra..."
            loop = asyncio.get_event_loop()
            heard, language = await loop.run_in_executor(
                None, _whisper_words, request.audio_file, request.whisper_model, request.text
            )
            raw, ratio, names = align(request.text, heard, request.duration or 0.0)
            result = LyricsResult(
                song_id=request.song_id,
                lines=[LyricsLine(**l) for l in raw],
                language=language,
                source="manual",
                match_ratio=round(ratio, 3),
                parts=names,
            )
        _jobs[job_id].result = result
        _jobs[job_id].progress = 1.0
        _jobs[job_id].message = "Letra lista"
        _jobs[job_id].status = "done"
    except Exception as e:
        logger.error(f"Custom lyrics job {job_id} failed: {e}", exc_info=True)
        _jobs[job_id].status = "error"
        _jobs[job_id].message = str(e)


@router.get("/search")
async def search_lyrics(title: str = "", artist: str = "", q: str = "", duration: float = 0):
    """Every LrcLib version of a song, best first, so the user can pick the
    right one when the automatic lookup chose wrong or found nothing."""
    queries = []
    if title:
        queries.append({"track_name": title, "artist_name": artist} if artist else {"track_name": title})
    if q or title:
        queries.append({"q": (q or f"{title} {artist}").strip()})
    seen, found = set(), []
    for params in queries:
        try:
            r = requests.get(
                "https://lrclib.net/api/search",
                params=params,
                timeout=10,
                headers={"User-Agent": "KaraokeAI (local karaoke app)"},
            )
            if r.status_code != 200:
                continue
            for h in r.json():
                if h.get("id") in seen or not (h.get("syncedLyrics") or h.get("plainLyrics")):
                    continue
                seen.add(h.get("id"))
                text = h.get("syncedLyrics") or h.get("plainLyrics") or ""
                found.append(
                    {
                        "id": h.get("id"),
                        "track": h.get("trackName") or "",
                        "artist": h.get("artistName") or "",
                        "album": h.get("albumName") or "",
                        "duration": h.get("duration") or 0,
                        "synced": bool(h.get("syncedLyrics")),
                        "preview": [
                            LRC_STAMP.sub("", l).strip() for l in text.splitlines() if LRC_STAMP.sub("", l).strip()
                        ][:4],
                        "text": text,
                    }
                )
        except Exception as e:
            logger.warning(f"LrcLib search failed: {e}")
    # synced versions first, then the ones closest in length to this audio
    found.sort(key=lambda h: (not h["synced"], abs((h["duration"] or 0) - duration) if duration else 0))
    return {"results": found[:15]}


@router.get("/status/{job_id}")
async def get_status(job_id: str):
    if job_id not in _jobs:
        raise HTTPException(status_code=404, detail="Job not found")
    return _jobs[job_id]


async def _sync_task(job_id: str, request: SyncRequest):
    """Full lyrics sync pipeline."""
    try:
        song_dir = LIBRARY_DIR / request.song_id
        song_dir.mkdir(parents=True, exist_ok=True)

        _jobs[job_id].status = "processing"
        _jobs[job_id].progress = 0.1
        _jobs[job_id].message = "Fetching lyrics from online sources..."

        # Step 1: Try to get pre-synced lyrics from lrclib
        sources = request.sources or ["lrclib", "whisper"]
        lrc_lines, plain = None, None
        if "lrclib" in sources and request.title:
            lrc_lines, plain = await _fetch_lrclib(request.title, request.artist or "", request.duration)

        loop = asyncio.get_event_loop()
        result = None

        if not lrc_lines and plain:
            # The real words from LrcLib, timed by listening to the vocals. This
            # runs even with transcription off: Whisper only supplies timings.
            _jobs[job_id].progress = 0.3
            _jobs[job_id].message = "Sincronizando la letra de LrcLib con la canción..."
            try:
                heard, language = await loop.run_in_executor(
                    None, _whisper_words, request.audio_file, request.whisper_model, plain
                )
                raw, ratio, _ = align(plain, heard, request.duration or 0.0)
                result = LyricsResult(
                    song_id=request.song_id,
                    lines=[LyricsLine(**l) for l in raw],
                    language=language,
                    source="lrclib-aligned",
                    match_ratio=round(ratio, 3),
                )
            except ValueError as e:
                logger.warning(f"Could not align LrcLib plain lyrics for {request.song_id}: {e}")

        if result is None and lrc_lines:
            _jobs[job_id].progress = 0.8
            _jobs[job_id].message = "Got synced lyrics from LrcLib"
            result = LyricsResult(
                song_id=request.song_id,
                lines=lrc_lines,
                language="auto",
                source="lrclib",
            )
        elif result is None and "whisper" in sources:
            # Step 2: Use Whisper transcription with timestamps
            _jobs[job_id].progress = 0.2
            _jobs[job_id].message = "Transcribing with Whisper AI..."

            result = await loop.run_in_executor(
                None,
                _whisper_transcribe,
                request.song_id,
                request.audio_file,
                request.whisper_model,
            )
        elif result is None:
            # Asked for no transcription and LrcLib had nothing: play it with no
            # lyrics. Scoring only reads the pitch reference, so it is unaffected.
            _jobs[job_id].message = "No lyrics (transcription is off)"
            result = LyricsResult(
                song_id=request.song_id,
                lines=[],
                language="",
                source="none",
            )

        # Save to disk
        lyrics_path = song_dir / "lyrics.json"
        tmp = song_dir / "lyrics.partial.json"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(result.model_dump(), f, ensure_ascii=False, indent=2)
        os.replace(tmp, lyrics_path)

        _jobs[job_id].status = "done"
        _jobs[job_id].progress = 1.0
        _jobs[job_id].message = "Lyrics synchronized"
        _jobs[job_id].result = result

    except Exception as e:
        logger.error(f"Sync job {job_id} failed: {e}", exc_info=True)
        _jobs[job_id].status = "error"
        _jobs[job_id].message = str(e)


async def _fetch_lrclib(title: str, artist: str, duration: Optional[float]):
    """Fetch synced lyrics from LrcLib, trying the loose matches too.

    /api/get is an exact match on title + artist and, when a duration is sent,
    on length within a couple of seconds. A YouTube rip is rarely exactly as
    long as the released track and the uploader spells the artist their own
    way, so the lookup missed and the job fell through to Whisper, which then
    put invented words on screen: 7 of the 12 songs in this library ended up
    with Whisper guesses. /api/search is fuzzy and covers both cases.

    Returns (synced lines or None, plain lyrics or None). Many older songs are
    on LrcLib only as plain text; those words are right even without timings.
    """
    plain = None
    attempts = [("get", {"track_name": title, "artist_name": artist, "duration": int(duration)})] if duration else []
    attempts += [
        ("get", {"track_name": title, "artist_name": artist}),
        ("search", {"track_name": title, "artist_name": artist}),
        ("search", {"q": f"{title} {artist}".strip()}),
    ]

    for path, params in attempts:
        try:
            resp = requests.get(
                f"https://lrclib.net/api/{path}",
                params=params,
                timeout=10,
                headers={"User-Agent": "KaraokeAI (local karaoke app)"},
            )
            if resp.status_code != 200:
                continue
            data = resp.json()
            rows = [h for h in (data if isinstance(data, list) else [data]) if isinstance(h, dict)]
            if plain is None:
                plain = next((h["plainLyrics"] for h in rows if (h.get("plainLyrics") or "").strip()), None)
            hits = [h for h in rows if h.get("syncedLyrics")]
            if not hits:
                continue
            # search returns every version of the song; the one closest in
            # length is the one whose timestamps fit this audio
            if duration:
                hits.sort(key=lambda h: abs((h.get("duration") or 0) - duration))
            logger.info(f"LrcLib /{path} matched: {hits[0].get('trackName')} - {hits[0].get('artistName')}")
            return _parse_lrc(hits[0]["syncedLyrics"]), None
        except Exception as e:
            logger.warning(f"LrcLib /{path} failed: {e}")
    return None, plain


# [mm:ss], [mm:ss.xx], [mm:ss.xxx] and [mm:ss:xx] are all in the wild, and a
# single line may carry several timestamps for a repeated chorus. The old
# pattern required decimals and left the extra stamps inside the lyric text.
LRC_STAMP = re.compile(r"\[(\d+):(\d+(?:[.:]\d+)?)\]")


def max_line_seconds(words: int) -> float:
    """Longest a lyric line plausibly takes to sing. A line followed by an
    instrumental break would otherwise stay on screen through the whole break.
    Same rule as the player's (frontend/src/utils/lyrics.ts)."""
    return 8.0 + 0.6 * words


def _parse_lrc(lrc_content: str) -> List[LyricsLine]:
    """Parse LRC format into LyricsLine objects."""
    lines = []

    raw_lines = []
    for line in lrc_content.strip().split("\n"):
        line = line.strip()
        stamps = []
        pos = 0
        while True:
            m = LRC_STAMP.match(line, pos)
            if not m:
                break
            stamps.append(int(m.group(1)) * 60 + float(m.group(2).replace(":", ".")))
            pos = m.end()
        text = line[pos:].strip()
        # a stamp with no words marks where the singing stops (a break); it
        # ends the line before it instead of being dropped
        for ts in stamps:
            raw_lines.append((ts, text))
    raw_lines.sort(key=lambda x: x[0])

    for i, (start, text) in enumerate(raw_lines):
        if not text:
            continue
        end = raw_lines[i + 1][0] if i + 1 < len(raw_lines) else start + 5.0
        end = min(end, start + max_line_seconds(len(text.split())))

        # Create word-level timestamps by distributing evenly
        words_text = text.split()
        duration = end - start
        word_duration = duration / max(len(words_text), 1)

        words = []
        for j, word in enumerate(words_text):
            word_start = start + j * word_duration
            word_end = word_start + word_duration
            words.append(
                LyricsWord(
                    word=word,
                    start=round(word_start, 3),
                    end=round(word_end, 3),
                    score=1.0,
                )
            )

        lines.append(
            LyricsLine(
                text=text,
                start=round(start, 3),
                end=round(end, 3),
                words=words,
            )
        )

    return lines


def _whisper_words(audio_file: str, model_size: Optional[str], lyrics: str):
    """Whisper's words with timings, nudged towards the real lyrics.

    The pasted text goes in as initial_prompt, which biases Whisper towards
    those words, so far more of them match and become timing anchors.
    """
    model = get_or_load_whisper(model_size)
    result = model.transcribe(
        audio_file,
        word_timestamps=True,
        verbose=False,
        task="transcribe",
        initial_prompt=" ".join(lyrics.split())[:800],
    )
    heard = []
    for seg in result.get("segments", []):
        for w in seg.get("words", []):
            word = w.get("word", "").strip()
            if word:
                heard.append((word, float(w.get("start", seg["start"])), float(w.get("end", seg["end"]))))
    return heard, result.get("language", "es")


def _whisper_transcribe(song_id: str, audio_file: str, model_size: Optional[str] = None) -> LyricsResult:
    """Transcribe audio with Whisper and extract word timestamps."""
    model = get_or_load_whisper(model_size)

    logger.info(f"Starting Whisper transcription for {song_id}")

    result = model.transcribe(
        audio_file,
        word_timestamps=True,
        verbose=False,
        task="transcribe",
    )

    lines = []
    for segment in result.get("segments", []):
        words = []
        for w in segment.get("words", []):
            words.append(
                LyricsWord(
                    word=w.get("word", "").strip(),
                    start=round(w.get("start", segment["start"]), 3),
                    end=round(w.get("end", segment["end"]), 3),
                    score=round(w.get("probability", 1.0), 3),
                )
            )

        if not words:
            # Create word-level from segment text
            text = segment["text"].strip()
            word_list = text.split()
            duration = segment["end"] - segment["start"]
            wd = duration / max(len(word_list), 1)
            for i, w in enumerate(word_list):
                words.append(
                    LyricsWord(
                        word=w,
                        start=round(segment["start"] + i * wd, 3),
                        end=round(segment["start"] + (i + 1) * wd, 3),
                        score=1.0,
                    )
                )

        lines.append(
            LyricsLine(
                text=segment["text"].strip(),
                start=round(segment["start"], 3),
                end=round(segment["end"], 3),
                words=words,
            )
        )

    return LyricsResult(
        song_id=song_id,
        lines=lines,
        language=result.get("language", "en"),
        source="whisper",
    )
