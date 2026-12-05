import React, { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Icon, Loading, Stat, useToast } from "../components/ui";
import { BarChart, Donut, GroupedBars, LineChart } from "../components/charts";
import { RichBlock, RichText, toPlainText } from "../lib/content";
import { ExplainPanel, DoubtChat, MarkdownLite, ReportAnswerButton } from "../components/QuestionAi";
import { loadPaper, loadQIndex } from "../lib/bank";
import { getScheme, loadMarking, percentileEstimate, scoreQuestion } from "../lib/scoring";
import { getHistory, getSettings, saveHistory } from "../lib/storage";
import { callGemini, GeminiError, reportPrompt } from "../lib/gemini";
import type { ExamId, Question, ResultRecord } from "../lib/types";

const SUBJECT_LABEL: Record<string, string> = {
  physics: "Physics",
  chemistry: "Chemistry",
  mathematics: "Mathematics",
};

function medianTime(rows: ResultRecord["rows"]) {
  const t = rows.map((r) => r.timeSec).filter((x) => x > 0).sort((a, b) => a - b);
  if (!t.length) return 60;
  return t[Math.floor(t.length / 2)];
}

export default function Result() {
  const { id } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const [history, setHistory] = useState(() => getHistory());
  const [record, setRecord] = useState<ResultRecord | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [tab, setTab] = useState<"overview" | "questions" | "ai">("overview");
  const [filter, setFilter] = useState<"all" | "wrong" | "skipped" | "correct">("all");
  const [loading, setLoading] = useState(true);
  const [aiReport, setAiReport] = useState<string | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [marking, setMarking] = useState<any>(null);

  /* --------------------------------------------------------- loading */
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const hist = getHistory();
      let rec = hist.find((h) => h.id === id);
      // freshly submitted test: build the record from the live session
      if (!rec) {
        const raw = sessionStorage.getItem(`pending:${id}`);
        if (raw) {
          const session = JSON.parse(raw);
          const cfg = session.config;
          const mk = await loadMarking();
          const idx = await loadQIndex(cfg.exam);
          const byPaper = new Map<string, string[]>();
          for (const qid of cfg.questions) {
            const ref = idx.find((r) => r.id === qid);
            if (!ref) continue;
            if (!byPaper.has(ref.p)) byPaper.set(ref.p, []);
            byPaper.get(ref.p)!.push(qid);
          }
          const bodies: Record<string, Question> = {};
          await Promise.all(
            Array.from(byPaper.entries()).map(async ([pk, qids]) => {
              const body = await loadPaper(cfg.exam, pk);
              qids.forEach((q: string) => { if (body[q]) bodies[q] = body[q]; });
            })
          );
          const qs = cfg.questions.map((q: string) => bodies[q]).filter(Boolean);
          rec = buildRecord(cfg, session, qs, mk);
          const next = [...hist.filter((h) => h.id !== rec!.id), rec];
          saveHistory(next);
          setHistory(next);
        }
      }
      if (cancelled) return;
      if (!rec) {
        setLoading(false);
        return;
      }
      setRecord(rec);
      setMarking(await loadMarking());
      // load bodies for review
      const idx = await loadQIndex(rec.config.exam);
      const byPaper = new Map<string, string[]>();
      for (const qid of rec.config.questions) {
        const ref = idx.find((r) => r.id === qid);
        if (!ref) continue;
        if (!byPaper.has(ref.p)) byPaper.set(ref.p, []);
        byPaper.get(ref.p)!.push(qid);
      }
      const bodies: Record<string, Question> = {};
      await Promise.all(
        Array.from(byPaper.entries()).map(async ([pk, qids]) => {
          const body = await loadPaper(rec!.config.exam, pk);
          qids.forEach((q: string) => { if (body[q]) bodies[q] = body[q]; });
        })
      );
      if (cancelled) return;
      setQuestions(cfg_order(rec).map((qid) => bodies[qid]).filter(Boolean));
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [id]);

  /* ------------------------------------------------------ AI report */
  const runAiReport = async () => {
    if (!record) return;
    const s = getSettings();
    if (!s.geminiApiKey) {
      toast("Add your Gemini API key in Settings to get an AI coaching report.", "err");
      nav("/settings");
      return;
    }
    setAiBusy(true);
    setTab("ai");
    try {
      const chapterNames = new Map<string, string>();
      const topicNames = new Map<string, string>();
      questions.forEach((q: Question) => {
        chapterNames.set(q.chapterId, q.chapter);
        topicNames.set(q.topicId, q.topic);
      });
      const rows = record.rows.map((r) => ({
        ...r,
        q: questions.find((q) => q.id === r.id)?.content
          ? toPlainText(questions.find((q) => q.id === r.id)!.content).slice(0, 260)
          : "",
      }));
      const med = medianTime(record.rows);
      const slow = rows.filter((r) => r.timeSec > med * 1.8).map((r) => ({ q: r.q, timeSec: r.timeSec, correct: r.ok }));
      const fastWrong = rows.filter((r) => !r.ok && r.timeSec < med * 0.55).map((r) => ({ q: r.q, timeSec: r.timeSec }));
      const perChapter = Object.entries(record.perChapter).map(([k, v]) => ({
        name: chapterNames.get(k) ?? k, ...v,
      }));
      const perTopic = Object.entries(record.perTopic).map(([k, v]) => ({
        name: topicNames.get(k) ?? k, ...v,
      }));
      const out = await callGemini(
        { apiKey: s.geminiApiKey, model: s.geminiModel },
        reportPrompt({
          exam: record.config.exam === "jee-main" ? "JEE Main" : "JEE Advanced",
          title: record.config.title,
          score: record.score, maxScore: record.maxScore,
          correct: record.correct, incorrect: record.incorrect, unattempted: record.unattempted,
          accuracy: record.accuracy, totalTimeMs: record.totalTimeMs,
          perChapter, perTopic, slow, fastWrong, rows,
        }),
        { system: "You are a sharp, honest JEE coach. Use the student's own data. No generic advice.", temperature: 0.5 }
      );
      setAiReport(out);
    } catch (e) {
      const m = e instanceof GeminiError ? e.message : String(e);
      toast(m, "err");
      setAiReport(`⚠️ ${m}`);
    } finally {
      setAiBusy(false);
    }
  };

  if (loading) return <div className="page"><Loading label="Preparing your analysis…" /></div>;

  if (!record) {
    return (
      <div className="page">
        <div className="card card-pad">
          <h3 className="card-title">Result not found</h3>
          <p style={{ color: "var(--text-3)", fontSize: 13.5, marginTop: 6 }}>
            This test result is no longer available in your browser history.
          </p>
          <button className="btn btn-primary" style={{ marginTop: 14 }} onClick={() => nav("/")}>Back to dashboard</button>
        </div>
      </div>
    );
  }

  const rows = record.rows;
  const filtered = rows.filter((r) =>
    filter === "all" ? true : filter === "wrong" ? !r.ok && r.mine : filter === "skipped" ? !r.mine : r.ok
  );
  const med = medianTime(rows);
  const chapterRows = Object.entries(record.perChapter)
    .map(([k, v]) => ({ label: k, value: v.correct, max: v.total }))
    .sort((a, b) => a.value / Math.max(1, a.max) - b.value / Math.max(1, b.max));
  const subjectRows = Object.entries(record.perSubject).map(([k, v]) => ({
    label: SUBJECT_LABEL[k] ?? k, value: v.correct, max: v.total,
  }));

  return (
    <div className="page">
      <div className="page-head fade-in">
        <div className="row row-wrap" style={{ gap: 12 }}>
          <div>
            <h1 className="page-title">{record.config.title}</h1>
            <p className="page-sub">
              {new Date(record.submittedAt).toLocaleString(undefined, {
                day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
              })} · {record.config.exam === "jee-main" ? "JEE Main" : "JEE Advanced"}
            </p>
          </div>
          <div className="spacer" />
          <div className="row" style={{ gap: 8 }}>
            <button className="btn btn-secondary" onClick={() => nav("/progress")}>
              <Icon name="chart" size={15} /> All results
            </button>
            <button className="btn btn-primary" onClick={() => nav(`/setup/${record.config.exam}`)}>
              <Icon name="refresh" size={15} /> New test
            </button>
          </div>
        </div>
      </div>

      {/* --------------------------------------------------- score card */}
      <div className="card fade-in" style={{ marginBottom: 18 }}>
        <div className="card-pad">
          <div className="grid" style={{ gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1.1fr)", gap: 26, alignItems: "center" }}>
            <div>
              <div className="stat-label">Your score</div>
              <div style={{ fontSize: 50, fontWeight: 800, letterSpacing: "-0.045em", lineHeight: 1.05, marginTop: 2 }}>
                {record.score}
                <span style={{ fontSize: 22, color: "var(--text-4)", fontWeight: 700 }}> / {record.maxScore}</span>
              </div>
              <div className="row row-wrap" style={{ gap: 7, marginTop: 12 }}>
                <span className="chip chip-success"><Icon name="check" size={12} /> {record.correct} correct</span>
                <span className="chip chip-danger"><Icon name="x" size={12} /> {record.incorrect} wrong</span>
                <span className="chip"><Icon name="minus" size={12} /> {record.unattempted} skipped</span>
                <span className="chip chip-accent"><Icon name="clock" size={12} /> {Math.round(record.totalTimeMs / 60000)} min</span>
              </div>
              <div className="row" style={{ gap: 10, marginTop: 16 }}>
                <button className="btn btn-primary" onClick={runAiReport}>
                  <Icon name="sparkle" size={15} /> Get AI coaching report
                </button>
                {!getSettings().geminiApiKey && (
                  <span style={{ fontSize: 12, color: "var(--text-3)" }}>Add a Gemini API key in Settings</span>
                )}
              </div>
            </div>
            <Donut
              centerValue={`${(record.accuracy * 100).toFixed(0)}%`}
              centerLabel="accuracy"
              segments={[
                { label: "Correct", value: record.correct, color: "var(--success)" },
                { label: "Wrong", value: record.incorrect, color: "var(--danger)" },
                { label: "Skipped", value: record.unattempted, color: "var(--text-4)" },
              ]}
            />
          </div>
        </div>
      </div>

      {/* ------------------------------------------------------ stat row */}
      <div className="grid g4 fade-in" style={{ marginBottom: 18 }}>
        <Stat label="Accuracy" value={`${(record.accuracy * 100).toFixed(1)}%`} hint={`${record.correct} of ${record.correct + record.incorrect} attempted`} tone="accent" />
        <Stat label="Attempted" value={record.correct + record.incorrect} hint={`of ${rows.length} questions`} />
        <Stat label="Est. percentile" value={`${record.percentile.toFixed(1)}`} hint="vs. a typical cohort" tone="warn" />
        <Stat label="Avg. time / question" value={`${Math.round(record.totalTimeMs / 1000 / Math.max(1, rows.length))}s`} hint={`median ${med}s`} />
      </div>

      {/* --------------------------------------------------------- tabs */}
      <div className="segmented" style={{ marginBottom: 16 }}>
        {(["overview", "questions", "ai"] as const).map((t) => (
          <button key={t} className={tab === t ? "active" : ""} onClick={() => setTab(t)}>
            {t === "overview" ? "Performance" : t === "questions" ? "Question review" : "AI report"}
          </button>
        ))}
      </div>

      {tab === "overview" && (
        <div className="grid fade-in" style={{ gridTemplateColumns: "minmax(0,1fr) minmax(0,1fr)" }}>
          <div className="card">
            <div className="card-head"><span className="card-title">Subject-wise</span></div>
            <div className="card-pad">
              <BarChart data={subjectRows.map((s) => ({ ...s, color: "var(--primary)" }))} />
              <div style={{ marginTop: 18 }}>
                <table className="table">
                  <thead><tr><th>Subject</th><th>Score</th><th>Correct</th><th>Attempted</th></tr></thead>
                  <tbody>
                    {Object.entries(record.perSubject).map(([k, v]) => (
                      <tr key={k}>
                        <td style={{ fontWeight: 600 }}>{SUBJECT_LABEL[k] ?? k}</td>
                        <td style={{ fontFamily: "var(--font-mono)", fontWeight: 700 }}>{v.score}/{v.max}</td>
                        <td>{v.correct}/{v.total}</td>
                        <td>{v.attempted}/{v.total}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-head">
              <div>
                <div className="card-title">Chapter-wise (weakest first)</div>
                <div className="card-sub">Chapters where you lost the most marks</div>
              </div>
            </div>
            <div className="card-pad">
              {chapterRows.length ? (
                <BarChart
                  data={chapterRows.slice(0, 14).map((c, i) => ({
                    ...c,
                    label: c.label.replace(/-/g, " ").replace(/\b\w/g, (m) => m.toUpperCase()),
                    color: i < 3 ? "var(--danger)" : i < 6 ? "var(--warn)" : "var(--primary)",
                  }))}
                />
              ) : (
                <div className="empty-text" style={{ textAlign: "center", padding: 20 }}>Not enough data</div>
              )}
            </div>
          </div>

          <div className="card" style={{ gridColumn: "1 / -1" }}>
            <div className="card-head">
              <div>
                <div className="card-title">Time and accuracy</div>
                <div className="card-sub">How you spent your minutes across subjects</div>
              </div>
            </div>
            <div className="card-pad">
              <GroupedBars
                data={Object.entries(record.perSubject).map(([k, v]) => {
                  const t = rows.filter((r) => r.subject === k);
                  return {
                    label: SUBJECT_LABEL[k] ?? k,
                    correct: v.correct,
                    wrong: t.filter((r) => r.mine && !r.ok).length,
                    skipped: t.filter((r) => !r.mine).length,
                  };
                })}
              />
            </div>
          </div>
        </div>
      )}

      {tab === "questions" && (
        <div className="fade-in">
          <div className="row row-wrap" style={{ gap: 8, marginBottom: 14 }}>
            {(["all", "wrong", "skipped", "correct"] as const).map((f) => (
              <button
                key={f}
                className={`btn btn-sm ${filter === f ? "btn-primary" : "btn-secondary"}`}
                onClick={() => setFilter(f)}
              >
                {f === "all" ? `All (${rows.length})` : f === "wrong" ? `Wrong (${rows.filter((r) => !r.ok && r.mine).length})`
                  : f === "skipped" ? `Skipped (${rows.filter((r) => !r.mine).length})` : `Correct (${rows.filter((r) => r.ok).length})`}
              </button>
            ))}
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            {filtered.map((r) => {
              const q = questions.find((x) => x.id === r.id);
              if (!q) return null;
              const speed = r.timeSec < med * 0.55 ? "fast" : r.timeSec > med * 1.8 ? "slow" : "steady";
              const speedColor = speed === "fast" ? "var(--accent)" : speed === "slow" ? "var(--warn)" : "var(--text-3)";
              return (
                <div className="review-card" key={r.id}>
                  <div className="review-head">
                    <span className="q-num">Q{r.n}</span>
                    <span className={`tag tag-${r.subject}`}>{SUBJECT_LABEL[r.subject]}</span>
                    <span className="chip">{r.chapter}</span>
                    <div className="spacer" />
                    <span className="chip" style={{ color: speedColor }}>
                      <Icon name="clock" size={11} /> {r.timeSec}s · {speed}
                    </span>
                    <span className={`chip ${r.ok ? "chip-success" : r.mine ? "chip-danger" : ""}`}>
                      {r.ok ? "Correct" : r.mine ? "Wrong" : "Skipped"}
                    </span>
                    <span className="chip" style={{ fontFamily: "var(--font-mono)" }}>
                      {r.marks >= 0 ? "+" : ""}{r.marks}
                    </span>
                  </div>
                  <div className="review-body">
                    <div className="q-stem" style={{ fontSize: 14.5, marginBottom: 12 }}>
                      <RichText html={q.content} />
                    </div>
                    <div className="options" style={{ marginBottom: 12 }}>
                      {q.options.map((o) => {
                        const mine = r.mine.split(",").includes(o.id);
                        const right = r.correct.split(",").includes(o.id);
                        return (
                          <div key={o.id} className={`option ${right ? "correct" : mine ? "wrong" : ""}`} style={{ cursor: "default" }}>
                            <span className="option-badge">{o.id}</span>
                            <span className="option-content"><RichText html={o.text} /></span>
                            {right && <span className="chip chip-success">Correct</span>}
                            {mine && !right && <span className="chip chip-danger">You</span>}
                          </div>
                        );
                      })}
                      {(q.type === "numerical" || q.type === "integer") && (
                        <div className="option" style={{ cursor: "default" }}>
                          <span className="option-badge">≈</span>
                          <span className="option-content">
                            Your value: <b>{r.mine || "—"}</b> &nbsp;·&nbsp; Correct value: <b>{r.correct || "—"}</b>
                          </span>
                        </div>
                      )}
                    </div>
                    {q.solution ? (
                      <details>
                        <summary style={{ cursor: "pointer", fontSize: 13, fontWeight: 650, color: "var(--primary)", padding: "6px 0" }}>
                          Solution <span className="chip chip-primary" style={{ marginLeft: 8 }}>{q.solutionType === "ai" ? "AI-generated" : "Source solution"}</span>
                        </summary>
                        <div className="solution-box" style={{ marginTop: 8 }}>
                          <RichBlock html={q.solution} className="prose" />
                        </div>
                      </details>
                    ) : (
                      <p style={{ fontSize: 12.5, color: "var(--text-3)" }}>No solution available for this question.</p>
                    )}
                    <div className="row row-wrap" style={{ gap: 8, marginTop: 12 }}>
                      <ExplainPanel q={q} />
                      <DoubtChat q={q} />
                      <ReportAnswerButton q={q} />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {tab === "ai" && (
        <div className="fade-in">
          <div className="card">
            <div className="card-head">
              <div>
                <div className="card-title">AI performance report</div>
                <div className="card-sub">Built from your answers and per-question timing</div>
              </div>
              <button className="btn btn-secondary btn-sm" onClick={runAiReport} disabled={aiBusy}>
                <Icon name="refresh" size={13} /> Regenerate
              </button>
            </div>
            <div className="card-pad">
              {aiBusy ? (
                <div className="row" style={{ gap: 10, color: "var(--text-3)" }}>
                  <span className="dots"><span /><span /><span /></span> Analysing {rows.length} questions…
                </div>
              ) : aiReport ? (
                <div className="prose" style={{ fontSize: 14.5 }}>
                  <MarkdownLite text={aiReport} />
                </div>
              ) : (
                <div className="empty">
                  <div className="empty-icon"><Icon name="sparkle" size={22} /></div>
                  <div className="empty-title">No AI report yet</div>
                  <div className="empty-text">
                    Generate a personalised report with your weak chapters, where your time went, whether your
                    mistakes were silly or conceptual, and a 7-day improvement plan.
                  </div>
                  <button className="btn btn-primary" style={{ marginTop: 16 }} onClick={runAiReport}>
                    <Icon name="sparkle" size={15} /> Generate report
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function cfg_order(rec: ResultRecord) {
  return rec.config.questions;
}

/** Build a ResultRecord from a live session. */
export function buildRecord(
  config: ResultRecord["config"],
  session: any,
  questions: Question[],
  marking: any
): ResultRecord {
  const rows: ResultRecord["rows"] = [];
  const perSubject: ResultRecord["perSubject"] = {};
  const perChapter: ResultRecord["perChapter"] = {};
  const perTopic: ResultRecord["perTopic"] = {};
  let score = 0, maxScore = 0, correct = 0, incorrect = 0, unattempted = 0;

  questions.forEach((q, i) => {
    const sch = getScheme(marking, config.exam, q.year, q.type);
    const r = session.state[q.id] ?? { id: q.id, answer: [], marked: false, visited: false, timeSpentMs: 0 };
    const sel = r.answer ?? [];
    const sc = scoreQuestion(q, sel, sch);
    score += sc.marks;
    maxScore += sch.full;
    if (sc.correct) correct++;
    else if (sc.attempted) incorrect++;
    else unattempted++;

    const mine = q.type === "numerical" || q.type === "integer"
      ? (sel[0] ?? "")
      : sel.join(",");
    const right = q.type === "numerical" || q.type === "integer"
      ? (q.answerSpec?.kind === "none"
          ? "Answer not published in the source archive"
          : (q.answer ?? ""))
      : (q.correct || []).join(",");

    rows.push({
      n: i + 1,
      id: q.id,
      subject: q.subject,
      chapter: q.chapter,
      topic: q.topic,
      chapterId: q.chapterId,
      topicId: q.topicId,
      mine,
      correct: right,
      timeSec: Math.round((r.timeSpentMs ?? 0) / 1000),
      ok: sc.correct,
      marks: sc.marks,
      q: q.content,
    });

    const bump = (bag: any, key: string) => {
      const e = bag[key] ?? { score: 0, max: 0, correct: 0, attempted: 0, total: 0 };
      e.score += sc.marks; e.max += sch.full; e.total++;
      if (sc.correct) e.correct++;
      if (sc.attempted) e.attempted++;
      bag[key] = e;
    };
    bump(perSubject, q.subject);
    bump(perChapter, q.chapterId);
    bump(perTopic, q.topicId);
  });

  const attempted = correct + incorrect;
  const accuracy = attempted ? correct / attempted : 0;
  const totalTimeMs = Object.values(session.state ?? {}).reduce((a: number, s: any) => a + (s.timeSpentMs ?? 0), 0);
  const cohortMean = 0.42;

  return {
    id: `r_${config.id}`,
    config,
    answers: session.state,
    score,
    maxScore,
    correct,
    incorrect,
    unattempted,
    accuracy,
    totalTimeMs,
    submittedAt: Date.now(),
    perSubject, perChapter, perTopic,
    percentile: percentileEstimate(score, maxScore, cohortMean),
    flagged: [],
    rows,
  };
}
