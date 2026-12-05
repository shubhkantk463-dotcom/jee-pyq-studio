#!/usr/bin/env python3
"""Cross-check the scraped answers against OFFICIAL final answer keys.

Key formats differ by source, so the reader handles each explicitly:
  * JEE Advanced   -> option letters ("A", "AC"), numbers, ranges "[1.70 to 1.75]"
  * JEE Main 2026  -> "Correct Answer" column holds the option INDEX (1..4) for
                       MCQ rows and the value for numerical rows
  * JEE Main 23-25 -> the published document only carries the numerical rows

For every key file we try every plausible corpus paper and every plausible
question offset, then keep the alignment that agrees best. An alignment is only
accepted as a verification when it agrees on >=95% of the questions; otherwise
the file is reported as "alignment unresolved" rather than as a dispute, so a
mis-aligned key can never be shown to the user as a wrong answer.
"""
import json
import os
import re
from collections import Counter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")
KEYMAPS = os.path.join(ROOT, "keymaps")
MAIN_MCQ = 20          # JEE Main: questions 1..20 are MCQ, the rest numerical
ACCEPT = 0.95


def load_corpus():
    out = {}
    for exam in ("jee-main", "jee-advanced", "aieee"):
        d = os.path.join(DATA, exam)
        if not os.path.isdir(d):
            continue
        for fn in sorted(os.listdir(d)):
            if not fn.endswith(".json"):
                continue
            try:
                raw = json.load(open(os.path.join(d, fn), encoding="utf-8"))
            except Exception:
                continue
            groups = {}
            for q in raw.get("questions", []):
                if "options" not in q:
                    continue
                groups.setdefault((q.get("subject") or "").lower(), []).append(q)
            out[fn[:-5]] = groups
    return out


MONTHS = {"january": 1, "february": 2, "march": 3, "april": 4, "may": 5, "june": 6,
          "july": 7, "august": 8, "september": 9, "october": 10, "november": 11,
          "december": 12}


def paper_date(key):
    m = re.search(r"-online-(\d{1,2})(?:st|nd|rd|th)-([a-z]+)-", key)
    if not m:
        return None
    return int(m.group(1)), MONTHS.get(m.group(2))


def paper_shift(key):
    if "morning" in key:
        return "morning"
    if "evening" in key:
        return "evening"
    return None


def candidates(corpus, exam_id, year, date_hint, shift_hint):
    out = []
    for key in corpus:
        if exam_id == "jee-advanced":
            m = re.match(r"(?:jee-advanced|iit-jee)-(\d{4})-paper-(\d)", key)
            if not m or int(m.group(1)) != year:
                continue
        else:
            m = re.match(r"(?:jee-main|aieee)-(\d{4})-", key)
            if not m or int(m.group(1)) != year:
                continue
        if date_hint:
            pd = paper_date(key)
            if pd != date_hint:
                continue
        if shift_hint and shift_hint != "na":
            ps = paper_shift(key)
            if ps is None or ps != shift_hint:
                continue
        out.append(key)
    return out


def official_value(v, qnum, is_main):
    """-> (kind, value). kind in letters|dropped|numeric|skip"""
    s = str(v).strip()
    if " or " in s.lower():
        return "dropped", s
    if s.startswith("["):
        nums = re.findall(r"-?\d+(?:\.\d+)?", s)
        return "numeric", s
    t = re.sub(r"[\s,]+", "", s)
    if re.fullmatch(r"[A-Da-d]{1,4}", t):
        return "letters", "".join(sorted(set(t.upper())))
    if re.fullmatch(r"-?\d+(\.\d+)?", t):
        # JEE Main publishes the option INDEX for MCQ rows
        if is_main and qnum is not None and qnum <= MAIN_MCQ and t in ("1", "2", "3", "4"):
            return "letters", "ABCD"[int(t) - 1]
        return "numeric", t
    return "skip", s


def num_eq(a, b):
    if a is None:
        return None
    m = re.search(r"-?\d+(?:\.\d+)?", str(a).strip())
    if not m:
        return None
    av = float(m.group(0))
    nums = re.findall(r"-?\d+(?:\.\d+)?", str(b))
    if len(nums) >= 2:
        lo, hi = float(nums[0]), float(nums[1])
        if lo > hi:
            lo, hi = hi, lo
        pad = max(1e-9, (hi - lo) * 1e-6)
        return lo - pad <= av <= hi + pad
    if len(nums) == 1:
        bv = float(nums[0])
        return abs(av - bv) <= max(1e-6, abs(bv) * 1e-6)
    return None


def try_align(qs, amap, is_main, offset=0):
    """Score one (paper, offset) alignment -> (agree, checked, bad)"""
    agree = 0
    checked = 0
    bad = []
    for num, off in amap.items():
        try:
            n = int(num)
        except ValueError:
            continue
        idx = n - 1 - offset
        if idx < 0 or idx >= len(qs):
            continue
        kind, val = official_value(off, n, is_main)
        if kind == "skip":
            continue
        if kind == "letters":
            mine = "".join(sorted({str(c).upper() for c in (qs[idx].get("correct_options") or [])}))
            if not mine:
                continue
            checked += 1
            if mine == val:
                agree += 1
            else:
                bad.append({"n": n, "mine": mine, "official": val})
        elif kind == "numeric":
            ans = qs[idx].get("answer")
            if ans is None:
                continue
            r = num_eq(ans, val)
            if r is None:
                continue
            checked += 1
            if r:
                agree += 1
            else:
                bad.append({"n": n, "mine": str(ans), "official": str(val)})
    return agree, checked, bad


