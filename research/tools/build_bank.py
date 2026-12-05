#!/usr/bin/env python3
"""
Convert the raw scrape into the app's question bank.

  public/data/meta.json          exam -> papers, chapters, topics, counts
  public/data/qindex-<exam>.json light question records (for fast filtering)
  public/data/papers/<key>.json   full question bodies (loaded on demand)
  public/img/<id>.<ext>           downloaded diagrams (self-contained deploy)
"""
import json
import os
import re
import sys
import hashlib
import urllib.request
import urllib.error
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from mathjax_svg import convert_html  # noqa: E402
from answer_spec import parse_answer  # noqa: E402

ROOT = os.path.dirname(HERE)
APP = os.path.join(os.path.dirname(ROOT), "app")
PUB = os.path.join(APP, "public")
IMG_DIR = os.path.join(PUB, "img")
PAPER_DIR = os.path.join(PUB, "data", "papers")
UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120 Safari/537.36"

# ---------------------------------------------------------------- taxonomy

SPECIAL_NAMES = {
    "3d-geometry": "3D Geometry",
    "s-block-elements": "s-Block Elements",
    "p-block-elements": "p-Block Elements",
    "d-and-f-block-elements": "d- and f-Block Elements",
    "trigonometric-ratio-and-identites": "Trigonometric Ratios and Identities",
    "mathematical-induction-and-binomial-theorem": "Mathematical Induction and Binomial Theorem",
    "chemical-bonding-and-molecular-structure": "Chemical Bonding and Molecular Structure",
    "some-basic-concepts-of-chemistry": "Some Basic Concepts of Chemistry",
    "chemical-kinetics-and-nuclear-chemistry": "Chemical Kinetics and Nuclear Chemistry",
    "aldehydes-ketones-and-carboxylic-acids": "Aldehydes, Ketones and Carboxylic Acids",
    "haloalkanes-and-haloarenes": "Haloalkanes and Haloarenes",
    "compounds-containing-nitrogen": "Compounds Containing Nitrogen",
    "organic-chemistry": "Organic Chemistry",
    "practical-organic-chemistry": "Practical Organic Chemistry",
    "kinetic-theory-of-gases": "Kinetic Theory of Gases",
    "limit-continuity-and-differentiability": "Limits, Continuity and Differentiability",
    "limits-continuity-and-differentiability": "Limits, Continuity and Differentiability",
    "wave-optics": "Wave Optics",
    "electrostatic": "Electrostatics",
    "work-power-and-energy": "Work, Power and Energy",
    "simple-harmonic-motion": "Simple Harmonic Motion",
    "rotational-motion": "Rotational Motion",
    "motion-in-a-plane": "Motion in a Plane",
    "center-of-mass": "Centre of Mass and Collisions",
    "dual-nature-of-radiation": "Dual Nature of Radiation and Matter",
    "electronic-devices": "Electronic Devices",
    "magnetic-properties-of-matter": "Magnetic Properties of Matter",
    "thermal-properties-of-matter": "Thermal Properties of Matter",
    "current-electricity": "Current Electricity",
    "electromagnetic-induction": "Electromagnetic Induction",
    "electromagnetic-waves": "Electromagnetic Waves",
    "probability": "Probability",
    "statistics": "Statistics",
    "functions": "Functions",
    "binomial-theorem": "Binomial Theorem",
    "sequences-and-series": "Sequences and Series",
    "matrices-and-determinants": "Matrices and Determinants",
    "permutations-and-combinations": "Permutations and Combinations",
    "properties-of-triangle": "Properties of Triangle",
    "quadratic-equation-and-inequalities": "Quadratic Equations and Inequalities",
    "straight-lines-and-pair-of-straight-lines": "Straight Lines and Pair of Straight Lines",
    "trigonometric-functions-and-equations": "Trigonometric Functions and Equations",
    "inverse-trigonometric-functions": "Inverse Trigonometric Functions",
    "application-of-derivatives": "Application of Derivatives",
    "application-of-integration": "Applications of Integrations",
    "definite-integration": "Definite Integrals",
    "indefinite-integrals": "Indefinite Integrals",
    "differential-equations": "Differential Equations",
    "area-under-the-curves": "Areas Under Curves",
    "vector-algebra": "Vector Algebra",
    "coordinate-geometry": "Coordinate Geometry",
    "coordinate-geometry-2": "Coordinate Geometry",
}

