#!/usr/bin/env python3
"""Build the paper manifest from the ExamSIDE `papers` catalogue."""
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from scrape import parse_svelte_data, fetch, find_papers  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

MAIN_PROBE = "https://questions.examside.com/past-years/year-wise/jee/jee-main/jee-main-2019-online-9th-january-morning-slot/__data.json"
ADV_PROBE = "https://questions.examside.com/past-years/year-wise/jee/jee-advanced/jee-advanced-2024-paper-2-online/__data.json"


def catalogue(url):
    nodes = parse_svelte_data(fetch(url))
    for n in nodes:
        ps = find_papers(n)
        if ps:
            return ps
    return []


def main():
    out = []
    seen = set()

    for url, exam, kpat in (
        (MAIN_PROBE, "jee-main", r"^jee-main-(\d{4})(?:-|$)"),
        (ADV_PROBE, "jee-advanced", r"^(?:jee-advanced|iit-jee)-(\d{4})(?:-|$)"),
    ):
        cat = catalogue(url)
        print(exam, "catalogue size:", len(cat))
        for p in cat:
            if p.get("type") != "paper":
                continue
            key = p.get("key") or ""
            m = re.match(kpat, key)
            if not m:
                continue
            year = int(m.group(1))
            if key in seen:
                continue
            seen.add(key)
            out.append({
                "key": key,
                "exam": exam,
                "slug": exam,
                "year": year,
                "title": p.get("title"),
                "date": p.get("date"),
                "is_online": p.get("isOnline"),
                "languages": p.get("languages") or [],
                "url": "https://questions.examside.com/past-years/year-wise/jee/%s/%s" % (exam, key),
            })

    # --- AIEEE (CBSE, 2002-2012): same catalogue, different key prefix. These
    #     live under the jee-main URL slug on the site.
    for p in catalogue(MAIN_PROBE):
        if p.get("type") != "paper":
            continue
        key = p.get("key") or ""
        m = re.match(r"^aieee-(\d{4})(?:-|$)", key)
        if not m:
            continue
        if key in seen:
            continue
        seen.add(key)
        out.append({
            "key": key,
            "exam": "aieee",
            "slug": "jee-main",
            "year": int(m.group(1)),
            "title": p.get("title"),
            "date": p.get("date"),
            "is_online": p.get("isOnline"),
            "languages": p.get("languages") or [],
            "url": "https://questions.examside.com/past-years/year-wise/jee/jee-main/%s" % key,
        })

    out.sort(key=lambda x: (x["exam"], x["year"], x["key"]))
    with open(os.path.join(ROOT, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)

    import collections
    c = collections.Counter((p["exam"], p["year"]) for p in out)
    print("total papers:", len(out))
    for (e, y), n in sorted(c.items()):
        print("  %-14s %s : %d" % (e, y, n))


if __name__ == "__main__":
    main()
