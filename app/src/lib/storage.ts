/* Local-only persistence. Everything the user does stays in their browser. */

import type { ExamId, FlagRecord, ResultRecord, TestSession } from "./types";

const NS = "jeepyq:v1";

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(`${NS}:${key}`);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(`${NS}:${key}`, JSON.stringify(value));
  } catch (e) {
    console.warn("storage write failed", key, e);
  }
}

/* ---------------------------------------------------------------- settings */

export interface Settings {
  theme: "light" | "dark" | "system";
  geminiApiKey: string;
  geminiModel: string;
  showTimer: boolean;
  autoSubmit: boolean;
  warnOnTabSwitch: boolean;
  fullscreenByDefault: boolean;
  defaultDurationMin: number;
}

const DEFAULT_SETTINGS: Settings = {
  theme: "system",
  geminiApiKey: "",
  geminiModel: "gemini-2.5-flash",
  showTimer: true,
  autoSubmit: true,
  warnOnTabSwitch: true,
  fullscreenByDefault: false,
  defaultDurationMin: 180,
};

export const getSettings = (): Settings => {
  const s = read<Partial<Settings>>("settings", {});
  return {
    ...DEFAULT_SETTINGS,
    ...s,
    theme: (s.theme ?? DEFAULT_SETTINGS.theme) as Settings["theme"],
  };
};

export const saveSettings = (s: Settings) => write("settings", s);

/* ---------------------------------------------------------------- history */

export const getHistory = (): ResultRecord[] => read<ResultRecord[]>("history", []);
export const saveHistory = (h: ResultRecord[]) => write("history", h.slice(-200));

export const getFlags = (): FlagRecord[] => read<FlagRecord[]>("flags", []);
export const saveFlags = (f: FlagRecord[]) => write("flags", f);

export const getSession = (exam: ExamId): TestSession | null =>
  read<TestSession | null>(`session:${exam}`, null);
export const saveSession = (exam: ExamId, s: TestSession | null) =>
  write(`session:${exam}`, s);

/* ----------------------------------------------------------------- streak */

export interface StreakInfo {
  current: number;
  longest: number;
  lastDate: string | null;
  totalTests: number;
  totalQuestions: number;
  totalCorrect: number;
  studyDays: string[];
}

export function getStreak(): StreakInfo {
  const s = read<StreakInfo>("streak", {
    current: 0,
    longest: 0,
    lastDate: null,
    totalTests: 0,
    totalQuestions: 0,
    totalCorrect: 0,
    studyDays: [],
  });
  return s;
}

export function recordStudyDay(count = 1) {
  const s = getStreak();
  const today = new Date().toISOString().slice(0, 10);
  if (!s.studyDays.includes(today)) s.studyDays.push(today);
  s.studyDays = s.studyDays.slice(-400);
  s.totalTests += count;
  if (s.lastDate) {
    const prev = new Date(s.lastDate + "T00:00:00");
    const now = new Date(today + "T00:00:00");
    const diffDays = Math.round((now.getTime() - prev.getTime()) / 86400000);
    s.current = diffDays === 1 ? s.current + 1 : diffDays === 0 ? s.current : 1;
  } else {
    s.current = 1;
  }
  s.longest = Math.max(s.longest, s.current);
  s.lastDate = today;
  write("streak", s);
  return s;
}

/* --------------------------------------------------------------- gemini */

export const getGeminiKey = () => getSettings().geminiApiKey;
export const setGeminiKey = (k: string) => {
  const s = getSettings();
  s.geminiApiKey = k;
  saveSettings(s);
};

/* ------------------------------------------------------- cached AI output */

export function getAiCache(key: string): string | null {
  const c = read<Record<string, string>>("aicache", {});
  return c[key] ?? null;
}

export function setAiCache(key: string, value: string) {
  const c = read<Record<string, string>>("aicache", {});
  c[key] = value;
  const keys = Object.keys(c);
  if (keys.length > 400) delete c[keys[0]];
  write("aicache", c);
}

export function clearAll() {
  Object.keys(localStorage)
    .filter((k) => k.startsWith(NS))
    .forEach((k) => localStorage.removeItem(k));
}
