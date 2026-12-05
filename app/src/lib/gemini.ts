/**
 * Gemini API client.
 *
 * The API key is supplied by the user and stored ONLY in their browser's
 * localStorage. It is sent directly from the browser to Google's endpoint and
 * is never bundled into the app or written to any server.
 */

import { toPlainText } from "./content";

const API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";

export interface GeminiConfig {
  apiKey: string;
  model: string;
}

export class GeminiError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
  }
}

function extractText(json: any): string {
  const cands = json?.candidates;
  if (!Array.isArray(cands) || cands.length === 0) {
    const block = json?.promptFeedback?.blockReason;
    throw new GeminiError(
      block
        ? `Gemini blocked the request (${block}). Try rephrasing your question.`
        : "Gemini returned no content. Please try again."
    );
  }
  const parts = cands[0]?.content?.parts ?? [];
  const text = parts
    .map((p: any) => (typeof p.text === "string" ? p.text : ""))
    .join("")
    .trim();
  if (!text) throw new GeminiError("Gemini returned an empty response.");
  return text;
}

export async function callGemini(
  cfg: GeminiConfig,
  prompt: string,
  opts: { system?: string; temperature?: number; signal?: AbortSignal } = {}
): Promise<string> {
  if (!cfg.apiKey) throw new GeminiError("No Gemini API key set. Add it in Settings.");
  const model = cfg.model || "gemini-2.5-flash";
  const url = `${API_BASE}/${encodeURIComponent(model)}:generateContent`;

  const body: any = {
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    generationConfig: {
      temperature: opts.temperature ?? 0.4,
      topP: 0.95,
      maxOutputTokens: 8192,
    },
  };
  if (opts.system) {
    body.systemInstruction = { parts: [{ text: opts.system }] };
  }

  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": cfg.apiKey,
    },
    body: JSON.stringify(body),
    signal: opts.signal,
  });

  if (!res.ok) {
    let detail = "";
    try {
      const j = await res.json();
      detail = j?.error?.message || JSON.stringify(j).slice(0, 300);
    } catch {
      detail = await res.text().catch(() => "");
    }
    if (res.status === 400 && /api key/i.test(detail)) {
      throw new GeminiError("That Gemini API key was rejected. Double-check it in Settings.", 400);
    }
    if (res.status === 429) {
      throw new GeminiError("Gemini rate limit reached. Wait a moment and try again.", 429);
    }
    throw new GeminiError(`Gemini error (${res.status}): ${detail.slice(0, 240)}`, res.status);
  }

  const json = await res.json();
  return extractText(json);
}

/* ------------------------------------------------------------- prompts */

export function explainPrompt(q: {
  type?: string;
  content: string;
  options: { id: string; text: string }[];
  correct: string[];
  answer: string | null;
  solution: string;
  subject: string;
  chapter: string;
  topic: string;
}) {
  const opts = q.options.map((o) => `${o.id}) ${toPlainText(o.text)}`).join("\n");
  const ans =
    q.type === "numerical" || q.type === "integer"
      ? `correct numeric value: ${q.answer}`
      : `correct option(s): ${(q.correct || []).join(", ")}`;
  return `You are a warm, patient JEE teacher explaining a problem to a serious aspirant.

Explain this question in SIMPLE HINGLISH (a natural mix of Hindi and English, the way a good Indian teacher actually speaks on a whiteboard). Use Roman script for Hindi.

Structure your answer exactly like this:

**Step 1 — What is being asked?** (one or two lines, plain words)
**Step 2 — The idea / concept** (the core physics/chemistry/maths concept, with the key formula written out)
**Step 3 — Solve it step by step** (numbered steps, each step short and clear)
**Step 4 — Why the other options are wrong** (one line per wrong option)
**Common mistake here:** (the single mistake students usually make in this question, and how to avoid it)

Keep it tight but complete. Use LaTeX between $...$ for formulas. Do not invent extra topics.

QUESTION (Subject: ${q.subject} | Chapter: ${q.chapter} | Topic: ${q.topic})
${toPlainText(q.content)}

OPTIONS
${opts || "(no options - numerical answer)"}

ANSWER: ${ans}

${q.solution ? `REFERENCE SOLUTION (use it, but explain in your own simple words):\n${toPlainText(q.solution)}` : ""}`;
}

