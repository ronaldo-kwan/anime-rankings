// The modal's three charts, drawn with uPlot: Rank (two lines, log scale, #1 at the top), Score, Members.
import uPlot from "uplot";
import type { AnimeDetail } from "../../src/builder/build";
import { formatMembers, formatNumber, monthLabel, scoreRange } from "./lib";

const INK = "#111111";
const SECOND = "#8f8f8f";
const AXIS = "#767676";
const GRID = "#ededed";
const FONT = "12px Roboto, system-ui, sans-serif";

const toTime = (month: string) => {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return Date.UTC(y, m - 1, 1) / 1000;
};
const fromTime = (t: number) => {
  const d = new Date(t * 1000);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};

function xAxis(xs: number[]): uPlot.Axis {
  const every = Math.max(1, Math.ceil(xs.length / 8));
  return {
    stroke: AXIS, font: FONT, grid: { show: false }, ticks: { stroke: GRID },
    splits: () => xs.filter((_, i) => i % every === 0 || i === xs.length - 1),
    values: (_u, splits) => splits.map(s => monthLabel(fromTime(s))),
  };
}

function yAxis(fmt: (v: number) => string, size = 56): uPlot.Axis {
  return { stroke: AXIS, font: FONT, size, grid: { stroke: GRID, width: 1 }, ticks: { show: false }, values: (_u, s) => s.map(fmt) };
}

/** Readable rank ticks on a log axis: 1, 2, 5, 10, 20, 50… thinned to powers of ten when crowded. */
function rankTicks(lo: number, hi: number): number[] {
  const all: number[] = [];
  for (let p = 1; p <= 100000; p *= 10) for (const m of [1, 2, 5]) if (p * m >= lo && p * m <= hi) all.push(p * m);
  return all.length > 6 ? all.filter(v => /^10*$/.test(String(v))) : all;
}

const pts = { show: true, size: 6, fill: "#ffffff", width: 1.5 };
const DAY = 86400;

export function drawCharts(el: HTMLElement, d: AnimeDetail): () => void {
  const xs = d.series.map(p => toTime(p.month));
  const xRange = (_u: uPlot, min: number, max: number): uPlot.Range.MinMax =>
    min === max ? [min - 20 * DAY, max + 20 * DAY] : [min, max];
  const base = (height: number, width: number): Omit<uPlot.Options, "series"> => ({
    width, height,
    scales: { x: { time: true, range: xRange } },
    cursor: { drag: { x: false, y: false }, points: { size: 7 } },
    legend: { show: true },
  });
  const widthOf = (box: HTMLElement) => Math.max(240, box.clientWidth);

  const rankBox = el.querySelector<HTMLElement>('[data-chart="rank"]')!;
  const scoreBox = el.querySelector<HTMLElement>('[data-chart="score"]')!;
  const membersBox = el.querySelector<HTMLElement>('[data-chart="members"]')!;
  const rankFmt = (v: number | null) => (v === null ? "—" : `#${formatNumber(Math.round(v))}`);

  const ranks = [...d.series.map(p => p.rank), ...d.series.map(p => p.popularity)].filter((v): v is number => v !== null);
  const lo = Math.max(1, Math.min(...ranks, 10) / 2);
  const hi = Math.max(...ranks, 10) * 2;
  const rank = new uPlot({
    ...base(200, widthOf(rankBox)),
    scales: { x: { time: true, range: xRange }, y: { distr: 3, log: 10, dir: -1, range: [lo, hi] } },
    axes: [xAxis(xs), { ...yAxis(v => `#${formatNumber(Math.round(v))}`), splits: () => rankTicks(lo, hi), filter: (_u, s) => s }],
    series: [
      { label: "Month", value: (_u, t) => (t === null ? "" : monthLabel(fromTime(t))) },
      { label: "Top Rated", stroke: INK, width: 2, points: { ...pts, stroke: INK }, value: (_u, v) => rankFmt(v) },
      { label: "Most Popular", stroke: SECOND, width: 2, dash: [6, 5], points: { ...pts, stroke: SECOND }, value: (_u, v) => rankFmt(v) },
    ],
  }, [xs, d.series.map(p => p.rank), d.series.map(p => p.popularity)], rankBox);

  const [sLo, sHi] = scoreRange(d.series.map(p => p.mean));
  const score = new uPlot({
    ...base(200, widthOf(scoreBox)),
    scales: { x: { time: true, range: xRange }, y: { range: [sLo, sHi] } },
    axes: [xAxis(xs), yAxis(v => v.toFixed(2))],
    series: [
      { label: "Month", value: (_u, t) => (t === null ? "" : monthLabel(fromTime(t))) },
      { label: "Score", stroke: INK, width: 2, points: { ...pts, stroke: INK }, value: (_u, v) => (v === null ? "—" : v.toFixed(2)) },
    ],
  }, [xs, d.series.map(p => p.mean)], scoreBox);

  const members = new uPlot({
    ...base(130, widthOf(membersBox)),
    axes: [xAxis(xs), yAxis(v => formatMembers(v), 56)],
    series: [
      { label: "Month", value: (_u, t) => (t === null ? "" : monthLabel(fromTime(t))) },
      { label: "Members", stroke: INK, width: 2, points: { ...pts, stroke: INK }, value: (_u, v) => formatMembers(v) },
    ],
  }, [xs, d.series.map(p => p.members)], membersBox);

  const pairs: Array<[uPlot, HTMLElement, number]> = [[rank, rankBox, 200], [score, scoreBox, 200], [members, membersBox, 130]];
  const ro = new ResizeObserver(() => { for (const [u, box, h] of pairs) u.setSize({ width: widthOf(box), height: h }); });
  for (const [, box] of pairs) {
    ro.observe(box);
    box.classList.add("reveal");
  }
  return () => {
    ro.disconnect();
    for (const [u, box] of pairs) { u.destroy(); box.classList.remove("reveal"); }
  };
}
