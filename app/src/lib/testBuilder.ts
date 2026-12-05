import { shuffle } from "./bank";
import type { ExamId, ExamMeta, QRef, QType, Subject, TestConfig, TestMode } from "./types";

export const SUBJECTS: Subject[] = ["physics", "chemistry", "mathematics"];

export const TYPE_LABEL: Record<string, string> = {
  mcq: "Single-correct MCQ",
  mcqm: "Multi-correct MCQ",
  numerical: "Numerical value",
  integer: "Integer value",
  match: "Matrix / list match",
  paragraph: "Paragraph based",
};

export const MODE_META: {
  mode: TestMode;
  title: string;
  desc: string;
  icon: string;
}[] = [
  { mode: "chapter", title: "Chapter-wise test", desc: "Pick a subject and chapter, set the count and timer.", icon: "book" },
  { mode: "topic", title: "Topic-wise test", desc: "Drill one specific topic across every year it appeared.", icon: "target" },
  { mode: "full-mock", title: "Full mock test", desc: "The real exam pattern: sections, marks and timing.", icon: "layers" },
  { mode: "year-paper", title: "Year-wise paper", desc: "Exactly as it appeared — same order, same questions.", icon: "book" },
  { mode: "weak-topic", title: "Weak-topic test", desc: "Auto-built from the chapters and topics you got wrong.", icon: "warn" },
  { mode: "custom", title: "Custom test", desc: "Mix chapters, set difficulty, count and duration.", icon: "filter" },
  { mode: "filters", title: "Filter by year / type", desc: "Sweep a year range, subject or question type.", icon: "grid" },
];

export function paperQuestions(refs: QRef[], paperKey: string) {
  return refs.filter((r) => r.p === paperKey).sort((a, b) => a.i - b.i);
}

/* ------------------------------------------------------------- builders */

function pickBalanced(
  refs: QRef[],
  opts: {
    subjects?: Subject[];
    chapters?: string[];
    topics?: string[];
    types?: QType[];
    years?: [number, number];
    difficulty?: string[];
    count: number;
    seed?: number;
  }
): QRef[] {
  let pool = refs;
  if (opts.subjects?.length) pool = pool.filter((r) => opts.subjects!.includes(r.s));
  if (opts.chapters?.length) pool = pool.filter((r) => opts.chapters!.includes(r.c));
  if (opts.topics?.length) pool = pool.filter((r) => opts.topics!.includes(r.t));
  if (opts.types?.length) pool = pool.filter((r) => opts.types!.includes(r.ty));
  if (opts.years) pool = pool.filter((r) => r.y >= opts.years![0] && r.y <= opts.years![1]);
  if (opts.difficulty?.length) pool = pool.filter((r) => r.d && opts.difficulty!.includes(r.d));

  if (!pool.length) return [];

  // Spread across papers: round-robin by paper so a test isn't one shift only.
  const byPaper = new Map<string, QRef[]>();
  for (const r of pool) {
    if (!byPaper.has(r.p)) byPaper.set(r.p, []);
    byPaper.get(r.p)!.push(r);
  }
  const paperKeys = shuffle(Array.from(byPaper.keys()), opts.seed);
  const buckets = paperKeys.map((k) => shuffle(byPaper.get(k)!, opts.seed));
  const out: QRef[] = [];
  let round = 0;
  while (out.length < opts.count && round < 500) {
    let added = false;
    for (const b of buckets) {
      if (round < b.length) {
        out.push(b[round]);
        added = true;
        if (out.length >= opts.count) break;
      }
    }
    if (!added) break;
    round++;
  }
  return out;
}

/** JEE Main full mock: 20 MCQ + 5 Numerical per subject, 3 hours. */
function buildMainFullMock(refs: QRef[], seed?: number): QRef[] {
  const out: QRef[] = [];
  for (const subj of SUBJECTS) {
    const pool = refs.filter((r) => r.s === subj);
    const mcq = pool.filter((r) => r.ty === "mcq");
    const num = pool.filter((r) => r.ty === "numerical" || r.ty === "integer");
    const pickedMcq = pickBalanced(mcq, { count: 20, seed });
    const pickedNum = pickBalanced(num, { count: 5, seed: (seed ?? 0) + 17 });
    out.push(...pickedMcq, ...pickedNum);
  }
  return out;
}

/** JEE Advanced full mock: Paper 1 and Paper 2 of the chosen year. */
function buildAdvFullMock(refs: QRef[], meta: ExamMeta, year: number): QRef[] {
  const papers = meta.papers.filter((p) => p.year === year && p.paper);
  const out: QRef[] = [];
  for (const p of papers) {
    out.push(...paperQuestions(refs, p.key));
  }
  return out;
}

/* --------------------------------------------------------------- public */