# official JEE syllabus units, used to group chapters
PHYSICS_UNITS = [
    ("units-and-measurements", "Units and Measurement"),
    ("motion", "Kinematics"),
    ("laws-of-motion", "Laws of Motion"),
    ("work-power-and-energy", "Work, Energy and Power"),
    ("gravitation", "Gravitation"),
    ("elasticity", "Mechanical Properties of Solids"),
    ("thermal-properties-of-matter", "Mechanical Properties of Fluids"),
    ("kinetic-theory-of-gases", "Thermal Physics"),
    ("thermodynamics", "Thermodynamics"),
    ("oscillations", "Oscillations"),
    ("waves", "Wave Optics"),
    ("electrostatics", "Electrostatics"),
    ("current-electricity", "Current Electricity"),
    ("magnetic-properties-of-matter", "Magnetic Effects of Current and Magnetism"),
    ("magnetics", "Magnetic Effects of Current and Magnetism"),
    ("electromagnetic-induction", "Electromagnetic Induction"),
    ("electromagnetic-waves", "Electromagnetic Waves"),
    ("geometrical-optics", "Ray Optics"),
    ("wave-optics", "Wave Optics"),
    ("dual-nature-of-radiation", "Dual Nature of Matter and Radiation"),
    ("structure-of-atom", "Atoms and Nuclei"),
    ("modern-physics", "Atoms and Nuclei"),
    ("electronic-devices", "Electronic Devices"),
]
CHEM_UNITS = [
    ("some-basic-concepts-of-chemistry", "Some Basic Concepts of Chemistry"),
    ("structure-of-atom", "Structure of Atom"),
    ("periodic-table-and-periodicity", "Classification of Elements and Periodicity"),
    ("chemical-bonding-and-molecular-structure", "Chemical Bonding and Molecular Structure"),
    ("states-of-matter", "States of Matter: Gases and Liquids"),
    ("gaseous-state", "States of Matter: Gases and Liquids"),
    ("thermodynamics", "Chemical Thermodynamics"),
    ("chemical-equilibrium", "Chemical Equilibrium"),
    ("ionic-equilibrium", "Ionic Equilibrium"),
    ("redox-reactions", "Redox Reactions and Electrochemistry"),
    ("electrochemistry", "Redox Reactions and Electrochemistry"),
    ("hydrogen", "Hydrogen"),
    ("s-block-elements", "s-Block Elements"),
    ("p-block-elements", "p-Block Elements (Group 13 & 14)"),
    ("d-and-f-block-elements", "d- and f-Block Elements"),
    ("coordination-compounds", "Coordination Compounds"),
    ("chemical-kinetics-and-nuclear-chemistry", "Chemical Kinetics"),
    ("surface-chemistry", "Surface Chemistry"),
    ("solid-state", "Solid State"),
    ("solutions", "Solutions"),
    ("salt-analysis", "Qualitative Analysis"),
    ("isolation-of-elements", "Purification and Characterisation of Organic Compounds"),
    ("basics-of-organic-chemistry", "Organic Chemistry - Basic Principles"),
    ("hydrocarbons", "Hydrocarbons"),
    ("organic-chemistry", "Organic Chemistry"),
    ("haloalkanes-and-haloarenes", "Haloalkanes and Haloarenes"),
    ("alcohols-phenols-and-ethers", "Alcohols, Phenols and Ethers"),
    ("aldehydes-ketones-and-carboxylic-acids", "Aldehydes, Ketones and Carboxylic Acids"),
    ("amines", "Amines"),
    ("compounds-containing-nitrogen", "Organic Compounds Containing Nitrogen"),
    ("biomolecules", "Biomolecules"),
    ("polymers", "Polymers"),
    ("chemistry-in-everyday-life", "Chemistry in Everyday Life"),
    ("practical-organic-chemistry", "Practical Organic Chemistry"),
]
MATH_UNITS = [
    ("sets-and-relations", "Sets, Relations and Functions"),
    ("functions", "Sets, Relations and Functions"),
    ("complex-numbers", "Complex Numbers"),
    ("quadratic-equation-and-inequalities", "Quadratic Equations and Inequalities"),
    ("matrices-and-determinants", "Matrices and Determinants"),
    ("permutations-and-combinations", "Permutations and Combinations"),
    ("binomial-theorem", "Binomial Theorem"),
    ("mathematical-induction-and-binomial-theorem", "Mathematical Induction"),
    ("sequences-and-series", "Sequences and Series"),
    ("logarithms", "Logarithms"),
    ("limits-continuity-and-differentiability", "Limits, Continuity and Differentiability"),
    ("differentiation", "Limits, Continuity and Differentiability"),
    ("application-of-derivatives", "Application of Derivatives"),
    ("indefinite-integrals", "Integrals"),
    ("definite-integration", "Definite Integrals"),
    ("application-of-integration", "Applications of Integrals"),
    ("area-under-the-curves", "Areas Under Curves"),
    ("differential-equations", "Differential Equations"),
    ("probability", "Probability"),
    ("statistics", "Statistics"),
    ("straight-lines-and-pair-of-straight-lines", "Coordinate Geometry"),
    ("circle", "Coordinate Geometry"),
    ("parabola", "Coordinate Geometry"),
    ("ellipse", "Coordinate Geometry"),
    ("hyperbola", "Coordinate Geometry"),
    ("3d-geometry", "Three Dimensional Geometry"),
    ("vector-algebra", "Vector Algebra"),
    ("trigonometric-functions-and-equations", "Trigonometry"),
    ("trigonometric-ratio-and-identites", "Trigonometry"),
    ("inverse-trigonometric-functions", "Inverse Trigonometric"),
    ("properties-of-triangle", "Trigonometry"),
]


