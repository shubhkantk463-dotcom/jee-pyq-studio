"""Parse a stored answer into a machine-checkable spec.

IIT-JEE / JEE Advanced papers from the typed-answer era store answers like
``4.87g``, ``59.33%``, ``890 TO 900`` or ``273 OR 0``.  A student in the exam
hall types a bare number, so the raw string cannot be compared literally.
This module turns those into an explicit spec:

    {"kind": "exact", "value": 4.87, "unit": "g"}
    {"kind": "range", "min": 890, "max": 900}
    {"kind": "set",   "values": [273, 0]}
    {"kind": "text",  "text": "Al 54.87%, Mg 45.13%"}
    {"kind": "none"}

The same kinds are understood by the browser (see app/src/lib/scoring.ts), so
the two sides stay in sync.
"""
import re

NUM = r"[-+]?\d*\.?\d+(?:[eE][-+]?\d+)?"

_JUNK = re.compile(r"^(solve it\.?|solution|none|tbd|\?+)$", re.I)


def _strip_tex(s: str) -> str:
    """Remove LaTeX delimiters and the most common wrapper commands."""
    s = re.sub(r"\\text\s*\{([^}]*)\}", r"\1", s)
    s = s.replace("\\(", " ").replace("\\)", " ")
    s = s.replace("\\[", " ").replace("\\]", " ")
    s = s.replace("$", " ").replace("\\%", "%").replace("\\," , " ")
    s = s.replace("\\ ", " ").replace("~", " ")
    return s.strip()


def _num(tok: str):
    try:
        v = float(tok)
    except (TypeError, ValueError):
        return None
    return v


def _single_number(txt: str):
    """Return (value, unit) for a string that is one number plus an optional unit."""
    t = txt.strip()
    m = re.match(r"^\s*(" + NUM + r")\s*(.*)$", t)
    if not m:
        return None
    val = _num(m.group(1))
    if val is None:
        return None
    unit = m.group(2).strip().strip(".").strip()
    # a trailing unit should be short and not a sentence
    if len(unit) > 12 or re.search(r"[0-9]", unit):
        return None
    return val, (unit or "")


def _range(txt: str):
    m = re.search(r"(" + NUM + r")\s*(?:TO|to|To)\s*(" + NUM + r")", txt)
    if not m:
        return None
    a, b = _num(m.group(1)), _num(m.group(2))
    if a is None or b is None:
        return None
    return (min(a, b), max(a, b))


def parse_answer(ans):
    """Build an answer spec from the stored answer value."""
    if ans is None:
        return {"kind": "none"}
    raw = str(ans).strip()
    if not raw:
        return {"kind": "none"}
    txt = _strip_tex(raw)
    if not txt or _JUNK.match(txt):
        return {"kind": "none"}

    # "273 OR 0" / "273OR0" -> a set of acceptable values.
    # The separator must sit between numbers, so words such as "FORCE" are safe.
    parts = [p.strip() for p in re.split(r"(?<=[\d\]\)])\s*OR\s*(?=[\d\[\(])", txt, flags=re.I) if p.strip()]
    if len(parts) > 1:
        vals, ranges, ok = [], [], True
        for p in parts:
            r = _range(p)
            if r:
                ranges.append(list(r))
            else:
                sn = _single_number(p)
                if sn is None:
                    ok = False
                    break
                vals.append(sn[0])
        if ok and (vals or ranges):
            if ranges and not vals:
                return {"kind": "ranges", "ranges": ranges}
            if vals and not ranges:
                return {"kind": "set", "values": vals}
            return {"kind": "text", "text": txt}

    # "890 TO 900"
    r = _range(txt)
    if r:
        return {"kind": "range", "min": r[0], "max": r[1]}

    # a bare number, optionally with a unit
    sn = _single_number(txt)
    if sn:
        return {"kind": "exact", "value": sn[0], "unit": sn[1]}

    # "1.35 M, 1.52 m, 180.4 ml" -> several answers, compare as text
    return {"kind": "text", "text": txt}


def spec_is_checkable(spec) -> bool:
    return spec and spec.get("kind") in ("exact", "range", "set", "ranges")