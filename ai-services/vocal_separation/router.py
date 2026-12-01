"""
Vocal separation service using Demucs.
Separates vocals from instrumental tracks.
"""

import asyncio
import logging
import os
import uuid
from pathlib import Path
from typing import Optional

import torch
import torchaudio
from fastapi import APIRouter, BackgroundTasks, HTTPException
from pydantic import BaseModel
from utils.model_loader import get_device, get_or_load_demucs

logger = logging.getLogger(__name__)
router = APIRouter()

LIBRARY_DIR = Path(os.environ.get("LIBRARY_DIR", Path.home() / ".karaoke-ai" / "library"))

_jobs: dict = {}


class SeparationRequest(BaseModel):
    song_id: str
    input_file: str
    model: Optional[str] = None  # from the app's Settings page


class SeparationStatus(BaseModel):
    job_id: str
    status: str
    progress: float
    message: str
    vocals_path: Optional[str] = None
    instrumental_path: Optional[str] = None


@router.post("/separate")
async def separate_vocals(request: SeparationRequest, background_tasks: BackgroundTasks):
    """Start vocal separation job."""
    # Check cache
    song_dir = LIBRARY_DIR / request.song_id
    vocals_path = song_dir / "vocals.wav"
    instrumental_path = song_dir / "instrumental.wav"

    if vocals_path.exists() and instrumental_path.exists():
        return {
            "cached": True,
            "vocals_path": str(vocals_path),
            "instrumental_path": str(instrumental_path),
        }

    job_id = str(uuid.uuid4())
    _jobs[job_id] = SeparationStatus(
        job_id=job_id,
        status="pending",
        progress=0.0,
        message="Queued for separation...",
    )
    background_tasks.add_task(_separation_task, job_id, request.song_id, request.input_file, request.model)
    return {"job_id": job_id}


class ShiftRequest(BaseModel):
    song_id: str
    semitones: int


MAX_SHIFT = 4  # beyond this a phase vocoder starts to sound processed


def shifted_name(semitones: int) -> str:
    return f"instrumental.shift{semitones:+d}.wav"


@router.post("/shift")
async def shift_key(request: ShiftRequest, background_tasks: BackgroundTasks):
    """Backing track moved up or down in semitones, so a song pitched out of
    someone's range can still be sung. Cached per key next to the original."""
    if request.semitones == 0 or abs(request.semitones) > MAX_SHIFT:
        raise HTTPException(status_code=400, detail=f"El tono va de -{MAX_SHIFT} a +{MAX_SHIFT}")
    song_dir = LIBRARY_DIR / request.song_id
    target = song_dir / shifted_name(request.semitones)
    if target.exists():
        return {"cached": True, "path": str(target)}
    source = song_dir / "instrumental.wav"
    if not source.exists():
        raise HTTPException(status_code=404, detail="La canción no tiene pista instrumental")
    job_id = str(uuid.uuid4())
    _jobs[job_id] = SeparationStatus(job_id=job_id, status="pending", progress=0.0, message="Cambiando el tono...")
    background_tasks.add_task(_shift_task, job_id, source, target, request.semitones)
    return {"job_id": job_id}


async def _shift_task(job_id: str, source: Path, target: Path, semitones: int):
    try:
        _jobs[job_id].status = "processing"
        loop = asyncio.get_event_loop()
        await loop.run_in_executor(None, _render_shift, source, target, semitones)
        _jobs[job_id].status = "done"
        _jobs[job_id].progress = 1.0
        _jobs[job_id].message = "Tono listo"
    except Exception as e:
        logger.error(f"Key shift job {job_id} failed: {e}", exc_info=True)
        _jobs[job_id].status = "error"
        _jobs[job_id].message = str(e)


def _render_shift(source: Path, target: Path, semitones: int) -> None:
    """~6 s for a 4-minute stereo track on two CPU cores."""
    import librosa
    import numpy as np
    import soundfile as sf

    y, sr = sf.read(str(source), dtype="float32", always_2d=True)
    z = librosa.effects.pitch_shift(y.T, sr=sr, n_steps=semitones)
    # the shift raises peaks (1.45 measured), which would clip on playback
    peak = float(np.abs(z).max())
    if peak > 0.99:
        z *= 0.99 / peak
    tmp = target.with_name(target.stem + ".partial.wav")
    sf.write(str(tmp), z.T, sr)
    os.replace(tmp, target)


@router.get("/status/{job_id}")
async def get_status(job_id: str):
    if job_id not in _jobs:
        raise HTTPException(status_code=404, detail="Job not found")
    return _jobs[job_id]


async def _separation_task(job_id: str, song_id: str, input_file: str, model_name: Optional[str] = None):
    """Run Demucs separation in background."""
    try:
        _jobs[job_id].status = "processing"
        _jobs[job_id].message = "Loading audio..."
        _jobs[job_id].progress = 0.05

        song_dir = LIBRARY_DIR / song_id
        song_dir.mkdir(parents=True, exist_ok=True)

        loop = asyncio.get_event_loop()
        result = await loop.run_in_executor(None, _run_demucs, song_id, input_file, song_dir, model_name)

        _jobs[job_id].status = "done"
        _jobs[job_id].progress = 1.0
        _jobs[job_id].message = "Separation complete"
        _jobs[job_id].vocals_path = result["vocals"]
        _jobs[job_id].instrumental_path = result["instrumental"]

    except Exception as e:
        logger.error(f"Separation job {job_id} failed: {e}", exc_info=True)
        _jobs[job_id].status = "error"
        _jobs[job_id].message = str(e)


def _run_demucs(song_id: str, input_file: str, song_dir: Path, model_name: Optional[str] = None) -> dict:
    """Run Demucs separation synchronously."""
    from demucs.apply import apply_model
    from demucs.audio import convert_audio

    device = get_device()
    model = get_or_load_demucs(model_name)

    # Load audio
    wav, sr = torchaudio.load(input_file)
    wav = convert_audio(wav, sr, model.samplerate, model.audio_channels)
    wav = wav.unsqueeze(0).to(device)  # move to GPU/CPU device

    # Apply model — device kwarg ensures GPU offloading when needed
    with torch.no_grad():
        sources = apply_model(
            model,
            wav,
            device=device,
            shifts=1,
            split=True,
            overlap=0.25,
            progress=False,
        )

    sources = sources.squeeze(0).cpu()

    # Demucs htdemucs outputs: drums, bass, other, vocals
    source_names = model.sources
    vocals_idx = source_names.index("vocals")

    # Create instrumental by summing all non-vocal sources
    instrumental = torch.zeros_like(sources[0])
    for i, name in enumerate(source_names):
        if name != "vocals":
            instrumental += sources[i]

    vocals = sources[vocals_idx]

    # Save outputs
    vocals_path = str(song_dir / "vocals.wav")
    instrumental_path = str(song_dir / "instrumental.wav")

    # Write each stem under a temporary name and rename it into place. The cache
    # check above trusts any file that exists, so a stem half-written when the
    # app was closed used to be served as finished, cut off mid-song, forever.
    for path, audio in ((vocals_path, vocals), (instrumental_path, instrumental)):
        tmp = path[: -len(".wav")] + ".partial.wav"
        torchaudio.save(tmp, audio, model.samplerate)
        os.replace(tmp, path)

    return {
        "vocals": vocals_path,
        "instrumental": instrumental_path,
    }
