import React, { useEffect, useRef, useState } from "react";
import { Icon, Spinner, useToast } from "./ui";
import { RichBlock, RichText, toPlainText } from "../lib/content";
import { callGemini, doubtPrompt, explainPrompt, GeminiError } from "../lib/gemini";
import { getAiCache, getSettings, setAiCache } from "../lib/storage";
import type { Question } from "../lib/types";

function AiFrame({
  title,
  icon,
  children,
}: {
  title: string;
  icon: string;
  children: React.ReactNode;
}) {
  return (
    <div className="ai-box" style={{ marginTop: 14 }}>
      <h4><Icon name={icon} size={13} /> {title}</h4>
      {children}
    </div>
  );
}

export function ExplainPanel({ q, defaultOpen }: { q: Question; defaultOpen?: boolean }) {
  const toast = useToast();
  const [open, setOpen] = useState(!!defaultOpen);
  const [loading, setLoading] = useState(false);
  const [text, setText] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const key = `explain:${q.id}`;

  useEffect(() => {
    setText(getAiCache(key));
    setErr(null);
  }, [key]);

  const run = async () => {
    setOpen(true);
    setLoading(true);
    setErr(null);
    try {
      const s = getSettings();
      const prompt = explainPrompt({
        content: toPlainText(q.content),
        options: q.options.map((o: { id: string; text: string }) => ({ id: o.id, text: toPlainText(o.text) })),
        correct: q.correct,
        answer: q.answer,
        solution: toPlainText(q.solution),
        subject: q.subject,
        chapter: q.chapter,
        topic: q.topic,
      });
      const out = await callGemini({ apiKey: s.geminiApiKey, model: s.geminiModel }, prompt, {
        system:
          "You are a brilliant, patient JEE teacher who explains in simple Hinglish (Hindi + English in Roman script). Be concrete and never vague.",
        temperature: 0.35,
      });
      setText(out);
      setAiCache(key, out);
    } catch (e: any) {
      const m = e instanceof GeminiError ? e.message : String(e);
      setErr(m);
      toast(m, "err");
    } finally {
      setLoading(false);
    }
  };

  if (!open) {
    return (
      <button className="btn btn-secondary btn-sm" style={{ marginTop: 14 }} onClick={run}>
        <Icon name="bulb" size={14} /> Explain simply
      </button>
    );
  }

  return (
    <AiFrame title="Simple explanation" icon="bulb">
      {loading && (
        <div className="row" style={{ gap: 10, color: "var(--text-3)", fontSize: 13 }}>
          <Spinner size={15} /> <span className="dots"><span /><span /><span /></span>&nbsp;thinking…
        </div>
      )}
      {err && <div style={{ color: "var(--danger)", fontSize: 13 }}>{err}</div>}
      {text && !loading && (
        <div className="prose" style={{ fontSize: 14 }}>
          <MarkdownLite text={text} />
        </div>
      )}
      {!text && !loading && !err && (
        <button className="btn btn-primary btn-sm" onClick={run}><Icon name="sparkle" size={13} /> Generate explanation</button>
      )}
      {text && !loading && (
        <button className="btn btn-ghost btn-sm" style={{ marginTop: 10 }} onClick={run}>
          <Icon name="refresh" size={13} /> Regenerate
        </button>
      )}
    </AiFrame>
  );
}

/* ------------------------------------------------------------ doubt chat */

export function DoubtChat({ q }: { q: Question }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState<{ role: "user" | "ai"; text: string }[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMsgs([]);
    setInput("");
  }, [q.id]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [msgs, busy]);

  const send = async (text: string) => {
    const t = text.trim();
    if (!t) return;
    const s = getSettings();
    if (!s.geminiApiKey) {
      toast("Add your Gemini API key in Settings first.", "err");
      return;
    }
    setMsgs((m) => [...m, { role: "user", text: t }]);
    setInput("");
    setBusy(true);
    try {
      const history = msgs
        .filter((m) => m.role === "user")
        .map((m) => `Student asked: ${m.text}`)
        .join("\n");
      const prompt = `${doubtPrompt({
        content: toPlainText(q.content),
        options: q.options.map((o: { id: string; text: string }) => ({ id: o.id, text: toPlainText(o.text) })),
        correct: q.correct,
        answer: q.answer,
        subject: q.subject,
        chapter: q.chapter,
        topic: q.topic,
      })}\n\n${history ? "Earlier doubts:\n" + history + "\n" : ""}\n\nNEW DOUBT: ${t}`;
      const out = await callGemini({ apiKey: s.geminiApiKey, model: s.geminiModel }, prompt, {
        system: "You are a JEE doubt-solving tutor. Answer in simple Hinglish, step by step, and stay on the question.",
        temperature: 0.4,
      });
      setMsgs((m) => [...m, { role: "ai", text: out }]);
    } catch (e: any) {
      const m = e instanceof GeminiError ? e.message : String(e);
      setMsgs((prev) => [...prev, { role: "ai", text: `⚠️ ${m}` }]);
      toast(m, "err");
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <button className="btn btn-secondary btn-sm" style={{ marginTop: 10 }} onClick={() => setOpen(true)}>
        <Icon name="chat" size={14} /> Ask a doubt
      </button>
    );
  }

  return (
    <div className="card" style={{ marginTop: 12, overflow: "hidden" }}>
      <div className="card-head" style={{ padding: "10px 14px" }}>
        <div className="row" style={{ gap: 8 }}>
          <Icon name="chat" size={15} />
          <span className="card-title">Ask a doubt about this question</span>
        </div>
        <button className="btn btn-ghost btn-icon btn-sm" onClick={() => setOpen(false)}><Icon name="x" size={15} /></button>
      </div>
      <div className="chat-wrap" style={{ height: 320 }}>
        <div className="chat-scroll" ref={scrollRef}>
          {msgs.length === 0 && (
            <div className="empty" style={{ padding: "24px 10px" }}>
              <div className="empty-text">Ask anything — "why is option B wrong?", "how do I start this?", "is there a shortcut?"</div>
            </div>
          )}
          {msgs.map((m, i) => (
            <div key={i} className={`bubble ${m.role}`}>
              {m.role === "ai" ? <MarkdownLite text={m.text} /> : m.text}
            </div>
          ))}
          {busy && (
            <div className="bubble ai"><span className="dots"><span /><span /><span /></span></div>
          )}
        </div>
        <div className="chat-input">
          <input
            className="input"
            placeholder="Type your doubt…"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(input); } }}
          />
          <button className="btn btn-primary btn-icon" onClick={() => send(input)} aria-label="Send">
            <Icon name="arrowRight" size={16} />
          </button>
        </div>
      </div>
    </div>
  );
}

