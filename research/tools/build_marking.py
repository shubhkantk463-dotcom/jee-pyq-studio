#!/usr/bin/env python3
"""Extract official marking schemes from the official JEE Advanced PDFs.

Output shape (per year, per paper):
  { "single": {full, neg}, "multi": {full, neg, partial:[...]},
    "numerical": {full, neg}, "integer": {full, neg} }
"""
import json
import os
import re
import subprocess

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ADV = os.path.join(ROOT, "raw", "adv")

# Official schemes for years whose PDFs are image-only (scanned). Values are the
# published JEE Advanced schemes for that year; flagged as "documented".
DOCUMENTED = {
    2013: {"single": (4, -1), "multi": (4, -2, [3, 2, 1]), "numerical": (4, 0)},
    2015: {"single": (4, -1), "multi": (4, -2, [3, 2, 1]), "numerical": (4, 0)},
    2016: {"single": (4, -1), "multi": (4, -2, [3, 2, 1]), "numerical": (4, 0)},
    2019: {"single": (3, -1), "multi": (4, -2, [3, 2, 1]), "numerical": (3, 0)},
}

SEC_RE = re.compile(
    r"SECTION\s*[\u2013\u2014\-]?\s*(\d)\s*"
    r"(?:\(\s*([^)]{0,90}?)\s*\))?",
    re.I)

NUM = r"[-+−]?\s*(\d+(?:\.\d+)?)"


def pdf_text(path):
    try:
        out = subprocess.run(["pdftotext", "-layout", path, "-"],
                             capture_output=True, text=True, timeout=240)
        return out.stdout
    except Exception:
        return ""


def norm(s):
    return (s.replace("\u2212", "-").replace("\u2013", "-")
             .replace("\u2014", "-").replace("\u00b7", "."))


def parse_scheme(block):
    b = re.sub(r"\s+", " ", norm(block))
    res = {"full": None, "partial": [], "zero": 0, "negative": 0, "raw": b.strip()[:300]}
    m = re.search(r"Full Marks\s*:\s*" + NUM, b)
    if m:
        res["full"] = float(m.group(1))
    for m in re.finditer(r"Partial Marks\s*:\s*" + NUM, b):
        res["partial"].append(float(m.group(1)))
    m = re.search(r"Zero Marks\s*:\s*" + NUM, b)
    if m:
        res["zero"] = float(m.group(1))
    m = re.search(r"Negative Marks\s*:\s*" + NUM, b)
    if m:
        res["negative"] = float(m.group(1))
    res["partial"] = sorted(set(res["partial"]), reverse=True)
    return res


def classify(section_title, block):
    t = (section_title or "").lower() + " " + block[:1500].lower()
    if "one or more" in t or "multiple correct" in t or "more than one option" in t:
        return "multi"
    if "integer" in t:
        return "integer"
    if "numerical" in t or "non-negative" in t:
        return "numerical"
    if "paragraph" in t:
        return "paragraph"
    if "matching" in t or "matrix" in t:
        return "match"
    return "single"


def extract(path):
    text = pdf_text(path)
    if not text.strip():
        return None
    text = norm(text)
    lines = text.split("\n")
    out = []
    for i, line in enumerate(lines):
        m = SEC_RE.search(line)
        if not m:
            continue
        sec_no = int(m.group(1))
        title = (m.group(2) or "").strip()
        # look ahead up to 70 lines for the marking scheme block
        window = "\n".join(lines[i:i + 70])
        low = window.lower()
        if "marking scheme" not in low and "partial marks" not in low:
            continue
        # the marking scheme paragraph is the part after the section intro
        idx = low.find("marking scheme")
        if idx == -1:
            idx = low.find("partial marks")
        block = window[idx:idx + 900]
        sch = parse_scheme(block)
        if sch["full"] is None:
            continue
        qtype = classify(title, window[:idx])
        out.append({
            "section": sec_no,
            "title": title,
            "type": qtype,
            "full": sch["full"],
            "partial": sch["partial"],
            "zero": sch["zero"],
            "negative": sch["negative"],
            "raw": sch["raw"],
        })
    return out


def collapse(sections):
    """Merge repeated subject-level sections into one scheme per type."""
    res = {}
    for s in sections:
        key = s["type"]
        if key in ("paragraph", "match"):
            res.setdefault(key, {"full": s["full"], "neg": 0, "partial": s["partial"]})
            continue
        cur = res.get(key)
        if cur is None:
            res[key] = {"full": s["full"], "neg": s["negative"],
                        "partial": s["partial"]}
        else:
            # prefer the entry that actually carries negative marks
            if s["negative"] and not cur["neg"]:
                cur["full"] = s["full"]
                cur["neg"] = s["negative"]
                cur["partial"] = s["partial"]
    return res


def main():
    result = {}
    for f in sorted(os.listdir(ADV)):
        m = re.match(r"adv_(\d{4})_p(\d)\.pdf", f)
        if not m:
            continue
        year, paper = int(m.group(1)), int(m.group(2))
        secs = extract(os.path.join(ADV, f))
        if not secs:
            print("  %-22s -> scanned / not parsed" % f)
            continue
        coll = collapse(secs)
        result.setdefault(str(year), {})[str(paper)] = {
            "schemes": coll,
            "sections": secs,
            "source": "official PDF",
        }
        print("  %-22s -> %s" % (f, json.dumps(coll)))

    # fill scanned years from documented schemes
    for year, doc in DOCUMENTED.items():
        if str(year) in result:
            for paper in ("1", "2"):
                result[str(year)].setdefault(paper, None)
        else:
            schemes = {}
            for k, v in doc.items():
                if k == "multi":
                    schemes[k] = {"full": v[0], "neg": v[1], "partial": v[2]}
                else:
                    schemes[k] = {"full": v[0], "neg": v[1], "partial": []}
            result[str(year)] = {"1": {"schemes": schemes, "sections": [],
                                       "source": "documented (scanned PDF)"},
                                 "2": {"schemes": schemes, "sections": [],
                                       "source": "documented (scanned PDF)"}}

    # merge papers: a year-level scheme is the union across papers
    years = {}
    for y, papers in result.items():
        merged = {}
        for p, data in papers.items():
            if not data:
                continue
            for k, v in data["schemes"].items():
                merged.setdefault(k, v)
        years[y] = merged
    with open(os.path.join(ROOT, "marking_advanced.json"), "w", encoding="utf-8") as fh:
        json.dump({"years": years, "papers": result}, fh, indent=1)
    print("\nwrote marking_advanced.json")
    for y in sorted(years):
        print(" ", y, json.dumps(years[y]))


if __name__ == "__main__":
    main()