def pick(d, *names, default=None):
    """Read a field that may be spelled in more than one way.

    The scraper normalises the SvelteKit payload into snake_case keys
    (id/text/neg_marks/source_url/chapter_group), while the upstream
    ExamSIDE schema uses identifier/content/negMarks/sourceUrl/chapterGroup.
    Accept both so the builder never silently drops data.
    """
    for n in names:
        if isinstance(d, dict) and n in d and d[n] is not None:
            return d[n]
    return default


def title_case(slug: str) -> str:
    if slug in SPECIAL_NAMES:
        return SPECIAL_NAMES[slug]
    s = slug.replace("-", " ")
    words = []
    for w in s.split():
        if w in ("3d", "2d"):
            words.append(w.upper())
        elif w in ("of", "and", "the", "in", "a", "an", "for", "to"):
            words.append(w)
        else:
            words.append(w[:1].upper() + w[1:])
    return " ".join(words)


def unit_for(subject: str, chapter: str, group: str | None) -> str:
    table = {"physics": PHYSICS_UNITS, "chemistry": CHEM_UNITS, "mathematics": MATH_UNITS}[subject]
    for slug, unit in table:
        if slug == chapter:
            return unit
    # fall back on the chapter group
    g = (group or "").lower()
    if subject == "physics":
        if g in ("mechanics",): return "Physics - Mechanics"
        if g in ("electricity",): return "Physics - Electrostatics & Current Electricity"
        if g in ("optics",): return "Physics - Optics"
        if g in ("modern-physics",): return "Physics - Modern Physics"
    if subject == "chemistry":
        if g in ("physical-chemistry",): return "Physical Chemistry"
        if g in ("inorganic-chemistry",): return "Inorganic Chemistry"
        if g in ("organic-chemistry",): return "Organic Chemistry"
    if subject == "mathematics":
        if g in ("algebra",): return "Algebra"
        if g in ("calculus",): return "Calculus"
        if g in ("coordinate-geometry",): return "Coordinate Geometry"
        if g in ("trigonometry",): return "Trigonometry"
    return title_case(chapter)


TYPE_MAP = {
    "mcq": "mcq",
    "mcqm": "mcqm",
    "subjective": "numerical",
    "fill-blanks": "numerical",
    "fill-in-the-blank": "numerical",
    "t/f": "mcq",
    "true-false": "mcq",
    "integer": "integer",
    "numerical": "numerical",
    "match": "match",
    "matrix": "match",
    "paragraph": "paragraph",
}


# ------------------------------------------------------------------ helpers

