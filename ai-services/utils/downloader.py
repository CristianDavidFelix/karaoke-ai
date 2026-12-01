"""
Audio downloader service - handles YouTube URLs and audio file imports.
"""

import asyncio
import logging
import os
import uuid
from pathlib import Path
from typing import Optional

import yt_dlp
from fastapi import APIRouter, BackgroundTasks, HTTPException
from pydantic import BaseModel

logger = logging.getLogger(__name__)
router = APIRouter()

LIBRARY_DIR = Path(os.environ.get("LIBRARY_DIR", Path.home() / ".karaoke-ai" / "library"))
TEMP_DIR = Path(os.environ.get("TEMP_DIR", Path.home() / ".karaoke-ai" / "temp"))
LIBRARY_DIR.mkdir(parents=True, exist_ok=True)
TEMP_DIR.mkdir(parents=True, exist_ok=True)

# Active download jobs
_jobs: dict = {}


def _find_ffmpeg() -> Optional[str]:
    """Locate ffmpeg executable — checks PATH and common Windows install locations."""
    import shutil as _shutil

    # 1. Already in PATH?
    found = _shutil.which("ffmpeg")
    if found:
        return str(Path(found).parent)

    # 2. Common Windows locations
    common_paths = [
        r"C:\ffmpeg\bin",
        r"C:\Program Files\ffmpeg\bin",
        r"C:\Program Files (x86)\ffmpeg\bin",
        str(Path.home() / "ffmpeg" / "bin"),
        str(Path.home() / "AppData" / "Local" / "ffmpeg" / "bin"),
        # Chocolatey
        r"C:\ProgramData\chocolatey\bin",
        # Scoop
        str(Path.home() / "scoop" / "apps" / "ffmpeg" / "current" / "bin"),
        # winget default
        r"C:\Users\Public\ffmpeg\bin",
    ]
    for p in common_paths:
        candidate = Path(p) / "ffmpeg.exe"
        if candidate.exists():
            return str(Path(p))

    return None


class DownloadRequest(BaseModel):
    url: str
    song_id: str


class DownloadStatus(BaseModel):
    job_id: str
    status: str  # pending | downloading | processing | done | error
    progress: float
    message: str
    file_path: Optional[str] = None
    metadata: Optional[dict] = None


@router.post("/youtube")
async def download_youtube(request: DownloadRequest, background_tasks: BackgroundTasks):
    """Download audio from YouTube URL."""
    job_id = str(uuid.uuid4())
    _jobs[job_id] = DownloadStatus(
        job_id=job_id,
        status="pending",
        progress=0.0,
        message="Starting download...",
    )
    background_tasks.add_task(_download_youtube_task, job_id, request.url, request.song_id)
    return {"job_id": job_id}


@router.get("/search")
async def search_youtube(q: str, limit: int = 8):
    """YouTube search results without downloading anything, so songs can be
    picked by name instead of pasting links."""
    q = q.strip()
    if not q:
        return {"results": []}
    limit = max(1, min(limit, 15))
    opts = {"quiet": True, "no_warnings": True, "extract_flat": "in_playlist", "skip_download": True}
    loop = asyncio.get_event_loop()

    def run():
        with yt_dlp.YoutubeDL(opts) as ydl:
            return ydl.extract_info(f"ytsearch{limit}:{q}", download=False) or {}

    try:
        info = await loop.run_in_executor(None, run)
    except Exception as e:
        logger.warning(f"YouTube search failed: {e}")
        raise HTTPException(status_code=502, detail="YouTube no respondió a la búsqueda")
    results = []
    for e in info.get("entries") or []:
        vid = e.get("id")
        if not vid:
            continue
        results.append(
            {
                "id": vid,
                "url": f"https://www.youtube.com/watch?v={vid}",
                "title": e.get("title") or "",
                "channel": e.get("channel") or e.get("uploader") or "",
                "duration": e.get("duration") or 0,
                "thumbnail": f"https://i.ytimg.com/vi/{vid}/mqdefault.jpg",
            }
        )
    return {"results": results}


@router.get("/status/{job_id}")
async def get_download_status(job_id: str):
    """Get download job status."""
    if job_id not in _jobs:
        raise HTTPException(status_code=404, detail="Job not found")
    return _jobs[job_id]