def value_match_align(corpus, cands, subject, amap, is_main):
    """Align a numerical-only key by matching published values to questions.

    Returns (rate, agree, checked, bad, paperKey, offset) when at least
    ACCEPT of the official values map onto exactly one corpus question.
    """
    best = None
    for key in cands:
        qs = corpus[key].get(subject) or []
        if not qs:
            continue
        agree = checked = 0
        bad = []
        for num, offv in amap.items():
            kind, val = official_value(offv, int(num) if str(num).isdigit() else None, is_main)
            if kind != "numeric":
                continue
            hits = []
            for i, q in enumerate(qs):
                if q.get("answer") is None:
                    continue
                if num_eq(q.get("answer"), val):
                    hits.append(i)
            if len(hits) == 1:
                checked += 1
                agree += 1
            elif len(hits) == 0:
                checked += 1
                bad.append({"n": int(num) if str(num).isdigit() else num,
                            "mine": "no matching question in paper",
                            "official": val})
        rate = agree / checked if checked else 0
        if best is None or rate > best[0]:
            best = (rate, agree, checked, bad, key, 0)
    return best


def main():
    corpus = load_corpus()
    total_checked = total_agree = 0
    disputes, dropped, papers, unresolved = [], [], [], []

    for fn in sorted(os.listdir(KEYMAPS)):
        if not fn.endswith(".json"):
            continue
        km = json.load(open(os.path.join(KEYMAPS, fn), encoding="utf-8"))
        exam = km.get("exam", "")
        year = km.get("year")
        paper = km.get("paper")
        subject = (km.get("subject") or "").lower()
        amap = km.get("map") or {}
        is_main = "main" in exam.lower()

        date_hint = shift_hint = None
        m = re.search(r"_(\d{2})-(\d{2})-(\d{4})_([a-z]+)_", fn)
        if m:
            date_hint = (int(m.group(1)), int(m.group(2)))
            tok = m.group(4)
            shift_hint = {"shifti": "morning", "shiftii": "evening",
                          "first": "morning", "second": "evening"}.get(tok)

        exam_id = "jee-advanced" if "advanced" in exam.lower() else "jee-main"
        cands = candidates(corpus, exam_id, year, date_hint, shift_hint)
        if not cands:
            unresolved.append({"file": fn, "reason": "no matching corpus paper"})
            continue

        best = None
        for key in cands:
            qs = corpus[key].get(subject) or []
            if not qs:
                continue
            for off in range(0, 9):
                ag, ck, bad = try_align(qs, amap, is_main, off)
                rate = ag / ck if ck else 0
                if best is None or rate > best[0]:
                    best = (rate, ag, ck, bad, key, off)
        if best is None:
            unresolved.append({"file": fn, "reason": "subject not found in corpus"})
            continue
        if best[2] and best[0] < ACCEPT:
            # Fall back to value matching: an official numerical value that
            # matches exactly one question in the paper pins that question down.
            fb = value_match_align(corpus, cands, subject, amap, is_main)
            if fb and fb[0] >= ACCEPT:
                best = fb

        rate, ag, ck, bad, key, off = best
        if ck == 0:
            unresolved.append({"file": fn, "reason": "no comparable questions"})
            continue
        if rate < ACCEPT:
            unresolved.append({"file": fn, "reason": "alignment unresolved (best %.0f%%)" % (rate * 100),
                               "bestPaper": key, "bestRate": round(rate * 100, 1)})
            continue

        total_checked += ck
        total_agree += ag
        papers.append({"file": fn, "paperKey": key, "exam": exam, "year": year,
                       "paper": paper, "subject": subject, "checked": ck,
                       "agreements": ag, "rate": round(rate * 100, 2)})
        for d in bad:
            disputes.append({"exam": exam, "year": year, "paper": paper, "subject": subject,
                             "question": d["n"], "mine": d["mine"], "official": d["official"],
                             "paperKey": key})
        for num, offv in amap.items():
            kind, val = official_value(offv, int(num) if str(num).isdigit() else None, is_main)
            if kind == "dropped":
                dropped.append({"exam": exam, "year": year, "paper": paper,
                                "question": num, "official": val, "paperKey": key})

    out = {
        "source": "Official final answer keys published by NTA (JEE Main) and the JEE (Advanced) organising institutes",
        "papersChecked": len(papers),
        "questionsChecked": total_checked,
        "agreements": total_agree,
        "disputes": disputes,
        "dropped": dropped,
        "papers": papers,
        "unresolved": unresolved,
        "unresolvedCount": len(unresolved),
    }
    with open(os.path.join(ROOT, "crosscheck.json"), "w", encoding="utf-8") as f:
        json.dump(out, f, indent=1)

    print("papers verified   :", len(papers))
    print("questions checked :", total_checked)
    print("agreements        :", total_agree,
          "(%.2f%%)" % (100 * total_agree / total_checked if total_checked else 0))
    print("disputes          :", len(disputes))
    print("board-dropped     :", len(dropped))
    print("unresolved        :", len(unresolved))
    for u in unresolved[:12]:
        print("   unresolved:", u["file"][:60], "-", u["reason"])
    for d in disputes[:20]:
        print("   DISPUTE %s %s %s Q%s ours=%s official=%s" % (
            d["exam"], d["year"], d["subject"], d["question"], d["mine"], d["official"]))


if __name__ == "__main__":
    main()
