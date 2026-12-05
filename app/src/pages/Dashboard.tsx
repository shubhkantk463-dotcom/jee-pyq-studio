import React, { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Icon, Loading, Stat, useToast } from "../components/ui";
import { LineChart } from "../components/charts";
import { useExamMeta, useMeta } from "../lib/hooks";
import { getHistory, getSession, getStreak } from "../lib/storage";
import type { ExamId } from "../lib/types";

const EXAM_CARDS: {
  id: ExamId;
  cls: string;
  badge: string;
  tagline: string;
  features: string[];
}[] = [
  {
    id: "jee-main",
    cls: "main",
    badge: "JEE Main",
    tagline: "NTA pattern · 75 questions · 3 hours",
    features: ["20 MCQ + 5 Numerical per subject", "MCQ +4 / −1 · Numerical +4 / 0", "Every shift, 2013 → 2026"],
  },
  {
    id: "jee-advanced",
    cls: "adv",
    badge: "JEE Advanced",
    tagline: "IIT pattern · Paper 1 + Paper 2 · 3 hours each",
    features: ["Single, multi-correct, numerical, integer, match", "Year-specific official marking scheme", "IIT-JEE 1978 → Advanced 2026"],
  },
];

export default function Dashboard() {
  const nav = useNavigate();
  const toast = useToast();
  const { meta, error } = useMeta();
  const [history, setHistory] = useState(() => getHistory());
  const streak = useMemo(() => getStreak(), []);
  const [chosen, setChosen] = useState<ExamId>("jee-main");

  const sessions = (["jee-main", "jee-advanced"] as ExamId[]).map((e) => ({
    exam: e,
    session: getSession(e),
  }));
  const resumable = sessions.find((s) => s.session && !s.session.submitted);

  const recent = history.slice(-6).reverse();
  const trend = useMemo(
    () =>
      history
        .slice(-14)
        .map((h, i) => ({
          x: i + 1,
          y: h.maxScore ? Math.round((h.score / h.maxScore) * 1000) / 10 : 0,
          label: h.config.title.slice(0, 16),
        })),
    [history]
  );

  if (error) {
    return (
      <div className="page">
        <div className="card card-pad">
          <h3 className="card-title" style={{ marginBottom: 8 }}>Could not load the question bank</h3>
          <p style={{ color: "var(--text-3)", fontSize: 13.5 }}>{error}</p>
          <button className="btn btn-secondary" style={{ marginTop: 14 }} onClick={() => window.location.reload()}>
            <Icon name="refresh" size={15} /> Retry
          </button>
        </div>
      </div>
    );
  }

  if (!meta) {
    return (
      <div className="page">
        <Loading label="Loading your question bank…" />
      </div>
    );
  }

  const mainMeta = meta.exams["jee-main"];
  const advMeta = meta.exams["jee-advanced"];

  return (
    <div className="page">
      {/* ---------------------------------------------------------- hero */}
      <div className="fade-in" style={{ marginBottom: 26 }}>
        <div className="row row-wrap" style={{ gap: 12 }}>
          <div>
            <h1 className="page-title">
              {streak.current > 0 ? `Welcome back — ${streak.current}-day streak` : "Welcome back"}
            </h1>
            <p className="page-sub">
              {mainMeta && advMeta
                ? `${mainMeta.counts.questions.toLocaleString()} + ${advMeta.counts.questions.toLocaleString()} real previous-year questions, with official answers, worked solutions and AI coaching.`
                : "Your JEE previous-year-question workspace."}
            </p>
          </div>
          <div className="spacer" />
          <div className="row row-wrap" style={{ gap: 8 }}>
            <span className="chip chip-warn"><Icon name="flame" size={13} /> {streak.current} day streak</span>
            <span className="chip"><Icon name="list" size={13} /> {streak.totalTests} tests</span>
            <span className="chip chip-primary"><Icon name="sparkle" size={13} /> {streak.totalQuestions.toLocaleString()} attempted</span>
          </div>
        </div>
      </div>

      {/* --------------------------------------------------- resume test */}
      {resumable && (
        <div className="card fade-in" style={{ marginBottom: 22, borderColor: "var(--primary-border)", background: "var(--primary-soft)" }}>
          <div className="card-pad row row-wrap" style={{ gap: 14 }}>
            <div className="mode-icon" style={{ background: "var(--primary)", color: "var(--on-primary)" }}>
              <Icon name="play" size={18} />
            </div>
            <div style={{ flex: 1, minWidth: 200 }}>
              <div style={{ fontWeight: 700, fontSize: 14.5 }}>You have a test in progress</div>
              <div style={{ fontSize: 13, color: "var(--text-3)", marginTop: 2 }}>
                {resumable.session!.config.title} · {resumable.session!.config.questions.length} questions
              </div>
            </div>
            <button className="btn btn-primary" onClick={() => nav(`/exam/${resumable.exam}`)}>
              Continue <Icon name="arrowRight" size={15} />
            </button>
          </div>
        </div>
      )}

      {/* --------------------------------------------------- choose exam */}
      <h2 style={{ fontSize: 15, marginBottom: 12, color: "var(--text-2)" }}>Choose your exam</h2>
      <div className="grid g2 stagger" style={{ marginBottom: 26 }}>
        {EXAM_CARDS.map((c) => {
          const m = c.id === "jee-main" ? mainMeta : advMeta;
          const active = chosen === c.id;
          return (
            <div
              key={c.id}
              className={`exam-choice ${c.cls}`}
              onClick={() => setChosen(c.id)}
              style={active ? { borderColor: "var(--primary)", boxShadow: "0 0 0 3px color-mix(in srgb, var(--primary) 12%, transparent)" } : undefined}
            >
              <div style={{ position: "relative" }}>
                <div className="row" style={{ marginBottom: 12 }}>
                  <span className="exam-badge">{c.badge}</span>
                  <div className="spacer" />
                  {active && <span className="chip chip-primary"><Icon name="check" size={12} /> Selected</span>}
                </div>
                <h3 style={{ fontSize: 21, letterSpacing: "-0.03em", marginBottom: 4 }}>{c.tagline}</h3>
                <p style={{ fontSize: 13, color: "var(--text-3)", marginBottom: 16 }}>
                  {m
                    ? `${m.counts.questions.toLocaleString()} questions · ${m.counts.papers} papers · ${
                        c.id === "jee-main"
                          ? "AIEEE 2002–2012 + JEE Main 2013–2026"
                          : `${m.years[0]}–${m.years[m.years.length - 1]}`
                      }`
                    : "—"}
                </p>
                <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
                  {c.features.map((f) => (
                    <div key={f} className="row" style={{ gap: 8, fontSize: 13, color: "var(--text-2)" }}>
                      <Icon name="check" size={13} className="" />
                      <span>{f}</span>
                    </div>
                  ))}
                </div>
                <button
                  className="btn btn-primary btn-lg"
                  style={{ marginTop: 20 }}
                  onClick={(e) => { e.stopPropagation(); nav(`/setup/${c.id}`); }}
                >
                  Start a {c.badge} test <Icon name="arrowRight" size={16} />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* ------------------------------------------------------- quick */}
      <h2 style={{ fontSize: 15, marginBottom: 12, color: "var(--text-2)" }}>Quick start</h2>
      <div className="grid g4 stagger" style={{ marginBottom: 26 }}>
        {[
          { icon: "target", t: "Full mock test", d: "Real exam pattern, real marking scheme", to: `/setup/${chosen}?mode=full-mock` },
          { icon: "book", t: "Year-wise paper", d: "Exactly as it appeared on the day", to: `/setup/${chosen}?mode=year-paper` },
          { icon: "grid", t: "Chapter-wise", d: "Topic or chapter drill", to: `/setup/${chosen}?mode=chapter` },
          { icon: "warn", t: "Weak topics", d: "Auto-built from your mistakes", to: `/setup/${chosen}?mode=weak-topic` },
        ].map((q) => (
          <button key={q.t} className="mode-card" onClick={() => nav(q.to)} style={{ flexDirection: "column" }}>
            <div className="mode-icon"><Icon name={q.icon} size={18} /></div>
            <div>
              <div className="mode-title">{q.t}</div>
              <div className="mode-desc">{q.d}</div>
            </div>
          </button>
        ))}
      </div>

      {/* ------------------------------------------------ recent + trend */}
      <div className="grid" style={{ gridTemplateColumns: "minmax(0, 1.25fr) minmax(0, 1fr)" }}>
        <div className="card">
          <div className="card-head">
            <div>
              <div className="card-title">Recent tests</div>
              <div className="card-sub">Main and Advanced are tracked separately</div>
            </div>
            <button className="btn btn-ghost btn-sm" onClick={() => nav("/progress")}>View all <Icon name="arrowRight" size={13} /></button>
          </div>
          {recent.length === 0 ? (
            <div className="empty">
              <div className="empty-icon"><Icon name="list" size={22} /></div>
              <div className="empty-title">No tests yet</div>
              <div className="empty-text">Take your first mock and your score history will show up here.</div>
            </div>
          ) : (
            <div style={{ padding: "4px 0" }}>
              {recent.map((h) => (
                <button
                  key={h.id}
                  onClick={() => nav(`/result/${h.id}`)}
                  className="row"
                  style={{ width: "100%", textAlign: "left", padding: "12px 20px", borderBottom: "1px solid var(--border)" }}
                >
                  <span className={`tag tag-${h.config.exam === "jee-main" ? "physics" : "mathematics"}`}>
                    {h.config.exam === "jee-main" ? "Main" : "Adv"}
                  </span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13.5, fontWeight: 620, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {h.config.title}
                    </div>
                    <div style={{ fontSize: 11.5, color: "var(--text-3)" }}>
                      {new Date(h.submittedAt).toLocaleDateString(undefined, { day: "numeric", month: "short" })} · {h.correct}/{h.config.questions.length} correct
                    </div>
                  </div>
                  <div style={{ textAlign: "right" }}>
                    <div style={{ fontSize: 15, fontWeight: 750, fontFamily: "var(--font-mono)" }}>
                      {h.score}<span style={{ color: "var(--text-4)", fontSize: 12 }}>/{h.maxScore}</span>
                    </div>
                    <div style={{ fontSize: 11.5, color: "var(--text-4)" }}>{(h.accuracy * 100).toFixed(0)}% acc</div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="card">
          <div className="card-head">
            <div>
              <div className="card-title">Score trend</div>
              <div className="card-sub">Percentage scored across recent tests</div>
            </div>
          </div>
          <div className="card-pad">
            {trend.length < 2 ? (
              <div className="empty" style={{ padding: "30px 10px" }}>
                <div className="empty-text">Complete at least two tests to see your trend.</div>
              </div>
            ) : (
              <LineChart data={trend} suffix="%" height={190} />
            )}
          </div>
        </div>
      </div>

      <div className="grid g4" style={{ marginTop: 22 }}>
        <Stat label="JEE Main papers" value={mainMeta?.counts.papers ?? "—"} hint="AIEEE 2002–2012 + JEE Main 2013–2026" />
        <Stat label="JEE Advanced papers" value={advMeta?.counts.papers ?? "—"} hint={`${advMeta?.years[0]} – ${advMeta?.years[advMeta.years.length - 1]}`} />
        <Stat label="Total questions" value={((mainMeta?.counts.questions ?? 0) + (advMeta?.counts.questions ?? 0)).toLocaleString()} hint="with answers and solutions" tone="accent" />
        <Stat label="Tests taken" value={history.length} hint={`${streak.totalQuestions.toLocaleString()} questions attempted`} tone="success" />
      </div>
    </div>
  );
}
