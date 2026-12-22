// Each anime's own page (anime/<id>/), so it can be found in search and shared with its own title and cover.
import { animePath, displayTitles, escapeHtml, formatMembers, formatNumber, LIST_NAMES, monthLabel, updatedLabel } from "../../site/src/lib";
import type { AnimeDetail, SeriesPoint, SiteData } from "./build";
import { fill, longMonth, scriptJson, SITE_URL } from "./page";

const rankText = (n: number | null) => (n === null ? "n/a" : `#${formatNumber(n)}`);
const scoreText = (n: number | null) => (n === null ? "n/a" : n.toFixed(2));

/** The latest numbers and the change since the first recorded month, in words. Numbers MAL doesn't give are left out. */
export function animeSummary(d: AnimeDetail): string {
  const { month, rank, popularity, mean, members } = d.latest;
  const places = [
    rank === null ? "" : `${rankText(rank)} in ${LIST_NAMES.top}`,
    popularity === null ? "" : `${rankText(popularity)} in ${LIST_NAMES.popular}`,
  ].filter(Boolean).join(" and ");
  const numbers = [
    mean === null ? "" : `a score of ${scoreText(mean)}`,
    members === null ? "" : `${formatNumber(members)} members`,
  ].filter(Boolean).join(" and ");
  let text = `In ${longMonth(month)}, ${d.title} was ${places || "unranked"} on MyAnimeList${numbers ? `, with ${numbers}` : ""}.`;
  const first = d.series.find((p) => p.rank !== null);
  if (first && rank !== null && first.month !== month) {
    text += ` Since ${longMonth(first.month)} it has ${first.rank === rank ? `stayed at ${rankText(rank)}` : `gone from ${rankText(first.rank)} to ${rankText(rank)}`} in ${LIST_NAMES.top}.`;
  }
  return text;
}

const monthRow = (p: SeriesPoint) =>
  `<tr><th scope="row">${monthLabel(p.month)}</th>` +
  [rankText(p.rank), rankText(p.popularity), scoreText(p.mean), p.members === null ? "n/a" : formatNumber(p.members)].map((v) => `<td>${v}</td>`).join("") +
  `</tr>`;

/** The anime above and below in Top Rated, or in Most Popular when it's only on that list: links to them and their ids. */
function neighbours(id: number, d: SiteData): { html: string; prev: string; next: string } {
  for (const [name, page] of [[LIST_NAMES.top, d.topRated], [LIST_NAMES.popular, d.mostPopular]] as const) {
    const at = page?.rows.findIndex((r) => r.id === id) ?? -1;
    if (!page || at < 0) continue;
    const link = (i: number, rel: "prev" | "next") => {
      const r = page.rows[i];
      return r ? `<a rel="${rel}" href="../${r.id}/"><span class="lbl">${rankText(r.number)} in ${name}</span><span class="nb-t">${escapeHtml(r.title)}</span></a>` : "<span></span>";
    };
    return {
      html: `<nav class="nb" aria-label="Next to it in ${name}">${link(at - 1, "prev")}${link(at + 1, "next")}</nav>`,
      prev: String(page.rows[at - 1]?.id ?? ""), next: String(page.rows[at + 1]?.id ?? ""),
    };
  }
  return { html: "", prev: "", next: "" };
}

/** The template (site/anime.html) filled in for one anime. */
export function renderAnimePage(template: string, a: AnimeDetail, d: SiteData): string {
  const { main, sub } = displayTitles(a.title, a.title_en);
  const url = SITE_URL + animePath(a.id);
  const mal = `https://myanimelist.net/anime/${a.id}`;
  const title = `${main}${sub ? ` (${sub})` : ""}: MyAnimeList rank and score history`;
  const summary = animeSummary(a);
  const beside = neighbours(a.id, d);
  const jsonld = {
    "@context": "https://schema.org",
    "@type": "WebPage",
    "@id": url,
    url,
    name: title,
    description: summary,
    inLanguage: "en",
    isPartOf: { "@type": "WebSite", name: "Anime Rankings", url: SITE_URL },
    ...(d.meta.fetched_at ? { dateModified: d.meta.fetched_at } : {}),
    about: { "@type": "CreativeWork", name: main, ...(sub ? { alternateName: sub } : {}), ...(a.picture ? { image: a.picture } : {}), sameAs: mal },
    breadcrumb: {
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Anime Rankings", item: SITE_URL },
        { "@type": "ListItem", position: 2, name: main, item: url },
      ],
    },
  };
  return fill(template, "site/anime.html", {
    title: escapeHtml(title),
    description: escapeHtml(summary),
    url,
    image: escapeHtml(a.picture ?? `${SITE_URL}og.jpg`),
    jsonld: scriptJson(jsonld),
    updated: d.meta.fetched_at ? updatedLabel(d.meta.fetched_at) : "",
    cover: a.picture ? `<img src="${escapeHtml(a.picture)}" alt="" width="200" height="282">` : "",
    name: escapeHtml(main),
    english: sub ? `<p class="m-en">${escapeHtml(sub)}</p>` : "",
    summary: escapeHtml(summary),
    mal,
    rank: rankText(a.latest.rank),
    popularity: rankText(a.latest.popularity),
    score: scoreText(a.latest.mean),
    members: formatMembers(a.latest.members),
    months: [...a.series].reverse().map(monthRow).join(""),
    neighbours: beside.html,
    prev: beside.prev,
    next: beside.next,
    data: scriptJson(a),
  });
}
