#!/usr/bin/env python3
"""Apply the LaTeX repair pass to the built question bank.

The builder already runs ``repair_latex`` while converting MathJax SVG, so a
freshly built bank is clean.  This script exists so the *existing* bank can be
repaired in place (no re-scrape, no re-download, no image work) and so the
pipeline can be re-run at any time.

    python3 fix_formulas.py
"""
import os
import sys
import json
import glob

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from latex_repair import repair_html  # noqa: E402

PAPERS = "/workspace/app/public/data/papers"


def main():
    files = sorted(glob.glob(os.path.join(PAPERS, "*.json")))
    print("papers:", len(files))
    changed_questions = 0
    changed_files = 0
    for path in files:
        body = json.load(open(path, encoding="utf-8"))
        dirty = False
        for qid, q in body.items():
            before = (q.get("content"), q.get("solution"), q.get("answer"))
            q["content"] = repair_html(q.get("content") or "")
            q["solution"] = repair_html(q.get("solution") or "")
            if q.get("answer"):
                q["answer"] = repair_html(q["answer"])
            for o in (q.get("options") or []):
                o["text"] = repair_html(o.get("text") or "")
            after = (q.get("content"), q.get("solution"), q.get("answer"))
            if before != after:
                changed_questions += 1
                dirty = True
        if dirty:
            with open(path, "w", encoding="utf-8") as f:
                json.dump(body, f, ensure_ascii=False, separators=(",", ":"))
            changed_files += 1
    print("repaired %d questions in %d files" % (changed_questions, changed_files))
    return 0


if __name__ == "__main__":
    sys.exit(main())
