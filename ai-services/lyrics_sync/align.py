"""
Put the singer's real words on Whisper's timings.

Whisper is good at *when* something is sung and bad at *what* is sung in
reggaeton, old recordings and heavy autotune. So when the user pastes the
correct lyrics, the words come from the user and only the timings come from
Whisper: both word lists are lined up with difflib, every matched word becomes
an anchor, and the words Whisper misheard are spread between the anchors
around them.
"""

import difflib
import re
import unicodedata
from typing import List, Tuple

# A plausible length for a sung word that no anchor pins down.
WORD_SECONDS = 0.35
# Below this share of recognised words the timings would be guesses.
MIN_MATCH_RATIO = 0.20

_LRC_STAMP = re.compile(r"\[\d+:\d+(?:[.:]\d+)?\]")
# chorus markers and similar notes people paste along with lyrics
_SECTION = re.compile(r"^\s*[\[(].*[\])]\s*$")


def looks_like_lrc(text: str) -> bool:
    """True when most lyric lines carry an [mm:ss] timestamp."""
    lines = [l for l in text.splitlines() if l.strip()]
    stamped = sum(1 for l in lines if _LRC_STAMP.match(l.strip()))
    return bool(lines) and stamped >= max(3, len(lines) // 2)


def sound_key(word: str) -> str:
    """Spelling-proof key: accents, punctuation, case and the letter swaps
    Spanish writers make (b/v, z/s, ll/y, silent h, doubled letters) ignored,
    so "Bebé", "bebe" and "vebe" all match."""
    w = unicodedata.normalize("NFKD", word.lower())
    w = "".join(c for c in w if c.isalnum())
    w = w.replace("ll", "y").replace("v", "b").replace("z", "s").replace("h", "")
    w = re.sub(r"(.)\1+", r"\1", w)
    return w


# "Don Omar:" on a line of its own, as some lyric sites write it
_NAME_LINE = re.compile(r"^[^\s\[(][^:]{0,40}:$")
# section words that are not singers ("[Coro]", "[Verso 2]", "[Chorus]")
_SECTION_WORDS = re.compile(
    r"^(coro|estribillo|verso|estrofa|pre-?coro|puente|intro|outro|interludio|refr[aá]n|"
    r"chorus|verse|pre-?chorus|bridge|hook|refrain|post-?chorus)\b[\s\d]*$",
    re.I,
)
_NAME_SPLIT = re.compile(r"\s*(?:&|,|\+|\by\b|\band\b|\bx\b|\bft\.?|\bfeat\.?)\s*", re.I)


def _looks_like_name(s: str) -> bool:
    """ "Don Omar" or "Romeo Santos & Don Omar" — not a lyric like "Y me dijo"."""
    words = s.split()
    joiners = {"y", "&", "x", "ft", "ft.", "feat", "feat.", "and"}
    return (
        0 < len(words) <= 5
        and all(w[0].isupper() or w.lower() in joiners for w in words)
        and any(w[0].isupper() for w in words)
    )


def _header_singers(line: str):
    """Singer names in a section header, or None when the line is not a header.
    "[Coro: Don Omar & Romeo Santos]" → ["Don Omar", "Romeo Santos"];
    "[Coro]" → [] (a header that names nobody)."""
    s = line.strip()
    if s.startswith("[") and s.endswith("]"):
        s = s[1:-1].strip()
    elif _NAME_LINE.match(s) and _looks_like_name(s[:-1]):
        s = s[:-1].strip()
    else:
        return None
    who = s.split(":", 1)[1] if ":" in s else ("" if _SECTION_WORDS.match(s) else s)
    return [n.strip() for n in _NAME_SPLIT.split(who) if n.strip() and not _SECTION_WORDS.match(n.strip())]


def split_lines(text: str):
    """The pasted lyrics as lines of words, plus who sings each one.

    Returns (lines, parts, names): parts[i] is 1 or 2 for the first or second
    singer named in the section headers, 3 when a header names both, None when
    no header says. names maps 1 and 2 to those singers' names.
    """
    lines, parts, names = [], [], {}
    current = None
    for raw in text.splitlines():
        line = raw.strip()
        if not line:
            continue
        if line.startswith("(") and line.endswith(")"):
            continue  # backing vocals / ad-libs: not sung by the lead, not a header
        singers = _header_singers(line)
        if singers is not None:
            ids = set()
            for n in singers:
                key = n.lower()
                found = next((k for k, v in names.items() if v.lower() == key), None)
                if found is None and len(names) < 2:
                    found = len(names) + 1
                    names[found] = n
                if found:
                    ids.add(found)
            current = 3 if ids == {1, 2} else (ids.pop() if len(ids) == 1 else None)
            continue
        words = line.split()
        if words:
            lines.append(words)
            parts.append(current)
    return lines, parts, names


def align(text: str, heard: List[Tuple[str, float, float]], duration: float = 0.0):
    """Return (lines, match_ratio, part_names).

    text   the correct lyrics, one sung line per line
    heard  Whisper's words as (word, start, end), in order
    lines  [{"text", "start", "end", "words": [{"word","start","end","score"}]}]
    """
    lines, parts, names = split_lines(text)
    words = [w for line in lines for w in line]
    if not words:
        raise ValueError("La letra está vacía.")
    line_of = [i for i, line in enumerate(lines) for _ in line]

    a = [sound_key(w) for w in words]
    b = [sound_key(w) for w, _, _ in heard]
    times: List[Tuple[float, float] | None] = [None] * len(words)
    matched = 0
    for blk in difflib.SequenceMatcher(None, a, b, autojunk=False).get_matching_blocks():
        for k in range(blk.size):
            _, s, e = heard[blk.b + k]
            times[blk.a + k] = (s, max(e, s + 0.05))
            matched += 1
    ratio = matched / len(words)
    if ratio < MIN_MATCH_RATIO:
        raise ValueError(
            f"La IA solo reconoció {ratio:.0%} de las palabras, no alcanza para sincronizar. "
            "Busca la letra en LrcLib o pégala con tiempos (formato LRC)."
        )

    _fill_gaps(times, line_of, duration)

    out = []
    for i, line in enumerate(lines):
        idx = [j for j, li in enumerate(line_of) if li == i]
        ws = [
            {"word": words[j], "start": round(times[j][0], 3), "end": round(times[j][1], 3), "score": 1.0} for j in idx
        ]
        out.append(
            {
                "text": " ".join(line),
                "start": ws[0]["start"],
                "end": ws[-1]["end"],
                "words": ws,
                "part": parts[i] if len(names) == 2 else None,
            }
        )

    # keep each line on screen until the next one starts, unless there is a long
    # instrumental gap between them
    for cur, nxt in zip(out, out[1:]):
        if nxt["start"] - cur["end"] < 2.0:
            cur["end"] = max(cur["end"], nxt["start"])
        cur["end"] = min(cur["end"], nxt["start"])
    return out, ratio, (names if len(names) == 2 else None)


def _fill_gaps(times, line_of, duration):
    """Give every unmatched word a time between the anchors around it.

    Words on the same line as the anchor before them are sung right after it;
    words on the line of the next anchor are sung right before it; whole lines
    with no anchor at all are spread over whatever time is left in between.
    """
    n = len(times)
    i = 0
    while i < n:
        if times[i] is not None:
            i += 1
            continue
        j = i
        while j < n and times[j] is None:
            j += 1
        prev_end = times[i - 1][1] if i > 0 else None
        next_start = times[j][0] if j < n else None

        if prev_end is None and next_start is None:  # cannot happen: ratio > 0
            prev_end = 0.0
        if prev_end is None:  # before the first anchor
            start = max(0.0, next_start - (j - i) * WORD_SECONDS)
            _spread(times, i, j, start, next_start)
        elif next_start is None:  # after the last anchor
            end = prev_end + (j - i) * WORD_SECONDS
            if duration:
                end = min(end, duration)
            _spread(times, i, j, prev_end, max(end, prev_end + 0.05))
        else:
            gap = max(next_start - prev_end, 0.05)
            run = range(i, j)
            head = [k for k in run if line_of[k] == line_of[i - 1]]
            tail = [k for k in run if j < n and line_of[k] == line_of[j] and k not in head]
            middle = [k for k in run if k not in head and k not in tail]
            need = (len(head) + len(tail)) * WORD_SECONDS
            if middle or need > gap:
                # spread everything evenly: the words fill the whole gap
                _spread(times, i, j, prev_end, next_start)
            else:
                if head:
                    _spread(times, head[0], head[-1] + 1, prev_end, prev_end + len(head) * WORD_SECONDS)
                if tail:
                    _spread(times, tail[0], tail[-1] + 1, next_start - len(tail) * WORD_SECONDS, next_start)
        i = j


def _spread(times, i, j, start, end):
    step = (end - start) / max(j - i, 1)
    for k in range(i, j):
        s = start + (k - i) * step
        times[k] = (s, s + step)
