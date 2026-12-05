import React, { useMemo, useState } from "react";

/* Lightweight, dependency-free SVG charts. */

const PALETTE = [
  "#4f46e5", "#0891b2", "#16a34a", "#d97706", "#dc2626",
  "#7c3aed", "#db2777", "#0d9488", "#65a30d", "#ea580c",
];

export interface SeriesPoint { x: number | string; y: number; label?: string }

/* --------------------------------------------------------------- line */

export function LineChart({
  data,
  height = 200,
  yLabel,
  suffix = "",
  color = "var(--primary)",
  showDots = true,
  yMax,
}: {
  data: SeriesPoint[];
  height?: number;
  yLabel?: string;
  suffix?: string;
  color?: string;
  showDots?: boolean;
  yMax?: number;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 700;
  const H = height;
  const padL = 44, padR = 16, padT = 16, padB = 28;

  const max = useMemo(() => {
    if (yMax != null) return yMax;
    const m = Math.max(...data.map((d) => d.y), 1);
    return Math.ceil(m * 1.15);
  }, [data, yMax]);

  if (!data.length) {
    return <div className="empty-text" style={{ padding: 30, textAlign: "center" }}>No data yet</div>;
  }

  const innerW = W - padL - padR;
  const innerH = H - padT - padB;
  const xAt = (i: number) => padL + (data.length === 1 ? innerW / 2 : (i / (data.length - 1)) * innerW);
  const yAt = (v: number) => padT + innerH - (v / max) * innerH;

  const path = data.map((d, i) => `${i === 0 ? "M" : "L"}${xAt(i).toFixed(1)},${yAt(d.y).toFixed(1)}`).join(" ");
  const area = `${path} L${xAt(data.length - 1).toFixed(1)},${padT + innerH} L${xAt(0).toFixed(1)},${padT + innerH} Z`;
  const ticks = 4;

  return (
    <div style={{ position: "relative" }}>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} style={{ overflow: "visible" }}>
        <defs>
          <linearGradient id="lg" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.22" />
            <stop offset="100%" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        {Array.from({ length: ticks + 1 }, (_, i) => {
          const v = (max / ticks) * i;
          const y = yAt(v);
          return (
            <g key={i}>
              <line x1={padL} y1={y} x2={W - padR} y2={y} stroke="var(--border)" strokeWidth="1" strokeDasharray={i === 0 ? "0" : "3 4"} />
              <text x={padL - 9} y={y + 4} textAnchor="end" fontSize="10.5" fill="var(--text-4)" fontFamily="var(--font-mono)">
                {Math.round(v * 10) / 10}{suffix}
              </text>
            </g>
          );
        })}
        <path d={area} fill="url(#lg)" />
        <path d={path} fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        {data.map((d, i) => (
          <g key={i}>
            {showDots && (
              <circle
                cx={xAt(i)} cy={yAt(d.y)} r={hover === i ? 5 : 3.4}
                fill="var(--surface)" stroke={color} strokeWidth="2"
                onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}
                style={{ cursor: "pointer" }}
              />
            )}
            {(data.length <= 12 || i % Math.ceil(data.length / 10) === 0) && (
              <text x={xAt(i)} y={H - 8} textAnchor="middle" fontSize="10" fill="var(--text-4)">
                {typeof d.x === "number" ? d.x : d.label ?? d.x}
              </text>
            )}
          </g>
        ))}
        {hover != null && (
          <g pointerEvents="none">
            <line x1={xAt(hover)} y1={padT} x2={xAt(hover)} y2={padT + innerH} stroke="var(--border-strong)" strokeDasharray="3 3" />
            <g transform={`translate(${Math.min(Math.max(xAt(hover) - 46, 0), W - 100)}, ${Math.max(yAt(data[hover].y) - 40, 2)})`}>
              <rect width="92" height="30" rx="7" fill="var(--surface)" stroke="var(--border-strong)" />
              <text x="46" y="19" textAnchor="middle" fontSize="11.5" fill="var(--text)" fontWeight="600">
                {data[hover].label ?? data[hover].x}: {data[hover].y}{suffix}
              </text>
            </g>
          </g>
        )}
      </svg>
      {yLabel && <div style={{ fontSize: 11, color: "var(--text-4)", marginTop: 2 }}>{yLabel}</div>}
    </div>
  );
}

/* ---------------------------------------------------------------- bars */

