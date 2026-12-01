import io
import sys

# Force UTF-8 output on Windows (avoids cp1252 UnicodeEncodeError with special chars)
if sys.stdout.encoding and sys.stdout.encoding.lower() != "utf-8":
    sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8", errors="replace")
    sys.stderr = io.TextIOWrapper(sys.stderr.buffer, encoding="utf-8", errors="replace")

"""
KaraokeAI - AI Microservices Entry Point
"""
import asyncio
import logging
import os
import sys
from contextlib import asynccontextmanager

import uvicorn
from fastapi import FastAPI
from fastapi.responses import JSONResponse

# Configure logging
# Use explicit UTF-8 stream handler to avoid cp1252 errors on Windows
_handler = logging.StreamHandler(sys.stdout)
_handler.setFormatter(logging.Formatter("%(asctime)s [%(levelname)s] %(name)s: %(message)s"))
logging.basicConfig(
    level=logging.INFO,
    handlers=[_handler],
)
logger = logging.getLogger("karaoke-ai")

# Load ai-services/.env before importing the routers, which read these at
# import time. Nothing loaded this file before, so LIBRARY_DIR / MODELS_DIR /
# WHISPER_MODEL silently fell back to defaults.
_envfile = os.path.join(os.path.dirname(os.path.abspath(__file__)), ".env")
if os.path.exists(_envfile):
    with open(_envfile, encoding="utf-8") as _f:
        for _line in _f:
            _line = _line.strip()
            if not _line or _line.startswith("#") or "=" not in _line:
                continue
            _k, _, _v = _line.partition("=")
            # a real environment variable (set by Electron / start.sh) always wins
            os.environ.setdefault(_k.strip(), _v.strip().strip('"').strip("'"))

# Import routers
from lyrics_sync.router import router as lyrics_router
from pitch_detection.router import router as pitch_router
from utils.downloader import router as downloader_router
from utils.health import router as health_router
from vocal_separation.router import router as vocal_router


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Application lifespan manager."""
    logger.info("[KaraokeAI] AI Services starting up...")

    # Pre-load models in background
    from utils.model_loader import preload_models

    asyncio.create_task(preload_models())

    yield

    logger.info("[KaraokeAI] AI Services shutting down...")


app = FastAPI(
    title="KaraokeAI Services",
    description="Local AI-powered karaoke processing microservices",
    version="1.0.0",
    lifespan=lifespan,
)

# No CORS on purpose. Only the backend (server to server) and the player's
# WebSocket talk to this service, and neither needs it. With allow_origins="*"
# any web page open in a browser could start jobs here with file paths of its
# choosing.

# Register routers
app.include_router(health_router, prefix="/health", tags=["health"])
app.include_router(downloader_router, prefix="/download", tags=["download"])
app.include_router(vocal_router, prefix="/vocals", tags=["vocals"])
app.include_router(lyrics_router, prefix="/lyrics", tags=["lyrics"])
app.include_router(pitch_router, prefix="/pitch", tags=["pitch"])


@app.exception_handler(Exception)
async def global_exception_handler(request, exc):
    logger.error(f"Unhandled exception: {exc}", exc_info=True)
    return JSONResponse(
        status_code=500,
        content={"detail": str(exc), "type": type(exc).__name__},
    )


if __name__ == "__main__":
    port = int(os.environ.get("AI_SERVICE_PORT", 8765))
    uvicorn.run(
        "main:app",
        host="127.0.0.1",
        port=port,
        reload=False,
        log_level="info",
        workers=1,
    )
