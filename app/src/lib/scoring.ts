import type { AnswerSpec, ExamId, QType, Question } from "./types";

export interface Scheme {
  full: number;
  neg: number;
  partial: number[];
  mode: "tiered" | "per-correct";
}

let MARKING: any = null;

export async function loadMarking() {
  if (MARKING) return MARKING;
  const base = (import.meta.env.BASE_URL || "/").replace(/([^:]\/)\/+/g, "$1");
  const res = await fetch(`${base}data/marking.json`);
  MARKING = await res.json();
  return MARKING;
}

export function getScheme(
  marking: any,
  exam: ExamId,
  year: number,
  qtype: QType
): Scheme {
  const table = exam === "jee-main" ? marking["jee-main"] : marking["jee-advanced"];
  const byYear = table.years?.[String(year)];
  const src = byYear || table.default;
  const key = qtype === "mcqm" ? "mcqm" : qtype === "numerical" ? "numerical" : qtype === "integer" ? "integer" : "mcq";
  return (
    src[key] || { full: 4, neg: 0, partial: [], mode: "tiered" }
  );
}

/** Pull the first number out of a free-form string ("4.87 g" -> 4.87). */
export function extractNumber(s: string): number | null {
  const m = String(s).replace(/,/g, "").match(/[-+]?\d*\.?\d+(?:[eE][-+]?\d+)?/);
  if (!m) return null;
  const v = Number(m[0]);
  return Number.isNaN(v) ? null : v;
}

/** Numbers inside a free-form string, used for lenient text answers. */
export function extractNumbers(s: string): number[] {
  const out: number[] = [];
  const re = /[-+]?\d*\.?\d+(?:[eE][-+]?\d+)?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(String(s).replace(/,/g, "")))) {
    const v = Number(m[0]);
    if (!Number.isNaN(v)) out.push(v);
  }
  return out;
}

function close(a: number, b: number): boolean {
  if (a === b) return true;
  const scale = Math.max(Math.abs(a), Math.abs(b), 1);
  return Math.abs(a - b) <= 1e-6 * scale;
}

/**
 * Check a typed answer against its spec.
 *
 * Old IIT-JEE papers store answers such as "4.87g", "890 TO 900" or "273OR0",
 * so the raw string can never be compared literally against what a student
 * types into the on-screen keypad.
 */
export function answerMatches(
  given: string,
  spec: AnswerSpec | null | undefined,
  rawAnswer?: string | null
): boolean {
  const g = String(given ?? "").trim();
  if (!g) return false;

  const kind = spec?.kind;
  if (!kind || kind === "none") {
    // fall back to a literal comparison with the stored answer
    if (rawAnswer == null) return false;
    return g.toLowerCase() === String(rawAnswer).trim().toLowerCase();
  }

  if (kind === "exact") {
    const v = extractNumber(g);
    if (v != null && spec.value != null) return close(v, spec.value);
    return g.toLowerCase() === String(spec.text ?? rawAnswer ?? "").trim().toLowerCase();
  }

  if (kind === "range") {
    const v = extractNumber(g);
    if (v == null || spec.min == null || spec.max == null) return false;
    const tol = Math.max(Math.abs(spec.min), Math.abs(spec.max), 1) * 1e-6;
    return v >= spec.min - tol && v <= spec.max + tol;
  }

  if (kind === "set") {
    const v = extractNumber(g);
    if (v == null || !spec.values?.length) return false;
    return spec.values.some((x) => close(v, x));
  }

  if (kind === "ranges") {
    const v = extractNumber(g);
    if (v == null || !spec.ranges?.length) return false;
    return spec.ranges.some(([a, b]) => {
      const tol = Math.max(Math.abs(a), Math.abs(b), 1) * 1e-6;
      return v >= a - tol && v <= b + tol;
    });
  }

  // text: compare loosely - case, whitespace and punctuation insensitive, and
  // accept the case where the student typed the same numbers in another order.
  const norm = (s: string) =>
    s.toLowerCase().replace(/[^a-z0-9.%\-]+/g, "").replace(/\s+/g, "");
  const expected = String(spec.text ?? rawAnswer ?? "");
  if (norm(g) === norm(expected)) return true;
  const gn = extractNumbers(g);
  const en = extractNumbers(expected);
  if (gn.length && en.length && gn.length === en.length) {
    const pool = en.slice();
    const ok = gn.every((v) => {
      const i = pool.findIndex((x) => close(x, v));
      if (i < 0) return false;
      pool.splice(i, 1);
      return true;
    });
    if (ok) return true;
  }
  return false;
}

