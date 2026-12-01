"""
Model pre-loading and caching utility.
Loads heavy ML models once at startup to avoid per-request cold starts.
"""

import asyncio
import logging
import os
from pathlib import Path
from typing import Optional

import torch

logger = logging.getLogger(__name__)

# Global model registry
_models: dict = {}
_models_loaded = False
_load_lock = asyncio.Lock()

MODELS_DIR = Path(os.environ.get("MODELS_DIR", Path.home() / ".karaoke-ai" / "models"))
MODELS_DIR.mkdir(parents=True, exist_ok=True)

if torch.cuda.is_available():
    DEVICE = "cuda"
    gpu_name = torch.cuda.get_device_name(0)
    # cudnn autotuner — faster repeated operations (e.g. Demucs convolutions)
    torch.backends.cudnn.benchmark = True
    logger.info(f"Using device: CUDA — {gpu_name}")
else:
    DEVICE = "cpu"
    logger.info("Using device: cpu (no CUDA GPU detected)")


async def preload_models():
    """Pre-load all models in background."""
    global _models_loaded
    async with _load_lock:
        if _models_loaded:
            return

        logger.info("Pre-loading AI models (this may take a few minutes on first run)...")

        # Load models in thread pool to avoid blocking
        loop = asyncio.get_event_loop()

        try:
            await loop.run_in_executor(None, get_or_load_whisper)
        except Exception as e:
            logger.error(f"Failed to load Whisper: {e}")

        try:
            await loop.run_in_executor(None, get_or_load_demucs)
        except Exception as e:
            logger.error(f"Failed to load Demucs: {e}")

        _models_loaded = True
        logger.info("[OK] All AI models loaded successfully")


def _evict_family(family: str, keep: str) -> None:
    """Keep one model per family loaded, so switching size frees the old one."""
    for key in [k for k in _models if k.startswith(family + ":") and k != keep]:
        _models.pop(key, None)
        logger.info(f"Unloaded {key}")
    if torch.cuda.is_available():
        torch.cuda.empty_cache()


def get_or_load_whisper(size: Optional[str] = None):
    """Whisper model for `size`, loading and caching it on first use.

    The size comes from the app's Settings page per request; it used to be read
    from the environment once at startup, so changing it did nothing.
    """
    import whisper

    size = size or os.environ.get("WHISPER_MODEL", "base")
    key = f"whisper:{size}"
    if key not in _models:
        logger.info(f"Loading Whisper model: {size}")
        _models[key] = whisper.load_model(size, device=DEVICE)
        _evict_family("whisper", key)
        logger.info("[OK] Whisper loaded")
    return _models[key]


def get_or_load_demucs(name: Optional[str] = None):
    """Demucs model for `name`, loading and caching it on first use."""
    from demucs.pretrained import get_model as _demucs_get_model

    name = name or os.environ.get("DEMUCS_MODEL", "htdemucs")
    key = f"demucs:{name}"
    if key not in _models:
        logger.info(f"Loading Demucs model: {name}")
        model = _demucs_get_model(name).to(DEVICE)  # works for both cpu and cuda
        model.eval()
        _models[key] = model
        _evict_family("demucs", key)
        logger.info("[OK] Demucs loaded")
    return _models[key]


def get_device() -> str:
    return DEVICE


def is_loaded(name: str) -> bool:
    """True when any variant of that model family is loaded (e.g. 'whisper:base')."""
    return any(k == name or k.startswith(name + ":") for k in _models)
