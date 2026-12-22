// Fills the page template for each list at build time, so search engines, link previews and visitors on slow
// connections get the current titles without waiting for JavaScript. The script then takes over the same rows.
import {
  animePath, escapeHtml, formatNumber, LIST_NAMES, listPath, monthLabel, pageTitle, PER_PAGE, rowsHtml, updatedLabel, type ListParam,
} from "../../site/src/lib";
import type { ListPage, SiteData } from "./build";

export const SITE_URL = "https://ronaldo-kwan.github.io/anime-rankings/";
export const LISTS: ListParam[] = ["top", "popular"];

const pageOf = (list: ListParam, d: SiteData): ListPage | null => (list === "top" ? d.topRated : d.mostPopular);
export const longMonth = (month: string) =>
  new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });

/** JSON for a script element: a title can't close the element. */
export const scriptJson = (v: unknown) => JSON.stringify(v).replace(/</g, "\\u003c");

/** Puts values into a template's {{placeholders}}; one the build doesn't know is an error. */
export function fill(template: string, file: string, values: Record<string, string>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => {
    const v = values[key];
    if (v === undefined) throw new Error(`${file} uses {{${key}}}, which the build doesn't know`);
    return v;
  });
}

/** What a search result shows under the title: about 160 characters, with only as many titles as fit. */
function describe(list: ListParam, page: ListPage | null): string {
  const name = LIST_NAMES[list].toLowerCase();
  if (!page || page.rows.length === 0) return `MyAnimeList's ${name} anime, recorded every month, with each one's rank, score and members over time.`;
  const end = " See how rank, score and members change each month.";
  let text = `MyAnimeList's ${formatNumber(page.rows.length)} ${name} anime in ${longMonth(page.month)}`;
  let titles = "";
  for (const r of page.rows.slice(0, 3)) {
    const more = titles ? `${titles}, ${r.title}` : `: ${r.title}`;
    if (text.length + more.length + 1 + end.length > 170) break;
    titles = more;
  }
  text += `${titles}.`;
  return text + end;
}

function structuredData(list: ListParam, d: SiteData, description: string): string {
  const page = pageOf(list, d);
  const url = SITE_URL + listPath(list);
  return scriptJson({
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    "@id": url,
    url,
    name: pageTitle(list),
    description,
    inLanguage: "en",
    isPartOf: { "@type": "WebSite", name: "Anime Rankings", url: SITE_URL },
    ...(d.meta.fetched_at ? { dateModified: d.meta.fetched_at } : {}),
    ...(page
      ? {
          mainEntity: {
            "@type": "ItemList",
            name: `${LIST_NAMES[list]} anime, ${longMonth(page.month)}`,
            numberOfItems: page.rows.length,
            itemListElement: page.rows.slice(0, PER_PAGE).map((r, i) => ({
              "@type": "ListItem", position: i + 1, name: r.title, url: `https://myanimelist.net/anime/${r.id}`,
            })),
          },
        }
      : {}),
  });
}

/** The template (site/index.html) filled in for one list. */
export function renderPage(template: string, list: ListParam, d: SiteData): string {
  const page = pageOf(list, d);
  const root = list === "top" ? "./" : "../";
  const description = describe(list, page);
  const current = (l: ListParam) => (l === list ? ` aria-current="page"` : "");
  return fill(template, "site/index.html", {
    root,
    list,
    month: d.meta.month ?? "",
    fetched: d.meta.fetched_at ?? "",
    title: escapeHtml(pageTitle(list)),
    description: escapeHtml(description),
    url: SITE_URL + listPath(list),
    site: SITE_URL,
    jsonld: structuredData(list, d, description),
    heading: LIST_NAMES[list],
    updated: d.meta.fetched_at ? updatedLabel(d.meta.fetched_at) : "",
    pop: list === "popular" ? " pop" : "",
    topcurrent: current("top"),
    popularcurrent: current("popular"),
    vs: page?.compared_to ? `vs ${monthLabel(page.compared_to)}` : "vs last month",
    rows: page ? rowsHtml(page.rows.slice(0, PER_PAGE), "", { cls: "li-enter", step: 40, cap: 12 }, root) : "",
  });
}

/** Both lists and every anime. An anime with no record for the latest month gets no date, as nothing on it is new. */
export function sitemap(d: SiteData): string {
  const day = d.meta.fetched_at?.slice(0, 10);
  const entry = (path: string, dated: boolean) => `  <url><loc>${SITE_URL}${path}</loc>${day && dated ? `<lastmod>${day}</lastmod>` : ""}</url>`;
  const urls = [
    ...LISTS.map((l) => entry(listPath(l), true)),
    ...[...d.anime.values()].map((a) => entry(animePath(a.id), a.latest.month === d.meta.month)),
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`;
}
