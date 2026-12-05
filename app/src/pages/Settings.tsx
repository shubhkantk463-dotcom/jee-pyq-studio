import React, { useMemo, useState } from "react";
import { Icon, Switch, useToast } from "../components/ui";
import { getSettings, saveSettings, clearAll, getHistory, getFlags, getStreak } from "../lib/storage";
import { useMeta } from "../lib/hooks";
import { callGemini, GeminiError } from "../lib/gemini";

export default function Settings() {
  const toast = useToast();
  const { meta } = useMeta();
  const [s, setS] = useState(() => getSettings());
  const [keyDraft, setKeyDraft] = useState(s.geminiApiKey);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<string | null>(null);

  const update = (patch: Partial<typeof s>) => {
    const next = { ...s, ...patch };
    setS(next);
    saveSettings(next);
  };

  const testKey = async () => {
    if (!keyDraft.trim()) {
      setTestResult("Enter an API key first.");
      return;
    }
    setTesting(true);
    setTestResult(null);
    try {
      const out = await callGemini(
        { apiKey: keyDraft.trim(), model: s.geminiModel },
        "Reply with exactly: OK",
        { temperature: 0 }
      );
      setTestResult(`Key works — Gemini replied: ${out.slice(0, 40).trim()}`);
    } catch (e) {
      setTestResult(e instanceof GeminiError ? e.message : String(e));
    } finally {
      setTesting(false);
    }
  };

  const stats = useMemo(() => {
    const main = meta?.exams["jee-main"];
    const adv = meta?.exams["jee-advanced"];
    return {
      main: main?.counts,
      adv: adv?.counts,
      history: getHistory().length,
      flags: getFlags().length,
      streak: getStreak(),
    };
  }, [meta]);

  return (
    <div className="page page-narrow">
      <div className="page-head fade-in">
        <h1 className="page-title">Settings</h1>
        <p className="page-sub">Everything here is stored only in this browser. Nothing is uploaded anywhere.</p>
      </div>

      {/* ------------------------------------------------- gemini key */}
      <div className="card fade-in" style={{ marginBottom: 16 }}>
        <div className="card-head">
          <div>
            <div className="card-title"><Icon name="key" size={15} /> Gemini API key</div>
            <div className="card-sub">Used for "Explain simply", doubt chat and the post-test coaching report</div>
          </div>
        </div>
        <div className="card-pad">
          <div className="field" style={{ marginBottom: 12 }}>
            <label className="label">Your API key</label>
            <input
              className="input"
              type="password"
              placeholder="AIza…"
              value={keyDraft}
              onChange={(e) => setKeyDraft(e.target.value)}
              autoComplete="off"
              spellCheck={false}
            />
            <span style={{ fontSize: 12, color: "var(--text-3)" }}>
              Stored in this browser's localStorage only. It is sent directly from your browser to Google's
              API — it is never bundled into the app and never touches a server of ours.
            </span>
          </div>
          <div className="field" style={{ marginBottom: 14 }}>
            <label className="label">Model</label>
            <select
              className="select"
              value={s.geminiModel}
              onChange={(e) => update({ geminiModel: e.target.value })}
            >
              <option value="gemini-2.5-flash">gemini-2.5-flash (fast, recommended)</option>
              <option value="gemini-2.5-pro">gemini-2.5-pro (best explanations)</option>
              <option value="gemini-2.0-flash">gemini-2.0-flash</option>
            </select>
          </div>
          <div className="row" style={{ gap: 10 }}>
            <button
              className="btn btn-primary"
              disabled={testing}
              onClick={async () => {
                update({ geminiApiKey: keyDraft.trim() });
                await testKey();
              }}
            >
              {testing ? "Testing…" : "Save & test key"}
            </button>
            {s.geminiApiKey && (
              <button className="btn btn-ghost" onClick={() => { setKeyDraft(""); update({ geminiApiKey: "" }); setTestResult(null); }}>
                Remove key
              </button>
            )}
          </div>
          {testResult && (
            <div
              className="chip"
              style={{
                marginTop: 12,
                display: "block",
                padding: "10px 12px",
                borderRadius: "var(--r-sm)",
                whiteSpace: "normal",
                lineHeight: 1.5,
                background: /works|OK/i.test(testResult) ? "var(--success-soft)" : "var(--danger-soft)",
                color: /works|OK/i.test(testResult) ? "var(--success)" : "var(--danger)",
                borderColor: "transparent",
              }}
            >
              {testResult}
            </div>
          )}
          <p style={{ fontSize: 12, color: "var(--text-3)", marginTop: 14 }}>
            Get a free key from{" "}
            <a href="https://aistudio.google.com/app/apikey" target="_blank" rel="noreferrer" style={{ color: "var(--primary)", fontWeight: 600 }}>
              Google AI Studio
            </a>
            . The free tier is enough for hundreds of explanations a day.
          </p>
        </div>
      </div>

      {/* ------------------------------------------------ exam behaviour */}
      <div className="card fade-in" style={{ marginBottom: 16 }}>
        <div className="card-head">
          <div>
            <div className="card-title"><Icon name="settings" size={15} /> Exam behaviour</div>
            <div className="card-sub">How the test screen behaves</div>
          </div>
        </div>
        <div className="card-pad" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <Row label="Show the countdown timer" hint="Display the remaining time in the header">
            <Switch on={s.showTimer} onChange={(v) => update({ showTimer: v })} label="Show timer" />
          </Row>
          <Row label="Auto-submit when time ends" hint="The paper submits itself the moment the clock hits zero">
            <Switch on={s.autoSubmit} onChange={(v) => update({ autoSubmit: v })} label="Auto submit" />
          </Row>
          <Row label="Warn on tab switching" hint="Record when you leave the exam window">
            <Switch on={s.warnOnTabSwitch} onChange={(v) => update({ warnOnTabSwitch: v })} label="Warn on tab switch" />
          </Row>
          <Row label="Start tests in full screen" hint="Opens the exam in full-screen mode for a distraction-free run">
            <Switch on={s.fullscreenByDefault} onChange={(v) => update({ fullscreenByDefault: v })} label="Fullscreen by default" />
          </Row>
          <div className="field">
            <label className="label">Theme</label>
            <div className="segmented">
              {(["light", "dark", "system"] as const).map((t) => (
                <button key={t} className={s.theme === t ? "active" : ""} onClick={() => update({ theme: t })}>
                  {t[0].toUpperCase() + t.slice(1)}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* ------------------------------------------------------- data */}
      <div className="card fade-in" style={{ marginBottom: 16 }}>
        <div className="card-head">
          <div>
            <div className="card-title"><Icon name="book" size={15} /> Question bank & local data</div>
            <div className="card-sub">What is available offline in this app</div>
          </div>
        </div>
        <div className="card-pad">
          <table className="table">
            <tbody>
              <tr><td>JEE Main papers</td><td style={{ fontFamily: "var(--font-mono)", fontWeight: 700, textAlign: "right" }}>{stats.main?.papers ?? "—"}</td></tr>
              <tr><td>JEE Main questions</td><td style={{ fontFamily: "var(--font-mono)", fontWeight: 700, textAlign: "right" }}>{stats.main?.questions?.toLocaleString() ?? "—"}</td></tr>
              <tr><td>JEE Advanced / IIT-JEE papers</td><td style={{ fontFamily: "var(--font-mono)", fontWeight: 700, textAlign: "right" }}>{stats.adv?.papers ?? "—"}</td></tr>
              <tr><td>JEE Advanced questions</td><td style={{ fontFamily: "var(--font-mono)", fontWeight: 700, textAlign: "right" }}>{stats.adv?.questions?.toLocaleString() ?? "—"}</td></tr>
              <tr><td>Tests taken (this browser)</td><td style={{ fontFamily: "var(--font-mono)", fontWeight: 700, textAlign: "right" }}>{stats.history}</td></tr>
              <tr><td>Flagged questions</td><td style={{ fontFamily: "var(--font-mono)", fontWeight: 700, textAlign: "right" }}>{stats.flags}</td></tr>
              <tr><td>Study streak</td><td style={{ fontFamily: "var(--font-mono)", fontWeight: 700, textAlign: "right" }}>{stats.streak.current} days</td></tr>
            </tbody>
          </table>
          <div className="row" style={{ gap: 10, marginTop: 16 }}>
            <button
              className="btn btn-danger"
              onClick={() => {
                if (confirm("Delete all your test history, flags, streak and settings from this browser?")) {
                  clearAll();
                  toast("Local data cleared. Reloading…", "ok");
                  setTimeout(() => window.location.reload(), 700);
                }
              }}
            >
              <Icon name="trash" size={14} /> Clear all local data
            </button>
          </div>
        </div>
      </div>

      <div className="card fade-in">
        <div className="card-head">
          <div>
            <div className="card-title"><Icon name="shield" size={15} /> Privacy</div>
          </div>
        </div>
        <div className="card-pad">
          <ul className="prose" style={{ paddingLeft: 18, margin: 0 }}>
            <li>Your API key, test history, flags and settings live in this browser's localStorage.</li>
            <li>The API key is sent only to Google's Generative Language API, directly from your browser.</li>
            <li>No account, no server, no analytics. Clearing site data removes everything.</li>
            <li>The question bank ships with the app, so every test works without an internet connection.</li>
          </ul>
        </div>
      </div>
    </div>
  );
}

function Row({ label, hint, children }: { label: string; hint: string; children: React.ReactNode }) {
  return (
    <div className="row" style={{ gap: 14 }}>
      <div style={{ flex: 1 }}>
        <div style={{ fontSize: 13.5, fontWeight: 620 }}>{label}</div>
        <div style={{ fontSize: 12, color: "var(--text-3)" }}>{hint}</div>
      </div>
      {children}
    </div>
  );
}
