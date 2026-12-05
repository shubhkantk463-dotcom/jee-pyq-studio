import React, { useEffect, useState } from "react";
import { Icon, Stat } from "../components/ui";
import { BarChart } from "../components/charts";

interface Coverage {
  generatedAt: string;
  totals: { questions: number; papers: number; withSolution: number; withImages: number; byType: Record<string, number>; bySubject: Record<string, number> };
  exams: {
    id: string;
    name: string;
    questions: number;
    papers: number;
    years: {
      year: number;
      papers: number;
      questions: number;
      subjects: Record<string, number>;
      types: Record<string, number>;
      withSolution: number;
    }[];
  }[];
  crosscheck: {
    source: string;
    papersChecked: number;
    questionsChecked: number;
    agreements: number;
    disputes: { exam: string; year: number; paper: number; question: number; mine: string; official: string }[];
    dropped: { exam: string; year: number; paper: number; question: number; official: string }[];
    unresolved?: { key?: string; exam?: string; year?: number; paper?: number; reason?: string }[];
    unresolvedCount?: number;
  };
  missing: {
    reason?: string;
    note?: string;
    exam?: string;
    year?: number;
    subject?: string;
    type?: string;
    paperKey?: string;
    id?: string;
  }[];
  sources: { name: string; url: string; role: string }[];
}