def derive_paper_info(key: str, date: str | None):
    year = int(re.search(r"(\d{4})", key).group(1))
    paper = None
    m = re.search(r"paper-(\d)", key)
    if m:
        paper = int(m.group(1))
    shift = None
    if "morning" in key:
        shift = 1
    elif "evening" in key:
        shift = 2
    session = None
    month = None
    if date:
        try:
            month = int(date[5:7])
        except Exception:
            pass
    if month:
        if month in (1, 2):
            session = 1
        elif month == 3:
            session = 2
        elif month == 4:
            session = 3 if year == 2021 else 2
    if session is None:
        session = 1
    return year, paper, shift, session


IMG_RE = re.compile(r'<img[^>]+src="([^"]+)"', re.I)
_IMG_TAG_RE = re.compile(r'<img[^>]*>', re.I)
_SRC_ATTR_RE = re.compile(r'\ssrc="([^"]+)"', re.I)
_ORSRC_ATTR_RE = re.compile(r'\sdata-orsrc="([^"]+)"', re.I)


def prefer_local_src(html):
    """Swap a remote CDN image for the local copy the source already points at.

    The upstream markup carries both ``src="https://app-content.cdn..."`` and a
    ``data-orsrc="img/<local file>"`` fallback.  A greedy ``src`` match used to
    pick the fallback up instead of the real attribute, which left thousands of
    diagrams hot-linked to a third-party CDN.  Here the local path wins.
    """
    if not html or '<img' not in html:
        return html

    # the upstream markup sometimes loses the space in `<img class="...">`,
    # which makes the tag unrenderable - put it back.
    html = html.replace('<imglass="', '<img class="')

    def repl(m):
        tag = m.group(0)
        sm = _SRC_ATTR_RE.search(tag)
        om = _ORSRC_ATTR_RE.search(tag)
        if not sm or not om:
            return tag
        src, local = sm.group(1), om.group(1)
        if not src.startswith('http') or not local.startswith('img/'):
            return tag
        return tag.replace(src, local, 1)

    return _IMG_TAG_RE.sub(repl, html)
SRC_RE = re.compile(r'src="([^"]+)"', re.I)


_ATTR_URL_RE = re.compile(r'\s(?:data-orsrc|data-src|data-original|src|orsrc)="([^"]+)"', re.I)


def localise_images(html: str, mapping: dict) -> str:
    """Point every image attribute of a tag at the local copy.

    The upstream markup carries a resized CDN ``src`` *and* an original-size
    ``data-orsrc`` on the same tag.  Only the latter was downloaded, so
    replacing one attribute left thousands of diagrams hot-linked to the CDN.
    Here the whole tag is repointed at the file we actually have.
    """
    if not html or "<img" not in html:
        return html

    def repl(m):
        tag = m.group(0)
        urls = [u for u in _ATTR_URL_RE.findall(tag) if not u.startswith("data:")]
        if not urls:
            return tag
        local = None
        for u in urls:
            if u in mapping:
                local = mapping[u]
                break
        if local is None:
            return tag
        for u in urls:
            tag = tag.replace(u, local)
        return tag

    return _IMG_TAG_RE.sub(repl, html)


def collect_images(*htmls):
    out = []
    for h in htmls:
        if not h:
            continue
        for u in IMG_RE.findall(h):
            u = u.replace("&amp;", "&")
            if u not in out:
                out.append(u)
    return out


def download_images(urls):
    """Download diagrams once; returns url -> local public path."""
    mapping = {}
    os.makedirs(IMG_DIR, exist_ok=True)

    def one(u):
        try:
            ext = ".png"
            m = re.search(r"\.(png|jpe?g|gif|webp|svg)(?:\?|$)", u, re.I)
            if m:
                ext = "." + m.group(1).lower()
            h = hashlib.sha1(u.encode()).hexdigest()[:16]
            name = h + ext
            dest = os.path.join(IMG_DIR, name)
            if os.path.exists(dest) and os.path.getsize(dest) > 200:
                return u, "img/" + name
            req = urllib.request.Request(u, headers={"User-Agent": UA, "Referer": "https://questions.examside.com/"})
            with urllib.request.urlopen(req, timeout=40) as r:
                data = r.read()
            if len(data) < 200 or not data.startswith((b"\x89PNG", b"\xff\xd8", b"GIF", b"RIFF", b"<svg", b"<?xml")):
                return u, None
            with open(dest, "wb") as f:
                f.write(data)
            return u, "img/" + name
        except Exception:
            return u, None

    with ThreadPoolExecutor(max_workers=12) as ex:
        for u, p in ex.map(one, urls):
            if p:
                mapping[u] = p
    return mapping