export function BarChart({
  data,
  height = 210,
  suffix = "",
  showValue = true,
  maxOverride,
}: {
  data: { label: string; value: number; max?: number; color?: string }[];
  height?: number;
  suffix?: string;
  showValue?: boolean;
  maxOverride?: number;
}) {
  const max = maxOverride ?? Math.max(...data.map((d) => d.max ?? d.value), 1);
  if (!data.length) return <div className="empty-text" style={{ padding: 24, textAlign: "center" }}>No data</div>;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {data.map((d, i) => {
        const v = d.max ?? d.value;
        const pctv = max > 0 ? (d.value / max) * 100 : 0;
        return (
          <div key={i}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 10, marginBottom: 5 }}>
              <span style={{ fontSize: 12.5, color: "var(--text-2)", fontWeight: 550 }}>{d.label}</span>
              {showValue && (
                <span style={{ fontSize: 12, color: "var(--text-3)", fontFamily: "var(--font-mono)", fontWeight: 600 }}>
                  {d.value}{suffix}{d.max != null ? ` / ${d.max}` : ""}
                </span>
              )}
            </div>
            <div className="bar">
              <i style={{ width: `${Math.min(100, pctv)}%`, background: d.color ?? "var(--primary)" }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* -------------------------------------------------------------- donut */

export function Donut({
  segments,
  size = 168,
  thickness = 22,
  centerLabel,
  centerValue,
}: {
  segments: { label: string; value: number; color: string }[];
  size?: number;
  thickness?: number;
  centerLabel?: string;
  centerValue?: string;
}) {
  const total = segments.reduce((a, b) => a + b.value, 0);
  const r = (size - thickness) / 2;
  const c = 2 * Math.PI * r;
  let offset = 0;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 22, flexWrap: "wrap" }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ flex: "none" }}>
        <g transform={`translate(${size / 2},${size / 2}) rotate(-90)`}>
          <circle r={r} fill="none" stroke="var(--surface-3)" strokeWidth={thickness} />
          {total > 0 && segments.map((s, i) => {
            const len = (s.value / total) * c;
            const el = (
              <circle
                key={i} r={r} fill="none" stroke={s.color} strokeWidth={thickness}
                strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-offset}
                strokeLinecap="butt"
              />
            );
            offset += len;
            return el;
          })}
        </g>
        {(centerValue || centerLabel) && (
          <text x={size / 2} y={size / 2 - 2} textAnchor="middle" fontSize="26" fontWeight="800" fill="var(--text)" letterSpacing="-0.03em">
            {centerValue}
          </text>
        )}
        {centerLabel && (
          <text x={size / 2} y={size / 2 + 18} textAnchor="middle" fontSize="11" fill="var(--text-3)" fontWeight="600">
            {centerLabel}
          </text>
        )}
      </svg>
      <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
        {segments.map((s, i) => (
          <div key={i} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5 }}>
            <span style={{ width: 10, height: 10, borderRadius: 3, background: s.color, flex: "none" }} />
            <span style={{ color: "var(--text-2)" }}>{s.label}</span>
            <span style={{ color: "var(--text-3)", fontFamily: "var(--font-mono)", fontWeight: 600 }}>{s.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------- grouped bar */

export function GroupedBars({
  data,
  height = 220,
  yMax,
}: {
  data: { label: string; correct: number; wrong: number; skipped: number }[];
  height?: number;
  yMax?: number;
}) {
  const max = yMax ?? Math.max(...data.map((d) => d.correct + d.wrong + d.skipped), 1);
  const W = 700, H = height, padL = 36, padR = 12, padT = 12, padB = 34;
  const innerW = W - padL - padR, innerH = H - padT - padB;
  const bw = Math.max(8, (innerW / Math.max(data.length, 1)) * 0.52);
  const gap = bw * 0.12;
  const yAt = (v: number) => padT + innerH - (v / max) * innerH;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} style={{ overflow: "visible" }}>
      {[0, 0.5, 1].map((f) => {
        const v = max * f;
        const y = yAt(v);
        return (
          <g key={f}>
            <line x1={padL} y1={y} x2={W - padR} y2={y} stroke="var(--border)" strokeDasharray="3 4" />
            <text x={padL - 8} y={y + 4} textAnchor="end" fontSize="10" fill="var(--text-4)" fontFamily="var(--font-mono)">{Math.round(v)}</text>
          </g>
        );
      })}
      {data.map((d, i) => {
        const cx = padL + (i + 0.5) * (innerW / data.length);
        const bars = [
          { v: d.correct, c: "var(--success)" },
          { v: d.wrong, c: "var(--danger)" },
          { v: d.skipped, c: "var(--text-4)" },
        ];
        let bx = cx - (bw * 3 + gap * 2) / 2;
        return (
          <g key={i}>
            {bars.map((b, j) => {
              const h = (b.v / max) * innerH;
              const el = (
                <g key={j}>
                  <rect x={bx} y={padT + innerH - h} width={bw} height={Math.max(0, h)} rx="3" fill={b.c} opacity={0.92} />
                  {b.v > 0 && (
                    <text x={bx + bw / 2} y={padT + innerH - h - 4} textAnchor="middle" fontSize="9.5" fill="var(--text-3)" fontWeight="700">{b.v}</text>
                  )}
                </g>
              );
              bx += bw + gap;
              return el;
            })}
            <text x={cx} y={H - 12} textAnchor="middle" fontSize="10.5" fill="var(--text-3)">{d.label}</text>
          </g>
        );
      })}
    </svg>
  );
}

export { PALETTE };