async def _download_youtube_task(job_id: str, url: str, song_id: str):
    """Background task to download YouTube audio."""
    try:
        song_dir = LIBRARY_DIR / song_id
        song_dir.mkdir(parents=True, exist_ok=True)
        output_path = song_dir / "original.%(ext)s"

        _jobs[job_id].status = "downloading"
        _jobs[job_id].message = "Preparing download..."

        # Locate ffmpeg — check PATH and common Windows locations
        ffmpeg_path = _find_ffmpeg()

        def progress_hook(d):
            if d["status"] == "downloading":
                pct_str = d.get("_percent_str", "0%").strip().replace("%", "")
                try:
                    pct = float(pct_str)
                    _jobs[job_id].progress = pct / 100
                    # Show download speed if available
                    speed = d.get("_speed_str", "")
                    eta = d.get("_eta_str", "")
                    _jobs[job_id].message = (
                        f"Downloading: {pct:.0f}%" + (f" — {speed}" if speed else "") + (f" (ETA {eta})" if eta else "")
                    )
                except (ValueError, TypeError):
                    pass
            elif d["status"] == "finished":
                _jobs[job_id].progress = 0.9
                _jobs[job_id].message = "Converting to FLAC..."

        ydl_opts: dict = {
            "format": "bestaudio/best",
            "outtmpl": str(output_path),
            "postprocessors": [
                {
                    "key": "FFmpegExtractAudio",
                    "preferredcodec": "flac",
                    "preferredquality": "0",
                }
            ],
            "progress_hooks": [progress_hook],
            "quiet": True,
            "no_warnings": True,
            # Use the latest extractor updates bundled with yt-dlp
            "extractor_retries": 3,
            # Rate limit to avoid bot detection (1 MB/s max)
            # "ratelimit": 1_000_000,
        }

        if ffmpeg_path:
            ydl_opts["ffmpeg_location"] = ffmpeg_path
            logger.info(f"ffmpeg found at: {ffmpeg_path}")
        else:
            logger.warning("ffmpeg not found in PATH — audio conversion may fail")

        loop = asyncio.get_event_loop()

        def attempt(label: str, extra: dict):
            return label, {**ydl_opts, **extra}

        # YouTube applies the bot check per InnerTube client, and the TV and
        # mobile players are challenged far less than the default web one, so
        # those are worth trying before asking the user to log in anywhere.
        # Cookies stay last: they are the only thing that works for genuinely
        # age-restricted or private videos.
        fallbacks = [
            attempt(f"cliente {c}", {"extractor_args": {"youtube": {"player_client": [c]}}})
            for c in ("tv", "mweb", "web_safari", "ios")
        ] + [
            attempt(f"cookies de {b}", {"cookiesfrombrowser": (b,)})
            for b in ("firefox", "edge", "chrome", "brave", "opera")
        ]

        try:
            metadata = await loop.run_in_executor(None, _run_yt_dlp, ydl_opts, url)
        except Exception as first_error:
            if not _needs_cookies(str(first_error)):
                raise
            logger.warning(f"YouTube asked for verification: {first_error}")
            metadata = None
            for label, opts in fallbacks:
                _jobs[job_id].message = f"YouTube pidió verificación, reintentando con {label}…"
                try:
                    metadata = await loop.run_in_executor(None, _run_yt_dlp, opts, url)
                    logger.info(f"Download succeeded using {label}")
                    break
                except Exception as e:
                    logger.warning(f"{label} did not work: {e}")
            if metadata is None:
                raise first_error

        # Find downloaded file
        flac_path = song_dir / "original.flac"
        if not flac_path.exists():
            # Try other extensions (ffmpeg may not be available)
            for ext in [".mp3", ".m4a", ".wav", ".webm", ".opus"]:
                candidate = song_dir / f"original{ext}"
                if candidate.exists():
                    flac_path = candidate
                    break

        if not flac_path.exists():
            raise FileNotFoundError(
                "No se encontró el archivo descargado. "
                "Verifica que la URL sea válida y la canción esté disponible en tu país."
            )

        _jobs[job_id].status = "done"
        _jobs[job_id].progress = 1.0
        _jobs[job_id].message = "Descarga completa"
        _jobs[job_id].file_path = str(flac_path)
        _jobs[job_id].metadata = metadata

    except Exception as e:
        error_msg = str(e)
        # Translate common yt-dlp errors to friendlier messages
        if "Video unavailable" in error_msg:
            error_msg = "Video no disponible (puede estar privado, eliminado o restringido en tu país)."
        elif _needs_cookies(error_msg):
            error_msg = (
                "YouTube pide verificación para este video y no funcionó ningún cliente "
                "alternativo ni las cookies de los navegadores instalados. Prueba: "
                "1) actualizar yt-dlp (pip install -U yt-dlp), que suele ser la causa; "
                "2) iniciar sesión en YouTube en Firefox y cerrarlo del todo antes de reintentar."
            )
        elif "HTTP Error 429" in error_msg:
            error_msg = "YouTube limitó las descargas temporalmente. Espera unos minutos y vuelve a intentarlo."
        elif "ffmpeg" in error_msg.lower():
            error_msg = "Error de conversión: ffmpeg no está instalado. Instala ffmpeg y agégalo al PATH."
        logger.error(f"Download job {job_id} failed: {e}", exc_info=True)
        _jobs[job_id].status = "error"
        _jobs[job_id].message = error_msg


# YouTube asks some clients to prove they are not a bot, and age-restricted
# videos need a signed-in session. Both are fixed by reusing the cookies of a
# browser the user is already logged into.
_COOKIE_HINTS = (
    "sign in to confirm",
    "not a bot",
    "confirm your age",
    "age-restricted",
    "age restricted",
    "login required",
    "private video",
    "this video may be inappropriate",
)


def _needs_cookies(message: str) -> bool:
    m = message.lower()
    return any(hint in m for hint in _COOKIE_HINTS)


def _run_yt_dlp(opts: dict, url: str) -> dict:
    """Run yt-dlp synchronously and return metadata."""
    metadata = {}
    with yt_dlp.YoutubeDL(opts) as ydl:
        info = ydl.extract_info(url, download=True)
        if info:
            metadata = {
                "title": info.get("title", ""),
                "artist": info.get("uploader", ""),
                "duration": info.get("duration", 0),
                "thumbnail": info.get("thumbnail", ""),
                "description": info.get("description", "")[:500] if info.get("description") else "",
                "upload_date": info.get("upload_date", ""),
                "view_count": info.get("view_count", 0),
                "youtube_id": info.get("id", ""),
            }
    return metadata
