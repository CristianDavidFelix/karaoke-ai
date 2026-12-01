# -*- coding: utf-8 -*-
"""Auto-chequeo de MELODIA: seguir la tonada debe puntuar, hablar encima no.

Comprueba que el suavizado por mediana (CONTOUR_SMOOTH) no regale puntos:
un cantante que sigue la melodia con el ruido tipico de deteccion saca alto,
y alguien que habla en un solo tono saca ~0 aunque suene fuerte.
"""

import os
import random
import sys
import types


# El scorer importa librosa, fastapi y pydantic para servir el WebSocket; la
# parte de melodia no usa ninguno. Un stub generico deja correr este chequeo
# sin instalar la pila de IA.
class _Falso(types.ModuleType):
    def __getattr__(self, nombre):
        if nombre[:1].isupper():  # clases: BaseModel, APIRouter
            return type(
                nombre,
                (object,),
                {
                    "__init__": lambda s, *a, **k: None,
                    "get": lambda s, *a, **k: lambda f: f,
                    "post": lambda s, *a, **k: lambda f: f,
                    "websocket": lambda s, *a, **k: lambda f: f,
                },
            )
        return lambda *a, **k: None


for nombre in ("librosa", "fastapi", "pydantic", "numpy"):
    try:
        __import__(nombre)
    except ImportError:
        m = _Falso(nombre)
        if nombre == "numpy":  # el scorer solo usa np.mean
            import statistics as _st

            m.mean = _st.fmean
        sys.modules[nombre] = m

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "ai-services"))
from pitch_detection.router import RealtimeScorer

random.seed(7)
MELODIA = [0, 2, 4, 5, 7, 5, 4, 2, 0, -3, 0, 4, 7, 4, 0, -5]  # semitonos sobre A4


def correr(sung_semitones):
    """Devuelve (melodia, afinacion, final) de 300 frames."""
    s = RealtimeScorer()
    for i in range(300):
        ref = 440.0 * 2 ** (MELODIA[(i // 6) % len(MELODIA)] / 12)
        det = 440.0 * 2 ** (sung_semitones(i) / 12)
        s.score_frame(song_time=i * 0.128, detected_freq=det, confidence=0.9, expected_freqs=(ref,))
    return s.contour, s.pitch, s.accuracy


def nota_con_ruido(i):
    n = MELODIA[(i // 6) % len(MELODIA)]
    if random.random() < 0.25:  # la deteccion salta una octava en ~1/4 de los frames
        n += 12 * random.choice((-1, 1))
    return n + random.gauss(0, 0.4)  # y tiembla medio semitono


sigue, _, final_sigue = correr(nota_con_ruido)
habla, _, final_habla = correr(lambda i: -2 + random.gauss(0, 0.3))  # un solo tono

print(f"  sigue la melodia (con ruido de deteccion): melodia {sigue:.2f}  final {final_sigue * 100:.0f}%")
print(f"  habla en un solo tono                    : melodia {habla:.2f}  final {final_habla * 100:.0f}%")

assert sigue > 0.60, f"seguir la tonada deberia dar melodia alta, dio {sigue:.2f}"
assert habla < 0.20, f"hablar en un tono no deberia dar melodia, dio {habla:.2f}"
assert final_sigue > final_habla + 0.15, "cantar deberia ganarle claramente a hablar"
print("  OK")
