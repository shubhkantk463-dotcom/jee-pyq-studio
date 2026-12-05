# PYQ Studio — JEE Previous-Year-Question Mock Test Platform

[![Live site](https://img.shields.io/badge/live-shubhkantk463--dotcom.github.io-4f46e5?style=for-the-badge)](https://shubhkantk463-dotcom.github.io/)
[![Questions](https://img.shields.io/badge/questions-19%2C100-4f46e5?style=for-the-badge)](#1-what-is-in-the-box)
[![Papers](https://img.shields.io/badge/papers-281-4f46e5?style=for-the-badge)](#1-what-is-in-the-box)
[![Verified](https://img.shields.io/badge/self--audit-0%20missing%20images%20%C2%B7%200%20duplicates-16a34a?style=for-the-badge)](#4-data-provenance-and-correctness)

**Live site → <https://shubhkantk463-dotcom.github.io/>**

A premium, self-contained web app that replays **real** JEE previous-year papers in a
faithful exam-hall environment, scores you with the **official** marking scheme of that
year, explains every answer, and coaches you afterwards with Gemini.

Everything runs in the browser. There is no backend, no account and no data collection:
the question bank ships with the site, and your history, settings and API key stay in
your own browser.

---

## 1. What is in the box

| Area | Detail |
|---|---|
| Question bank | **19,100 questions** from **281 papers** — JEE Main 2013 → 2026 (13,630 questions / 187 papers, every shift), AIEEE 2002 → 2012 (1,570 / 15, including the four 2012 CBT slots), IIT-JEE & JEE Advanced 1978 → 2026 (3,900 / 79, Paper 1 and Paper 2) |
| Answer keys | Official final answer keys where published. Every answer that could be aligned to an official key was checked: **50 papers / 355 questions / 100 % agreement / 0 disputes** |
| Solutions | **19,077 of 19,100 questions (99.9 %)** carry a worked solution, plus on-demand AI explanations in simple Hinglish |
| Diagrams | **10,972 diagrams** hosted inside the app — **zero** images are hot-linked to a third party, every `src`/`srcset` points at a local file |
| Formulas | Reconstructed as LaTeX from the source's rendered MathJax and rendered with KaTeX — **285,766 formulas checked, 14 unparseable (0.005 %)**, and the renderer falls back to a simplified form so nothing ever displays broken |
| Exam interface | Countdown timer, subject tabs, NTA-style palette, on-screen keypad, per-year marking scheme, auto-submit, tab-switch warnings, per-question timing |
| Analysis | Score, accuracy, percentile, subject/chapter/topic breakdown, per-question review with time-spent verdicts, AI coaching report with a 7-day plan |
| AI | "Explain simply" (Hinglish), "Ask a doubt" chat, "Report wrong answer" flagging, post-test report — powered by **your own** Gemini API key, stored only in your browser |

### The two sections

JEE **Main** and JEE **Advanced** are strictly separate: separate setup flows, separate
question pools, separate scoring schemes, separate progress tracking. AIEEE papers are
folded into the **JEE Main** section (same 3-hour / 3-subject format and marking), and
each question keeps its original `sourceExam` so the UI can label it "AIEEE 2004" etc.

---

## 2. Running it locally

```bash
cd app
npm install
npm run dev        # development server
npm run build      # type-check + production build into app/dist
npm run preview    # serve the production build on :4173
```

The production build is a static site with relative asset paths, so it can be hosted at
the root of a domain *or* in a sub-path (GitHub Pages project sites included).

### The diagrams

The bank references every diagram by a local path (`img/<id>.webp`). The diagram files
are binary, so they are not part of this text-only source tree. They are rebuilt from
their upstream source with `scripts/materialize_assets.py`:

```bash
# one-off bootstrap: unpack an already-optimised tarball
python3 scripts/materialize_assets.py --tarball-url <url> --tarball-sha256 <hex>

# or rebuild every diagram from its upstream source (assets/manifest.json)
python3 scripts/materialize_assets.py
```

`assets/manifest.json` holds the upstream URL and the SHA-256 of the diagrams, so the
asset set is reproducible from source. The published site (see §6) carries the diagrams
inline, so it needs no such step.

### Regenerating the question bank

The bank lives in `app/public/data` and `app/public/img` and is produced by the pipeline
in `research/tools`:

```bash
cd research/tools
python3 build_manifest.py       # paper catalogue (Main + Advanced + AIEEE)
python3 scrape.py               # fetch every paper + every question  (resumable)
python3 build_bank.py           # -> app/public/data/*.json + app/public/img/*
python3 crosscheck.py           # verify answers against the official final keys
python3 optimize_images.py      # -> WebP diagrams + rewritten references
python3 fix_formulas.py         # -> LaTeX repair pass over the built bank
python3 fix_remote_refs.py      # -> strip every remaining CDN image reference
python3 verify_bank.py          # -> app/public/data/verification.json (self-audit)
python3 shrink_for_deploy.py    # -> 680 px WebP diagrams (final size)
python3 split_qindex.py         # -> question index as publishable parts
python3 fetch_fonts.py          # -> self-hosted UI fonts (data URIs)
```

`optimize_images.py` must run **after** `build_bank.py`: it downsizes every diagram to
≤1100 px, flattens it onto white, re-encodes it as WebP and rewrites every image
reference in the generated JSON. It then re-reads the bank and fails loudly if any
referenced image is missing.

---

## 3. Architecture

```
app/
  src/
    lib/       types, bank loader, storage, scoring, gemini, content/KaTeX, test builder
    components/ui.tsx          design-system primitives, toasts, theme
    components/charts.tsx      dependency-free SVG charts
    components/QuestionAi.tsx  explain / doubt chat / report-wrong-answer
    pages/      Dashboard, TestSetup, ExamHall, Result, Progress, Coverage, Settings
  public/data/  meta.json, qindex-*.parts.json + qindex-*.partN.json,
                papers/*.json, marking.json, coverage.json, verification.json
  public/img/   every diagram (materialised, see above)
research/
  tools/
    devalue.py         parser for the SvelteKit data payloads
    scrape.py          parallel, resumable collector
    mathjax_svg.py     MathJax SVG  ->  LaTeX reconstruction + KaTeX-safe repair
    math_alnum.json    Unicode mathematical-alphanumeric -> LaTeX table
    build_manifest.py  paper catalogue
    build_bank.py      question bank builder (+ completeness audit)
    answer_spec.py     typed-answer parser (units, ranges, OR-sets)
    latex_repair.py    LaTeX repair pass so KaTeX can parse every formula
    build_marking.py   marking scheme extraction from the official Advanced PDFs
    finalize_marking.py final year-by-year marking table
    crosscheck.py      official answer key verification
    optimize_images.py diagram optimisation + reference rewriting
    fix_formulas.py    applies the LaTeX repair pass to the built bank
    fix_remote_refs.py removes every remaining CDN image reference
    verify_bank.py     bank self-audit (counts, gaps, images, formulas, duplicates)
    build_assets_manifest.py  upstream source manifest for every diagram
    split_qindex.py   splits the question index into publishable parts
    fetch_fonts.py    inlines the UI fonts into a stylesheet
    publish_site.py    wraps the diagrams into text SVG for publication
    inline_fonts.py    embeds the KaTeX web fonts into the stylesheet
    katex_check.mjs    KaTeX validation harness
    e2e_test.py        Playwright end-to-end test
scripts/materialize_assets.py  rebuilds app/public/img on a machine with network access
deploy/pages.yml      GitHub Actions workflow for an Actions-based Pages deployment
assets/manifest.json  upstream source + SHA-256 of every diagram
```

All user state (settings, Gemini key, test history, flags, streak) lives in
`localStorage` under the `jeepyq:v1` namespace. Nothing is sent to any server of ours.

---

## 4. Data provenance and correctness

* **Question text, options, correct options, solutions, chapter/topic tags** — ExamSIDE's
  previous-year-question archive (`questions.examside.com`), which carries every JEE Main
  shift, every AIEEE paper and every IIT-JEE / JEE Advanced paper back to 1978.
* **Official question papers** — `jeeadv.ac.in/archive.html` (Paper 1 + Paper 2, 2007–2026,
  plus IIT-JEE 1978–2006) were downloaded separately and used to read the **official
  marking scheme** for 2018 and 2021–2026 directly out of the PDFs.
* **Answer verification** — official final answer key PDFs published by NTA and by the JEE
  (Advanced) organising institutes were parsed into a question→answer map and compared with
  the bank question by question. A key file is only accepted as a match at **≥ 95 %
  agreement**; below that it is reported as *alignment unresolved*, never as a dispute,
  because a false "wrong answer" claim would be worse than no check at all. Results are
  shown in the app under **Coverage → Official key check**.
* **Formula fidelity** — the source stores formulas as rendered MathJax SVG, so LaTeX is
  reconstructed from the SVG glyph/structure and then repaired for KaTeX (`latex_repair.py`
  removes empty script groups, splits double scripts, un-wraps math out of `\text`,
  escapes stray `%` and maps the "not equal" overlay to `\not`). Every one of the
  **285,766** formulas in the corpus is validated with KaTeX itself: **14** remain
  unparseable (0.005 %), and the renderer falls back to a simplified form so nothing
  ever displays as broken text.
* **Self-contained diagrams** — every `<img>` in the bank points at a file inside the app.
  The upstream markup carries a CDN `src`, an original-size `data-orsrc` **and** a
  responsive `srcset`; the builder repoints the whole tag at the copy it downloaded and
  drops the remote candidates from the `srcset`, so **zero** images are hot-linked to a
  third party and the app works with no network at all.
* **Typed answers** — old IIT-JEE papers store answers such as `4.87 g`, `890 TO 900` or
  `273 OR 0`. These are parsed into a machine-checkable spec (`exact` / `range` / `set` /
  `ranges` / `text`) so a student typing a bare number in the on-screen keypad is marked
  correctly.
* **What is *not* claimed** — no question, option or answer was ever invented. Where an
  answer could not be found it is listed under **Coverage → Sources & gaps**
  (228 of 19,100 questions, i.e. 99.6 % complete).

### Known gaps (honest numbers)

| Gap | Count | Why |
|---|---|---|
| MCQ with no option text | 3 | The source record for those questions carries no options at all |
| MCQ with no correct option | 55 | The source lists the question but not which option is right (mostly 1978–1985 IIT-JEE) |
| Typed question with no published answer | 170 | The source stores a placeholder such as "Solve it." |
| Official key files that could not be aligned | 10 | The key could not be matched to a stored paper with enough confidence — reported as unresolved, not as a disagreement |

A full self-audit of the built bank lives in `app/public/data/verification.json`
(`verify_bank.py`): per-exam / per-year / per-subject / per-chapter counts, the gap list
above, the image-reference audit and the KaTeX validation. The latest run reports
**0 missing images**, **0 duplicate questions**, **0 broken correct-option references**
and **14 unparseable formulas out of 285,766**.

---

## 5. Marking schemes

* **JEE Main** — MCQ `+4 / −1`, Numerical `+4 / 0`.
* **JEE Advanced** — the scheme of the **year and question type** actually published:
  single-correct (`+3/−1` in the modern papers, `+4/−1` in the older ones),
  multi-correct with partial credit (`+4` full, `+3`/`+2` partial, `−2` for a wrong
  option; the 2017 rule of `+1` per correct option is implemented separately),
  numerical and integer with no negative marking, and the 2021 rule of `+2` for numericals.

The per-year table lives in `app/public/data/marking.json`, and each year carries a
`source_note` saying where its scheme came from.

---

## 6. Deployment

The site is published to the GitHub **user site** repository
`shubhkantk463-dotcom.github.io` and is served by GitHub Pages at
**<https://shubhkantk463-dotcom.github.io/>**.

```
app/dist  --(research/tools/publish_site.py + inline_fonts.py)-->  text-only site
          --(research/tools/push_parallel.py)-->  shubhkantk463-dotcom.github.io
```

Because a GitHub App can only write text files, the publish step

1. wraps every WebP diagram in a small SVG document that embeds the image as a
   `data:image/webp;base64,…` URI and rewrites the reference in the bank
   (`img/<id>.webp` → `img/<id>.svg`) — the browser renders it exactly as before and the
   application code does not change;
2. embeds the KaTeX web fonts into the stylesheet as `data:font/woff2` URIs.

The result is a completely self-contained site that loads **nothing** from a third party.

`deploy/pages.yml` is the equivalent GitHub Actions workflow if you prefer to build and
deploy with Actions (it enables Pages, uploads the build artifact and deploys it). Copy
it to `.github/workflows/pages.yml` in your own fork — the GitHub App that published this
repository is not allowed to create files under `.github/workflows/`.

---

## 7. Privacy

The Gemini API key you paste in Settings is kept in your browser's `localStorage` and sent
directly from your browser to Google's Generative Language API. It is never bundled into
the build and never touches a third-party server.

---

## 8. License

MIT — see [LICENSE](LICENSE).