export interface BuildOptions {
  mode: TestMode;
  exam: ExamId;
  refs: QRef[];
  meta: ExamMeta;
  history?: any[];
  weak?: { chapters: string[]; topics: string[] };
  count?: number;
  durationMin?: number;
  subjects?: Subject[];
  chapters?: string[];
  topics?: string[];
  types?: QType[];
  difficulty?: string[];
  yearFrom?: number;
  yearTo?: number;
  paperKey?: string;
  advYear?: number;
  seed?: number;
}

export function buildTest(o: BuildOptions): TestConfig {
  const seed = o.seed ?? Math.floor(Math.random() * 2 ** 31);
  let questions: QRef[] = [];
  let title = "";
  let durationSec = (o.durationMin ?? 180) * 60;

  switch (o.mode) {
    case "chapter": {
      const count = o.count ?? 20;
      questions = pickBalanced(o.refs, {
        subjects: o.subjects, chapters: o.chapters, count, seed,
      });
      const names = (o.chapters ?? []).map((c) => c.replace(/-/g, " ")).join(", ");
      title = `${names || "Chapter"} · ${count} questions`;
      durationSec = Math.max(5, Math.ceil((count * 1.5))) * 60;
      break;
    }
    case "topic": {
      const count = o.count ?? 15;
      questions = pickBalanced(o.refs, { topics: o.topics, count, seed });
      title = `${(o.topics ?? []).map((t) => t.replace(/-/g, " ")).join(", ")} · ${count} questions`;
      durationSec = Math.max(5, Math.ceil(count * 1.5)) * 60;
      break;
    }
    case "full-mock": {
      if (o.exam === "jee-main") {
        questions = buildMainFullMock(o.refs, seed);
        title = "JEE Main Full Mock Test";
        durationSec = 180 * 60;
      } else {
        const year = o.advYear ?? o.meta.years[o.meta.years.length - 1];
        questions = buildAdvFullMock(o.refs, o.meta, year);
        title = `JEE Advanced ${year} · Paper 1 + Paper 2`;
        durationSec = 180 * 60;
      }
      break;
    }
    case "year-paper": {
      if (!o.paperKey) break;
      const pm = o.meta.papers.find((p) => p.key === o.paperKey);
      questions = paperQuestions(o.refs, o.paperKey);
      title = pm?.title ?? o.paperKey;
      durationSec = 180 * 60;
      break;
    }
    case "weak-topic": {
      const count = o.count ?? 25;
      const weakTopics = o.weak?.topics ?? [];
      const weakChapters = o.weak?.chapters ?? [];
      const fromTopics = weakTopics.length
        ? pickBalanced(o.refs, { topics: weakTopics, count, seed })
        : [];
      const fromChapters = weakChapters.length
        ? pickBalanced(o.refs, { chapters: weakChapters, count: count - fromTopics.length, seed: seed + 5 })
        : [];
      questions = [...fromTopics, ...fromChapters].slice(0, count);
      if (questions.length < count) {
        const extra = pickBalanced(o.refs, {
          chapters: weakChapters.length ? weakChapters : undefined,
          count: count - questions.length,
          seed: seed + 9,
        });
        questions = [...questions, ...extra].slice(0, count);
      }
      title = `Weak-topic revision · ${questions.length} questions`;
      durationSec = Math.max(10, Math.ceil(questions.length * 1.6)) * 60;
      break;
    }
    case "custom": {
      const count = o.count ?? 20;
      questions = pickBalanced(o.refs, {
        subjects: o.subjects, chapters: o.chapters, topics: o.topics,
        types: o.types, difficulty: o.difficulty, count, seed,
      });
      title = `Custom test · ${questions.length} questions`;
      durationSec = (o.durationMin ?? 60) * 60;
      break;
    }
    case "filters": {
      const count = o.count ?? 30;
      questions = pickBalanced(o.refs, {
        subjects: o.subjects, types: o.types,
        years: o.yearFrom && o.yearTo ? [o.yearFrom, o.yearTo] : undefined,
        count, seed,
      });
      const yr = o.yearFrom && o.yearTo ? `${o.yearFrom}–${o.yearTo}` : "all years";
      title = `Filtered test · ${yr} · ${questions.length} questions`;
      durationSec = (o.durationMin ?? 60) * 60;
      break;
    }
  }

  return {
    id: `t_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    exam: o.exam,
    mode: o.mode,
    title,
    durationSec,
    questions: questions.map((q) => q.id),
    filters: {
      yearFrom: o.yearFrom,
      yearTo: o.yearTo,
      subjects: o.subjects,
      types: o.types,
      chapters: o.chapters,
      topics: o.topics,
      difficulty: o.difficulty,
    },
    createdAt: Date.now(),
    sourcePaperKey: o.paperKey,
  };
}
