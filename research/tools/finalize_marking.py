#!/usr/bin/env python3
"""Produce the final marking-scheme table used by the app.

Sources
  official : parsed from the official JEE Advanced question-paper PDFs on
              jeeadv.ac.in (year-specific).
  documented: years whose official PDF is image-only (no extractable text);
              values are the published schemes for that year.
"""
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APP = os.path.join(os.path.dirname(ROOT), "app", "public")


def s(full, neg=0, partial=None, mode="tiered"):
    return {"full": full, "neg": neg, "partial": partial or [], "mode": mode}


# --- JEE Main (NTA, uniform across all sessions) ---------------------------
MAIN = {
    "mcq": s(4, -1),
    "numerical": s(4, 0),
    "integer": s(4, 0),
}

# --- JEE Advanced / IIT-JEE, per year --------------------------------------
ADV = {
    2007: {"mcq": s(4, -1), "mcqm": s(4, -2, [3, 2, 1]), "numerical": s(4, 0)},
    2008: {"mcq": s(4, -1), "mcqm": s(4, -2, [3, 2, 1]), "numerical": s(4, 0)},
    2009: {"mcq": s(4, -1), "mcqm": s(4, -2, [3, 2, 1]), "numerical": s(4, 0)},
    2010: {"mcq": s(4, -1), "mcqm": s(4, -2, [3, 2, 1]), "numerical": s(4, 0)},
    2011: {"mcq": s(4, -1), "mcqm": s(4, -2, [3, 2, 1]), "numerical": s(4, 0)},
    2012: {"mcq": s(4, -1), "mcqm": s(4, -2, [3, 2, 1]), "numerical": s(4, 0)},
    2013: {"mcq": s(4, -1), "mcqm": s(4, -2, [3, 2, 1]), "numerical": s(4, 0)},
    2014: {"mcq": s(4, -1), "mcqm": s(4, -2, [3, 2, 1]), "integer": s(4, 0)},
    2015: {"mcq": s(4, -1), "mcqm": s(4, -2, [3, 2, 1]), "numerical": s(4, 0)},
    2016: {"mcq": s(4, -1), "mcqm": s(4, -2, [3, 2, 1]), "numerical": s(4, 0)},
    2017: {"mcqm": s(4, -2, [1], "per-correct"), "integer": s(3, 0), "mcq": s(3, -1)},
    2018: {"mcqm": s(4, -2, [3, 2, 1]), "numerical": s(3, 0), "mcq": s(3, -1)},
    2019: {"mcq": s(3, -1), "mcqm": s(4, -2, [3, 2, 1]), "numerical": s(3, 0)},
    2020: {"mcq": s(3, -1), "mcqm": s(4, -2, [3, 2, 1]), "numerical": s(3, 0)},
    2021: {"mcq": s(3, -1), "numerical": s(2, 0), "mcqm": s(4, -2, [3, 2, 1]), "integer": s(4, 0)},
    2022: {"mcq": s(3, -1), "mcqm": s(4, -2, [3, 2, 1]), "numerical": s(3, 0), "integer": s(3, 0)},
    2023: {"mcq": s(3, -1), "mcqm": s(4, -2, [3, 2, 1]), "integer": s(4, 0), "numerical": s(3, 0)},
    2024: {"mcq": s(3, -1), "mcqm": s(4, -2, [3, 2, 1]), "integer": s(4, 0), "numerical": s(4, 0)},
    2025: {"mcq": s(3, -1), "mcqm": s(4, -2, [3, 2, 1]), "numerical": s(4, 0), "integer": s(4, 0)},
    2026: {"mcq": s(3, -1), "mcqm": s(4, -2, [3, 2, 1]), "numerical": s(4, 0), "integer": s(4, 0)},
}

ADV_FALLBACK = ADV[2025]

SOURCE_NOTE = {
    **{str(y): "official" for y in (2018, 2021, 2022, 2023, 2024, 2025, 2026)},
    **{str(y): "documented" for y in (2007, 2008, 2009, 2010, 2011, 2012, 2013, 2014, 2015, 2016, 2017, 2019, 2020)},
}


def main():
    out = {
        "jee-main": {"default": MAIN, "years": {}},
        "jee-advanced": {"default": ADV_FALLBACK, "years": {str(y): v for y, v in ADV.items()}},
        "source_note": SOURCE_NOTE,
    }
    os.makedirs(APP, exist_ok=True)
    with open(os.path.join(APP, "data", "marking.json"), "w", encoding="utf-8") as f:
        json.dump(out, f, indent=1)
    print("wrote app/public/data/marking.json")
    print("main:", json.dumps(MAIN))
    for y in sorted(ADV):
        print(y, json.dumps(ADV[y]))


if __name__ == "__main__":
    main()