/* --------------------------------------------------------------- report */

export function ReportAnswerButton({ q }: { q: Question }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("The correct answer looks wrong");
  const [note, setNote] = useState("");

  const submit = () => {
    const KEY = "jeepyq:v1:flags";
    let flags: any[] = [];
    try { flags = JSON.parse(localStorage.getItem(KEY) || "[]"); } catch { flags = []; }
    if (flags.some((f) => f.questionId === q.id)) {
      toast("Already flagged for review.", "info");
      setOpen(false);
      return;
    }
    flags.push({
      questionId: q.id, exam: q.exam, paperKey: q.paperKey,
      reason, note, createdAt: Date.now(),
    });
    localStorage.setItem(KEY, JSON.stringify(flags));
    toast("Flagged. We will keep it marked for review.", "ok");
    setOpen(false);
  };

  return (
    <>
      <button className="btn btn-ghost btn-sm" style={{ marginTop: 10 }} onClick={() => setOpen(true)}>
        <Icon name="flag" size={13} /> Report wrong answer
      </button>
      {open && (
        <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) setOpen(false); }}>
          <div className="modal" style={{ width: "min(460px,100%)" }}>
            <div className="modal-head"><h3 className="card-title">Flag this question</h3></div>
            <div className="modal-body">
              <div className="field" style={{ marginBottom: 12 }}>
                <label className="label">Why are you flagging it?</label>
                <select className="select" value={reason} onChange={(e) => setReason(e.target.value)}>
                  <option>The correct answer looks wrong</option>
                  <option>The question text is broken or missing</option>
                  <option>A diagram or formula is missing</option>
                  <option>Options are mislabelled</option>
                  <option>Solution explanation is wrong</option>
                  <option>Something else</option>
                </select>
              </div>
              <div className="field">
                <label className="label">Note (optional)</label>
                <textarea className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="What did you check?" />
              </div>
            </div>
            <div className="modal-foot">
              <button className="btn btn-secondary" onClick={() => setOpen(false)}>Cancel</button>
              <button className="btn btn-primary" onClick={submit}><Icon name="flag" size={14} /> Flag question</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/* ------------------------------------------------------ light markdown */

/** Minimal markdown: **bold**, *italic*, `code`, headings, bullet lists. */
export function MarkdownLite({ text }: { text: string }) {
  const blocks = text.split(/\n{2,}/);
  return (
    <>
      {blocks.map((b, i) => {
        const lines = b.split("\n");
        if (lines.every((l) => /^\s*[-*]\s+/.test(l))) {
          return (
            <ul key={i}>
              {lines.map((l, j) => (
                <li key={j}>
                  <InlineMd text={l.replace(/^\s*[-*]\s+/, "")} />
                </li>
              ))}
            </ul>
          );
        }
        if (/^#{1,6}\s/.test(b)) {
          const level = Math.min(6, (b.match(/^#+/) || ["#"])[0].length);
          const H = (["h2", "h3", "h4", "h5", "h6"] as const)[level - 1];
          return <H key={i}><InlineMd text={b.replace(/^#{1,6}\s+/, "")} /></H>;
        }
        return (
          <p key={i}>
            {lines.map((l, j) => (
              <React.Fragment key={j}>
                <InlineMd text={l} />
                {j < lines.length - 1 && <br />}
              </React.Fragment>
            ))}
          </p>
        );
      })}
    </>
  );
}

function InlineMd({ text }: { text: string }) {
  const parts: React.ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    const tok = m[0];
    if (tok.startsWith("**")) parts.push(<strong key={k++}>{tok.slice(2, -2)}</strong>);
    else if (tok.startsWith("`")) parts.push(<code key={k++}>{tok.slice(1, -1)}</code>);
    else parts.push(<em key={k++}>{tok.slice(1, -1)}</em>);
    last = m.index + tok.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return <>{parts}</>;
}
