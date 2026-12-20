import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { latestBefore, monthsBetween } from "../store";
import type { AnimeRecord, ListKind, Snapshot } from "../types";
import { computeMovement, numberField, type Movement } from "./movement";

export interface Meta { month: string | null; fetched_at: string | null }
export interface ListRow {
  id: number; number: number | null; title: string; title_en: string | null; picture: string | null;
  mean: number | null; members: number | null; movement: Movement;
}
export interface ListPage { month: string; compared_to: string | null; rows: ListRow[] }
export interface SeriesPoint { month: string; rank: number | null; popularity: number | null; mean: number | null; members: number | null }
export interface AnimeDetail {
  id: number; title: string; title_en: string | null; picture: string | null;
  latest: SeriesPoint; series: SeriesPoint[];
}
export interface SiteData { meta: Meta; topRated: ListPage | null; mostPopular: ListPage | null; anime: Map<number, AnimeDetail> }

const point = (month: string, r: AnimeRecord | undefined): SeriesPoint => ({
  month, rank: r?.rank ?? null, popularity: r?.popularity ?? null, mean: r?.mean ?? null, members: r?.members ?? null,
});

function listPage(list: ListKind, latest: Snapshot, prev: Snapshot | null, trackedBefore: Set<number>): ListPage {
  const field = numberField(list);
  const rows: ListRow[] = [];
  for (const id of latest[list]) {
    const r = latest.anime[id];
    if (!r) continue;
    rows.push({
      id, number: r[field], title: r.title, title_en: r.title_en, picture: r.picture, mean: r.mean, members: r.members,
      movement: computeMovement(id, list, latest, prev, trackedBefore),
    });
  }
  return { month: latest.month, compared_to: prev?.month ?? null, rows };
}

/** Turns all snapshots into what the site shows: the latest lists with movement, and every anime's monthly series. */
export function buildSiteData(snapshots: Snapshot[]): SiteData {
  const all = [...snapshots].sort((a, b) => a.month.localeCompare(b.month));
  const latest = all.at(-1);
  if (!latest) return { meta: { month: null, fetched_at: null }, topRated: null, mostPopular: null, anime: new Map() };
  const first = all[0]!;
  const prev = latestBefore(all, latest.month);

  const trackedBefore = new Set<number>();
  for (const s of all) {
    if (s.month >= latest.month) continue;
    for (const id of Object.keys(s.anime)) trackedBefore.add(Number(id));
    for (const id of Object.keys(s.missing)) trackedBefore.add(Number(id));
  }

  const byMonth = new Map(all.map(s => [s.month, s]));
  const months = monthsBetween(first.month, latest.month);
  const ids = new Set<number>();
  for (const s of all) for (const id of Object.keys(s.anime)) ids.add(Number(id));

  const anime = new Map<number, AnimeDetail>();
  for (const id of ids) {
    const series = months.map(m => point(m, byMonth.get(m)?.anime[id]));
    let last: { month: string; r: AnimeRecord } | null = null;
    for (const s of all) {
      const r = s.anime[id];
      if (r) last = { month: s.month, r };
    }
    if (!last) continue;
    anime.set(id, {
      id, title: last.r.title, title_en: last.r.title_en, picture: last.r.picture,
      latest: point(last.month, last.r), series,
    });
  }

  return {
    meta: { month: latest.month, fetched_at: latest.fetched_at },
    topRated: listPage("top_rated", latest, prev, trackedBefore),
    mostPopular: listPage("most_popular", latest, prev, trackedBefore),
    anime,
  };
}

const writeJson = (path: string, v: unknown) => writeFileSync(path, JSON.stringify(v));

export function writeSiteData(d: SiteData, outDir: string): void {
  mkdirSync(join(outDir, "anime"), { recursive: true });
  writeJson(join(outDir, "meta.json"), d.meta);
  if (d.topRated) writeJson(join(outDir, "top-rated.json"), d.topRated);
  if (d.mostPopular) writeJson(join(outDir, "most-popular.json"), d.mostPopular);
  for (const [id, a] of d.anime) writeJson(join(outDir, "anime", `${id}.json`), a);
}