export default function Coverage() {
  const [data, setData] = useState<Coverage | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [exam, setExam] = useState<string>("jee-main");
  const [tab, setTab] = useState<"years" | "types" | "crosscheck" | "sources">("years");

  useEffect(() => {
    fetch(`${(import.meta.env.BASE_URL || "/").replace(/([^:]\/)\/+/g, "$1")}data/coverage.json`)
      .then((r) => {
        if (!r.ok) throw new Error(`${r.status}`);
        return r.json();
      })
      .then(setData)
      .catch((e) => setErr(String(e)));
  }, []);

  if (err) {
    return (
      <div className="page">
        <div className="card card-pad">
          <h3 className="card-title">Coverage report not available</h3>
          <p style={{ color: "var(--text-3)", fontSize: 13.5, marginTop: 6 }}>{err}</p>
        </div>
      </div>
    );
  }
  if (!data) {
    return <div className="page"><div className="card card-pad">Loading coverage report…</div></div>;
  }

  const ex = data.exams.find((e) => e.id === exam) ?? data.exams[0];
  const cc = data.crosscheck;
  const agreePct = cc.questionsChecked ? (cc.agreements / cc.questionsChecked) * 100 : 0;

  return (
    <div className="page">
      <div className="page-head fade-in">
        <h1 className="page-title">Question bank coverage</h1>
        <p className="page-sub">
          Exactly which papers, years and shifts are in the bank, where the answers came from, and how they were verified.
        </p>
      </div>

      <div className="grid g4 fade-in" style={{ marginBottom: 18 }}>
        <Stat label="Questions" value={data.totals.questions.toLocaleString()} hint="with answers" tone="accent" />
        <Stat label="Papers" value={data.totals.papers} hint="Main + Advanced + IIT-JEE" />
        <Stat label="With worked solution" value={data.totals.withSolution.toLocaleString()} hint={`${((data.totals.withSolution / data.totals.questions) * 100).toFixed(1)}% of the bank`} tone="success" />
        <Stat label="With diagrams" value={data.totals.withImages.toLocaleString()} hint="images hosted in-app" tone="warn" />
      </div>

      <div className="segmented" style={{ marginBottom: 16 }}>
        <button className={tab === "years" ? "active" : ""} onClick={() => setTab("years")}>Years & shifts</button>
        <button className={tab === "types" ? "active" : ""} onClick={() => setTab("types")}>Question types</button>
        <button className={tab === "crosscheck" ? "active" : ""} onClick={() => setTab("crosscheck")}>Official key check</button>
        <button className={tab === "sources" ? "active" : ""} onClick={() => setTab("sources")}>Sources & gaps</button>
      </div>

      {tab === "years" && (
        <div className="card fade-in">
          <div className="card-head">
            <div>
              <div className="card-title">Papers by year</div>
              <div className="card-sub">Every shift is a separate paper and is preserved exactly as it appeared</div>
            </div>
            <div className="segmented">
              {data.exams.map((e) => (
                <button key={e.id} className={exam === e.id ? "active" : ""} onClick={() => setExam(e.id)}>
                  {e.name}
                </button>
              ))}
            </div>
          </div>
          <table className="table">
            <thead>
              <tr>
                <th>Year</th><th>Papers</th><th>Questions</th>
                <th>Physics</th><th>Chemistry</th><th>Maths</th>
                <th>MCQ</th><th>Multi</th><th>Numerical</th><th>Integer</th><th>With solution</th>
              </tr>
            </thead>
            <tbody>
              {ex.years.map((y) => (
                <tr key={y.year}>
                  <td style={{ fontWeight: 700, fontFamily: "var(--font-mono)" }}>{y.year}</td>
                  <td>{y.papers}</td>
                  <td style={{ fontWeight: 650 }}>{y.questions}</td>
                  <td>{y.subjects.physics ?? 0}</td>
                  <td>{y.subjects.chemistry ?? 0}</td>
                  <td>{y.subjects.mathematics ?? 0}</td>
                  <td>{y.types.mcq ?? 0}</td>
                  <td>{y.types.mcqm ?? 0}</td>
                  <td>{y.types.numerical ?? 0}</td>
                  <td>{y.types.integer ?? 0}</td>
                  <td style={{ color: "var(--text-3)" }}>
                    {y.withSolution}/{y.questions}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === "types" && (
        <div className="grid g2 fade-in">
          <div className="card">
            <div className="card-head"><span className="card-title">By question type</span></div>
            <div className="card-pad">
              <BarChart
                data={Object.entries(data.totals.byType).map(([k, v]) => ({
                  label: k === "mcq" ? "Single-correct MCQ" : k === "mcqm" ? "Multi-correct MCQ"
                    : k === "numerical" ? "Numerical value" : k === "integer" ? "Integer value" : k,
                  value: v,
                }))}
                suffix=""
              />
            </div>
          </div>
          <div className="card">
            <div className="card-head"><span className="card-title">By subject</span></div>
            <div className="card-pad">
              <BarChart
                data={Object.entries(data.totals.bySubject).map(([k, v]) => ({
                  label: k === "physics" ? "Physics" : k === "chemistry" ? "Chemistry" : "Mathematics",
                  value: v,
                }))}
              />
              <div style={{ marginTop: 18 }}>
                <table className="table">
                  <tbody>
                    {data.exams.map((e) => (
                      <tr key={e.id}>
                        <td style={{ fontWeight: 600 }}>{e.name}</td>
                        <td style={{ textAlign: "right", fontFamily: "var(--font-mono)" }}>{e.papers} papers</td>
                        <td style={{ textAlign: "right", fontFamily: "var(--font-mono)" }}>{e.questions.toLocaleString()} questions</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === "crosscheck" && (
        <div className="card fade-in">
          <div className="card-head">
            <div>
              <div className="card-title">Official final answer key check</div>
              <div className="card-sub">{cc.source}</div>
            </div>
          </div>
          <div className="card-pad">
            <div className="grid g4" style={{ marginBottom: 18 }}>
              <Stat label="Papers checked" value={cc.papersChecked} />
              <Stat label="Questions checked" value={cc.questionsChecked} />
              <Stat label="Agree with official" value={`${agreePct.toFixed(1)}%`} tone="success" />
              <Stat label="Disputes" value={cc.disputes.length} tone={cc.disputes.length ? "warn" : undefined} />
            </div>
            {cc.disputes.length === 0 ? (
              <div className="empty">
                <div className="empty-icon"><Icon name="check" size={22} /></div>
                <div className="empty-title">No disputed answers</div>
                <div className="empty-text">
                  Every answer that could be matched against an official final key agrees with it.
                </div>
              </div>
            ) : (
              <>
                <div className="card-title" style={{ marginBottom: 8 }}>Answer disputed</div>
                <table className="table">
                  <thead><tr><th>Exam</th><th>Year</th><th>Paper</th><th>Q</th><th>Our answer</th><th>Official</th></tr></thead>
                  <tbody>
                    {cc.disputes.slice(0, 80).map((d, i) => (
                      <tr key={i}>
                        <td>{d.exam}</td><td>{d.year}</td><td>Paper {d.paper}</td><td>Q{d.question}</td>
                        <td style={{ fontFamily: "var(--font-mono)", fontWeight: 700 }}>{d.mine}</td>
                        <td style={{ fontFamily: "var(--font-mono)", color: "var(--warn)" }}>{d.official}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
            {cc.dropped.length > 0 && (
              <>
                <div className="card-title" style={{ margin: "20px 0 8px" }}>Dropped / multiple-correct by the board</div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {cc.dropped.slice(0, 60).map((d, i) => (
                    <span key={i} className="chip chip-warn">
                      {d.year} P{d.paper} Q{d.question} → {d.official}
                    </span>
                  ))}
                </div>
              </>
            )}
            {cc.unresolved && cc.unresolved.length > 0 && (
              <>
                <div className="card-title" style={{ margin: "20px 0 8px" }}>
                  Key files that could not be aligned ({cc.unresolved.length})
                </div>
                <div className="empty-text" style={{ marginBottom: 10 }}>
                  These official answer keys did not map onto a stored paper with enough
                  confidence to compare them. They are reported as unresolved rather than as a
                  disagreement — a false “wrong answer” claim would be worse than no check at all.
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {cc.unresolved.slice(0, 60).map((u, i) => (
                    <span key={i} className="chip">
                      {u.key || u.exam} {u.year ? `· ${u.year}` : ""}
                    </span>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {tab === "sources" && (
        <div className="grid g2 fade-in">
          <div className="card">
            <div className="card-head"><span className="card-title">Where the content comes from</span></div>
            <div className="card-pad" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              {data.sources.map((s, i) => (
                <div key={i}>
                  <div style={{ fontSize: 13.5, fontWeight: 650 }}>{s.name}</div>
                  <div style={{ fontSize: 12, color: "var(--text-3)", marginBottom: 3 }}>{s.role}</div>
                  <a href={s.url} target="_blank" rel="noreferrer" style={{ fontSize: 12, color: "var(--primary)", wordBreak: "break-all" }}>
                    {s.url}
                  </a>
                </div>
              ))}
            </div>
          </div>
          <div className="card">
            <div className="card-head"><span className="card-title">Known gaps</span></div>
            <div className="card-pad">
              {data.missing.length === 0 ? (
                <div className="empty-text">Nothing missing — every paper in scope was collected.</div>
              ) : (
                <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, color: "var(--text-2)" }}>
                  {data.missing.map((m, i) => (
                    <li key={i} style={{ marginBottom: 6 }}>
                      {m.note ? (
                        <>
                          <b>{m.exam} {m.year}</b> — {m.note}
                        </>
                      ) : (
                        <>
                          <b>{m.exam} {m.year}</b> — {m.reason}
                          {m.subject ? ` · ${m.subject}` : ""}
                          {m.type ? ` · ${m.type}` : ""}
                          {m.paperKey ? ` · ${m.paperKey}` : ""}
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
