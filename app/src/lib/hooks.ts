import { useCallback, useEffect, useMemo, useState } from "react";
import { loadMeta, loadQIndex } from "./bank";
import type { ExamId, ExamMeta, QRef } from "./types";

let metaCache: any = null;
const idxCache = new Map<ExamId, QRef[]>();

export function useMeta() {
  const [meta, setMeta] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (metaCache) { setMeta(metaCache); return; }
    loadMeta()
      .then((m) => { metaCache = m; setMeta(m); })
      .catch((e) => setError(String(e)));
  }, []);
  return { meta, error };
}

export function useExamData(exam: ExamId | null) {
  const [refs, setRefs] = useState<QRef[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!exam) { setRefs(null); return; }
    if (idxCache.has(exam)) { setRefs(idxCache.get(exam)!); return; }
    setLoading(true);
    setError(null);
    loadQIndex(exam)
      .then((r) => { idxCache.set(exam, r); setRefs(r); })
      .catch((e) => setError(String(e)))
      .finally(() => setLoading(false));
  }, [exam]);

  return { refs, error, loading };
}

/** Aggregate the light index into per-chapter / per-topic stats. */
export function useTaxonomy(exam: ExamId | null) {
  const { refs } = useExamData(exam);
  return useMemo(() => {
    if (!refs) return null;
    const chapters = new Map<string, { id: string; subject: string; count: number }>();
    const topics = new Map<string, { id: string; subject: string; chapter: string; count: number }>();
    const subjects: Record<string, number> = {};
    const years = new Set<number>();
    const types: Record<string, number> = {};
    for (const r of refs) {
      subjects[r.s] = (subjects[r.s] || 0) + 1;
      years.add(r.y);
      types[r.ty] = (types[r.ty] || 0) + 1;
      const c = chapters.get(r.c) || { id: r.c, subject: r.s, count: 0 };
      c.count++; chapters.set(r.c, c);
      const t = topics.get(r.t) || { id: r.t, subject: r.s, chapter: r.c, count: 0 };
      t.count++; topics.set(r.t, t);
    }
    return { chapters, topics, subjects, years: Array.from(years).sort(), types, total: refs.length };
  }, [refs]);
}

export function useExamMeta(exam: ExamId | null): ExamMeta | null {
  const { meta } = useMeta();
  return useMemo(() => (meta && exam ? meta.exams[exam] ?? null : null), [meta, exam]);
}

/* --------------------------------------------------------- weak topics */

/** Derive weak chapters/topics from the user's own result history. */
export function useWeakTopics(exam: ExamId | null, history: any[]) {
  return useMemo(() => {
    if (!exam || !history.length) return { chapters: [], topics: [] };
    const aggCh = new Map<string, { correct: number; total: number; attempted: number }>();
    const aggTp = new Map<string, { correct: number; total: number; attempted: number }>();
    for (const res of history) {
      if (res.config.exam !== exam) continue;
      const rows = res.rows || [];
      for (const r of rows) {
        // Use the stable slugs (chapterId / topicId): the question index is keyed
        // by slug, so filtering by the display name would silently match nothing.
        const chKey = r.chapterId ?? r.chapter;
        const tpKey = r.topicId ?? r.topic;
        const ch = aggCh.get(chKey) || { correct: 0, total: 0, attempted: 0 };
        ch.total++; if (r.ok) ch.correct++; if (r.mine) ch.attempted++;
        aggCh.set(chKey, ch);
        const tp = aggTp.get(tpKey) || { correct: 0, total: 0, attempted: 0 };
        tp.total++; if (r.ok) tp.correct++; if (r.mine) tp.attempted++;
        aggTp.set(tpKey, tp);
      }
    }
    const score = (x: { correct: number; total: number; attempted: number }) => {
      const rate = x.total ? x.correct / x.total : 0;
      const att = x.total ? x.attempted / x.total : 0;
      return rate * 0.8 + att * 0.2;
    };
    const chapters = Array.from(aggCh.entries())
      .filter(([, v]) => v.total >= 2)
      .map(([k, v]) => ({ id: k, ...v, score: score(v) }))
      .sort((a, b) => a.score - b.score);
    const topics = Array.from(aggTp.entries())
      .filter(([, v]) => v.total >= 1)
      .map(([k, v]) => ({ id: k, ...v, score: score(v) }))
      .sort((a, b) => a.score - b.score);
    return { chapters, topics };
  }, [exam, history]);
}
