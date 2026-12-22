// Pure helpers for the history charts: scales, ticks and SVG paths. No DOM here, so all of it is unit-tested.

export type XY = [number, number];

/** Rank axis range on a log scale: half the best rank (never below #1) to twice the worst (at least #20). */
export function rankRange(values: Array<number | null>): [number, number] {
  const v = values.filter((x): x is number => x !== null);
  const lo = v.length === 0 ? 5 : Math.max(1, Math.min(...v) / 2);
  const hi = Math.max(...v, 10) * 2;
  return [lo, hi];
}

/** Readable rank ticks on a log axis: 1, 2, 5, 10, 20, 50... thinned to powers of ten when crowded. */
export function rankTicks(lo: number, hi: number): number[] {
  const all: number[] = [];
  for (let p = 1; p <= 100000; p *= 10) for (const m of [1, 2, 5]) if (p * m >= lo && p * m <= hi) all.push(p * m);
  return all.length > 6 ? all.filter(v => /^10*$/.test(String(v))) : all;
}

/** y for a rank on a log scale, with the best (lowest) rank at the top. */
export function logY(v: number, lo: number, hi: number, top: number, height: number): number {
  return top + ((Math.log(v) - Math.log(lo)) / (Math.log(hi) - Math.log(lo))) * height;
}

/** y for a value on a linear scale, with higher values higher up. */
export function linearY(v: number, lo: number, hi: number, top: number, height: number): number {
  return top + ((hi - v) / (hi - lo)) * height;
}

/** A round step near `raw`: 1, 2 or 5 times a power of ten. */
function niceStep(raw: number): number {
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  return (norm <= 1.5 ? 1 : norm <= 3 ? 2 : norm <= 7 ? 5 : 10) * mag;
}

const decimalsOf = (step: number) => Math.max(0, -Math.floor(Math.log10(step) + 1e-9));

/** About `target` evenly spaced round ticks inside [lo, hi]. */
export function niceTicks(lo: number, hi: number, target = 4): number[] {
  if (!(hi > lo)) return [lo];
  const step = niceStep((hi - lo) / target);
  const dp = decimalsOf(step);
  const out: number[] = [];
  for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + step * 1e-9; v += step) out.push(Number(v.toFixed(dp)));
  return out;
}

/** Members axis range: from zero to a round number just above the largest value. */
export function membersRange(values: Array<number | null>): [number, number] {
  const v = values.filter((x): x is number => x !== null && x > 0);
  if (v.length === 0) return [0, 1];
  const top = Math.max(...v) * 1.05;
  const step = niceStep(top / 4);
  return [0, Math.ceil(top / step) * step];
}

/** x for each month, evenly spaced across the plot. A single month sits in the middle. */
export function xPositions(n: number, left: number, width: number): number[] {
  if (n === 1) return [left + width / 2];
  return Array.from({ length: n }, (_, i) => left + (i / (n - 1)) * width);
}

/**
 * Which months get an axis label: about `max` of them, always including the last.
 * If the last month lands too close to the label before it, that earlier label is dropped so the two never touch.
 */
export function labelIndexes(n: number, max = 8): number[] {
  if (n <= 0) return [];
  const every = Math.max(1, Math.ceil(n / max));
  const picked = Array.from({ length: n }, (_, i) => i).filter(i => i % every === 0);
  const last = n - 1;
  if (picked[picked.length - 1] !== last) {
    if (picked.length > 1 && last - picked[picked.length - 1]! < every) picked.pop();
    picked.push(last);
  }
  return picked;
}

/** How many month labels fit across a plot this wide: one per 72px, at least 2 and at most 8. */
export function maxLabels(plotWidth: number): number {
  return Math.min(8, Math.max(2, Math.floor(plotWidth / 72)));
}

const r1 = (v: number) => Math.round(v * 10) / 10;

/** An SVG path through the points, broken wherever a month is missing (null). */
export function linePath(points: Array<XY | null>): string {
  let d = "";
  let pen = false;
  for (const p of points) {
    if (p === null) { pen = false; continue; }
    d += `${pen ? "L" : "M"}${r1(p[0])} ${r1(p[1])}`;
    pen = true;
  }
  return d;
}

/** Index of the x closest to `x`, or -1 when there are none. */
export function nearestIndex(xs: number[], x: number): number {
  let best = -1;
  let dist = Infinity;
  xs.forEach((v, i) => { const d = Math.abs(v - x); if (d < dist) { dist = d; best = i; } });
  return best;
}
