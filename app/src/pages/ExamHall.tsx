import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Icon, Modal, Spinner, fmtClock, useToast } from "../components/ui";
import { RichText } from "../lib/content";
import { loadPaper, loadQIndex, prefetchPaper } from "../lib/bank";
import { getSettings, getSession, recordStudyDay, saveSession } from "../lib/storage";
import { getScheme, loadMarking, scoreQuestion } from "../lib/scoring";
import { ExplainPanel, DoubtChat } from "../components/QuestionAi";
import type { ExamId, Question, QuestionRuntime, Subject, TestSession } from "../lib/types";

const SUBJECT_ORDER: Subject[] = ["physics", "chemistry", "mathematics"];
const SUBJECT_LABEL: Record<string, string> = {
  physics: "Physics",
  chemistry: "Chemistry",
  mathematics: "Mathematics",
};

type PaletteState = "nv" | "na" | "an" | "mk" | "ma";

export default function ExamHall() {
  const { exam } = useParams();
  const examId = (exam || "jee-main") as ExamId;
  const nav = useNavigate();
  const toast = useToast();
  const settings = useMemo(() => getSettings(), []);

  const [session, setSession] = useState<TestSession | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [loading, setLoading] = useState(true);
  const [now, setNow] = useState(Date.now());
  const [showSubmit, setShowSubmit] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [tabWarn, setTabWarn] = useState(0);
  const [marking, setMarking] = useState<any>(null);

  const enteredAt = useRef<number>(Date.now());
  const currentId = useRef<string | null>(null);
  const submitting = useRef(false);

  /* ------------------------------------------------------------- load */
  useEffect(() => {
    let cancelled = false;
    (async () => {
      let s = getSession(examId);
      // A freshly-built test arrives via sessionStorage (the setup page).
      const pendingKey = `config:${examId}`;
      const pendingRaw = sessionStorage.getItem(pendingKey);
      if (pendingRaw) {
        sessionStorage.removeItem(pendingKey);
        try {
          const cfg = JSON.parse(pendingRaw);
          const durMs = (cfg.durationSec || 180 * 60) * 1000;
          s = {
            config: cfg,
            state: {},
            index: 0,
            subject: "physics",
            startedAt: Date.now(),
            endsAt: Date.now() + durMs,
            submitted: false,
            warnings: 0,
          };
          saveSession(examId, s);
        } catch {
          /* fall through to the stored session */
        }
      }
      if (!s || s.submitted) {
        nav(`/setup/${examId}`, { replace: true });
        return;
      }
      const mk = await loadMarking();
      if (cancelled) return;
      setMarking(mk);
      const papers = Array.from(new Set(s.config.questions.length ? [] : []));
      // load the paper bodies needed
      const ids = s.config.questions;
      const idx = await loadQIndex(examId);
      const idxByQuestionId = new Map(idx.map((r) => [r.id, r]));
      const byPaper = new Map<string, string[]>();
      for (const id of ids) {
        const ref = idxByQuestionId.get(id);
        if (!ref) continue;
        if (!byPaper.has(ref.p)) byPaper.set(ref.p, []);
        byPaper.get(ref.p)!.push(id);
      }
      const bodies: Record<string, Question> = {};
      await Promise.all(
        Array.from(byPaper.entries()).map(async ([pk, qids]) => {
          const body = await loadPaper(examId, pk);
          qids.forEach((q) => { if (body[q]) bodies[q] = body[q]; });
        })
      );
      if (cancelled) return;
      const qs = ids.map((id) => bodies[id]).filter(Boolean);
      setQuestions(qs);
      setSession(s);
      setLoading(false);
      if (currentId.current == null && qs.length) {
        currentId.current = qs[0].id;
        enteredAt.current = Date.now();
      }
    })();
    return () => { cancelled = true; };
  }, [examId, nav]);

  /* ----------------------------------------------------------- timer */
  useEffect(() => {
    if (!session || session.submitted) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [session]);

  const remaining = session ? Math.max(0, Math.round((session.endsAt - now) / 1000)) : 0;

  /* ------------------------------------------------------- autosubmit */
  useEffect(() => {
    if (!session || session.submitted || loading) return;
    if (remaining <= 0 && settings.autoSubmit) {
      submitRef.current();
    }
  }, [remaining, session, loading, settings.autoSubmit]);

  /* ------------------------------------------------- tab switch warn */
  useEffect(() => {
    if (!settings.warnOnTabSwitch) return;
    const onVis = () => {
      if (document.hidden && session && !session.submitted) {
        setTabWarn((w) => w + 1);
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [session, settings.warnOnTabSwitch]);

  /* ------------------------------------------------------- persistence */
  const persist = useCallback((s: TestSession) => {
    setSession(s);
    saveSession(examId, s);
  }, [examId]);

  /* --------------------------------------------------------- helpers */
  const idxById = useMemo(() => new Map(questions.map((q, i) => [q.id, i])), [questions]);
  const curIndex = session ? Math.max(0, Math.min(questions.length - 1, session.index)) : 0;
  const current = questions[curIndex];

  const runtimeOf = useCallback(
    (id: string): QuestionRuntime =>
      session?.state[id] ?? { id, answer: [], marked: false, visited: false, timeSpentMs: 0 },
    [session]
  );

  /** Accumulate time into the question we are leaving. */
  const flushTime = useCallback(
    (s: TestSession, id: string | null, at: number): TestSession => {
      if (!id) return s;
      const delta = Math.max(0, at - enteredAt.current);
      const prev = s.state[id] ?? { id, answer: [], marked: false, visited: false, timeSpentMs: 0 };
      return {
        ...s,
        state: { ...s.state, [id]: { ...prev, timeSpentMs: prev.timeSpentMs + delta } },
      };
    },
    []
  );

  const goTo = useCallback(
    (nextIndex: number) => {
      if (!session || !questions.length) return;
      const at = Date.now();
      let s: TestSession = flushTime(session, currentId.current, at);
      const q = questions[nextIndex];
      if (q) {
        const prev = s.state[q.id] ?? { id: q.id, answer: [], marked: false, visited: false, timeSpentMs: 0 };
        s = { ...s, state: { ...s.state, [q.id]: { ...prev, visited: true } } };
        currentId.current = q.id;
        enteredAt.current = at;
      }
      s = { ...s, index: nextIndex };
      persist(s);
    },
    [session, questions, flushTime, persist]
  );

  const setAnswer = useCallback(
    (ids: string[]) => {
      if (!session || !current) return;
      const prev = runtimeOf(current.id);
      const s = {
        ...session,
        state: { ...session.state, [current.id]: { ...prev, answer: ids, visited: true } },
      };
      persist(s);
    },
    [session, current, runtimeOf, persist]
  );

  const toggleMark = useCallback(() => {
    if (!session || !current) return;
    const prev = runtimeOf(current.id);
    const s = {
      ...session,
      state: { ...session.state, [current.id]: { ...prev, marked: !prev.marked, visited: true } },
    };
    persist(s);
  }, [session, current, runtimeOf, persist]);

  const clearResponse = useCallback(() => {
    if (!session || !current) return;
    const prev = runtimeOf(current.id);
    const s = {
      ...session,
      state: { ...session.state, [current.id]: { ...prev, answer: [], visited: true } },
    };
    persist(s);
  }, [session, current, runtimeOf, persist]);

  /* --------------------------------------------------------- submit */
  const submit = useCallback(() => {
    if (!session || submitting.current) return;
    submitting.current = true;
    const at = Date.now();
    const s = flushTime(session, currentId.current, at);
    const final: TestSession = { ...s, submitted: true };
    persist(final);
    try {
      recordStudyDay();
    } catch {
      /* streak is best-effort */
    }
    const resultId = `r_${final.config.id}`;
    saveSession(examId, final);
    sessionStorage.setItem(`pending:${resultId}`, JSON.stringify(final));
    nav(`/exam/${examId}/result/${resultId}`, { replace: true });
  }, [session, flushTime, persist, examId, nav]);

  const submitRef = useRef(submit);
  useEffect(() => { submitRef.current = submit; }, [submit]);

  /* --------------------------------------------------------- render */
  if (loading || !session || !questions.length) {
    return (
      <div className="exam-shell" style={{ display: "grid", placeItems: "center" }}>
        <div style={{ textAlign: "center" }}>
          <Spinner size={26} />
          <div style={{ marginTop: 12, color: "var(--text-3)", fontSize: 13.5 }}>Preparing your paper…</div>
        </div>
      </div>
    );
  }

  const subjectsInTest = SUBJECT_ORDER.filter((s) => questions.some((q) => q.subject === s));
  const activeSubject = session.subject ?? subjectsInTest[0];
  const subjectQuestions = questions.filter((q) => q.subject === activeSubject);
  const cur = current;

  const paletteState = (id: string): PaletteState => {
    const r = runtimeOf(id);
    const answered = r.answer.length > 0 && r.answer.some((a) => String(a).trim() !== "");
    if (r.marked && answered) return "ma";
    if (r.marked) return "mk";
    if (answered) return "an";
    if (r.visited) return "na";
    return "nv";
  };

  const counts = {
    answered: questions.filter((q) => paletteState(q.id) === "an" || paletteState(q.id) === "ma").length,
    notAnswered: questions.filter((q) => paletteState(q.id) === "na").length,
    notVisited: questions.filter((q) => paletteState(q.id) === "nv").length,
    marked: questions.filter((q) => paletteState(q.id) === "mk" || paletteState(q.id) === "ma").length,
  };

  const timerClass = remaining <= 60 ? "crit" : remaining <= 300 ? "warn" : "";
  const scheme = marking
    ? getScheme(marking, examId, cur?.year ?? 2024, cur?.type ?? "mcq")
    : { full: 4, neg: 0, partial: [], mode: "tiered" as const };

  return (
    <div className="exam-shell">
      {/* ------------------------------------------------------ header */}
      <div className="exam-top">
        <div className="exam-title">
          {session.config.title}
          <small>
            {examId === "jee-main" ? "JEE Main" : "JEE Advanced"} · Question {curIndex + 1} of {questions.length}
          </small>
        </div>
        <div className="spacer" />
        {settings.showTimer && (
          <div className={`timer ${timerClass}`} title="Time remaining">
            <Icon name="clock" size={15} />
            {fmtClock(remaining)}
          </div>
        )}
        <button
          className="btn btn-ghost btn-icon"
          title="Toggle full screen"
          onClick={() => {
            if (!document.fullscreenElement) document.documentElement.requestFullscreen?.();
            else document.exitFullscreen?.();
          }}
        >
          <Icon name="expand" size={16} />
        </button>
        <button className="btn btn-primary btn-sm" onClick={() => setShowSubmit(true)}>
          Submit test
        </button>
      </div>

      {/* ------------------------------------------------- subject tabs */}
      <div className="subject-tabs">
        {subjectsInTest.map((s) => {
          const list = questions.filter((q) => q.subject === s);
          const done = list.filter((q) => paletteState(q.id) === "an" || paletteState(q.id) === "ma").length;
          return (
            <button
              key={s}
              className={`subject-tab ${activeSubject === s ? "active" : ""}`}
              onClick={() => {
                if (session.subject === s) return;
                const first = questions.findIndex((q) => q.subject === s);
                const at = Date.now();
                let st = flushTime(session, currentId.current, at);
                const q = questions[first];
                if (q) {
                  const prev = st.state[q.id] ?? { id: q.id, answer: [], marked: false, visited: false, timeSpentMs: 0 };
                  st = { ...st, state: { ...st.state, [q.id]: { ...prev, visited: true } } };
                  currentId.current = q.id;
                  enteredAt.current = at;
                }
                persist({ ...st, subject: s, index: first >= 0 ? first : st.index });
              }}
            >
              {SUBJECT_LABEL[s]} <span className="cnt">{done}/{list.length}</span>
            </button>
          );
        })}
        <div className="spacer" />
        <div className="row" style={{ gap: 8, padding: "0 4px" }}>
          <span className="chip chip-success">Answered {counts.answered}</span>
          <span className="chip chip-danger">Not answered {counts.notAnswered}</span>
          <span className="chip chip-review">Marked {counts.marked}</span>
        </div>
      </div>

      {tabWarn > 0 && (
        <div style={{ padding: "8px 24px", background: "var(--warn-soft)", color: "var(--warn)", fontSize: 12.5, fontWeight: 600, borderBottom: "1px solid var(--warn-border)" }}>
          <Icon name="warn" size={13} /> You switched away from the test window {tabWarn} time{tabWarn > 1 ? "s" : ""}. This is recorded.
        </div>
      )}

      {/* --------------------------------------------------------- body */}
      <div className="exam-body">
        <div className="exam-main" id="exam-scroll">
          <div className="exam-main-inner">
            {cur && (
              <div className="fade-in" key={cur.id}>
                <div className="q-head-row">
                  <span className="q-num">
                    Question {subjectQuestions.findIndex((q) => q.id === cur.id) + 1}
                  </span>
                  <span className={`tag tag-${cur.subject}`}>{SUBJECT_LABEL[cur.subject]}</span>
                  <span className="chip">{cur.chapter}</span>
                  {cur.type === "mcqm" && <span className="chip chip-review">Multi-correct</span>}
                  {cur.type === "numerical" && <span className="chip chip-accent">Numerical</span>}
                  {cur.type === "integer" && <span className="chip chip-accent">Integer</span>}
                  <div className="spacer" />
                  <span className="chip">
                    +{scheme.full}
                    {scheme.neg ? ` / ${scheme.neg}` : ""}
                  </span>
                  {cur.year && <span className="chip">PYQ {cur.year}</span>}
                </div>

                <div className="q-stem">
                  <RichText html={cur.content} />
                </div>

                {cur.type === "numerical" || cur.type === "integer" ? (
                  cur.answerSpec?.kind === "text" || cur.answerSpec?.kind === "none" ? (
                    <TextAnswerInput
                      value={runtimeOf(cur.id).answer[0] ?? ""}
                      noAnswer={cur.answerSpec?.kind === "none"}
                      onChange={(v) => setAnswer(v === "" ? [] : [v])}
                    />
                  ) : (
                    <NumericInput
                      value={runtimeOf(cur.id).answer[0] ?? ""}
                      integer={cur.type === "integer"}
                      onChange={(v) => setAnswer(v === "" ? [] : [v])}
                    />
                  )
                ) : (
                  <div className="options">
                    {cur.options.map((o) => {
                      const sel = runtimeOf(cur.id).answer.includes(o.id);
                      const multi = cur.type === "mcqm";
                      return (
                        <button
                          key={o.id}
                          className={`option ${sel ? "sel" : ""}`}
                          onClick={() => {
                            if (multi) {
                              const a = runtimeOf(cur.id).answer;
                              setAnswer(a.includes(o.id) ? a.filter((x) => x !== o.id) : [...a, o.id].sort());
                            } else {
                              setAnswer(sel ? [] : [o.id]);
                            }
                          }}
                        >
                          <span className="option-badge">{o.id}</span>
                          <span className="option-content">
                            <RichText html={o.text} />
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="row row-wrap" style={{ marginTop: 22, gap: 8 }}>
                  <button className="btn btn-secondary" onClick={() => goTo(curIndex - 1)} disabled={curIndex === 0}>
                    <Icon name="prev" size={15} /> Previous
                  </button>
                  <button className="btn btn-secondary" onClick={clearResponse} disabled={!runtimeOf(cur.id).answer.length}>
                    <Icon name="trash" size={14} /> Clear response
                  </button>
                  <button className="btn btn-secondary" onClick={toggleMark}>
                    <Icon name="flag" size={14} /> {runtimeOf(cur.id).marked ? "Unmark review" : "Mark for review"}
                  </button>
                  <div className="spacer" />
                  {curIndex < questions.length - 1 ? (
                    <button className="btn btn-primary" onClick={() => goTo(curIndex + 1)}>
                      Save & Next <Icon name="next" size={15} />
                    </button>
                  ) : (
                    <button className="btn btn-primary" onClick={() => setShowSubmit(true)}>
                      Submit test <Icon name="check" size={15} />
                    </button>
                  )}
                </div>

                <ExplainPanel q={cur} />
                <DoubtChat q={cur} />
              </div>
            )}
          </div>
        </div>

        {/* ----------------------------------------------------- palette */}
        <aside className={`palette ${paletteOpen ? "open" : ""}`}>
          <div className="palette-head" onClick={() => setPaletteOpen((v) => !v)}>
            <div className="row">
              <span className="card-title">Question palette</span>
              <div className="spacer" />
              <Icon name="layers" size={15} className="row" />
            </div>
            <div className="legend">
              {[
                ["nv", "Not visited"],
                ["na", "Not answered"],
                ["an", "Answered"],
                ["mk", "Marked for review"],
                ["ma", "Answered + marked"],
              ].map(([k, l]) => (
                <span className="legend-item" key={k}>
                  <span className="legend-dot" style={{ background: `var(--p-${k})` }} />
                  {l}
                </span>
              ))}
            </div>
          </div>
          <div className="palette-scroll">
            {subjectsInTest.map((s) => {
              const list = questions.filter((q) => q.subject === s);
              const papers = Array.from(new Set(list.map((q) => q.paper ?? 1)));
              return (
                <div key={s} style={{ marginBottom: 16 }}>
                  <div className="row" style={{ marginBottom: 8 }}>
                    <span className="card-title" style={{ fontSize: 12.5 }}>{SUBJECT_LABEL[s]}</span>
                    <div className="spacer" />
                    <span style={{ fontSize: 11, color: "var(--text-4)" }}>
                      {list.filter((q) => paletteState(q.id) === "an" || paletteState(q.id) === "ma").length}/{list.length}
                    </span>
                  </div>
                  {papers.map((p) => (
                    <div key={p}>
                      {papers.length > 1 && (
                        <div style={{ fontSize: 10.5, fontWeight: 700, color: "var(--text-4)", margin: "6px 0 5px", letterSpacing: "0.05em" }}>
                          PAPER {p}
                        </div>
                      )}
                      <div className="palette-grid">
                        {list.filter((q) => (q.paper ?? 1) === p).map((q) => {
                          const st = paletteState(q.id);
                          const n = list.filter((x) => x.subject === q.subject).findIndex((x) => x.id === q.id) + 1;
                          return (
                            <button
                              key={q.id}
                              className={`pal-num ${st} ${q.id === cur?.id ? "current" : ""}`}
                              onClick={() => {
                                const i = idxById.get(q.id)!;
                                goTo(i);
                                setPaletteOpen(false);
                              }}
                            >
                              {n}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        </aside>
      </div>

      {/* -------------------------------------------------------- footer */}
      <div className="exam-foot">
        <span className="q-state">
          {paletteState(cur?.id ?? "") === "nv"
            ? "Not visited"
            : paletteState(cur?.id ?? "") === "na"
            ? "Not answered"
            : "Answered"}
          {runtimeOf(cur?.id ?? "").marked ? " · Marked for review" : ""}
        </span>
        <div className="spacer" />
        <button className="btn btn-ghost btn-sm" onClick={() => setPaletteOpen((v) => !v)}>
          <Icon name="grid" size={15} /> Palette
        </button>
        <button className="btn btn-secondary btn-sm" onClick={() => goTo(curIndex - 1)} disabled={curIndex === 0}>
          <Icon name="prev" size={14} /> Previous
        </button>
        <button className="btn btn-primary btn-sm" onClick={() => goTo(curIndex + 1)} disabled={curIndex >= questions.length - 1}>
          Save & Next <Icon name="next" size={14} />
        </button>
      </div>

      {showSubmit && (
        <SubmitModal
          questions={questions}
          paletteState={paletteState}
          onClose={() => setShowSubmit(false)}
          onConfirm={submit}
          marking={marking}
          examId={examId}
          session={session}
        />
      )}
    </div>
  );
}

/* ----------------------------------------------- free-text answer input */
function TextAnswerInput({
  value,
  noAnswer,
  onChange,
}: {
  value: string;
  noAnswer: boolean;
  onChange: (v: string) => void;
}) {
  return (
    <div>
      {noAnswer && (
        <div className="notice notice-warn" style={{ marginBottom: 10 }}>
          The official answer for this question was not published in the source archive.
          Your response will be recorded but cannot be marked correct automatically — the
          worked solution is shown after you submit the test.
        </div>
      )}
      <input
        className="numeric-input"
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Type your answer"
      />
    </div>
  );
}

/* ------------------------------------------------------- numeric input */

function NumericInput({
  value,
  integer,
  onChange,
}: {
  value: string;
  integer: boolean;
  onChange: (v: string) => void;
}) {
  const press = (k: string) => {
    if (k === "del") onChange(value.slice(0, -1));
    else if (k === "clear") onChange("");
    else if (k === "-") onChange(value.startsWith("-") ? value.slice(1) : "-" + value);
    else if (k === ".") {
      if (integer) return;
      if (value.includes(".")) return;
      onChange(value + ".");
    } else {
      if (value === "0") onChange(k);
      else onChange(value + k);
    }
  };
  const keys = integer
    ? ["7", "8", "9", "4", "5", "6", "1", "2", "3", "-", "0", "del"]
    : ["7", "8", "9", "4", "5", "6", "1", "2", "3", ".", "0", "-"];
  return (
    <div>
      <input
        className="numeric-input"
        inputMode="decimal"
        value={value}
        onChange={(e) => {
          const v = e.target.value.replace(/[^0-9.\-]/g, "");
          onChange(v);
        }}
        placeholder={integer ? "Enter integer value" : "Enter numerical value"}
      />
      <div className="keypad">
        {keys.map((k) => (
          <button key={k} className={k === "del" ? "k-danger" : ""} onClick={() => press(k)}>
            {k === "del" ? "⌫" : k}
          </button>
        ))}
        <button className="k-wide k-danger" onClick={() => press("clear")}>Clear</button>
        <button className="k-wide k-accent" onClick={() => press("del")}>⌫ Delete</button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------- submit modal */

function SubmitModal({
  questions,
  paletteState,
  onClose,
  onConfirm,
  marking,
  examId,
  session,
}: {
  questions: Question[];
  paletteState: (id: string) => PaletteState;
  onClose: () => void;
  onConfirm: () => void;
  marking: any;
  examId: ExamId;
  session: TestSession;
}) {
  const answered = questions.filter((q) => ["an", "ma"].includes(paletteState(q.id))).length;
  const notAnswered = questions.filter((q) => paletteState(q.id) === "na").length;
  const notVisited = questions.filter((q) => paletteState(q.id) === "nv").length;
  const marked = questions.filter((q) => ["mk", "ma"].includes(paletteState(q.id))).length;

  const perSubject: Record<string, { a: number; t: number; score: number; max: number }> = {};
  for (const q of questions) {
    const s = perSubject[q.subject] || { a: 0, t: 0, score: 0, max: 0 };
    const sch = marking ? getScheme(marking, examId, q.year, q.type) : { full: 4, neg: 0, partial: [], mode: "tiered" as const };
    const r = session.state[q.id];
    const sel = r?.answer ?? [];
    const sc = scoreQuestion(q, sel, sch);
    s.t++; s.max += sch.full;
    if (sel.length) s.a++;
    s.score += sc.marks;
    perSubject[q.subject] = s;
  }

  const total = Object.values(perSubject).reduce((a, s) => a + s.score, 0);
  const maxTotal = Object.values(perSubject).reduce((a, s) => a + s.max, 0);

  return (
    <Modal
      title="Submit test?"
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-secondary" onClick={onClose}>Keep solving</button>
          <button className="btn btn-primary" onClick={onConfirm}>
            <Icon name="check" size={15} /> Submit test
          </button>
        </>
      }
    >
      <div className="grid g4" style={{ marginBottom: 18 }}>
        <div className="stat stat-success"><div className="stat-label">Answered</div><div className="stat-value">{answered}</div></div>
        <div className="stat stat-danger"><div className="stat-label">Not answered</div><div className="stat-value">{notAnswered}</div></div>
        <div className="stat"><div className="stat-label">Not visited</div><div className="stat-value">{notVisited}</div></div>
        <div className="stat stat-warn"><div className="stat-label">Marked review</div><div className="stat-value">{marked}</div></div>
      </div>

      <div className="card">
        <div className="card-head"><span className="card-title">Subject-wise summary</span></div>
        <table className="table">
          <thead>
            <tr><th>Subject</th><th>Answered</th><th>Total</th><th>Score</th></tr>
          </thead>
          <tbody>
            {Object.entries(perSubject).map(([k, v]) => (
              <tr key={k}>
                <td style={{ fontWeight: 600 }}>{SUBJECT_LABEL[k]}</td>
                <td>{v.a}</td>
                <td>{v.t}</td>
                <td style={{ fontFamily: "var(--font-mono)", fontWeight: 700 }}>{v.score} / {v.max}</td>
              </tr>
            ))}
            <tr style={{ background: "var(--surface-2)" }}>
              <td style={{ fontWeight: 700 }}>Total</td>
              <td style={{ fontWeight: 700 }}>{answered}</td>
              <td style={{ fontWeight: 700 }}>{questions.length}</td>
              <td style={{ fontFamily: "var(--font-mono)", fontWeight: 800 }}>{total} / {maxTotal}</td>
            </tr>
          </tbody>
        </table>
      </div>

      {notAnswered + notVisited > 0 && (
        <p style={{ marginTop: 14, fontSize: 12.5, color: "var(--warn)", display: "flex", gap: 7 }}>
          <Icon name="warn" size={15} /> {notAnswered + notVisited} question(s) will be marked wrong or left unanswered.
        </p>
      )}
    </Modal>
  );
}
