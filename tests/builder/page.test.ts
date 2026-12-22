import { test, expect } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildSiteData } from "../../src/builder/build";
import { renderPage, sitemap, SITE_URL } from "../../src/builder/page";
import { record, snap } from "../helpers/factories";

const template = readFileSync(join(import.meta.dir, "../../site/index.html"), "utf8");
const ids = Array.from({ length: 150 }, (_, i) => i + 1);
const anime = Object.fromEntries(ids.map((id) => [String(id), record({ title: `Show ${id}`, rank: id, popularity: 151 - id })]));
anime["1"] = record({ title: `</script><b>"Tom & Co"`, title_en: "Tom", rank: 1, popularity: 150 });
const data = buildSiteData([snap("2026-12", { top_rated: ids, most_popular: [...ids].reverse(), anime })]);
const top = renderPage(template, "top", data);
const popular = renderPage(template, "popular", data);
const rowIds = (html: string) => [...html.matchAll(/<a class="row"[^>]* data-id="(\d+)"/g)].map((m) => Number(m[1]));
const jsonLd = (html: string) => JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)![1]!);

test("each page's HTML already holds the first 100 rows of its own list", () => {
  expect(rowIds(top)).toEqual(ids.slice(0, 100));
  expect(rowIds(popular)).toEqual([...ids].reverse().slice(0, 100));
});

test("no placeholder is left in a page, and MAL's text is escaped everywhere", () => {
  for (const html of [top, popular, renderPage(template, "top", buildSiteData([]))]) expect(html).not.toMatch(/\{\{\w+\}\}/);
  expect(top).not.toContain("</script><b>");
  expect(jsonLd(top).mainEntity.itemListElement[0].name).toBe(`</script><b>"Tom & Co"`);
});

test("each page has its own title, description, heading and canonical address", () => {
  expect(top).toContain("<title>Top Rated Anime: MyAnimeList&#39;s Top 1,000 | Anime Rankings</title>");
  expect(popular).toContain("<title>Most Popular Anime: MyAnimeList&#39;s Top 1,000 | Anime Rankings</title>");
  expect(top).toContain(`<link rel="canonical" href="${SITE_URL}">`);
  expect(popular).toContain(`<link rel="canonical" href="${SITE_URL}popular/">`);
  expect(top).toContain(`property="og:url" content="${SITE_URL}"`);
  expect(popular).toContain(`property="og:url" content="${SITE_URL}popular/"`);
  expect(popular).toMatch(/<h1[^>]*>.*Most Popular.*<span class="sr"> anime<\/span><\/h1>/);
  const description = popular.match(/<meta name="description" content="([^"]*)"/)![1]!;
  expect(description).toContain("December 2026");
  expect(description).toContain("Show 150");
  expect(description.length).toBeLessThanOrEqual(170);
});

test("the two pages link to each other, and the popular page finds its files one level up", () => {
  expect(top).toContain(`<a class="swbtn" href="./popular/" data-list="popular">`);
  expect(top).toContain(`<a class="swbtn" href="./" data-list="top" aria-current="page">`);
  expect(popular).toContain(`<a class="swbtn" href="../" data-list="top">`);
  expect(popular).toContain(`href="../style.css"`);
  expect(popular).toContain(`src="../assets/app.js"`);
  expect(popular).toContain(`data-root="../" data-list="popular"`);
});

test("before the first snapshot the page has no rows and makes no claims about a month", () => {
  const html = renderPage(template, "top", buildSiteData([]));
  expect(rowIds(html)).toEqual([]);
  expect(html).toContain(`data-fetched=""`);
  expect(html).not.toContain("null");
});

test("the sitemap lists both pages with the date the data was fetched", () => {
  const xml = sitemap(data);
  expect(xml).toContain(`<loc>${SITE_URL}</loc><lastmod>2026-12-01</lastmod>`);
  expect(xml).toContain(`<loc>${SITE_URL}popular/</loc><lastmod>2026-12-01</lastmod>`);
  expect(sitemap(buildSiteData([]))).not.toContain("lastmod");
});

test("the sitemap lists every anime's page, and the lists link to them", () => {
  expect(sitemap(data).match(/<loc>[^<]*\/anime\/\d+\/<\/loc>/g)).toHaveLength(150);
  expect(top).toContain(`href="./anime/1/"`);
  expect(popular).toContain(`href="../anime/150/"`);
});

test("the home page keeps Google's verification tag, which Search Console needs to stay verified", () => {
  expect(top).toMatch(/<head>[\s\S]*<meta name="google-site-verification" content="[\w-]{43}">[\s\S]*<\/head>/);
});
