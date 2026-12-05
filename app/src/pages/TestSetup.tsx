import React, { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { Checkbox, Icon, Loading, Switch, useToast } from "../components/ui";
import { useExamData, useExamMeta, useWeakTopics } from "../lib/hooks";
import { getHistory } from "../lib/storage";
import { buildTest, MODE_META, SUBJECTS, TYPE_LABEL } from "../lib/testBuilder";
import type { ExamId, QType, Subject, TestMode } from "../lib/types";

const SUBJECT_LABEL: Record<string, string> = {
  physics: "Physics",
  chemistry: "Chemistry",
  mathematics: "Mathematics",
};

export default function TestSetup() {
  const { exam } = useParams();
  const examId = (exam || "jee-main") as ExamId;
  const nav = useNavigate();
  const toast = useToast();
  const [params] = useSearchParams();

  const meta = useExamMeta(examId);
  const { refs, loading } = useExamData(examId);
  const history = useMemo(() => getHistory(), []);
  const weak = useWeakTopics(examId, history);

  const [mode, setMode] = useState<TestMode>((params.get("mode") as TestMode) || "chapter");

  // shared options
  const [count, setCount] = useState(20);
  const [durationMin, setDurationMin] = useState(60);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [chapters, setChapters] = useState<string[]>([]);
  const [topics, setTopics] = useState<string[]>([]);
  const [types, setTypes] = useState<QType[]>([]);
  const [difficulty, setDifficulty] = useState<string[]>([]);
  const [yearFrom, setYearFrom] = useState<number | undefined>();
  const [yearTo, setYearTo] = useState<number | undefined>();
  const [paperKey, setPaperKey] = useState<string | undefined>();
  const [advYear, setAdvYear] = useState<number | undefined>();

  useEffect(() => {
    if (meta && advYear == null) {
      setAdvYear(meta.years[meta.years.length - 1]);
      setYearFrom(meta.years[0]);
      setYearTo(meta.years[meta.years.length - 1]);
    }
  }, [meta, advYear]);

  const chapterOptions = useMemo(() => {
    if (!meta) return [] as { id: string; name: string; subject: string; count: number }[];
    const counts = new Map<string, number>();
    refs?.forEach((r) => counts.set(r.c, (counts.get(r.c) || 0) + 1));
    return meta.chapters
      .filter((c) => !subjects.length || subjects.includes(c.subject))
      .map((c) => ({ ...c, count: counts.get(c.id) || 0 }))
      .filter((c) => c.count > 0);
  }, [meta, refs, subjects]);

  const topicOptions = useMemo(() => {
    if (!meta) return [] as any[];
    const counts = new Map<string, number>();
    refs?.forEach((r) => counts.set(r.t, (counts.get(r.t) || 0) + 1));
    return meta.topics
      .filter((t) => !subjects.length || subjects.includes(t.subject))
      .filter((t) => !chapters.length || chapters.includes(t.chapter))
      .map((t) => ({ ...t, count: counts.get(t.id) || 0 }))
      .filter((t) => t.count > 0)
      .sort((a, b) => b.count - a.count);
  }, [meta, refs, subjects, chapters]);

  const paperOptions = useMemo(() => {
    if (!meta) return [];
    return meta.papers
      .slice()
      .sort((a, b) => b.year - a.year || (b.paper ?? 0) - (a.paper ?? 0) || (b.shift ?? 0) - (a.shift ?? 0))
      .slice(0, 400);
  }, [meta]);

  const availableTypes = useMemo(() => {
    const s = new Set<string>();
    refs?.forEach((r) => s.add(r.ty));
    return Array.from(s);
  }, [refs]);

  const toggle = <T,>(arr: T[], v: T, set: React.Dispatch<React.SetStateAction<T[]>>) =>
    set(arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);

  const start = () => {
    if (!meta || !refs) return;
    const cfg = buildTest({
      mode, exam: examId, refs, meta, history,
      weak: { chapters: weak.chapters.map((c) => c.id), topics: weak.topics.map((t) => t.id) },
      count, durationMin,
      subjects: subjects.length ? subjects : undefined,
      chapters: chapters.length ? chapters : undefined,
      topics: topics.length ? topics : undefined,
      types: types.length ? types : undefined,
      difficulty: difficulty.length ? difficulty : undefined,
      yearFrom, yearTo,
      paperKey,
      advYear,
    });
    if (!cfg.questions.length) {
      toast("No questions matched those filters. Try widening them.", "err");
      return;
    }
    sessionStorage.setItem(`config:${examId}`, JSON.stringify(cfg));
    nav(`/exam/${examId}`);
  };

  if (!meta || loading) {
    return <div className="page"><Loading label="Loading test options…" /></div>;
  }

  const modeInfo = MODE_META.find((m) => m.mode === mode)!;

  return (
    <div className="page">
      <div className="page-head fade-in">
        <button className="btn btn-ghost btn-sm" style={{ marginBottom: 10, paddingLeft: 0 }} onClick={() => nav("/")}>
          <Icon name="arrowLeft" size={14} /> Dashboard
        </button>
        <h1 className="page-title">{examId === "jee-main" ? "JEE Main" : "JEE Advanced"} test setup</h1>
        <p className="page-sub">
          {meta.counts.questions.toLocaleString()} questions · {meta.counts.papers} papers · {meta.years[0]}–{meta.years[meta.years.length - 1]}
        </p>
      </div>

      <div className="grid" style={{ gridTemplateColumns: "minmax(0, 300px) minmax(0, 1fr)", alignItems: "start" }}>
        {/* ------------------------------------------------- mode picker */}
        <div className="card" style={{ position: "sticky", top: 78 }}>
          <div className="card-head"><span className="card-title">Test mode</span></div>
          <div style={{ padding: 8, display: "flex", flexDirection: "column", gap: 2 }}>
            {MODE_META.map((m) => (
              <button
                key={m.mode}
                className={`mode-card ${mode === m.mode ? "sel" : ""}`}
                style={{ padding: "11px 12px", border: "none", background: "transparent" }}
                onClick={() => setMode(m.mode)}
              >
                <div className="mode-icon" style={{ width: 30, height: 30 }}>
                  <Icon name={m.icon} size={15} />
                </div>
                <div style={{ flex: 1 }}>
                  <div className="mode-title" style={{ fontSize: 13.5 }}>{m.title}</div>
                  <div className="mode-desc" style={{ fontSize: 11.5 }}>{m.desc}</div>
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* ---------------------------------------------------- options */}
        <div className="card fade-in">
          <div className="card-head">
            <div>
              <div className="card-title">{modeInfo.title}</div>
              <div className="card-sub">{modeInfo.desc}</div>
            </div>
          </div>
          <div className="card-pad" style={{ display: "flex", flexDirection: "column", gap: 22 }}>

            {/* ---------- subject picker (shared) ---------- */}
            {["chapter", "topic", "custom", "filters"].includes(mode) && (
              <Field label="Subjects">
                <div className="row row-wrap" style={{ gap: 8 }}>
                  {SUBJECTS.map((s) => (
                    <button
                      key={s}
                      className={`btn btn-sm ${subjects.includes(s) ? "btn-primary" : "btn-secondary"}`}
                      onClick={() => toggle(subjects, s, setSubjects)}
                    >
                      {SUBJECT_LABEL[s]}
                    </button>
                  ))}
                  {subjects.length > 0 && (
                    <button className="btn btn-ghost btn-sm" onClick={() => setSubjects([])}>Clear</button>
                  )}
                </div>
              </Field>
            )}

            {/* ---------- chapter mode ---------- */}
            {mode === "chapter" && (
              <>
                <Field label="Chapters" hint="Pick one or more chapters to drill.">
                  <div style={{ maxHeight: 260, overflowY: "auto", border: "1px solid var(--border)", borderRadius: "var(--r-sm)", padding: 8 }}>
                    {chapterOptions.map((c) => (
                      <label key={c.id} className="row" style={{ padding: "5px 6px", borderRadius: 6, cursor: "pointer" }}
                        onMouseEnter={(e) => (e.currentTarget.style.background = "var(--surface-3)")}
                        onMouseLeave={(e) => (e.currentTarget.style.background = "")}>
                        <Checkbox on={chapters.includes(c.id)} onChange={() => toggle(chapters, c.id, setChapters)} />
                        <span style={{ flex: 1, fontSize: 13 }}>{c.name}</span>
                        <span style={{ fontSize: 11, color: "var(--text-4)" }}>{SUBJECT_LABEL[c.subject]} · {c.count}</span>
                      </label>
                    ))}
                  </div>
                </Field>
                <Field label="Number of questions">
                  <CountInput value={count} onChange={setCount} max={200} />
                </Field>
              </>
            )}

            {/* ---------- topic mode ---------- */}
            {mode === "topic" && (
              <>
                <Field label="Topics" hint="Every year this topic appeared is included.">
                  <input
                    className="input"
                    placeholder="Search topics…"
                    onChange={(e) => {
                      const v = e.target.value.toLowerCase();
                      const el = document.getElementById("topic-list");
                  }}
                    id="topic-search"
                  />
                  <div id="topic-list" style={{ maxHeight: 280, overflowY: "auto", border: "1px solid var(--border)", borderRadius: "var(--r-sm)", padding: 8 }}>
                    {topicOptions.slice(0, 300).map((t: any) => (
                      <label key={t.id} className="row" style={{ padding: "5px 6px", cursor: "pointer" }}>
                        <Checkbox on={topics.includes(t.id)} onChange={() => toggle(topics, t.id, setTopics)} />
                        <span style={{ flex: 1, fontSize: 13 }}>{t.name}</span>
                        <span style={{ fontSize: 11, color: "var(--text-4)" }}>{SUBJECT_LABEL[t.subject]} · {t.count}</span>
                      </label>
                    ))}
                  </div>
                </Field>
                <Field label="Number of questions">
                  <CountInput value={count} onChange={setCount} max={200} />
                </Field>
              </>
            )}

            {/* ---------- full mock ---------- */}
            {mode === "full-mock" && (
              <>
                {examId === "jee-main" ? (
                  <div className="card" style={{ background: "var(--surface-2)" }}>
                    <div className="card-pad">
                      <div className="card-title" style={{ marginBottom: 10 }}>Official JEE Main pattern</div>
                      <table className="table">
                        <thead><tr><th>Subject</th><th>MCQ (+4 / −1)</th><th>Numerical (+4 / 0)</th><th>Marks</th></tr></thead>
                        <tbody>
                          {SUBJECTS.map((s) => (
                            <tr key={s}>
                              <td style={{ fontWeight: 600 }}>{SUBJECT_LABEL[s]}</td>
                              <td>20</td>
                              <td>5</td>
                              <td style={{ fontFamily: "var(--font-mono)" }}>100</td>
                            </tr>
                          ))}
                          <tr style={{ background: "var(--surface)" }}>
                            <td style={{ fontWeight: 700 }}>Total</td><td style={{ fontWeight: 700 }}>60</td>
                            <td style={{ fontWeight: 700 }}>15</td>
                            <td style={{ fontFamily: "var(--font-mono)", fontWeight: 800 }}>300</td>
                          </tr>
                        </tbody>
                      </table>
                      <p style={{ fontSize: 12, color: "var(--text-3)", marginTop: 10 }}>
                        3 hours · 75 questions · questions drawn from every year and shift in the corpus.
                      </p>
                    </div>
                  </div>
                ) : (
                  <Field label="Year (Paper 1 + Paper 2 exactly as published)">
                    <select className="select" value={advYear} onChange={(e) => setAdvYear(Number(e.target.value))}>
                      {meta.years.slice().reverse().map((y) => (
                        <option key={y} value={y}>{y}</option>
                      ))}
                    </select>
                    <p style={{ fontSize: 12, color: "var(--text-3)", marginTop: 8 }}>
                      Paper 1 and Paper 2 of the selected year, with that year's official marking scheme
                      (single-correct, multi-correct with partial marks, numerical and integer types).
                    </p>
                  </Field>
                )}
              </>
            )}

            {/* ---------- year paper ---------- */}
            {mode === "year-paper" && (
              <Field label="Paper" hint="Each paper is played exactly as it appeared — same order, same questions.">
                <select className="select" value={paperKey ?? ""} onChange={(e) => setPaperKey(e.target.value)}>
                  <option value="">Select a paper…</option>
                  {paperOptions.map((p) => (
                    <option key={p.key} value={p.key}>
                      {p.title} ({p.count} questions)
                    </option>
                  ))}
                </select>
              </Field>
            )}

            {/* ---------- weak topic ---------- */}
            {mode === "weak-topic" && (
              <>
                <div className="card" style={{ background: "var(--surface-2)" }}>
                  <div className="card-pad">
                    <div className="card-title" style={{ marginBottom: 8 }}>Your weakest areas</div>
                    {weak.chapters.length === 0 ? (
                      <p style={{ fontSize: 13, color: "var(--text-3)" }}>
                        No history yet. Take a test first and this mode will build itself from your mistakes.
                      </p>
                    ) : (
                      <>
                        <p style={{ fontSize: 12.5, color: "var(--text-3)", marginBottom: 12 }}>
                          Built from {history.filter((h) => h.config.exam === examId).length} of your past tests.
                        </p>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 7 }}>
                          {weak.chapters.slice(0, 12).map((c) => (
                            <span key={c.id} className="chip chip-danger">
                              {c.id.replace(/-/g, " ")} · {c.correct}/{c.total}
                            </span>
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                </div>
                <Field label="Number of questions">
                  <CountInput value={count} onChange={setCount} max={100} />
                </Field>
              </>
            )}

            {/* ---------- custom ---------- */}
            {mode === "custom" && (
              <>
                <Field label="Chapters (optional)">
                  <div style={{ maxHeight: 190, overflowY: "auto", border: "1px solid var(--border)", borderRadius: "var(--r-sm)", padding: 8 }}>
                    {chapterOptions.map((c) => (
                      <label key={c.id} className="row" style={{ padding: "4px 6px", cursor: "pointer" }}>
                        <Checkbox on={chapters.includes(c.id)} onChange={() => toggle(chapters, c.id, setChapters)} />
                        <span style={{ flex: 1, fontSize: 12.5 }}>{c.name}</span>
                        <span style={{ fontSize: 11, color: "var(--text-4)" }}>{c.count}</span>
                      </label>
                    ))}
                  </div>
                </Field>
                <Field label="Question types">
                  <div className="row row-wrap" style={{ gap: 8 }}>
                    {availableTypes.map((t) => (
                      <button
                        key={t}
                        className={`btn btn-sm ${types.includes(t as QType) ? "btn-primary" : "btn-secondary"}`}
                        onClick={() => toggle(types, t as QType, setTypes)}
                      >
                        {TYPE_LABEL[t] ?? t}
                      </button>
                    ))}
                  </div>
                </Field>
                <Field label="Difficulty">
                  <div className="row row-wrap" style={{ gap: 8 }}>
                    {["easy", "medium", "hard"].map((d) => (
                      <button
                        key={d}
                        className={`btn btn-sm ${difficulty.includes(d) ? "btn-primary" : "btn-secondary"}`}
                        onClick={() => toggle(difficulty, d, setDifficulty)}
                      >
                        {d[0].toUpperCase() + d.slice(1)}
                      </button>
                    ))}
                  </div>
                </Field>
                <Field label="Number of questions"><CountInput value={count} onChange={setCount} max={200} /></Field>
                <Field label="Duration (minutes)"><CountInput value={durationMin} onChange={setDurationMin} max={300} /></Field>
              </>
            )}

            {/* ---------- filters ---------- */}
            {mode === "filters" && (
              <>
                <Field label="Year range">
                  <div className="row" style={{ gap: 10 }}>
                    <select className="select" value={yearFrom ?? ""} onChange={(e) => setYearFrom(Number(e.target.value))}>
                      {meta.years.map((y) => <option key={y} value={y}>{y}</option>)}
                    </select>
                    <span style={{ color: "var(--text-3)" }}>to</span>
                    <select className="select" value={yearTo ?? ""} onChange={(e) => setYearTo(Number(e.target.value))}>
                      {meta.years.slice().reverse().map((y) => <option key={y} value={y}>{y}</option>)}
                    </select>
                  </div>
                </Field>
                <Field label="Question types">
                  <div className="row row-wrap" style={{ gap: 8 }}>
                    {availableTypes.map((t) => (
                      <button
                        key={t}
                        className={`btn btn-sm ${types.includes(t as QType) ? "btn-primary" : "btn-secondary"}`}
                        onClick={() => toggle(types, t as QType, setTypes)}
                      >
                        {TYPE_LABEL[t] ?? t}
                      </button>
                    ))}
                  </div>
                </Field>
                <Field label="Number of questions"><CountInput value={count} onChange={setCount} max={300} /></Field>
                <Field label="Duration (minutes)"><CountInput value={durationMin} onChange={setDurationMin} max={300} /></Field>
              </>
            )}

            <div className="row" style={{ gap: 10, paddingTop: 4 }}>
              <button className="btn btn-primary btn-lg" onClick={start}>
                <Icon name="play" size={16} /> Start test
              </button>
              <span style={{ fontSize: 12.5, color: "var(--text-3)" }}>
                {mode === "year-paper" && !paperKey
                  ? "Choose a paper to continue"
                  : mode === "chapter" && !chapters.length
                  ? "Choose at least one chapter (or leave blank for all)"
                  : mode === "topic" && !topics.length
                  ? "Choose at least one topic"
                  : "The exam screen opens in full exam-hall mode."}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="field">
      <label className="label">{label}</label>
      {hint && <div style={{ fontSize: 12, color: "var(--text-3)", marginBottom: 2 }}>{hint}</div>}
      {children}
    </div>
  );
}

function CountInput({ value, onChange, max }: { value: number; onChange: (v: number) => void; max: number }) {
  return (
    <div className="row" style={{ gap: 10 }}>
      <input
        className="input"
        type="number"
        min={1}
        max={max}
        value={value}
        onChange={(e) => onChange(Math.max(1, Math.min(max, Number(e.target.value) || 1)))}
        style={{ maxWidth: 130 }}
      />
      <input
        type="range"
        min={5}
        max={max}
        value={Math.min(value, max)}
        onChange={(e) => onChange(Number(e.target.value))}
        style={{ flex: 1, accentColor: "var(--primary)" }}
      />
    </div>
  );
}
