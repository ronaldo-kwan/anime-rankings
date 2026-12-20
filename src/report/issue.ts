import type { Snapshot } from "../types";

export const ISSUE_TITLE = "Anime deleted on MyAnimeList — review";
const malUrl = (id: number) => `https://myanimelist.net/anime/${id}`;

/** The latest title each id had in any snapshot. */
export function lastKnownTitles(snapshots: Snapshot[]): Map<number, string> {
  const titles = new Map<number, string>();
  for (const s of [...snapshots].sort((a, b) => a.month.localeCompare(b.month))) {
    for (const [id, r] of Object.entries(s.anime)) titles.set(Number(id), r.title);
  }
  return titles;
}

/** Markdown body for the review issue, or null when nothing in this snapshot needs the owner (close the issue). */
export function issueBody(snapshot: Snapshot, titles: Map<number, string>): string | null {
  const lines: string[] = [];
  const ids: number[] = [];
  const entries = Object.entries(snapshot.missing).sort(([a], [b]) => Number(a) - Number(b));
  for (const [key, reason] of entries) {
    const id = Number(key);
    const title = titles.get(id) ?? "(title unknown)";
    if (reason === "not_found") {
      lines.push(`- [${id}](${malUrl(id)}) — ${title} — deleted on MyAnimeList (not found)`);
    } else if (reason.startsWith("merged:")) {
      const to = Number(reason.slice("merged:".length));
      lines.push(`- [${id}](${malUrl(id)}) — ${title} — merged into [${to}](${malUrl(to)})`);
    } else {
      continue;
    }
    ids.push(id);
  }
  if (ids.length === 0) return null;
  return [
    `As of **${snapshot.month}**, MyAnimeList no longer has these anime under their old ids:`,
    "",
    ...lines,
    "",
    "MyAnimeList's API terms ask for deleted data to be removed as soon as reasonably possible.",
    "Check the links, then run the **remove** workflow (Actions → remove.yml → Run workflow) with this input:",
    "",
    "```",
    `ids: ${ids.join(",")}`,
    "```",
    "",
    "Paste only the part after `ids: ` into the field. This issue updates every month and closes itself when the list is empty.",
    "",
  ].join("\n");
}
