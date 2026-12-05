#!/usr/bin/env python3
"""
JEE PYQ scraper.

Pulls the full corpus from the ExamSIDE SvelteKit data endpoints:
  paper page  __data.json  -> ordered question ids per subject
  question    __data.json  -> question text, options, correct_options,
                              explanation, chapter/topic taxonomy, images

Output: one JSON shard per paper under data/<exam>/<paper-key>.json
Resumable: existing shards are skipped.
"""
import json
import os
import re
import sys
import time
import threading
import random
import urllib.request
import urllib.error
from concurrent.futures import ThreadPoolExecutor, as_completed

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from devalue import load as _dval_load, unflatten  # noqa: E402

BASE = "https://questions.examside.com"
UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")
CACHE = os.path.join(ROOT, "cache")

_print_lock = threading.Lock()


def log(*a):
    with _print_lock:
        print(*a, flush=True)


def fetch(url, tries=4, timeout=60):
    """GET url -> bytes (gzip handled by urllib? no: we request identity)."""
    last = None
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={
                "User-Agent": UA,
                "Accept": "application/json,text/html;q=0.9,*/*;q=0.8",
                "Accept-Encoding": "gzip, deflate",
            })
            with urllib.request.urlopen(req, timeout=timeout) as r:
                data = r.read()
                enc = (r.headers.get("Content-Encoding") or "").lower()
                if enc == "gzip":
                    import gzip
                    data = gzip.decompress(data)
                elif enc == "deflate":
                    import zlib
                    data = zlib.decompress(data)
                return data
        except Exception as e:  # noqa: BLE001
            last = e
            time.sleep(1.2 * (i + 1) + random.random())
    raise last


def fetch_json(url):
    raw = fetch(url)
    return json.loads(raw.decode("utf-8"))


def parse_svelte_data(raw):
    """Parse a __data.json body into a list of node roots."""
    obj = json.loads(raw.decode("utf-8")) if isinstance(raw, bytes) else raw
    if isinstance(obj, dict) and "nodes" in obj:
        out = []
        for n in obj["nodes"]:
            if n.get("type") == "data":
                out.append(unflatten(n["data"]))
        return out
    return [unflatten(obj)]


def find_question(node, qid, seen=None):
    """Depth-first search for the question object with the given id.

    The devalue payload is a *graph* with shared references, so a naive DFS
    explores exponentially many paths. We track visited object ids.
    """
    if seen is None:
        seen = set()
    if id(node) in seen:
        return None
    seen.add(id(node))
    if isinstance(node, dict):
        if node.get("question_id") == qid and "question" in node:
            return node
        for v in node.values():
            r = find_question(v, qid, seen)
            if r is not None:
                return r
    elif isinstance(node, list):
        for v in node:
            r = find_question(v, qid, seen)
            if r is not None:
                return r
    return None


def find_papers(node, seen=None):
    """Collect the `papers` catalogue array anywhere in the payload."""
    if seen is None:
        seen = set()
    if id(node) in seen:
        return None
    seen.add(id(node))
    if isinstance(node, dict):
        p = node.get("papers")
        if isinstance(p, list) and p and isinstance(p[0], dict) and "key" in p[0]:
            return p
        for v in node.values():
            r = find_papers(v, seen)
            if r:
                return r
    elif isinstance(node, list):
        for v in node:
            r = find_papers(v, seen)
            if r:
                return r
    return None


def find_groups(node, seen=None):
    """Return list of subject groups: [{title, questions:[{question_id, content}]}]."""
    if seen is None:
        seen = set()
    if id(node) in seen:
        return None
    seen.add(id(node))
    if isinstance(node, dict):
        for key in ("questions", "groups"):
            v = node.get(key)
            if isinstance(v, list) and v and isinstance(v[0], dict) and "questions" in v[0]:
                return v
        for val in node.values():
            r = find_groups(val, seen)
            if r:
                return r
    elif isinstance(node, list):
        for v in node:
            r = find_groups(v, seen)
            if r:
                return r
    return None


IMG_RE = re.compile(r'<img[^>]+src="([^"]+)"', re.I)


def extract_images(*htmls):
    out = []
    for h in htmls:
        if not h:
            continue
        for u in IMG_RE.findall(h):
            u = u.replace("&amp;", "&")
            if u not in out:
                out.append(u)
    return out


