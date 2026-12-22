// The history window's three charts, drawn as plain SVG: Rank (two lines, log scale, #1 at the top), Score, Members.
// Hover, touch or the arrow keys pick a month, and the readout under each chart shows its values.
import type { AnimeDetail } from "../../src/builder/build";
import {
  rankRange, rankTicks, logY, linearY, niceTicks, membersRange, xPositions, labelIndexes, maxLabels, linePath, nearestIndex, type XY,
} from "./chart-math";
import { formatMembers, formatNumber, monthLabel, scoreRange } from "./lib";

const INK = "#111111";
const SECOND = "#8f8f8f";
// The right margin is half a month label wide, so the last month's label (centred on the last point) stays inside the chart.
const M = { left: 56, right: 30, top: 10, bottom: 26 };

interface Line { label: string; color: string; dashed?: boolean; values: Array<number | null>; fmt: (v: number) => string }
interface Spec {
  box: HTMLElement;
  name: string;
  height: number;
  lines: Line[];
  ticks: number[];
  tickFmt: (v: number) => string;
  /** Maps a value to y, given the plot's top and height. */
  y: (v: number, top: number, height: number) => number;
}

const show = (v: number | null, fmt: (v: number) => string) => (v === null ? "n/a" : fmt(v));

function drawOne(spec: Spec, months: string[]): () => void {
  const { box } = spec;
  const last = months.length - 1;
  let index = last;
  let width = 0;
  let svg: SVGSVGElement | null = null;
  let xs: number[] = [];

  const readout = document.createElement("div");
  readout.className = "readout";
  readout.setAttribute("aria-live", "polite");

  const renderReadout = (i: number) => {
    readout.innerHTML = `<span class="rm">${monthLabel(months[i]!)}</span>` + spec.lines.map(l =>
      `<span class="ri"><i class="sw${l.dashed ? " dash" : ""}" style="border-color:${l.color}"></i>${l.label} <b>${show(l.values[i] ?? null, l.fmt)}</b></span>`,
    ).join("");
  };

  const highlight = (i: number | null) => {
    if (!svg) return;
    const guide = svg.querySelector<SVGLineElement>(".guide")!;
    guide.style.visibility = i === null ? "hidden" : "visible";
    if (i !== null) { guide.setAttribute("x1", String(xs[i])); guide.setAttribute("x2", String(xs[i])); }
    spec.lines.forEach((l, li) => {
      const dot = svg!.querySelector<SVGCircleElement>(`.hl[data-line="${li}"]`)!;
      const v = i === null ? null : l.values[i] ?? null;
      dot.style.visibility = v === null ? "hidden" : "visible";
      if (v !== null && i !== null) { dot.setAttribute("cx", String(xs[i])); dot.setAttribute("cy", String(spec.y(v, M.top, plotH()))); }
    });
    renderReadout(i ?? last);
  };

  const plotH = () => spec.height - M.top - M.bottom;

  const render = () => {
    width = Math.max(240, Math.round(box.clientWidth));
    const H = spec.height;
    const plotW = width - M.left - M.right;
    const h = plotH();
    xs = xPositions(months.length, M.left, plotW);
    const parts: string[] = [];
    for (const t of spec.ticks) {
      const y = spec.y(t, M.top, h);
      parts.push(`<line class="grid" x1="${M.left}" x2="${width - M.right}" y1="${y}" y2="${y}"/>`,
        `<text class="ytick" x="${M.left - 8}" y="${y + 4}" text-anchor="end">${spec.tickFmt(t)}</text>`);
    }
    for (const i of labelIndexes(months.length, maxLabels(plotW))) {
      parts.push(`<text class="xtick" x="${xs[i]}" y="${H - 6}" text-anchor="middle">${monthLabel(months[i]!)}</text>`);
    }
    parts.push(`<line class="guide" y1="${M.top}" y2="${M.top + h}" style="visibility:hidden"/>`, `<g class="data">`);
    spec.lines.forEach(l => {
      const pts: Array<XY | null> = l.values.map((v, i) => (v === null ? null : [xs[i]!, spec.y(v, M.top, h)]));
      parts.push(`<path class="ln" d="${linePath(pts)}" stroke="${l.color}"${l.dashed ? ` stroke-dasharray="6 5"` : ""}/>`);
      for (const p of pts) if (p) parts.push(`<circle class="pt" cx="${p[0]}" cy="${p[1]}" r="3" stroke="${l.color}"/>`);
    });
    parts.push(`</g>`);
    spec.lines.forEach((l, li) => parts.push(`<circle class="hl" data-line="${li}" r="4.5" fill="${l.color}" style="visibility:hidden"/>`));
    parts.push(`<rect class="hit" x="${M.left - 10}" y="0" width="${plotW + 20}" height="${H}" fill="transparent"/>`);

    const label = `${spec.name} chart, ${monthLabel(months[0]!)} to ${monthLabel(months[last]!)}. Use the left and right arrow keys to move between months.`;
    box.innerHTML = `<svg viewBox="0 0 ${width} ${H}" width="${width}" height="${H}" tabindex="0" role="img" aria-label="${label}">${parts.join("")}</svg>`;
    box.appendChild(readout);
    svg = box.querySelector("svg");
    svg!.addEventListener("pointermove", onPointer);
    svg!.addEventListener("pointerdown", onPointer);
    svg!.addEventListener("pointerleave", () => highlight(null));
    svg!.addEventListener("keydown", onKey);
    svg!.addEventListener("focus", () => highlight(index));
    svg!.addEventListener("blur", () => highlight(null));
    highlight(null);
  };

  function onPointer(e: PointerEvent) {
    const rect = svg!.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * width;
    index = nearestIndex(xs, x);
    highlight(index);
  }

  function onKey(e: KeyboardEvent) {
    const next = e.key === "ArrowLeft" ? index - 1 : e.key === "ArrowRight" ? index + 1 : e.key === "Home" ? 0 : e.key === "End" ? last : null;
    if (next === null) return;
    e.preventDefault();
    index = Math.min(last, Math.max(0, next));
    highlight(index);
  }

  render();
  // A resize redraws the chart at the new width without replaying the draw-in animation.
  const ro = new ResizeObserver(() => {
    if (Math.max(240, Math.round(box.clientWidth)) === width) return;
    box.classList.remove("reveal");
    render();
  });
  ro.observe(box);
  box.classList.add("reveal");
  return () => { ro.disconnect(); box.innerHTML = ""; box.classList.remove("reveal"); };
}

