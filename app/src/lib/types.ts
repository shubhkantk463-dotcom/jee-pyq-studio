/* Core domain types for the JEE PYQ platform. */

export type ExamId = "jee-main" | "jee-advanced";

export type Subject = "physics" | "chemistry" | "mathematics";

export type QType =
  | "mcq"        // single correct
  | "mcqm"       // multiple correct (Advanced)
  | "numerical"  // numeric value
  | "integer"    // integer value
  | "match"      // matrix match / list match
  | "paragraph"; // paragraph based

export interface QuestionOption {
  id: string;        // "A" | "B" | ...
  text: string;      // HTML with $...$ LaTeX and <img> tags
}

export interface Question {
  id: string;
  exam: ExamId;
  paperKey: string;
  paperTitle: string;
  year: number;
  date: string | null;
  shift: number | null;
  session: number | null;
  paper: number | null;      // Advanced paper 1/2
  subject: Subject;
  chapter: string;           // display name
  chapterId: string;         // stable slug
  topic: string;             // display name
  topicId: string;
  type: QType;
  marks: number;
  negMarks: number;
  difficulty: string | null;
  content: string;           // HTML with $...$ LaTeX
  options: QuestionOption[];
  correct: string[];         // ["A"] or ["A","C"]
  answer: string | null;     // for numerical/integer
  answerSpec?: AnswerSpec;   // machine-checkable form of a typed answer
  solution: string;          // HTML with $...$ LaTeX
  solutionType: "source" | "ai" | "none";
  images?: string[];   // metadata only - the app renders the <img> tags in the HTML
  source: string;
  sourceUrl: string;
  tags: string[];
  number: number;            // index within its paper
}

/** Lightweight record used for filtering/building tests without loading bodies. */
/**
 * How a typed (numerical / integer / old subjective) answer should be checked.
 * Mirrors research/tools/answer_spec.py.
 */
export interface AnswerSpec {
  kind: "exact" | "range" | "set" | "ranges" | "text" | "none";
  value?: number;
  unit?: string;
  min?: number;
  max?: number;
  values?: number[];
  ranges?: [number, number][];
  text?: string;
}

export interface QRef {
  id: string;
  p: string;   // paper key
  s: Subject;
  c: string;   // chapter id
  t: string;   // topic id
  y: number;
  ty: QType;
  m: number;   // marks
  n: number;   // negative marks
  d: string | null; // difficulty
  i: number;   // number in paper
  im: boolean; // has images
}

export interface PaperMeta {
  key: string;
  exam: ExamId;
  year: number;
  title: string;
  date: string | null;
  shift: number | null;
  session: number | null;
  paper: number | null;
  count: number;
  subjects: Record<string, number>;
  sourceUrl: string;
}

export interface ExamMeta {
  id: ExamId;
  name: string;
  shortName: string;
  papers: PaperMeta[];
  chapters: { id: string; name: string; subject: Subject; group: string }[];
  topics: { id: string; name: string; subject: Subject; chapter: string }[];
  counts: { questions: number; papers: number };
  years: number[];
  shifts: { [year: number]: number };
}

/* ------------------------------------------------------------------ tests */

export type TestMode =
  | "chapter"
  | "topic"
  | "full-mock"
  | "year-paper"
  | "weak-topic"
  | "custom"
  | "filters";

export interface TestConfig {
  id: string;
  exam: ExamId;
  mode: TestMode;
  title: string;
  durationSec: number;
  questions: string[];       // ordered question ids
  filters: {
    yearFrom?: number;
    yearTo?: number;
    subjects?: Subject[];
    types?: QType[];
    chapters?: string[];
    topics?: string[];
    difficulty?: string[];
  };
  createdAt: number;
  /** For Advanced full mocks: which papers are included. */
  paperScope?: number[];
  sourcePaperKey?: string;
}

export type AnswerState = "not-visited" | "not-answered" | "answered" | "marked";

export interface QuestionRuntime {
  id: string;
  answer: string[];       // selected option ids, or numeric string
  marked: boolean;
  visited: boolean;
  timeSpentMs: number;
  answeredAt?: number;
}

export interface TestSession {
  config: TestConfig;
  state: Record<string, QuestionRuntime>;
  index: number;
  subject: Subject;
  startedAt: number;
  endsAt: number;
  submitted: boolean;
  warnings: number;
}

export interface ResultRow {
  n: number;
  id: string;
  subject: Subject;
  chapter: string;
  topic: string;
  chapterId: string;   // stable slug - used to build weak-topic tests
  topicId: string;
  mine: string;
  correct: string;
  timeSec: number;
  ok: boolean;
  marks: number;
  q: string;
}

export interface ResultRecord {
  id: string;
  config: TestConfig;
  answers: Record<string, QuestionRuntime>;
  score: number;
  maxScore: number;
  correct: number;
  incorrect: number;
  unattempted: number;
  accuracy: number;
  totalTimeMs: number;
  submittedAt: number;
  perSubject: Record<string, { score: number; max: number; correct: number; attempted: number; total: number }>;
  perChapter: Record<string, { score: number; max: number; correct: number; attempted: number; total: number }>;
  perTopic: Record<string, { score: number; max: number; correct: number; attempted: number; total: number }>;
  percentile: number;
  flagged: string[];
  rows: ResultRow[];
}

export interface FlagRecord {
  questionId: string;
  exam: ExamId;
  paperKey: string;
  reason: string;
  note: string;
  createdAt: number;
}
