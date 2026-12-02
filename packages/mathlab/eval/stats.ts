/**
 * Statistics for the Benchmark Arena (Directive §18) — MathLab 2.0 Phase 5. Small, dependency-free, deterministic.
 *  - Wilson score interval for a proportion (well-behaved for small n and for 0 % / 100 %).
 *  - Exact McNemar test (two-sided binomial on the discordant pairs) for paired pass/fail outcomes.
 *  - Seeded paired bootstrap for the difference of two solve rates.
 */
export interface Proportion { k: number; n: number; rate: number | null; ci95: [number, number] | null }

export function wilson(k: number, n: number, z = 1.959964): Proportion {
  if (n === 0) return { k, n, rate: null, ci95: null };
  const p = k / n; const z2 = z * z;
  const centre = (p + z2 / (2 * n)) / (1 + z2 / n);
  const half = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / (1 + z2 / n);
  const r = (x: number) => Math.round(Math.max(0, Math.min(1, x)) * 1e4) / 1e4;
  return { k, n, rate: r(p), ci95: [r(centre - half), r(centre + half)] };
}

function logChoose(n: number, k: number): number { let s = 0; for (let i = 1; i <= k; i++) s += Math.log(n - k + i) - Math.log(i); return s; }
/** Exact two-sided McNemar p-value from the discordant counts b (A pass, B fail) and c (A fail, B pass). */
export function mcnemarExact(b: number, c: number): number {
  const n = b + c; if (n === 0) return 1;
  const k = Math.min(b, c); let tail = 0;
  for (let i = 0; i <= k; i++) tail += Math.exp(logChoose(n, i) - n * Math.LN2);
  return Math.min(1, 2 * tail);
}

function lcg(seed: number): () => number { let s = seed >>> 0 || 1; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }
/** Paired bootstrap 95 % interval of mean(b) − mean(a) for 0/1 outcomes on the same items. */
export function bootstrapDiff(a: number[], b: number[], resamples = 2000, seed = 12345): { diff: number; ci95: [number, number] } {
  if (a.length !== b.length || !a.length) throw new Error('paired samples must have the same non-zero length');
  const n = a.length; const u = lcg(seed); const diffs: number[] = [];
  for (let r = 0; r < resamples; r++) { let s = 0; for (let i = 0; i < n; i++) { const j = Math.floor(u() * n); s += b[j]! - a[j]!; } diffs.push(s / n); }
  diffs.sort((x, y) => x - y);
  const q = (p: number) => Math.round(diffs[Math.min(diffs.length - 1, Math.floor(p * diffs.length))]! * 1e4) / 1e4;
  return { diff: Math.round(((b.reduce((x, y) => x + y, 0) - a.reduce((x, y) => x + y, 0)) / n) * 1e4) / 1e4, ci95: [q(0.025), q(0.975)] };
}
