import { test, expect } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { animeSummary, renderAnimePage } from "../../src/builder/anime-page";
import { buildSiteData } from "../../src/builder/build";
import { SITE_URL } from "../../src/builder/page";
import { record, snap } from "../helpers/factories";

const template = readFileSync(join(import.meta.dir, "../../site/anime.html"), "utf8");
const nasty = `</script><b>"Tom & Co"`;
const frieren = { title: "Sousou no Frieren", title_en: "Frieren: Beyond Journey's End", picture: "https://cdn.example/f.jpg" };
const data = buildSiteData([
  snap("2026-12", {
    top_rated: [1, 5, 3], most_popular: [3, 5],
    anime: {
      "1": record({ title: "First", rank: 1 }), "3": record({ title: nasty, rank: 3, popularity: 1 }),
      "5": record({ ...frieren, rank: 4, popularity: 96, mean: 9.2, members: 1500000 }), "9": record({ title: "Gone", rank: 1204, popularity: 1300 }),
    },
  }),
  snap("2027-02", {
    top_rated: [1, 5, 3], most_popular: [3, 5],
    anime: {
      "1": record({ title: "First", rank: 1 }), "3": record({ title: nasty, rank: 3, popularity: 1 }),
      "5": record({ ...frieren, rank: 2, popularity: 95, mean: 9.24, members: 1558952 }), "9": record({ title: "Gone", rank: null, popularity: 1301, mean: null }),
    },
  }),
]);
const page = (id: number) => renderAnimePage(template, data.anime.get(id)!, data);
const json = (html: string, attr: string) => JSON.parse(html.match(new RegExp(`<script type="application/${attr}[^>]*>([\\s\\S]*?)</script>`))![1]!);

test("an anime's page has its own title, description, address and share picture", () => {
  const html = page(5);
  expect(html).toContain("<title>Sousou no Frieren (Frieren: Beyond Journey&#39;s End): MyAnimeList rank and score history</title>");
  expect(html).toContain(`<link rel="canonical" href="${SITE_URL}anime/5/">`);
  expect(html).toContain(`property="og:image" content="https://cdn.example/f.jpg"`);
  expect(html).toMatch(/<h1[^>]*>Sousou no Frieren<\/h1>/);
  expect(html).toContain(`href="https://myanimelist.net/anime/5"`);
  expect(html).toContain(`href="../../style.css"`);
});

test("the summary states the latest numbers and how far the anime has moved", () => {
  expect(animeSummary(data.anime.get(5)!)).toBe(
    "In February 2027, Sousou no Frieren was #2 in Top Rated and #95 in Most Popular on MyAnimeList, with a score of 9.24 and 1,558,952 members. " +
    "Since December 2026 it has gone from #4 to #2 in Top Rated.");
});

test("the summary leaves out numbers MyAnimeList doesn't give", () => {
  expect(animeSummary(data.anime.get(9)!)).toBe("In February 2027, Gone was #1,301 in Most Popular on MyAnimeList, with 100,000 members.");
});

test("the month table is newest first and shows a missed month as n/a", () => {
  const rows = [...page(5).matchAll(/<tr><th scope="row">([^<]*)<\/th>(.*?)<\/tr>/g)].map((m) => [m[1], ...[...m[2]!.matchAll(/<td>([^<]*)<\/td>/g)].map((c) => c[1])]);
  expect(rows).toEqual([
    ["Feb 2027", "#2", "#95", "9.24", "1,558,952"],
    ["Jan 2027", "n/a", "n/a", "n/a", "n/a"],
    ["Dec 2026", "#4", "#96", "9.20", "1,500,000"],
  ]);
});

test("the page links to the anime above and below it in its list", () => {
  expect(page(5)).toMatch(/href="\.\.\/1\/"[\s\S]*First[\s\S]*href="\.\.\/3\/"/);
  expect(page(1)).not.toContain(`rel="prev"`);
  expect(page(9)).not.toMatch(/rel="(prev|next)"/);
});

test("the page carries the data its charts need, and MAL's text can't break out of the HTML", () => {
  expect(json(page(5), "json").series.map((p: { rank: number | null }) => p.rank)).toEqual([4, null, 2]);
  const html = page(3);
  expect(html).not.toContain("</script><b>");
  expect(html).not.toMatch(/\{\{\w+\}\}/);
  expect(json(html, "json").title).toBe(nasty);
  expect(json(html, "ld\\+json").about.name).toBe(nasty);
});

/** Runs the page's own arrival script as if the visitor came to anime `id` from `from`, where turn is what the last click stored. */
function arrive(id: number, from: string, turn: string | null = null, transition: object | null = {}) {
  const html = page(id);
  const attr = (n: string) => html.match(new RegExp(`<html[^>]* data-${n}="(\\d*)"`))?.[1];
  const dataset: Record<string, string | undefined> = { prev: attr("prev"), next: attr("next"), dir: "left over" };
  const classes = new Set<string>();
  let handler: (e: object) => void = () => { throw new Error("no pagereveal handler"); };
  const script = html.slice(0, html.indexOf("</head>")).match(/<script>([\s\S]*?)<\/script>/)![1]!;
  new Function("addEventListener", "document", "window", "location", "sessionStorage", script)(
    (type: string, f: typeof handler) => { if (type === "pagereveal") handler = f; },
    { documentElement: { dataset, classList: { add: (c: string) => classes.add(c) } }, referrer: from },
    { navigation: { activation: { from: { url: from } } } },
    new URL(`${SITE_URL}anime/${id}/`),
    { getItem: () => turn, removeItem() {} },
  );
  handler({ viewTransition: transition });
  return { dir: dataset.dir, arrived: classes.has("arrived") };
}

test("moving between neighbours slides the way they sit in the list, Back and Forward included", () => {
  expect(arrive(5, `${SITE_URL}anime/1/`)).toEqual({ dir: "next", arrived: true });
  expect(arrive(5, `${SITE_URL}anime/3/`)).toEqual({ dir: "prev", arrived: true });
  expect(arrive(1, SITE_URL)).toEqual({ dir: undefined, arrived: true });
});

test("a clicked next or previous link decides the way when the two pages follow different lists", () => {
  expect(arrive(9, `${SITE_URL}anime/3/`, `next ${SITE_URL}anime/9/`).dir).toBe("next");
  expect(arrive(9, `${SITE_URL}anime/3/`, `next ${SITE_URL}anime/1/`).dir).toBeUndefined(); // left from another click
});

test("without a transition (reduced motion, or a page opened directly) the page enters as usual", () => {
  expect(arrive(5, `${SITE_URL}anime/1/`, null, null)).toEqual({ dir: undefined, arrived: false });
});
