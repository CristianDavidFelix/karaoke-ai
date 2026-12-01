"""Health check endpoints."""

import platform
import sys
import time

import psutil
import torch
from fastapi import APIRouter
from pydantic import BaseModel
from utils.model_loader import get_device, is_loaded

router = APIRouter()
_start_time = time.time()


class HealthResponse(BaseModel):
    status: str
    uptime: float
    device: str
    cuda_available: bool
    models_loaded: dict
    system: dict


@router.get("/", response_model=HealthResponse)
async def health_check():
    return HealthResponse(
        status="ok",
        uptime=time.time() - _start_time,
        device=get_device(),
        cuda_available=torch.cuda.is_available(),
        models_loaded={
            "whisper": is_loaded("whisper"),
            "demucs": is_loaded("demucs"),
        },
        system={
            "python": sys.version,
            "platform": platform.platform(),
            "cpu_percent": psutil.cpu_percent(),
            "ram_percent": psutil.virtual_memory().percent,
            "gpu": _get_gpu_info(),
        },
    )


def _get_gpu_info() -> dict:
    if not torch.cuda.is_available():
        return {"available": False}
    try:
        return {
            "available": True,
            "name": torch.cuda.get_device_name(0),
            "memory_allocated_gb": round(torch.cuda.memory_allocated(0) / 1e9, 2),
            "memory_total_gb": round(torch.cuda.get_device_properties(0).total_memory / 1e9, 2),
        }
    except Exception:
        return {"available": True, "error": "Could not get GPU details"}