export function drawCharts(el: HTMLElement, d: AnimeDetail): () => void {
  const months = d.series.map(p => p.month);
  const box = (name: string) => el.querySelector<HTMLElement>(`[data-chart="${name}"]`)!;
  const rankFmt = (v: number) => `#${formatNumber(Math.round(v))}`;

  const ranks = d.series.map(p => p.rank);
  const pops = d.series.map(p => p.popularity);
  const [rLo, rHi] = rankRange([...ranks, ...pops]);
  const means = d.series.map(p => p.mean);
  const [sLo, sHi] = scoreRange(means);
  const members = d.series.map(p => p.members);
  const [mLo, mHi] = membersRange(members);

  const cleanups = [
    drawOne({
      box: box("rank"), name: "Rank", height: 200, ticks: rankTicks(rLo, rHi), tickFmt: rankFmt,
      y: (v, top, h) => logY(v, rLo, rHi, top, h),
      lines: [
        { label: "Top Rated", color: INK, values: ranks, fmt: rankFmt },
        { label: "Most Popular", color: SECOND, dashed: true, values: pops, fmt: rankFmt },
      ],
    }, months),
    drawOne({
      box: box("score"), name: "Score", height: 200, ticks: niceTicks(sLo, sHi), tickFmt: v => v.toFixed(2),
      y: (v, top, h) => linearY(v, sLo, sHi, top, h),
      lines: [{ label: "Score", color: INK, values: means, fmt: v => v.toFixed(2) }],
    }, months),
    drawOne({
      box: box("members"), name: "Members", height: 130, ticks: niceTicks(mLo, mHi, 2), tickFmt: formatMembers,
      y: (v, top, h) => linearY(v, mLo, mHi, top, h),
      lines: [{ label: "Members", color: INK, values: members, fmt: formatMembers }],
    }, months),
  ];
  return () => { for (const c of cleanups) c(); };
}
