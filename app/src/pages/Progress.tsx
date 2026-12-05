import React, { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Icon, Stat, EmptyState } from "../components/ui";
import { BarChart, Donut, GroupedBars, LineChart } from "../components/charts";
import { getHistory, getStreak } from "../lib/storage";
import { useExamMeta, useWeakTopics } from "../lib/hooks";
import type { ExamId } from "../lib/types";

const SUBJECT_LABEL: Record<string, string> = {
  physics: "Physics",
  chemistry: "Chemistry",
  mathematics: "Mathematics",
};

export default function Progress() {
  const nav = useNavigate();
  const [history] = useState(() => getHistory());
  const [exam, setExam] = useState<ExamId | "all">("all");
  const streak = useMemo(() => getStreak(), []);
  const mainMeta = useExamMeta("jee-main");
  const advMeta = useExamMeta("jee-advanced");
  const weakMain = useWeakTopics("jee-main", history);
  const weakAdv = useWeakTopics("jee-advanced", history);

  const rows = useMemo(
    () => (exam === "all" ? history : history.filter((h) => h.config.exam === exam)),
    [history, exam]
  );

  const scoreTrend = useMemo(
    () =>
      rows.slice(-20).map((h, i) => ({
        x: i + 1,
        y: h.maxScore ? Math.round((h.score / h.maxScore) * 1000) / 10 : 0,
        label: h.config.title.slice(0, 18),
      })),
    [rows]
  );

  const accuracyTrend = useMemo(
    () =>
      rows.slice(-20).map((h, i) => ({
        x: i + 1,
        y: Math.round(h.accuracy * 1000) / 10,
        label: h.config.title.slice(0, 18),
      })),
    [rows]
  );

  const chapterAgg = useMemo(() => {
    const m = new Map<string, { correct: number; total: number; attempted: number }>();
    for (const r of rows) {
      for (const row of r.rows) {
        const e = m.get(row.chapter) || { correct: 0, total: 0, attempted: 0 };
        e.total++;
        if (row.ok) e.correct++;
        if (row.mine) e.attempted++;
        m.set(row.chapter, e);
      }
    }
    return Array.from(m.entries())
      .map(([k, v]) => ({ label: k, ...v, rate: v.total ? v.correct / v.total : 0 }))
      .sort((a, b) => a.rate - b.rate);
  }, [rows]);

  const subjectAgg = useMemo(() => {
    const m = new Map<string, { correct: number; total: number; attempted: number }>();
    for (const r of rows) {
      for (const row of r.rows) {
        const e = m.get(row.subject) || { correct: 0, total: 0, attempted: 0 };
        e.total++;
        if (row.ok) e.correct++;
        if (row.mine) e.attempted++;
        m.set(row.subject, e);
      }
    }
    return Array.from(m.entries()).map(([k, v]) => ({ label: SUBJECT_LABEL[k] ?? k, ...v }));
  }, [rows]);

  const totals = useMemo(() => {
    let score = 0, max = 0, correct = 0, attempted = 0, time = 0;
    for (const r of rows) {
      score += r.score; max += r.maxScore; correct += r.correct; attempted += r.correct + r.incorrect; time += r.totalTimeMs;
    }
    return { score, max, correct, attempted, time };
  }, [rows]);

  const weak = exam === "jee-advanced" ? weakAdv : exam === "jee-main" ? weakMain : { chapters: [], topics: [] };

  return (
    <div className="page">
      <div className="page-head fade-in">
        <div className="row row-wrap" style={{ gap: 12 }}>
          <div>
            <h1 className="page-title">My progress</h1>
            <p className="page-sub">Every test you have taken, with JEE Main and JEE Advanced tracked separately.</p>
          </div>
          <div className="spacer" />
          <div className="segmented">
            {(["all", "jee-main", "jee-advanced"] as const).map((e) => (
              <button key={e} className={exam === e ? "active" : ""} onClick={() => setExam(e)}>
                {e === "all" ? "All" : e === "jee-main" ? "Main" : "Advanced"}
              </button>
            ))}
          </div>
        </div>
      </div>

      {history.length === 0 ? (
        <div className="card">
          <EmptyState
            icon="chart"
            title="No test history yet"
            text="Finish a mock test and this page will fill up with your score trend, accuracy curve, per-chapter heat and weak-topic list."
            action={
              <div className="row" style={{ gap: 8 }}>
                <button className="btn btn-primary" onClick={() => nav("/setup/jee-main")}>
                  <Icon name="play" size={15} /> Start JEE Main mock
                </button>
                <button className="btn btn-secondary" onClick={() => nav("/setup/jee-advanced")}>
                  <Icon name="play" size={15} /> Start JEE Advanced mock
                </button>
              </div>
            }
          />
        </div>
      ) : (
        <>
          <div className="grid g4 fade-in" style={{ marginBottom: 18 }}>
            <Stat label="Tests taken" value={rows.length} hint={`${streak.current}-day streak`} />
            <Stat label="Aggregate score" value={totals.score} hint={`out of ${totals.max}`} tone="accent" />
            <Stat label="Overall accuracy" value={`${totals.attempted ? ((totals.correct / totals.attempted) * 100).toFixed(1) : "0.0"}%`} hint={`${totals.correct} correct`} tone="success" />
            <Stat label="Time practised" value={`${(totals.time / 3600000).toFixed(1)}h`} hint="across all tests" tone="warn" />
          </div>

          <div className="grid fade-in" style={{ gridTemplateColumns: "minmax(0,1fr) minmax(0,1fr)", marginBottom: 18 }}>
            <div className="card">
              <div className="card-head">
                <div>
                  <div className="card-title">Score trend</div>
                  <div className="card-sub">Percentage of maximum marks in each test</div>
                </div>
              </div>
              <div className="card-pad">
                {scoreTrend.length < 2 ? (
                  <div className="empty-text" style={{ textAlign: "center", padding: 24 }}>Complete two or more tests to see the trend.</div>
                ) : (
                  <LineChart data={scoreTrend} suffix="%" height={210} />
                )}
              </div>
            </div>

            <div className="card">
              <div className="card-head">
                <div>
                  <div className="card-title">Accuracy trend</div>
                  <div className="card-sub">Correct as a share of attempted questions</div>
                </div>
              </div>
              <div className="card-pad">
                {accuracyTrend.length < 2 ? (
                  <div className="empty-text" style={{ textAlign: "center", padding: 24 }}>Complete two or more tests to see the trend.</div>
                ) : (
                  <LineChart data={accuracyTrend} suffix="%" height={210} color="var(--success)" />
                )}
              </div>
            </div>
          </div>

          <div className="grid fade-in" style={{ gridTemplateColumns: "minmax(0,1fr) minmax(0,1fr)", marginBottom: 18 }}>
            <div className="card">
              <div className="card-head">
                <div>
                  <div className="card-title">Chapter heat</div>
                  <div className="card-sub">Weakest chapters first</div>
                </div>
              </div>
              <div className="card-pad">
                {chapterAgg.length ? (
                  <BarChart
                    data={chapterAgg.slice(0, 14).map((c, i) => ({
                      label: c.label.replace(/-/g, " ").replace(/\b\w/g, (m) => m.toUpperCase()),
                      value: c.correct, max: c.total,
                      color: i < 3 ? "var(--danger)" : i < 6 ? "var(--warn)" : "var(--primary)",
                    }))}
                  />
                ) : (
                  <div className="empty-text" style={{ textAlign: "center", padding: 20 }}>Not enough data</div>
                )}
              </div>
            </div>

            <div className="card">
              <div className="card-head">
                <div>
                  <div className="card-title">Subject breakdown</div>
                  <div className="card-sub">Correct / wrong / skipped</div>
                </div>
              </div>
              <div className="card-pad">
                <GroupedBars
                  data={subjectAgg.map((s) => ({
                    label: s.label,
                    correct: s.correct,
                    wrong: s.attempted - s.correct,
                    skipped: s.total - s.attempted,
                  }))}
                />
              </div>
            </div>
          </div>

          {weak.chapters.length > 0 && (
            <div className="card fade-in" style={{ marginBottom: 18 }}>
              <div className="card-head">
                <div>
                  <div className="card-title">Weak topics</div>
                  <div className="card-sub">Auto-ranked from your mistakes — ready for a targeted revision test</div>
                </div>
                <button className="btn btn-primary btn-sm" onClick={() => nav(`/setup/${exam === "jee-advanced" ? "jee-advanced" : "jee-main"}?mode=weak-topic`)}>
                  <Icon name="target" size={14} /> Build weak-topic test
                </button>
              </div>
              <div className="card-pad">
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                  {weak.chapters.slice(0, 16).map((c: any) => (
                    <span key={c.id} className={`chip ${c.score < 0.4 ? "chip-danger" : c.score < 0.7 ? "chip-warn" : "chip-success"}`}>
                      {c.id.replace(/-/g, " ")} · {c.correct}/{c.total}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          )}

          <div className="card fade-in">
            <div className="card-head">
              <div>
                <div className="card-title">Test history</div>
                <div className="card-sub">Click any test to see the full question-by-question review</div>
              </div>
            </div>
            {rows.length === 0 ? (
              <EmptyState icon="info" title="No tests in this view" text="Switch the filter above to see your other tests." />
            ) : (
              <table className="table">
                <thead>
                  <tr>
                    <th>Test</th><th>Exam</th><th>Score</th><th>Accuracy</th><th>Correct</th>
                    <th>Wrong</th><th>Skipped</th><th>Time</th><th>Date</th>
                  </tr>
                </thead>
                <tbody>
                  {[...rows].reverse().map((h) => (
                    <tr key={h.id} style={{ cursor: "pointer" }} onClick={() => nav(`/result/${h.id}`)}>
                      <td style={{ fontWeight: 600, maxWidth: 260, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{h.config.title}</td>
                      <td>
                        <span className={`tag tag-${h.config.exam === "jee-main" ? "physics" : "mathematics"}`}>
                          {h.config.exam === "jee-main" ? "Main" : "Adv"}
                        </span>
                      </td>
                      <td style={{ fontFamily: "var(--font-mono)", fontWeight: 700 }}>{h.score}/{h.maxScore}</td>
                      <td style={{ fontFamily: "var(--font-mono)" }}>{(h.accuracy * 100).toFixed(1)}%</td>
                      <td style={{ color: "var(--success)" }}>{h.correct}</td>
                      <td style={{ color: "var(--danger)" }}>{h.incorrect}</td>
                      <td style={{ color: "var(--text-3)" }}>{h.unattempted}</td>
                      <td style={{ fontFamily: "var(--font-mono)" }}>{Math.round(h.totalTimeMs / 60000)}m</td>
                      <td style={{ color: "var(--text-3)", fontSize: 12 }}>
                        {new Date(h.submittedAt).toLocaleDateString(undefined, { day: "numeric", month: "short" })}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}
    </div>
  );
}
