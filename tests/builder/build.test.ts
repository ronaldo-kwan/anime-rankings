import { test, expect } from "bun:test";
import { mkdtempSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildSiteData, writeSiteData } from "../../src/builder/build";
import { record, snap } from "../helpers/factories";

const dec = snap("2026-12", {
  fetched_at: "2026-12-01T03:17:00Z",
  top_rated: [10, 20], most_popular: [20, 30],
  anime: {
    "10": record({ title: "Ten", rank: 1, popularity: 50, mean: 9.1, members: 1000 }),
    "20": record({ title: "Twenty", rank: 2, popularity: 1, mean: 9.0, members: 5000 }),
    "30": record({ title: "Thirty", rank: 1500, popularity: 2, mean: 7.0, members: 4000 }),
  },
});
const feb = snap("2027-02", {
  fetched_at: "2027-02-01T03:17:00Z",
  top_rated: [20, 10, 40], most_popular: [30, 20],
  anime: {
    "10": record({ title: "Ten", rank: 2, popularity: 51, mean: 9.0, members: 1100 }),
    "20": record({ title: "Twenty", title_en: "20", rank: 1, popularity: 2, mean: 9.2, members: 5100, picture: "p20" }),
    "30": record({ title: "Thirty renamed", rank: 1400, popularity: 1, mean: 7.1, members: 4500 }),
    "40": record({ title: "Forty", rank: 3, popularity: 900, mean: 8.9, members: 300 }),
  },
  missing: {},
});

test("first month → none for every row, compared_to null", () => {
  const d = buildSiteData([dec]);
  expect(d.topRated!.compared_to).toBeNull();
  expect(d.topRated!.rows.every(r => r.movement.kind === "none")).toBe(true);
});

test("rows keep list order and use MAL's number", () => {
  const d = buildSiteData([dec, feb]);
  expect(d.topRated!.rows.map(r => [r.id, r.number])).toEqual([[20, 1], [10, 2], [40, 3]]);
  expect(d.mostPopular!.rows.map(r => [r.id, r.number])).toEqual([[30, 1], [20, 2]]);
  expect(d.topRated!.rows[0]).toMatchObject({ title: "Twenty", title_en: "20", picture: "p20", mean: 9.2, members: 5100 });
});

test("compares against latest earlier snapshot across a missed month", () => {
  const d = buildSiteData([dec, feb]);
  expect(d.topRated!.month).toBe("2027-02");
  expect(d.topRated!.compared_to).toBe("2026-12");
  const m = Object.fromEntries(d.topRated!.rows.map(r => [r.id, r.movement]));
  expect(m[20]).toEqual({ kind: "up", by: 1, from: 2, wasOnList: true });
  expect(m[10]).toEqual({ kind: "down", by: 1, from: 1, wasOnList: true });
  expect(m[40]).toEqual({ kind: "new" });
  expect(d.mostPopular!.rows[0]!.movement).toEqual({ kind: "up", by: 1, from: 2, wasOnList: true });
});

test("series fills missed months and missing months with nulls", () => {
  const jan = snap("2027-01", { top_rated: [10], most_popular: [], anime: { "10": record({ rank: 1 }) }, missing: { "30": "error:503" } });
  const d = buildSiteData([dec, jan, feb]);
  const s30 = d.anime.get(30)!.series;
  expect(s30.map(p => p.month)).toEqual(["2026-12", "2027-01", "2027-02"]);
  expect(s30[1]).toEqual({ month: "2027-01", rank: null, popularity: null, mean: null, members: null });
  const gap = buildSiteData([dec, feb]).anime.get(10)!.series;
  expect(gap.map(p => p.month)).toEqual(["2026-12", "2027-01", "2027-02"]);
  expect(gap[1]!.rank).toBeNull();
  expect(buildSiteData([dec, feb]).anime.get(40)!.series[0]!.members).toBeNull();
});

test("latest is the last month with a record", () => {
  const mar = snap("2027-03", { top_rated: [20], most_popular: [20], anime: { "20": record() }, missing: { "30": "not_found" } });
  const d = buildSiteData([dec, feb, mar]);
  const a = d.anime.get(30)!;
  expect(a.latest.month).toBe("2027-02");
  expect(a.latest.popularity).toBe(1);
  expect(a.title).toBe("Thirty renamed");
});

test("no snapshots → meta month null, no lists", () => {
  const d = buildSiteData([]);
  expect(d.meta).toEqual({ month: null, fetched_at: null });
  expect(d.topRated).toBeNull();
  expect(d.mostPopular).toBeNull();
  expect(d.anime.size).toBe(0);
});

test("old list with 999 ids after removal builds fine", () => {
  const old = snap("2026-12", { top_rated: Array.from({ length: 999 }, (_, i) => i + 1), anime: {} });
  for (let i = 1; i <= 999; i++) old.anime[i] = record({ rank: i });
  expect(buildSiteData([old]).topRated!.rows).toHaveLength(999);
});

test("writeSiteData writes the expected files", () => {
  const out = mkdtempSync(join(tmpdir(), "mal-site-"));
  writeSiteData(buildSiteData([dec, feb]), out);
  expect(JSON.parse(readFileSync(join(out, "meta.json"), "utf8"))).toEqual({ month: "2027-02", fetched_at: "2027-02-01T03:17:00Z" });
  expect(JSON.parse(readFileSync(join(out, "top-rated.json"), "utf8")).rows).toHaveLength(3);
  expect(existsSync(join(out, "most-popular.json"))).toBe(true);
  expect(JSON.parse(readFileSync(join(out, "anime/40.json"), "utf8")).title).toBe("Forty");
  const empty = mkdtempSync(join(tmpdir(), "mal-site-"));
  writeSiteData(buildSiteData([]), empty);
  expect(existsSync(join(empty, "meta.json"))).toBe(true);
  expect(existsSync(join(empty, "top-rated.json"))).toBe(false);
});
