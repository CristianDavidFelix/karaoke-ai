# -*- coding: utf-8 -*-
"""Auto-chequeo de letras: el lector de LRC y el alineador de letra pegada.

python tests/check_letras.py
"""

import os
import sys
import types

ROOT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "ai-services")
sys.path.insert(0, ROOT)


class _Falso(types.ModuleType):  # la IA no hace falta para esto
    def __getattr__(self, nombre):
        if nombre[:1].isupper():
            return type(
                nombre,
                (object,),
                {
                    "__init__": lambda s, *a, **k: None,
                    "get": lambda s, *a, **k: lambda f: f,
                    "post": lambda s, *a, **k: lambda f: f,
                },
            )
        return lambda *a, **k: None


for nombre in ("torch", "requests", "fastapi", "utils.model_loader"):
    try:
        __import__(nombre)
    except Exception:
        sys.modules[nombre] = _Falso(nombre)
try:
    import pydantic  # noqa: F401  (el router usa sus modelos de verdad)
except ImportError:
    print("  (pydantic no está instalado aquí: solo pruebo el alineador)")
    _parse_lrc = None
else:
    from lyrics_sync.router import _parse_lrc
from lyrics_sync.align import align, looks_like_lrc, sound_key

# ── 1. LRC ───────────────────────────────────────────────────────────────────
LRC = """[ar:Alguien]
[00:12.50]Primera linea
[00:15]Segunda sin decimales
[00:18.250][01:30.00]Coro que se repite
[00:21:40]Formato con dos puntos
"""
assert looks_like_lrc(LRC)
assert not looks_like_lrc("Hola\nmundo\nsin tiempos")
if _parse_lrc:
    lines = _parse_lrc(LRC)
    starts = [l.start for l in lines]
    texts = [l.text for l in lines]
    assert starts == [12.5, 15.0, 18.25, 21.4, 90.0], starts
    assert texts.count("Coro que se repite") == 2, texts
    assert all("[" not in t for t in texts), texts
    assert lines[0].end == 15.0 and lines[-1].end == 95.0
    print("  ok  LRC: tiempos, coros repetidos y formatos raros")

    # una marca sin texto es una pausa: termina la línea anterior
    pausa = _parse_lrc("[00:10.00]Antes de la pausa\n[00:13.00]\n[00:40.00]Después de la pausa")
    assert [l.text for l in pausa] == ["Antes de la pausa", "Después de la pausa"], pausa
    assert pausa[0].end == 13.0, pausa[0].end
    # sin marca de pausa, una línea no queda encendida durante todo el instrumental
    larga = _parse_lrc("[00:10.00]Dos palabras\n[00:50.00]Otra línea")
    assert larga[0].end < 20, larga[0].end
    assert all(w.end <= larga[0].end + 1e-6 for w in larga[0].words)
    print("  ok  LRC: pausas e instrumentales largos")

# ── 2. Claves de sonido ─────────────────────────────────────────────────────
assert sound_key("Bebé,") == sound_key("bebe") == sound_key("vebe")
assert sound_key("Llámame") == sound_key("yamame")
assert sound_key("pa'") == "pa"
print("  ok  claves: acentos, b/v, ll/y, puntuación")

# ── 3. Alineación ───────────────────────────────────────────────────────────
LETRA = """[Coro]
Dime si tú quieres andar conmigo
Yo te espero bebé hasta el amanecer

Y si te vas me quedo solo"""
# Lo que "oyó" Whisper: palabras equivocadas en medio, con sus tiempos
OIDO = [
    ("Dime", 10.0, 10.3),
    ("si", 10.3, 10.5),
    ("tu", 10.5, 10.7),
    ("quieres", 10.7, 11.1),
    ("andar", 11.1, 11.5),
    ("con", 11.5, 11.7),
    ("migo", 11.7, 12.0),  # "conmigo" partido
    ("Yo", 13.0, 13.2),
    ("te", 13.2, 13.4),
    ("espejo", 13.4, 13.8),  # mal oído
    ("vebe", 13.8, 14.2),
    ("hasta", 14.2, 14.5),
    ("el", 14.5, 14.6),
    ("amanecer", 14.6, 15.4),
    ("Y", 20.0, 20.1),
    ("si", 20.1, 20.3),
    ("te", 20.3, 20.4),
    ("vas", 20.4, 20.7),
    ("me", 20.7, 20.9),
    ("quedo", 20.9, 21.3),
    ("solo", 21.3, 22.0),
]
lines, ratio, _ = align(LETRA, OIDO, duration=180)
assert [l["text"] for l in lines] == [
    "Dime si tú quieres andar conmigo",
    "Yo te espero bebé hasta el amanecer",
    "Y si te vas me quedo solo",
], "las palabras deben ser las del usuario, no las de Whisper"
w = [x for l in lines for x in l["words"]]
assert all(a["start"] <= b["start"] for a, b in zip(w, w[1:])), "tiempos en orden"
assert lines[0]["start"] == 10.0 and lines[2]["start"] == 20.0, "anclas respetadas"
espero = next(x for x in w if x["word"] == "espero")
assert 13.2 <= espero["start"] <= 13.8, f"palabra mal oída cae entre sus vecinas: {espero}"
assert lines[0]["end"] <= lines[1]["start"] and lines[1]["end"] <= lines[2]["start"]
assert ratio > 0.8, ratio
print(f"  ok  alineación: palabras correctas con tiempos de Whisper ({ratio:.0%} reconocidas)")

# ── 4. Basura: debe negarse en vez de inventar tiempos ──────────────────────
try:
    align(LETRA, [("bla", 1.0, 1.2), ("ble", 1.2, 1.4)], 180)
    raise AssertionError("debería rechazar una alineación sin anclas")
except ValueError as e:
    assert "LrcLib" in str(e)
print("  ok  sin coincidencias se niega y sugiere LrcLib/LRC")

# ── 5. Dueto: los encabezados de Genius asignan las partes ──────────────────
from lyrics_sync.align import split_lines

DUO = """[Intro: Don Omar]
Ella y yo
[Verso 1: Romeo Santos]
Ay, el amor
(ya sé, ya sé)
Y me dijo:
[Coro: Don Omar & Romeo Santos]
Ella y yo, ella y yo
[Coro]
Sin nombre en el encabezado"""
ls, ps, names = split_lines(DUO)
assert names == {1: "Don Omar", 2: "Romeo Santos"}, names
assert [" ".join(l) for l in ls] == [
    "Ella y yo",
    "Ay, el amor",
    "Y me dijo:",
    "Ella y yo, ella y yo",
    "Sin nombre en el encabezado",
], ls
assert ps == [1, 2, 2, 3, None], ps
print('  ok  dueto: encabezados → partes; ad-libs y "Y me dijo:" no son nombres')
print("  OK")
