import React, { useMemo } from "react";
import katex from "katex";

/* ------------------------------------------------------------------ safety */

const ALLOWED_TAGS = new Set([
  "b", "strong", "i", "em", "u", "sup", "sub", "br", "p", "div", "span",
  "table", "thead", "tbody", "tfoot", "tr", "td", "th", "ul", "ol", "li",
  "img", "a", "hr", "small", "code", "pre", "caption", "col", "colgroup",
  "font", "center", "blockquote", "figure", "figcaption", "h1", "h2", "h3",
  "h4", "h5", "h6", "del", "ins", "abbr", "section", "article", "dl", "dt", "dd",
]);

const ALLOWED_ATTRS = new Set(["src", "href", "alt", "title", "colspan", "rowspan", "align", "width", "height", "class", "style", "target", "rel"]);

export function sanitize(html: string): string {
  if (!html) return "";
  let out = html
    .replace(/<\s*(script|style|iframe|object|embed|form|link|meta)[\s\S]*?<\s*\/\s*\1\s*>/gi, "")
    .replace(/<\s*(script|style|iframe|object|embed|form|link|meta)[^>]*\/?>/gi, "");

  out = out.replace(/<\s*(\/?)([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>/g, (m, close, tag, attrs) => {
    const t = tag.toLowerCase();
    if (!ALLOWED_TAGS.has(t)) return "";
    if (close) return `</${t}>`;
    const kept: string[] = [];
    const attrRe = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+))/g;
    let a: RegExpExecArray | null;
    while ((a = attrRe.exec(attrs))) {
      const name = a[1].toLowerCase();
      const val = a[3] ?? a[4] ?? a[5] ?? "";
      if (!ALLOWED_ATTRS.has(name)) continue;
      if ((name === "href" || name === "src") && /^\s*javascript:/i.test(val)) continue;
      if (/^on/i.test(name)) continue;
      kept.push(`${name}="${String(val).replace(/"/g, "&quot;")}"`);
    }
    return `<${t}${kept.length ? " " + kept.join(" ") : ""}>`;
  });
  return out;
}

/* ------------------------------------------------------------------- math */

/** Split a string into text / inline-math segments. */
export function splitMath(text: string): { t: "text" | "math"; v: string }[] {
  const out: { t: "text" | "math"; v: string }[] = [];
  let i = 0;
  const n = text.length;
  while (i < n) {
    const d = text.indexOf("$", i);
    if (d === -1) {
      out.push({ t: "text", v: text.slice(i) });
      break;
    }
    if (d > i) out.push({ t: "text", v: text.slice(i, d) });
    // find closing $ (skip escaped \$)
    let j = d + 1;
    let closed = -1;
    while (j < n) {
      if (text[j] === "\\") { j += 2; continue; }
      if (text[j] === "$") { closed = j; break; }
      j += 1;
    }
    if (closed === -1) {
      out.push({ t: "text", v: text.slice(d) });
      break;
    }
    const expr = text.slice(d + 1, closed);
    if (expr.trim().length === 0) {
      out.push({ t: "text", v: text.slice(d, closed + 1) });
    } else {
      out.push({ t: "math", v: expr });
    }
    i = closed + 1;
  }
  return out;
}

const MACROS = { "\\RR": "\\mathbb{R}", "\\NN": "\\mathbb{N}" };

/** Try to render, progressively simplifying if KaTeX cannot parse the source. */
function tryKatex(expr: string, displayMode: boolean): string | null {
  const attempts: string[] = [expr];
  // drop \mathrm{...} wrappers
  attempts.push(expr.replace(/\\mathrm\{([^{}]*)\}/g, "$1"));
  // drop \mathit{} wrappers
  attempts.push(attempts[1].replace(/\\mathit\{([^{}]*)\}/g, "$1"));
  // drop \text{...} content
  attempts.push(attempts[2].replace(/\\text\{([^{}]*)\}/g, "$1"));
  // drop every script group
  attempts.push(attempts[3].replace(/[\^_]\{[^{}]*\}/g, ""));
  // strip unknown commands
  attempts.push(attempts[4].replace(/\\[a-zA-Z]+/g, ""));
  for (const a of attempts) {
    if (!a.trim()) continue;
    try {
      return katex.renderToString(a, {
        displayMode,
        throwOnError: true,
        strict: false,
        trust: false,
        output: "html",
        macros: MACROS,
      });
    } catch {
      /* try the next simplification */
    }
  }
  return null;
}

function renderMath(expr: string, displayMode = false): React.ReactElement {
  const html = tryKatex(expr, displayMode);
  if (html) return <span dangerouslySetInnerHTML={{ __html: html }} />;
  // last resort: show the source as plain text (never a broken red formula)
  return <span style={{ fontFamily: "var(--font-mono)", fontSize: "0.9em" }}>{expr}</span>;
}

/** Render an HTML string that may contain $...$ LaTeX. */
export const RichText = React.memo(function RichText({
  html,
  className,
}: {
  html: string;
  className?: string;
}) {
  const parts = useMemo(() => splitMath(html || ""), [html]);
  return (
    <span className={className}>
      {parts.map((p, i) =>
        p.t === "math" ? (
          <React.Fragment key={i}>{renderMath(p.v)}</React.Fragment>
        ) : (
          <span key={i} dangerouslySetInnerHTML={{ __html: sanitize(p.v) }} />
        )
      )}
    </span>
  );
});

/** Block-level variant: keeps paragraph structure. */
export const RichBlock = React.memo(function RichBlock({
  html,
  className,
}: {
  html: string;
  className?: string;
}) {
  const parts = useMemo(() => splitMath(html || ""), [html]);
  return (
    <div className={className}>
      {parts.map((p, i) =>
        p.t === "math" ? (
          <React.Fragment key={i}>{renderMath(p.v, true)}</React.Fragment>
        ) : (
          <span key={i} dangerouslySetInnerHTML={{ __html: sanitize(p.v) }} />
        )
      )}
    </div>
  );
});

/** Plain-text version (no HTML) for AI prompts / previews. */
export function toPlainText(html: string): string {
  if (!html) return "";
  return html
    .replace(/<mjx-container[\s\S]*?<\/mjx-container>/gi, "")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&")
    .replace(/&nbsp;/g, " ").replace(/&quot;/g, '"')
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
