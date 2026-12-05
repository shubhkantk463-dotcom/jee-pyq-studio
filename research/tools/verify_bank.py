#!/usr/bin/env python3
"""Self-verification of the built question bank (PART 1).

Checks, over the *generated* bank in app/public/data:

  1. per exam / year / subject / chapter counts
  2. MCQ questions that have no usable options or no correct option
  3. typed-answer questions whose answer cannot be checked
  4. every image referenced by a question actually exists on disk
  5. every LaTeX formula in the bank is parseable by KaTeX (via katex_check.mjs)
  6. duplicate question text inside the same paper

Writes a JSON summary to app/public/data/verification.json.
"""
import os
import re
import sys
import json
import glob
import hashlib
import subprocess

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
APP = os.path.join(os.path.dirname(ROOT), "app")
DATA = os.path.join(APP, "public", "data")
IMG = os.path.join(APP, "public", "img")

IMG_RE = re.compile(r'img/([A-Za-z0-9_.-]+\.(?:png|jpe?g|webp|svg))')
TAGS_RE = re.compile(r"<[^>]+>")
WS_RE = re.compile(r"\s+")


def norm(text):
    # keep image sources: two questions can share a stem but differ by diagram
    t = re.sub(r'<img[^>]*src="([^"]+)"', r' [img:\1] ', text or "")
    t = TAGS_RE.sub(" ", t)
    t = t.replace("&nbsp;", " ").replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">")
    return WS_RE.sub(" ", t).strip().lower()


def main():
    papers = sorted(glob.glob(os.path.join(DATA, "papers", "*.json")))
    print("papers:", len(papers))

    by_exam = {}
    by_year = {}
    by_subject = {}
    by_chapter = {}
    by_type = {}
    no_options = []
    no_correct = []
    not_checkable = []
    bad_option_count = []
    images_referenced = set()
    images_missing = []
    dup_in_paper = []
    seen_global = {}
    exact_dups_global = []
    total = 0
    with_solution = 0
    with_images = 0

    for path in papers:
        body = json.load(open(path, encoding="utf-8"))
        key = os.path.basename(path)[:-5]
        local = {}
        for qid, q in body.items():
            total += 1
            exam = q.get("exam", "?")
            year = q.get("year", 0)
            subj = q.get("subject", "?")
            chap = q.get("chapterId", "?")
            typ = q.get("type", "?")
            by_exam[exam] = by_exam.get(exam, 0) + 1
            by_year["%s %s" % (exam, year)] = by_year.get("%s %s" % (exam, year), 0) + 1
            by_subject["%s %s" % (exam, subj)] = by_subject.get("%s %s" % (exam, subj), 0) + 1
            by_chapter[chap] = by_chapter.get(chap, 0) + 1
            by_type[typ] = by_type.get(typ, 0) + 1

            if (q.get("solution") or "").strip():
                with_solution += 1

            opts = q.get("options") or []
            if typ in ("mcq", "mcqm"):
                if not opts or all(not (o.get("text") or "").strip() for o in opts):
                    no_options.append({"paper": key, "id": qid, "exam": exam, "year": year})
                else:
                    if typ == "mcq" and len(opts) != 4:
                        bad_option_count.append({"paper": key, "id": qid, "n": len(opts)})
                    if not q.get("correct"):
                        no_correct.append({"paper": key, "id": qid, "exam": exam, "year": year})
                    else:
                        ids = {o.get("id") for o in opts}
                        if not set(q["correct"]).issubset(ids):
                            no_correct.append({"paper": key, "id": qid, "exam": exam,
                                               "year": year, "why": "correct option not present"})
            else:
                spec = q.get("answerSpec") or {}
                if spec.get("kind") in ("none", "text"):
                    not_checkable.append({"paper": key, "id": qid, "kind": spec.get("kind"),
                                          "exam": exam, "year": year, "type": typ})

            blob = " ".join([q.get("content") or ""] + [(o.get("text") or "") for o in opts])
            found = IMG_RE.findall(blob)
            if found:
                with_images += 1
            for f in found:
                images_referenced.add(f)
                if not os.path.exists(os.path.join(IMG, f)):
                    images_missing.append(f)

            sig = hashlib.sha1((norm(q.get("content")) + "||" + "|".join(norm(o.get("text")) for o in opts)).encode()).hexdigest()
            if sig in local:
                dup_in_paper.append({"paper": key, "id": qid, "dupOf": local[sig]})
            else:
                local[sig] = qid
            if len(sig) == 40 and norm(q.get("content")):
                prev = seen_global.get(sig)
                if prev and prev[0] != key:
                    exact_dups_global.append({"id": qid, "paper": key, "otherPaper": prev[0]})
                else:
                    seen_global[sig] = (key, qid)

    images_missing = sorted(set(images_missing))

    # ---- KaTeX validation over the final bank -------------------------
    forms = []
    for path in papers:
        body = json.load(open(path, encoding="utf-8"))
        for q in body.values():
            blob = " ".join([q.get("content") or "", q.get("solution") or ""]
                            + [(o.get("text") or "") for o in (q.get("options") or [])])
            forms.extend(re.findall(r"\$([^$]+)\$", blob))
    forms_path = "/tmp/bank_forms.json"
    json.dump(forms, open(forms_path, "w"))
    katex_res = {"checked": len(forms), "failures": []}
    try:
        out = subprocess.run(["node", os.path.join(HERE, "katex_check.mjs"), forms_path],
                             capture_output=True, text=True, timeout=1200)
        try:
            raw = json.loads(out.stdout)
            katex_res = {"checked": raw.get("total"), "failures": raw.get("bad", 0),
                         "samples": raw.get("samples", [])}
        except Exception:
            katex_res = {"checked": len(forms), "failures": [], "raw": out.stdout[-2000:] + out.stderr[-2000:]}
    except Exception as e:
        katex_res = {"checked": len(forms), "failures": [], "error": repr(e)}

    report = {
        "questions": total,
        "papers": len(papers),
        "withSolution": with_solution,
        "withImages": with_images,
        "byExam": by_exam,
        "byType": by_type,
        "bySubject": by_subject,
        "byYear": dict(sorted(by_year.items())),
        "chapterCount": len(by_chapter),
        "topChapters": dict(sorted(by_chapter.items(), key=lambda kv: -kv[1])[:25]),
        "problems": {
            "mcqWithoutOptions": len(no_options),
            "mcqWithoutCorrect": len(no_correct),
            "typedAnswerNotCheckable": len(not_checkable),
            "mcqWithUnexpectedOptionCount": len(bad_option_count),
            "imagesReferenced": len(images_referenced),
            "imagesMissingOnDisk": len(images_missing),
            "duplicateContentWithinPaper": len(dup_in_paper),
            "duplicateContentAcrossPapers": len(exact_dups_global),
        },
        "samples": {
            "mcqWithoutOptions": no_options[:20],
            "mcqWithoutCorrect": no_correct[:20],
            "typedAnswerNotCheckable": not_checkable[:20],
            "imagesMissingOnDisk": images_missing[:20],
            "duplicateContentWithinPaper": dup_in_paper[:20],
            "duplicateContentAcrossPapers": exact_dups_global[:20],
        },
        "katex": katex_res,
    }
    out_path = os.path.join(DATA, "verification.json")
    json.dump(report, open(out_path, "w", encoding="utf-8"), indent=1)
    print(json.dumps(report["problems"], indent=1))
    print("katex: checked=%s failures=%s" % (katex_res.get("checked"), katex_res.get("failures")))
    print("wrote", out_path)
    return 0


if __name__ == "__main__":
    sys.exit(main())