export function doubtPrompt(q: {
  type?: string;
  content: string;
  options: { id: string; text: string }[];
  correct: string[];
  answer: string | null;
  subject: string;
  chapter: string;
  topic: string;
}) {
  const opts = q.options.map((o) => `${o.id}) ${toPlainText(o.text)}`).join("\n");
  const ans =
    q.type === "numerical" || q.type === "integer"
      ? `correct numeric value: ${q.answer}`
      : `correct option(s): ${(q.correct || []).join(", ")}`;
  return `You are a JEE doubt-solving tutor. The student has just asked a doubt about this question.

QUESTION (Subject: ${q.subject} | Chapter: ${q.chapter} | Topic: ${q.topic})
${toPlainText(q.content)}

OPTIONS
${opts || "(no options - numerical answer)"}

CORRECT ANSWER: ${ans}

Answer the student's doubt in simple Hinglish, step by step. If the doubt is vague, explain the full approach. Keep it focused and use LaTeX ($...$) for formulas.`;
}

export function reportPrompt(input: {
  exam: string;
  title: string;
  score: number;
  maxScore: number;
  correct: number;
  incorrect: number;
  unattempted: number;
  accuracy: number;
  totalTimeMs: number;
  perChapter: { name: string; score: number; max: number; correct: number; attempted: number; total: number }[];
  perTopic: { name: string; score: number; max: number; correct: number; attempted: number; total: number }[];
  slow: { q: string; timeSec: number; correct: boolean }[];
  fastWrong: { q: string; timeSec: number }[];
  rows: { n: number; q: string; subject: string; chapter: string; topic: string; mine: string; correct: string; timeSec: number; ok: boolean }[];
}) {
  const rows = input.rows
    .map(
      (r) =>
        `#${r.n} [${r.subject}/${r.chapter}/${r.topic}] ${r.q.slice(0, 220)} | mine=${r.mine || "-"} | correct=${r.correct || "-"} | ${r.timeSec}s | ${r.ok ? "CORRECT" : "WRONG"}`
    )
    .join("\n");
  const ch = input.perChapter
    .map((c) => `- ${c.name}: ${c.correct}/${c.total} correct, ${c.attempted}/${c.total} attempted, score ${c.score}/${c.max}`)
    .join("\n");
  const tp = input.perTopic
    .filter((t) => t.total > 0)
    .map((t) => `- ${t.name}: ${t.correct}/${t.total} correct (attempted ${t.attempted})`)
    .join("\n");

  return `You are a JEE performance coach reviewing a student's completed test.

EXAM: ${input.exam}
TEST: ${input.title}
SCORE: ${input.score}/${input.maxScore}
CORRECT: ${input.correct} | WRONG: ${input.incorrect} | SKIPPED: ${input.unattempted}
ACCURACY: ${(input.accuracy * 100).toFixed(1)}%
TOTAL TIME: ${(input.totalTimeMs / 60000).toFixed(1)} minutes

CHAPTER-WISE:
${ch || "-"}

TOPIC-WISE (weakest first):
${tp || "-"}

QUESTIONS WHERE TIME WAS WASTED (slow):
${input.slow.map((s) => `- ${s.timeSec}s | ${s.correct ? "correct" : "wrong"} | ${s.q.slice(0, 160)}`).join("\n") || "- none"}

QUICK BUT WRONG (guessing / careless):
${input.fastWrong.map((s) => `- ${s.timeSec}s | ${s.q.slice(0, 160)}`).join("\n") || "- none"}

FULL QUESTION LIST:
${rows}

Write a report with EXACTLY these sections:

## 1. Overall verdict
2-3 sentences: how the student did and what it means.

## 2. Weak chapters and topics
The 3-5 weakest chapters/topics with a one-line reason each, based on the data.

## 3. Where the time went
Which chapters/questions ate the most time, and what to do about it.

## 4. Silly mistakes vs concept gaps
Split the wrong answers into (a) careless/silly mistakes - wrong arithmetic, misread the question, option confusion, and (b) genuine concept gaps. Use the question list to judge. Give concrete examples.

## 5. 7-day improvement plan
A day-by-day plan (Day 1 ... Day 7). Each day: which chapter/topic to revise, which PYQs to attempt, and what to focus on. Be specific and realistic for a JEE aspirant - roughly 2-3 focused hours a day.

Use simple Hinglish where it helps a student connect. Use $...$ for any formula. Be direct, specific and encouraging - no generic advice.`;
}