# --------------------------------------------------------------------- main

def main():
    os.makedirs(PAPER_DIR, exist_ok=True)
    manifest = json.load(open(os.path.join(ROOT, "manifest.json"), encoding="utf-8"))
    man_by_key = {m["key"]: m for m in manifest}

    all_images = []
    missing = []
    per_exam_papers = {}
    per_exam_questions = {}

    for exam in ("jee-main", "jee-advanced", "aieee"):
        d = os.path.join(ROOT, "data", exam)
        if not os.path.isdir(d):
            continue
        papers = []
        for fn in sorted(os.listdir(d)):
            if not fn.endswith(".json"):
                continue
            key = fn[:-5]
            raw = json.load(open(os.path.join(d, fn), encoding="utf-8"))
            pm = raw.get("paper") or man_by_key.get(key, {})
            year, paper, shift, session = derive_paper_info(key, pm.get("date"))
            qs = []
            for q in raw.get("questions", []):
                if "options" not in q:
                    continue
                content = convert_html(prefer_local_src(q.get("content") or ""))
                expl = convert_html(prefer_local_src(q.get("explanation") or ""))
                ans = q.get("answer")
                if isinstance(ans, str) and "<mjx-container" in ans:
                    ans = convert_html(prefer_local_src(ans))
                opts = []
                for o in q.get("options") or []:
                    oid = pick(o, "identifier", "id")
                    otxt = prefer_local_src(pick(o, "content", "text", default=""))
                    opts.append({"id": oid, "text": convert_html(otxt)})
                subj = (q.get("subject") or "").lower()
                if subj not in ("physics", "chemistry", "mathematics"):
                    subj = {"maths": "mathematics", "math": "mathematics", "chem": "chemistry"}.get(subj, "physics")
                chapter_slug = q.get("chapter") or "general"
                qtype = TYPE_MAP.get((q.get("type") or "mcq").lower(), "mcq")
                if qtype == "numerical" and (q.get("answer") is not None):
                    av = str(q.get("answer"))
                    if re.fullmatch(r"-?\d+", av.strip()):
                        qtype = "integer"
                rec = {
                    "id": q["question_id"],
                    "exam": "jee-main" if exam == "aieee" else exam,
                    "sourceExam": exam,
                    "paperKey": key,
                    "paperTitle": pm.get("title") or key,
                    "year": year,
                    "date": pm.get("date"),
                    "shift": shift,
                    "session": session,
                    "paper": paper,
                    "subject": subj,
                    "chapter": title_case(chapter_slug),
                    "chapterId": chapter_slug,
                    "chapterGroup": pick(q, "chapterGroup", "chapter_group"),
                    "unit": unit_for(subj, chapter_slug, q.get("chapterGroup")),
                    "topic": title_case(q.get("topic") or chapter_slug),
                    "topicId": q.get("topic") or chapter_slug,
                    "type": qtype,
                    "marks": q.get("marks") or 4,
                    "negMarks": pick(q, "negMarks", "neg_marks", default=0) or 0,
                    "difficulty": q.get("difficulty"),
                    "content": content,
                    "options": opts,
                    "correct": q.get("correct_options") or [],
                    "answer": ans,
                    "answerSpec": (parse_answer(ans) if ans is not None else {"kind": "none"})
                                  if qtype in ("numerical", "integer") else None,
                    "solution": expl,
                    "solutionType": "source" if expl.strip() else "none",
                    "images": [],
                    "source": "examside",
                    "sourceUrl": pick(q, "sourceUrl", "source_url"),
                    "tags": q.get("tags") or [],
                    "number": len(qs) + 1,
                }
                rec["images"] = collect_images(content, expl, *[o["text"] for o in opts])
                all_images.extend(rec["images"])
                # ---- completeness audit (PART 0 "missing list") -------------
                if qtype in ("mcq", "mcqm"):
                    if not opts or all(not (o["text"] or "").strip() for o in opts):
                        missing.append({"reason": "no-options", "paperKey": key, "id": rec["id"],
                                        "exam": rec["exam"], "year": year, "subject": subj,
                                        "type": qtype})
                    elif not rec["correct"]:
                        missing.append({"reason": "no-correct-option", "paperKey": key, "id": rec["id"],
                                        "exam": rec["exam"], "year": year, "subject": subj,
                                        "type": qtype})
                else:
                    if rec["answerSpec"]["kind"] == "none":
                        missing.append({"reason": "no-answer", "paperKey": key, "id": rec["id"],
                                        "exam": rec["exam"], "year": year, "subject": subj,
                                        "type": qtype})
                qs.append(rec)
            per_exam_questions.setdefault(exam, []).extend(qs)
            subs = {}
            for q in qs:
                subs[q["subject"]] = subs.get(q["subject"], 0) + 1
            papers.append({
                "key": key,
                "exam": "jee-main" if exam == "aieee" else exam,
                "sourceExam": exam,
                "year": year,
                "title": pm.get("title") or key,
                "date": pm.get("date"),
                "shift": shift,
                "session": session,
                "paper": paper,
                "count": len(qs),
                "subjects": subs,
                "sourceUrl": "https://questions.examside.com/past-years/year-wise/jee/%s/%s" % (exam, key),
            })
        per_exam_papers[exam] = papers

    # ---- download images
    uniq = sorted(set(all_images))
    print("downloading %d unique images..." % len(uniq))
    mapping = download_images(uniq)
    print("  got %d local images" % len(mapping))

    # ---- write papers + index + meta
    meta = {"exams": {}}
    # AIEEE papers belong to the JEE Main section of the app
    if "aieee" in per_exam_papers:
        per_exam_papers["jee-main"] = per_exam_papers.get("jee-main", []) + per_exam_papers.pop("aieee")
    for exam, papers in per_exam_papers.items():
        refs = []
        chapters = {}
        topics = {}
        for p in papers:
            key = p["key"]
            qs = [q for q in per_exam_questions.get(exam, []) + per_exam_questions.get("aieee", [])
                  if q["paperKey"] == key]
            for q in qs:
                q["content"] = localise_images(q["content"], mapping)
                q["solution"] = localise_images(q["solution"], mapping)
                for o in q["options"]:
                    o["text"] = localise_images(o["text"], mapping)
                q["images"] = [mapping.get(u, u) for u in q["images"]]
            with open(os.path.join(PAPER_DIR, key + ".json"), "w", encoding="utf-8") as f:
                json.dump({q["id"]: q for q in qs}, f, ensure_ascii=False, separators=(",", ":"))
            for q in qs:
                refs.append({
                    "id": q["id"], "p": key, "s": q["subject"], "c": q["chapterId"],
                    "t": q["topicId"], "y": q["year"], "ty": q["type"], "m": q["marks"],
                    "n": q["negMarks"], "d": q.get("difficulty"), "i": q["number"],
                    "im": bool(q["images"]),
                })
                chapters.setdefault(q["chapterId"], {
                    "id": q["chapterId"], "name": q["chapter"], "subject": q["subject"],
                    "group": q["chapterGroup"] or "", "unit": q["unit"],
                })
                topics.setdefault(q["topicId"], {
                    "id": q["topicId"], "name": q["topic"], "subject": q["subject"],
                    "chapter": q["chapterId"],
                })
        with open(os.path.join(PUB, "data", "qindex-%s.json" % exam), "w", encoding="utf-8") as f:
            json.dump(refs, f, ensure_ascii=False, separators=(",", ":"))

        papers.sort(key=lambda p: (p["year"], p.get("paper") or 0, p.get("session") or 0, p.get("shift") or 0, p["key"]))
        years = sorted({p["year"] for p in papers})
        shifts = {}
        for p in papers:
            shifts[p["year"]] = shifts.get(p["year"], 0) + 1
        meta["exams"][exam] = {
            "id": exam,
            "name": "JEE Main" if exam == "jee-main" else "JEE Advanced",
            "shortName": "Main" if exam == "jee-main" else "Advanced",
            "papers": papers,
            "chapters": sorted(chapters.values(), key=lambda c: (c["subject"], c["unit"], c["name"])),
            "topics": sorted(topics.values(), key=lambda t: (t["subject"], t["chapter"], t["name"])),
            "counts": {"questions": len(refs), "papers": len(papers)},
            "years": years,
            "shifts": shifts,
        }
        print("%s: %d papers, %d questions" % (exam, len(papers), len(refs)))

    with open(os.path.join(PUB, "data", "meta.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False, separators=(",", ":"))

    write_coverage(meta, missing)
    print("wrote meta.json")


def write_coverage(meta, missing):
    """Emit the coverage report the app shows under /coverage."""
    by_type = {}
    by_subject = {}
    total_q = 0
    with_sol = 0
    with_img = 0
    exams = []

    for exam, em in meta["exams"].items():
        years = {}
        for p in em["papers"]:
            qs = json.load(open(os.path.join(PAPER_DIR, p["key"] + ".json"), encoding="utf-8"))
            y = years.setdefault(p["year"], {
                "year": p["year"], "papers": 0, "questions": 0,
                "subjects": {}, "types": {}, "withSolution": 0,
            })
            y["papers"] += 1
            for q in qs.values():
                y["questions"] += 1
                total_q += 1
                y["subjects"][q["subject"]] = y["subjects"].get(q["subject"], 0) + 1
                y["types"][q["type"]] = y["types"].get(q["type"], 0) + 1
                by_type[q["type"]] = by_type.get(q["type"], 0) + 1
                by_subject[q["subject"]] = by_subject.get(q["subject"], 0) + 1
                if q.get("solution", "").strip():
                    with_sol += 1
                    y["withSolution"] += 1
                if q.get("images"):
                    with_img += 1
        exams.append({
            "id": exam,
            "name": em["name"],
            "questions": em["counts"]["questions"],
            "papers": em["counts"]["papers"],
            "years": [years[k] for k in sorted(years, reverse=True)],
        })

    cc_path = os.path.join(ROOT, "crosscheck.json")
    if os.path.exists(cc_path):
        cc = json.load(open(cc_path, encoding="utf-8"))
        crosscheck = {
            "source": cc["source"],
            "papersChecked": cc["papersChecked"],
            "questionsChecked": cc["questionsChecked"],
            "agreements": cc["agreements"],
            "disputes": cc["disputes"],
            "dropped": cc["dropped"],
            "unresolved": cc.get("unresolved", []),
            "unresolvedCount": cc.get("unresolvedCount", len(cc.get("unresolved", []))),
        }
    else:
        crosscheck = {"source": "Official final answer keys", "papersChecked": 0,
                      "questionsChecked": 0, "agreements": 0, "disputes": [], "dropped": [],
                      "unresolved": [], "unresolvedCount": 0}

    mpath = os.path.join(ROOT, "missing.json")
    if os.path.exists(mpath):
        extra = json.load(open(mpath, encoding="utf-8"))
        if isinstance(extra, list):
            missing = missing + extra

    cov = {
        "generatedAt": __import__("datetime").datetime.now().isoformat(timespec="seconds"),
        "totals": {
            "questions": total_q,
            "papers": sum(e["papers"] for e in exams),
            "withSolution": with_sol,
            "withImages": with_img,
            "byType": by_type,
            "bySubject": by_subject,
        },
        "exams": exams,
        "crosscheck": crosscheck,
        "missing": missing,
        "sources": [
            {"name": "JEE (Advanced) official question-paper archive",
             "url": "https://jeeadv.ac.in/archive.html",
             "role": "Official Paper 1 and Paper 2 PDFs for 2007-2026, plus IIT-JEE papers back to 1978. Marking schemes for 2018 and 2021-2026 were parsed directly from these PDFs."},
            {"name": "ExamSIDE previous-year-question archive",
             "url": "https://questions.examside.com/past-years/year-wise/jee/jee-main",
             "role": "Question text, options, correct options, worked solutions and chapter/topic tagging for every JEE Main shift (2013-2026) and every JEE Advanced / IIT-JEE paper (1978-2026)."},
            {"name": "NTA official final answer keys",
             "url": "https://jeemain.nta.nic.in/",
             "role": "Official final answer key PDFs used to verify the stored answers question by question."},
            {"name": "JEE (Advanced) official final answer keys",
             "url": "https://jeeadv.ac.in/",
             "role": "Official final answer key PDFs for 2025 and 2026 used for the same verification."},
        ],
    }
    with open(os.path.join(PUB, "data", "coverage.json"), "w", encoding="utf-8") as f:
        json.dump(cov, f, ensure_ascii=False, separators=(",", ":"))
    print("wrote coverage.json (%d questions, %d papers)" % (total_q, cov["totals"]["papers"]))


if __name__ == "__main__":
    main()
