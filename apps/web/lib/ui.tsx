'use client';
import { useEffect, useRef, useState } from 'react';

/** Re-renders every `ms` and returns milliseconds since mount. Drives every animation loop. */
export function useClock(ms = 120): number {
  const t0 = useRef(0);
  const [now, setNow] = useState(0);
  useEffect(() => {
    t0.current = Date.now();
    const id = setInterval(() => setNow(Date.now() - t0.current), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

export function Logo({ size = 34 }: { size?: number }) {
  return (
    <span className="logo" style={{ width: size, height: size, borderRadius: size / 3 }}>
      <svg width={size * 0.53} height={size * 0.53} viewBox="0 0 24 24" fill="none" stroke="#16130F" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 3l8 3v6c0 4.5-3.4 8.2-8 9-4.6-.8-8-4.5-8-9V6z" /><path d="M8 12h8" />
      </svg>
    </span>
  );
}

export function Wordmark({ size = 20 }: { size?: number }) {
  return <span style={{ fontSize: size, fontWeight: 600, letterSpacing: '-.02em' }}>Kohra <span style={{ color: 'var(--soft)' }}>Kavach</span></span>;
}

/** Ring of tick marks used as the speed, distance and SOS gauges. */
export function Ticks({ size, n = 60, frac, on, off, long = 30, short = 22 }: { size: number; n?: number; frac: number; on: string; off: string; long?: number; short?: number }) {
  const c = size / 2;
  const lit = Math.round(Math.max(0, Math.min(1, frac)) * n);
  return (
    <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} aria-hidden="true" style={{ position: 'absolute', inset: 0 }}>
      {Array.from({ length: n }, (_, i) => (
        <line key={i} x1={c} y1={10} x2={c} y2={i % 5 === 0 ? long : short} stroke={i < lit ? on : off} strokeWidth="3" strokeLinecap="round" transform={`rotate(${(i * 360) / n} ${c} ${c})`} />
      ))}
    </svg>
  );
}

export const ICONS = {
  bike: 'M5.5 17.5a3 3 0 1 0 0-.01M18.5 17.5a3 3 0 1 0 0-.01M5.5 17.5 9 10h5l4.5 7.5M9 10l-1.5-3H5M14 10l1.5-3H18',
  car: 'M3 16v-3l2-5h14l2 5v3zM6.5 16.5a1.5 1.5 0 1 0 0-.01M17.5 16.5a1.5 1.5 0 1 0 0-.01M3 13h18',
  bus: 'M5 4h14v13H5zM5 11h14M8 20v-3M16 20v-3M8 14h.01M16 14h.01',
  truck: 'M2 6h11v10H2zM13 9h5l3 3.5V16h-8M6 18.5a1.5 1.5 0 1 0 0-.01M17 18.5a1.5 1.5 0 1 0 0-.01'
} as const;

/** A smooth road through points, for the drawn demo maps. */
export function roadGeom(P: [number, number][]) {
  let d = `M${P[0][0]} ${P[0][1]}`;
  for (let i = 0; i < P.length - 1; i++) {
    const p0 = P[Math.max(0, i - 1)], p1 = P[i], p2 = P[i + 1], p3 = P[Math.min(P.length - 1, i + 2)];
    d += ` C${(p1[0] + (p2[0] - p0[0]) / 6).toFixed(1)} ${(p1[1] + (p2[1] - p0[1]) / 6).toFixed(1)} ${(p2[0] - (p3[0] - p1[0]) / 6).toFixed(1)} ${(p2[1] - (p3[1] - p1[1]) / 6).toFixed(1)} ${p2[0]} ${p2[1]}`;
  }
  const segs: { a: [number, number]; b: [number, number]; L: number; s0: number }[] = [];
  let total = 0;
  for (let i = 0; i < P.length - 1; i++) {
    const L = Math.hypot(P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1]);
    segs.push({ a: P[i], b: P[i + 1], L, s0: total });
    total += L;
  }
  const at = (s: number, lane: number) => {
    const dist = Math.max(0, Math.min(1, s)) * total;
    const g = segs.find((q) => dist <= q.s0 + q.L) ?? segs[segs.length - 1];
    const u = (dist - g.s0) / g.L;
    const x = g.a[0] + (g.b[0] - g.a[0]) * u, y = g.a[1] + (g.b[1] - g.a[1]) * u;
    const ang = Math.atan2(g.b[1] - g.a[1], g.b[0] - g.a[0]);
    return { x: x - Math.sin(ang) * lane * 9, y: y + Math.cos(ang) * lane * 9, a: (ang * 180) / Math.PI };
  };
  return { d, at };
}
