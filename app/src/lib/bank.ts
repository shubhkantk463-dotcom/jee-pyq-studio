/* Question-bank loader: light index first, bodies on demand. */

import type { ExamId, ExamMeta, PaperMeta, QRef, Question } from "./types";

const BASE = import.meta.env.BASE_URL || "/";

let metaPromise: Promise<{ exams: Record<string, ExamMeta>; marking: any }> | null = null;
const qIndexCache = new Map<ExamId, Promise<QRef[]>>();
const paperCache = new Map<string, Promise<Record<string, Question>>>();

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(`${BASE}${path}`.replace(/([^:]\/)\/+/g, "$1"));
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${path}`);
  return (await res.json()) as T;
}

export function loadMeta() {
  if (!metaPromise) {
    metaPromise = getJson<any>("data/meta.json");
  }
  return metaPromise;
}

export function loadQIndex(exam: ExamId): Promise<QRef[]> {
  if (!qIndexCache.has(exam)) {
    qIndexCache.set(exam, getJson<QRef[]>(`data/qindex-${exam}.json`));
  }
  return qIndexCache.get(exam)!;
}

export function loadPaper(exam: ExamId, key: string): Promise<Record<string, Question>> {
  const ck = `${exam}:${key}`;
  if (!paperCache.has(ck)) {
    paperCache.set(ck, getJson<Record<string, Question>>(`data/papers/${key}.json`));
  }
  return paperCache.get(ck)!;
}

export function prefetchPaper(exam: ExamId, key: string) {
  void loadPaper(exam, key).catch(() => undefined);
}

/** Load a set of questions that may span several papers. */
export async function loadQuestions(
  exam: ExamId,
  ids: string[],
  refs?: Map<string, QRef>
): Promise<Question[]> {
  const byPaper = new Map<string, string[]>();
  for (const id of ids) {
    const p = refs?.get(id)?.p;
    if (!p) continue;
    if (!byPaper.has(p)) byPaper.set(p, []);
    byPaper.get(p)!.push(id);
  }
  const out: Question[] = [];
  await Promise.all(
    Array.from(byPaper.entries()).map(async ([pk, qids]) => {
      const body = await loadPaper(exam, pk);
      qids.forEach((q) => {
        if (body[q]) out.push(body[q]);
      });
    })
  );
  // preserve requested order
  const order = new Map(ids.map((id, i) => [id, i]));
  out.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
  return out;
}

export function buildRefMap(refs: QRef[]) {
  return new Map(refs.map((r) => [r.id, r]));
}

/* ------------------------------------------------------------------ utils */

export function shuffle<T>(arr: T[], seed?: number): T[] {
  const a = [...arr];
  let s = seed ?? Math.floor(Math.random() * 2 ** 31);
  const rnd = () => {
    s |= 0;
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function subjectLabel(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function examLabel(e: ExamId) {
  return e === "jee-main" ? "JEE Main" : "JEE Advanced";
}

export function paperMetaByKey(meta: ExamMeta, key: string): PaperMeta | undefined {
  return meta.papers.find((p) => p.key === key);
}