/** Numerically tolerant comparison for numerical / integer answers. */
export function numericMatch(given: string, correct: string | null): boolean {
  if (correct == null) return false;
  const g = String(given).trim();
  const c = String(correct).trim();
  if (!g) return false;
  const gn = Number(g);
  const cn = Number(c);
  if (!Number.isNaN(gn) && !Number.isNaN(cn)) {
    if (gn === cn) return true;
    const scale = Math.max(Math.abs(gn), Math.abs(cn), 1);
    return Math.abs(gn - cn) <= 1e-6 * scale;
  }
  return g.toLowerCase() === c.toLowerCase();
}

export interface Scored {
  marks: number;
  correct: boolean;
  attempted: boolean;
  partial: boolean;
}

/** Score one question under the given scheme. */
export function scoreQuestion(
  q: Pick<Question, "type" | "correct" | "answer" | "answerSpec">,
  selected: string[],
  scheme: Scheme
): Scored {
  const attempted = selected.length > 0 && selected.some((s) => String(s).trim() !== "");
  if (!attempted) return { marks: 0, correct: false, attempted: false, partial: false };

  if (q.type === "numerical" || q.type === "integer") {
    const ok = answerMatches(selected[0] ?? "", q.answerSpec, q.answer);
    return {
      marks: ok ? scheme.full : scheme.neg,
      correct: ok,
      attempted: true,
      partial: false,
    };
  }

  const correct = (q.correct || []).map((c) => String(c).toUpperCase());
  const sel = Array.from(new Set(selected.map((s) => String(s).toUpperCase()))).sort();
  const cor = Array.from(new Set(correct)).sort();

  if (q.type === "mcqm" || correct.length > 1) {
    if (sel.length === cor.length && sel.every((s, i) => s === cor[i])) {
      return { marks: scheme.full, correct: true, attempted: true, partial: false };
    }
    const anyWrong = sel.some((s) => !cor.includes(s));
    if (anyWrong) {
      return { marks: scheme.neg, correct: false, attempted: true, partial: false };
    }
    const hits = sel.filter((s) => cor.includes(s)).length;
    if (scheme.mode === "per-correct") {
      const marks = hits * (scheme.partial[0] ?? 1);
      return { marks, correct: false, attempted: true, partial: marks > 0 };
    }
    // tiered: fewer correct options picked -> lower partial band
    const missing = cor.length - hits;
    const band = scheme.partial[missing - 1];
    if (band != null) {
      return { marks: band, correct: false, attempted: true, partial: true };
    }
    return { marks: scheme.neg, correct: false, attempted: true, partial: false };
  }

  const ok = sel.length === 1 && sel[0] === cor[0];
  return {
    marks: ok ? scheme.full : scheme.neg,
    correct: ok,
    attempted: true,
    partial: false,
  };
}

/** JEE Main full-mock blueprint. */
export const MAIN_BLUEPRINT = {
  durationSec: 180 * 60,
  subjects: ["physics", "chemistry", "mathematics"] as const,
  perSubject: { mcq: 20, numerical: 5 },
};

/** JEE Advanced blueprint (Paper 1 + Paper 2). */
export const ADV_BLUEPRINT = {
  durationSec: 180 * 60,
  papers: [1, 2],
};

export function percentileEstimate(score: number, maxScore: number, cohortMeanPct: number) {
  // Simple, honest heuristic: logistic around the cohort mean.
  const pct = maxScore > 0 ? score / maxScore : 0;
  const z = (pct - cohortMeanPct) / 0.16;
  const p = 1 / (1 + Math.exp(-z * 1.7));
  return Math.max(0.1, Math.min(99.9, p * 100));
}
