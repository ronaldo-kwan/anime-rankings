// Pure helpers for the page: no DOM access, so every one is unit-tested.
import type { ListRow } from "../../src/builder/build";
import type { Movement } from "../../src/builder/movement";

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

export function displayTitles(title: string, en: string | null): { main: string; sub: string | null } {
  const sub = en && en.trim() !== "" && en.trim() !== title.trim() ? en : null;
  return { main: title, sub };
}

export const formatNumber = (n: number) => n.toLocaleString("en-US");

export function movementLabel(m: Movement): string {
  switch (m.kind) {
    case "none": return "n/a";
    case "new": return "NEW";
    case "new_to_list": return "NEW to list";
    case "same": return "=";
    default: {
      const arrow = m.kind === "up" ? "▲" : "▼";
      return m.wasOnList ? `${arrow}${formatNumber(m.by)}` : `${arrow} from #${formatNumber(m.from)}`;
    }
  }
}

/** The movement column as words, for screen readers (the arrows are read out as symbols otherwise). */
export function movementSpeech(m: Movement): string {
  switch (m.kind) {
    case "none": return "no earlier month to compare";
    case "new": return "new this month";
    case "new_to_list": return "new to this list";
    case "same": return "unchanged since last month";
    default: {
      const dir = m.kind === "up" ? "up" : "down";
      if (!m.wasOnList) return `${dir} from #${formatNumber(m.from)} last month`;
      return `${dir} ${formatNumber(m.by)} ${m.by === 1 ? "place" : "places"} since last month`;
    }
  }
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function monthLabel(month: string): string {
  const [y, m] = month.split("-");
  return `${MONTHS[Number(m) - 1] ?? "?"} ${y}`;
}

export function updatedLabel(iso: string): string {
  return `Updated ${new Date(iso).getUTCDate()} ${monthLabel(iso.slice(0, 7))}`;
}

const trim = (n: number, digits: number) => String(Number(n.toFixed(digits)));
export function formatMembers(n: number | null): string {
  if (n === null) return "n/a";
  if (n < 1000) return String(n);
  const k = Number((n / 1000).toFixed(1));
  if (k < 1000) return `${trim(k, 1)}K`;
  return `${trim(n / 1_000_000, 2)}M`;
}

export const dataUrl = (path: string, fetchedAt: string) => `${path}?v=${encodeURIComponent(fetchedAt)}`;

export function staleLabel(latestMonth: string, siteMonth: string): string | null {
  return latestMonth === siteMonth ? null : `As of ${monthLabel(latestMonth)}`;
}

/** [before, match, after] for the first case-insensitive occurrence of q. No match → [text, "", ""]. */
export function splitMatch(text: string, q: string): [string, string, string] {
  const needle = q.trim();
  // Matched in the text itself: a lower-cased copy can be longer ("İ"), which would shift the match.
  const hit = needle ? new RegExp(needle.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&"), "iu").exec(text) : null;
  if (!hit) return [text, "", ""];
  const end = hit.index + hit[0].length;
  return [text.slice(0, hit.index), hit[0], text.slice(end)];
}

function marked(text: string, q: string): string {
  const [a, b, c] = splitMatch(text, q);
  return b ? `${escapeHtml(a)}<mark class="hit">${escapeHtml(b)}</mark>${escapeHtml(c)}` : escapeHtml(text);
}

function moveClass(m: Movement): string {
  return m.kind === "up" ? "mv up" : m.kind === "down" ? "mv down" : m.kind === "new" || m.kind === "new_to_list" ? "mv new" : "mv";
}

/** Each anime's own page, relative to the site's root. */
export const animePath = (id: number) => `anime/${id}/`;

/** One list row, linking to the anime's page under root. Every piece of MAL text goes through escapeHtml, and q's first match is wrapped in <mark class="hit">. */
export function rowHtml(row: ListRow, q = "", root = "./"): string {
  const t = displayTitles(row.title, row.title_en);
  const mainHit = splitMatch(t.main, q)[1] !== "";
  const main = marked(t.main, q);
  const sub = t.sub === null ? "" : `<span class="en">${mainHit ? escapeHtml(t.sub) : marked(t.sub, q)}</span>`;
  const cover = row.picture
    ? `<img src="${escapeHtml(row.picture)}" alt="" loading="lazy" decoding="async" width="46" height="64">`
    : "";
  const spoken = `${row.number === null ? "Unranked" : `#${formatNumber(row.number)}`}, ${t.main}${t.sub === null ? "" : `, ${t.sub}`}. ` +
    `${row.mean === null ? "No score" : `Score ${row.mean.toFixed(2)}`}, ${formatMembers(row.members)} members, ${movementSpeech(row.movement)}`;
  return `<a class="row" href="${escapeHtml(root)}${animePath(row.id)}" data-id="${row.id}" aria-label="${escapeHtml(spoken)}">` +
    `<span class="num">${row.number === null ? "n/a" : `#${formatNumber(row.number)}`}</span>` +
    `<span class="anime"><span class="cover">${cover}</span>` +
    `<span class="titles"><span class="t">${main}</span>${sub}</span></span>` +
    `<span class="score">${row.mean === null ? "n/a" : row.mean.toFixed(2)}</span>` +
    `<span class="members">${formatMembers(row.members)}</span>` +
    `<span class="${moveClass(row.movement)}">${escapeHtml(movementLabel(row.movement))}</span>` +
    `</a>`;
}

/** Rows as list items, where cls is the entrance animation, each row step ms after the one above up to row cap. */
export function rowsHtml(rows: ListRow[], q: string, { cls, step, cap }: { cls: string; step: number; cap: number }, root = "./"): string {
  return rows.map((r, i) =>
    `<li class="${cls}" style="animation-delay:${cls ? Math.min(i, cap) * step : 0}ms">${rowHtml(r, q, root)}</li>`).join("");
}

export type ListParam = "top" | "popular";
export const LIST_NAMES: Record<ListParam, string> = { top: "Top Rated", popular: "Most Popular" };
/** Each list's own address, relative to the site's root. */
export const listPath = (list: ListParam) => (list === "popular" ? "popular/" : "");
export const pageTitle = (list: ListParam) => `${LIST_NAMES[list]} Anime: MyAnimeList's Top 1,000 | Anime Rankings`;
export interface ViewState { list: ListParam; page: number; q: string; anime: number | "bad" | null }

/** Reads the view from the address. Most Popular lives at popular/, and ?list=popular is its older address. */
export function parseState(search: string, hash: string, path = ""): ViewState {
  const p = new URLSearchParams(search);
  const list: ListParam = p.get("list") === "popular" || /\/popular\/(index\.html)?$/.test(path) ? "popular" : "top";
  const rawPage = p.get("page") ?? "";
  const page = /^\d+$/.test(rawPage) && Number(rawPage) >= 1 ? Number(rawPage) : 1;
  const q = (p.get("q") ?? "").trim();
  let anime: ViewState["anime"] = null;
  if (hash.startsWith("#anime-")) {
    const id = hash.slice("#anime-".length);
    anime = /^\d+$/.test(id) ? Number(id) : "bad";
  }
  return { list, page, q, anime };
}

/** The address for a view, relative to the site's root, with defaults left out. */
export function stateToUrl(v: ViewState): string {
  const p = new URLSearchParams();
  if (v.page !== 1) p.set("page", String(v.page));
  if (v.q !== "") p.set("q", v.q);
  const hash = v.anime === null ? "" : `#anime-${v.anime}`;
  return `${listPath(v.list)}${p.size ? `?${p}` : ""}${hash}`;
}

export const PER_PAGE = 100;

/** A page button's name for screen readers. Search results sit at their own ranks, so only the whole list gets a range. */
export const pageLabel = (n: number, q: string) =>
  q ? `Page ${n}` : `Page ${n}, #${formatNumber((n - 1) * PER_PAGE + 1)} to #${formatNumber(n * PER_PAGE)}`;

export function pageSlice<T>(rows: T[], page: number): { rows: T[]; page: number; pages: number } {
  const pages = Math.max(1, Math.ceil(rows.length / PER_PAGE));
  const want = Math.floor(page) || 1;
  const p = want >= 1 && want <= pages ? want : 1;
  return { rows: rows.slice((p - 1) * PER_PAGE, p * PER_PAGE), page: p, pages };
}

export function searchRows(rows: ListRow[], q: string): ListRow[] {
  const needle = q.trim().toLowerCase();
  if (!needle) return rows;
  return rows.filter(r => r.title.toLowerCase().includes(needle) || (r.title_en ?? "").toLowerCase().includes(needle));
}

/** Score axis range: fitted to the data within MAL's 1–10, and never narrower than 0.4 for a flat series. */
export function scoreRange(values: Array<number | null>): [number, number] {
  const v = values.filter((x): x is number => x !== null);
  if (v.length === 0) return [1, 10];
  const min = Math.min(...v);
  const max = Math.max(...v);
  if (max - min < 0.3) {
    const mid = (min + max) / 2;
    return [Math.max(1, mid - 0.2), Math.min(10, mid + 0.2)];
  }
  const pad = (max - min) * 0.15;
  return [Math.max(1, min - pad), Math.min(10, max + pad)];
}

/** The owner's setting on the prototype's 1–10 glide scale. */
export const GLIDE = 9;

/** One frame of smoothed scrolling: cover a fixed share of the remaining distance, snapping when within half a pixel. */
export function glideStep(cur: number, target: number, glide = GLIDE): number {
  const share = 0.14 - (glide - 1) * 0.0122;
  const next = cur + (target - cur) * share;
  return Math.abs(target - next) < 0.5 ? target : next;
}
