import { test, expect } from "bun:test";
import {
  escapeHtml, displayTitles, movementLabel, monthLabel, formatMembers, formatNumber, dataUrl, rowHtml, staleLabel,
  parseState, stateToUrl, updatedLabel, pageSlice, searchRows, splitMatch, glideStep, GLIDE, PER_PAGE, scoreRange, movementSpeech, pageLabel,
} from "../../site/src/lib";
import type { ListRow } from "../../src/builder/build";

const row: ListRow = {
  id: 5114, number: 2, title: "Fullmetal Alchemist: Brotherhood", title_en: "FMA: Brotherhood",
  picture: "https://cdn.example/5114.jpg", mean: 9.1, members: 3400000, movement: { kind: "up", by: 1, from: 3, wasOnList: true },
};

test("escapeHtml escapes the five characters", () => {
  expect(escapeHtml(`<a href="x">'&'</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;");
});

test("rowHtml escapes titles", () => {
  const html = rowHtml({ ...row, title: `<script>alert(1)</script> & "x"` });
  expect(html).not.toContain("<script>");
  expect(html).toContain("&lt;script&gt;");
});

test("rowHtml marks the match and still escapes", () => {
  const html = rowHtml({ ...row, title: `Gin<tama>` }, "gin");
  expect(html).toContain(`<mark class="hit">Gin</mark>&lt;tama&gt;`);
});

test("rowHtml marks the English title when only it matches", () => {
  const html = rowHtml(row, "fma");
  expect(html).toContain(`<mark class="hit">FMA</mark>: Brotherhood`);
  expect(html).not.toContain(`<mark class="hit">F</mark>`);
});

test("rowHtml links to the anime and shows the numbers", () => {
  const html = rowHtml(row);
  expect(html).toContain(`href="./anime/5114/"`);
  expect(rowHtml(row, "", "../")).toContain(`href="../anime/5114/"`);
  expect(html).toContain("#2");
  expect(html).toContain("9.10");
  expect(html).toContain("3.4M");
  expect(html).toContain("▲1");
  expect(html).toContain(`loading="lazy"`);
});

test("rowHtml has no img when picture is null", () => {
  const html = rowHtml({ ...row, picture: null });
  expect(html).not.toContain("<img");
  expect(html).not.toContain("null");
});

test("displayTitles hides empty or identical English title", () => {
  expect(displayTitles("A", "B")).toEqual({ main: "A", sub: "B" });
  expect(displayTitles("A", "A")).toEqual({ main: "A", sub: null });
  expect(displayTitles("A", " ")).toEqual({ main: "A", sub: null });
  expect(displayTitles("A", null)).toEqual({ main: "A", sub: null });
});

test("movementLabel covers every kind", () => {
  expect(movementLabel({ kind: "none" })).toBe("n/a");
  expect(movementLabel({ kind: "new" })).toBe("NEW");
  expect(movementLabel({ kind: "new_to_list" })).toBe("NEW to list");
  expect(movementLabel({ kind: "same" })).toBe("=");
  expect(movementLabel({ kind: "up", by: 2, from: 5, wasOnList: true })).toBe("▲2");
  expect(movementLabel({ kind: "up", by: 240, from: 1240, wasOnList: false })).toBe("▲ from #1,240");
  expect(movementLabel({ kind: "down", by: 3, from: 1, wasOnList: true })).toBe("▼3");
  expect(movementLabel({ kind: "down", by: 3, from: 1001, wasOnList: false })).toBe("▼ from #1,001");
});

test("monthLabel, formatMembers, formatNumber, dataUrl, staleLabel", () => {
  expect(monthLabel("2026-12")).toBe("Dec 2026");
  expect(monthLabel("2027-01")).toBe("Jan 2027");
  expect(formatMembers(3400000)).toBe("3.4M");
  expect(formatMembers(1210000)).toBe("1.21M");
  expect(formatMembers(12500)).toBe("12.5K");
  expect(formatMembers(999960)).toBe("1M");
  expect(formatMembers(950)).toBe("950");
  expect(formatMembers(null)).toBe("n/a");
  expect(formatNumber(1240)).toBe("1,240");
  expect(dataUrl("data/top-rated.json", "2027-01-01T03:17:00Z")).toBe("data/top-rated.json?v=2027-01-01T03%3A17%3A00Z");
  expect(staleLabel("2026-11", "2026-12")).toBe("As of Nov 2026");
  expect(staleLabel("2026-12", "2026-12")).toBeNull();
});

test("parseState reads list, page, q and the anime hash", () => {
  expect(parseState("?list=popular&page=3&q=%20gin%20", "#anime-5114")).toEqual({ list: "popular", page: 3, q: "gin", anime: 5114 });
  expect(parseState("?list=nope&page=abc", "")).toEqual({ list: "top", page: 1, q: "", anime: null });
  expect(parseState("?page=0", "").page).toBe(1);
  expect(parseState("", "#anime-12a").anime).toBe("bad");
  expect(parseState("", "#anime-").anime).toBe("bad");
  expect(parseState("", "#other").anime).toBe(null);
});

test("parseState takes the list from the address, and still reads old ?list=popular links", () => {
  expect(parseState("", "", "/anime-rankings/popular/").list).toBe("popular");
  expect(parseState("?page=2", "", "/anime-rankings/").list).toBe("top");
  expect(parseState("?list=popular", "", "/anime-rankings/").list).toBe("popular");
});

test("stateToUrl omits defaults and round-trips", () => {
  expect(stateToUrl({ list: "top", page: 1, q: "", anime: null })).toBe("");
  expect(stateToUrl({ list: "popular", page: 1, q: "", anime: null })).toBe("popular/");
  expect(stateToUrl({ list: "top", page: 1, q: "", anime: 5 })).toBe("#anime-5");
  const v = { list: "popular" as const, page: 3, q: "gin & tonic", anime: 5114 };
  const url = stateToUrl(v);
  expect(url).toBe("popular/?page=3&q=gin+%26+tonic#anime-5114");
  const u = new URL(url, "https://example.com/anime-rankings/");
  expect(parseState(u.search, u.hash, u.pathname)).toEqual(v);
});

test("updatedLabel shows the day the data was fetched", () => {
  expect(updatedLabel("2026-12-20T03:17:00Z")).toBe("Updated 20 Dec 2026");
});

test("pageSlice splits 1,000 rows into 10 pages, and an out-of-range page means page 1", () => {
  const rows = Array.from({ length: 1000 }, (_, i) => i + 1);
  const p3 = pageSlice(rows, 3);
  expect(p3).toMatchObject({ page: 3, pages: 10 });
  expect(p3.rows[0]).toBe(201);
  expect(p3.rows).toHaveLength(PER_PAGE);
  expect(pageSlice(rows, 11).page).toBe(1);
  expect(pageSlice(rows, 99).rows[0]).toBe(1);
  expect(pageSlice(rows, 0).page).toBe(1);
  expect(pageSlice([], 4)).toEqual({ rows: [], page: 1, pages: 1 });
  expect(pageSlice(rows.slice(0, 150), 2)).toMatchObject({ page: 2, pages: 2 });
  expect(pageSlice(rows.slice(0, 150), 2).rows).toHaveLength(50);
});

test("searchRows matches main or English title, any case, keeps order", () => {
  const rows = [
    { ...row, id: 1, title: "Gintama", title_en: null },
    { ...row, id: 2, title: "Kaguya-sama wa Kokurasetai", title_en: "Kaguya-sama: Love is War" },
    { ...row, id: 3, title: "Gintama'", title_en: "Gintama Season 2" },
  ];
  expect(searchRows(rows, "gin").map(r => r.id)).toEqual([1, 3]);
  expect(searchRows(rows, "LOVE IS WAR").map(r => r.id)).toEqual([2]);
  expect(searchRows(rows, "  ").map(r => r.id)).toEqual([1, 2, 3]);
  expect(searchRows(rows, "zzz")).toEqual([]);
});

test("splitMatch", () => {
  expect(splitMatch("Gintama", "TAMA")).toEqual(["Gin", "tama", ""]);
  expect(splitMatch("Gintama", "x")).toEqual(["Gintama", "", ""]);
  expect(splitMatch("Gintama", "")).toEqual(["Gintama", "", ""]);
});

test("glideStep eases toward the target and snaps", () => {
  expect(GLIDE).toBe(9);
  expect(glideStep(0, 400)).toBeCloseTo(16.96, 2);
  expect(glideStep(399.6, 400)).toBe(400);
  expect(glideStep(400, 0)).toBeCloseTo(383.04, 2);
  expect(glideStep(0, 400, 1)).toBeCloseTo(56, 5);
});

test("scoreRange fits the data within 1–10 and never collapses a flat series", () => {
  const [a, b] = scoreRange([8.5, 8.5, null]);
  expect(a).toBeCloseTo(8.3, 5); expect(b).toBeCloseTo(8.7, 5);
  const [c, d] = scoreRange([7, 9]);
  expect(c).toBeCloseTo(6.7, 5); expect(d).toBeCloseTo(9.3, 5);
  expect(scoreRange([null, null])).toEqual([1, 10]);
  const [e, f] = scoreRange([9.95]);
  expect(f).toBe(10); expect(e).toBeCloseTo(9.75, 5);
});

test("movementSpeech reads movement as words", () => {
  expect(movementSpeech({ kind: "none" })).toBe("no earlier month to compare");
  expect(movementSpeech({ kind: "new" })).toBe("new this month");
  expect(movementSpeech({ kind: "new_to_list" })).toBe("new to this list");
  expect(movementSpeech({ kind: "same" })).toBe("unchanged since last month");
  expect(movementSpeech({ kind: "up", by: 3, from: 5, wasOnList: true })).toBe("up 3 places since last month");
  expect(movementSpeech({ kind: "down", by: 1, from: 2, wasOnList: true })).toBe("down 1 place since last month");
  expect(movementSpeech({ kind: "up", by: 300, from: 1204, wasOnList: false })).toBe("up from #1,204 last month");
});

test("rowHtml gives screen readers one labelled sentence per row", () => {
  const html = rowHtml({ ...row, title: `A & "B"` });
  expect(html).toContain(`aria-label="#2, A &amp; &quot;B&quot;, FMA: Brotherhood. Score 9.10, 3.4M members, up 1 place since last month"`);
  expect(rowHtml({ ...row, mean: null, title_en: null })).toContain(`aria-label="#2, Fullmetal Alchemist: Brotherhood. No score, 3.4M members, up 1 place since last month"`);
});

test("rowHtml shows n/a for a missing rank or score", () => {
  const html = rowHtml({ ...row, number: null, mean: null });
  expect(html).toContain(`<span class="num">n/a</span>`);
  expect(html).toContain(`<span class="score">n/a</span>`);
});

test("splitMatch marks the right letters after a character that grows in lower case", () => {
  expect(splitMatch("İstanbul Anime", "anime")).toEqual(["İstanbul ", "Anime", ""]);
  expect(splitMatch("Fate/stay (TV) [2006]", "(tv) [")).toEqual(["Fate/stay ", "(TV) [", "2006]"]);
});

test("pageLabel gives the ranks a page covers, but not for search results, whose positions aren't ranks", () => {
  expect(pageLabel(3, "")).toBe("Page 3, #201 to #300");
  expect(pageLabel(10, "")).toBe("Page 10, #901 to #1,000");
  expect(pageLabel(3, "no")).toBe("Page 3");
});

test("parseState knows Most Popular by its file name too", () => {
  expect(parseState("", "", "/anime-rankings/popular/index.html").list).toBe("popular");
  expect(parseState("", "", "/anime-rankings/index.html").list).toBe("top");
});
