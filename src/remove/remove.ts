import type { Store } from "../store";

export class RemovalRefusedError extends Error {
  constructor(public ids: number[]) {
    super(`Refused: ${ids.join(", ")} ${ids.length === 1 ? "is" : "are"} not listed as deleted or merged ` +
      `in the latest month, so MyAnimeList may still have ${ids.length === 1 ? "it" : "them"}. Nothing was changed.`);
    this.name = "RemovalRefusedError";
  }
}

/** "123, 456" → [123, 456] (deduped). A leading "ids:" copied from the review issue is accepted. */
export function parseIds(input: string): number[] {
  const body = input.trim().replace(/^ids:\s*/i, "");
  if (body === "") throw new Error("No ids given");
  const parts = body.split(",").map(p => p.trim());
  const bad = parts.filter(p => !/^\d+$/.test(p));
  if (bad.length) throw new Error(`Not an anime id: ${bad.map(b => JSON.stringify(b)).join(", ")}`);
  return [...new Set(parts.map(Number))];
}

/** All-or-nothing removal of anime MAL deleted or merged. Returns the ids removed. */
export function removeIds(ids: number[], store: Store): number[] {
  const all = store.readAllSnapshots();
  const latest = all.at(-1);
  const removable = (id: number) => {
    const m = latest?.missing[id];
    return m === "not_found" || (m?.startsWith("merged:") ?? false);
  };
  const refused = ids.filter(id => !removable(id));
  if (refused.length) throw new RemovalRefusedError(refused);

  const gone = new Set(ids);
  for (const s of all) {
    const touched = ids.some(id => s.anime[id] || s.missing[id] || s.top_rated.includes(id) || s.most_popular.includes(id));
    if (!touched) continue;
    for (const id of ids) {
      delete s.anime[id];
      delete s.missing[id];
    }
    s.top_rated = s.top_rated.filter(id => !gone.has(id));
    s.most_popular = s.most_popular.filter(id => !gone.has(id));
    store.writeSnapshot(s);
  }
  store.writeRemoved([...store.readRemoved(), ...ids]);
  return ids;
}
