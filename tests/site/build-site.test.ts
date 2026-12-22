import { test, expect } from "bun:test";
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildSite } from "../../scripts/build-site";
import { createFsStore } from "../../src/store";
import { record, snap } from "../helpers/factories";

function stubRoot() {
  const root = mkdtempSync(join(tmpdir(), "mal-build-"));
  mkdirSync(join(root, "site/src"), { recursive: true });
  mkdirSync(join(root, "site/fonts"), { recursive: true });
  writeFileSync(join(root, "site/index.html"), "<!doctype html><title>x</title>");
  writeFileSync(join(root, "site/anime.html"), "<!doctype html><title>{{title}}</title>");
  writeFileSync(join(root, "site/src/anime.ts"), "console.log(2);");
  writeFileSync(join(root, "site/style.css"), "body{}");
  writeFileSync(join(root, "site/fonts/LICENSE"), "Apache");
  mkdirSync(join(root, "site/public"), { recursive: true });
  writeFileSync(join(root, "site/public/favicon.svg"), "<svg/>");
  writeFileSync(join(root, "site/public/og.jpg"), "jpg");
  writeFileSync(join(root, "site/src/app.ts"), "export const x: number = 1; console.log(x);");
  return root;
}

test("buildSite produces the page, assets, fonts and data from two snapshots", async () => {
  const root = stubRoot();
  const store = createFsStore(root);
  store.writeSnapshot(snap("2026-12", { top_rated: [1], most_popular: [1], anime: { "1": record() } }));
  store.writeSnapshot(snap("2027-01", { top_rated: [1, 2], most_popular: [2], anime: { "1": record(), "2": record() } }));
  const out = join(root, "dist");
  await buildSite(root, out);
  for (const f of ["index.html", "style.css", "fonts/LICENSE", "favicon.svg", "og.jpg", "assets/app.js",
    "data/meta.json", "data/top-rated.json", "data/most-popular.json", "data/anime/1.json", "data/anime/2.json",
    "assets/anime.js", "anime/1/index.html", "anime/2/index.html"]) {
    expect(existsSync(join(out, f))).toBe(true);
  }
  expect(readFileSync(join(out, "assets/app.js"), "utf8")).not.toContain(": number");
  // The site has no outside runtime dependencies: no uPlot stylesheet or code ships with it.
  expect(existsSync(join(out, "assets/uPlot.min.css"))).toBe(false);
  expect(readFileSync(join(out, "assets/app.js"), "utf8")).not.toMatch(/uplot/i);
});

test("buildSite with no snapshots writes meta with month null", async () => {
  const root = stubRoot();
  const out = join(root, "dist");
  await buildSite(root, out);
  expect(JSON.parse(readFileSync(join(out, "data/meta.json"), "utf8")).month).toBeNull();
});

test("buildSite clears files left from an earlier build", async () => {
  const root = stubRoot();
  const out = join(root, "dist");
  mkdirSync(join(out, "data/anime"), { recursive: true });
  writeFileSync(join(out, "data/anime/999.json"), "{}");
  await buildSite(root, out);
  expect(existsSync(join(out, "data/anime/999.json"))).toBe(false);
});

test("the built site has a page for each list, the sitemap, and working icon and share-card links", async () => {
  const root = stubRoot();
  const site = join(import.meta.dir, "../../site");
  writeFileSync(join(root, "site/index.html"), readFileSync(join(site, "index.html"), "utf8"));
  createFsStore(root).writeSnapshot(snap("2026-12", { top_rated: [1], most_popular: [1], anime: { "1": record() } }));
  const out = join(root, "dist");
  await buildSite(root, out);
  const html = readFileSync(join(out, "index.html"), "utf8");
  expect(html).toContain(`<link rel="icon" href="./favicon.svg" type="image/svg+xml">`);
  for (const tag of [`property="og:title"`, `property="og:description"`, `property="og:url" content="https://ronaldo-kwan.github.io/anime-rankings/"`,
    `property="og:image" content="https://ronaldo-kwan.github.io/anime-rankings/og.jpg"`, `name="twitter:card" content="summary_large_image"`]) {
    expect(html).toContain(tag);
  }
  expect(readFileSync(join(out, "popular/index.html"), "utf8")).toContain("Most Popular Anime");
  expect(readFileSync(join(out, "sitemap.xml"), "utf8")).toContain("<urlset");
  expect(existsSync(join(site, "public/favicon.svg"))).toBe(true);
  expect(existsSync(join(site, "public/og.jpg"))).toBe(true);
});