def scrape_paper(paper):
    """paper: dict with key, exam, year, title, date, subject_groups(order)."""
    key = paper["key"]
    exam = paper["exam"]
    outdir = os.path.join(DATA, exam)
    os.makedirs(outdir, exist_ok=True)
    outfile = os.path.join(outdir, key + ".json")
    if os.path.exists(outfile) and os.path.getsize(outfile) > 50:
        return key, 0, 0, "cached"

    base = "%s/past-years/year-wise/jee/%s/%s" % (BASE, paper.get("slug", exam), key)
    try:
        raw = fetch(base + "/__data.json")
        nodes = parse_svelte_data(raw)
    except Exception as e:  # noqa: BLE001
        return key, 0, 0, "paper-fail:%s" % e

    groups = find_groups(nodes)
    if not groups:
        return key, 0, 0, "no-groups"

    records = []
    ok = 0
    for g in groups:
        subject = (g.get("title") or g.get("_id") or "").strip()
        qids = [q.get("question_id") for q in g.get("questions", []) if q.get("question_id")]
        for qid in qids:
            try:
                qraw = fetch(base + "/" + qid + "/__data.json")
                qnodes = parse_svelte_data(qraw)
                q = find_question(qnodes, qid)
                if not q:
                    continue
                en = (q.get("question") or {}).get("en") or {}
                content = en.get("content") or ""
                opts = en.get("options") or []
                expl = en.get("explanation") or ""
                rec = {
                    "question_id": qid,
                    "exam": exam,
                    "paper_key": key,
                    "paper_title": paper.get("title") or key,
                    "year": paper.get("year"),
                    "date": paper.get("date"),
                    "subject": q.get("subject") or subject.lower(),
                    "subject_title": subject,
                    "subject_group": q.get("subjectGroup"),
                    "chapter": q.get("chapter"),
                    "chapter_group": q.get("chapterGroup"),
                    "topic": q.get("topic"),
                    "topic_name": q.get("topicName"),
                    "tags": q.get("tags") or [],
                    "type": q.get("type"),
                    "marks": q.get("marks"),
                    "neg_marks": q.get("negMarks"),
                    "time_allotted": q.get("timeAllotted"),
                    "difficulty": q.get("difficulty"),
                    "exam_date": q.get("examDate"),
                    "is_bonus": q.get("isBonus"),
                    "is_out_of_syllabus": q.get("isOutOfSyllabus"),
                    "permalink": q.get("permalink"),
                    "content": content,
                    "options": [{"id": o.get("identifier"), "text": o.get("content")} for o in opts],
                    "correct_options": en.get("correct_options") or [],
                    "answer": en.get("answer"),
                    "explanation": expl,
                    "source": "examside",
                    "source_url": base + "/" + qid,
                }
                rec["images"] = extract_images(content, expl, *[o.get("content") for o in opts])
                records.append(rec)
                ok += 1
            except Exception as e:  # noqa: BLE001
                records.append({"question_id": qid, "exam": exam, "paper_key": key,
                                "subject": subject, "error": str(e)[:200]})
    with open(outfile, "w", encoding="utf-8") as f:
        json.dump({"paper": paper, "questions": records}, f, ensure_ascii=False)
    return key, ok, len(records) - ok, "ok"


def load_manifest():
    mf = os.path.join(ROOT, "manifest.json")
    if os.path.exists(mf):
        with open(mf, encoding="utf-8") as f:
            return json.load(f)
    return []


def main():
    manifest = load_manifest()
    if not manifest:
        log("no manifest.json - run build_manifest.py first")
        return
    only = sys.argv[1] if len(sys.argv) > 1 else None
    if only:
        manifest = [p for p in manifest if p["exam"] == only or p["key"] == only]
    workers = int(os.environ.get("WORKERS", "14"))
    log("scraping %d papers with %d workers" % (len(manifest), workers))
    done = 0
    t0 = time.time()
    total_q = 0
    with ThreadPoolExecutor(max_workers=workers) as ex:
        futs = {ex.submit(scrape_paper, p): p for p in manifest}
        for fut in as_completed(futs):
            p = futs[fut]
            try:
                key, ok, bad, status = fut.result()
            except Exception as e:  # noqa: BLE001
                key, ok, bad, status = p["key"], 0, 0, "err:%s" % e
            done += 1
            total_q += ok
            if done % 5 == 0 or status not in ("cached", "ok"):
                log("[%4d/%d] %-52s q=%-4s bad=%-3s %s (%.0fs, %d q)"
                    % (done, len(manifest), key[:52], ok, bad, status, time.time() - t0, total_q))
    log("DONE %d papers, %d questions, %.0fs" % (done, total_q, time.time() - t0))


if __name__ == "__main__":
    main()
