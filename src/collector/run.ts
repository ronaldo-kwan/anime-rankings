import { latestBefore, type Store } from "../store";
import type { AnimeRecord, MissingReason, Snapshot, Status } from "../types";
import type { ListEntry, MalClient } from "./mal-client";
import { fetchValidatedList } from "./validate";

export interface RunOptions { month: string; now: string; force: boolean; dryRun: boolean; nsfwInput?: boolean }

export class ConfigError extends Error {
  constructor(message: string) { super(message); this.name = "ConfigError"; }
}

export interface RunResult {
  outcome: "saved" | "saved_with_outage" | "skipped" | "dry_run";
  snapshot: Snapshot | null;
  removedChanged: boolean;
  status: Status;
}

const OUTAGE_SHARE = 0.10;
/** After this many fetch errors in a row MAL is treated as down: the rest of the month is saved as gaps instead of retried. */
export const MAX_CONSECUTIVE_ERRORS = 25;
const isGood = (r: AnimeRecord) => (r.popularity ?? 0) > 0 && (r.members ?? 0) > 0;

function resolveNsfw(o: RunOptions, store: Store, all: Snapshot[]): boolean {
  if (o.dryRun) {
    if (o.nsfwInput === undefined) throw new ConfigError("a dry run needs the nsfw input (true or false)");
    return o.nsfwInput;
  }
  const nsfw = store.readConfig().nsfw;
  if (typeof nsfw !== "boolean") {
    throw new ConfigError("set nsfw in config.json (true or false) before the first real run (see the README)");
  }
  const prev = latestBefore(all, o.month);
  if (prev && prev.nsfw !== nsfw && !o.force) {
    throw new ConfigError(
      `config.json has nsfw ${nsfw} but ${prev.month} was recorded with nsfw ${prev.nsfw}. ` +
      `Changing it shifts the lists. Rerun with force to accept that`);
  }
  return nsfw;
}

function status(o: RunOptions, outcome: Status["outcome"], message: string, s: Snapshot | null, droppedOut: number): Status {
  return {
    run_at: o.now, month: o.month, outcome, message,
    counts: {
      top_rated: s?.top_rated.length ?? 0, most_popular: s?.most_popular.length ?? 0,
      dropped_out: droppedOut, recorded: s ? Object.keys(s.anime).length : 0,
      missing: s ? Object.keys(s.missing).length : 0,
    },
    missing: s?.missing ?? {},
  };
}

/** One monthly collection, following the spec's "Monthly run steps" 0–4. Status writing is the caller's job. */
export async function runMonthly(o: RunOptions, deps: {
  client: MalClient; store: Store; sleep?: (ms: number) => Promise<void>;
}): Promise<RunResult> {
  const { client, store } = deps;
  const existing = store.readSnapshot(o.month);

  // Step 0: this month is already saved.
  if (existing && !o.force && !o.dryRun) {
    return {
      outcome: "skipped", snapshot: null, removedChanged: false,
      status: status(o, "skipped", `${o.month} is already saved, nothing fetched`, null, 0),
    };
  }

  const all = store.readAllSnapshots();
  const nsfw = resolveNsfw(o, store, all);

  // Step 1: both lists, validated.
  const top = await fetchValidatedList(client, "top_rated", nsfw, deps.sleep);
  const pop = await fetchValidatedList(client, "most_popular", nsfw, deps.sleep);
  const onList = new Set<number>();
  const anime: Record<string, AnimeRecord> = {};
  const add = (e: ListEntry) => { onList.add(e.id); anime[e.id] = e.record; };
  top.entries.forEach(add);
  pop.entries.forEach(add);

  // Step 2: dropped-out = tracked (every earlier id, plus this month's file on a rerun) minus removed and lists.
  const removed = store.readRemoved();
  const removedSet = new Set(removed);
  const tracked = new Set<number>();
  for (const s of all) {
    for (const id of Object.keys(s.anime)) tracked.add(Number(id));
    for (const id of Object.keys(s.missing)) tracked.add(Number(id));
  }
  const droppedOut = [...tracked].filter(id => !removedSet.has(id) && !onList.has(id)).sort((a, b) => a - b);

  // Step 3: fetch each dropped-out anime. Key/access errors propagate and stop the run.
  const missing: Record<string, MissingReason> = {};
  let errorsInARow = 0;
  for (const id of droppedOut) {
    let reason: MissingReason | null = null;
    const r = errorsInARow >= MAX_CONSECUTIVE_ERRORS ? null : await client.fetchAnime(id);
    if (r === null) {
      reason = "error:skipped";
    } else if (r.kind === "ok") {
      if (r.id !== id) reason = `merged:${r.id}`;
      else if (!isGood(r.record)) reason = "bad_record";
      else anime[id] = r.record;
    } else if (r.kind === "not_found") {
      reason = "not_found";
    } else {
      reason = `error:${r.status}`;
    }
    if (r !== null) errorsInARow = r.kind === "error" ? errorsInARow + 1 : 0;
    if (reason) {
      const kept = existing?.anime[id];
      if (kept) anime[id] = kept;
      else missing[id] = reason;
    }
  }

  // Step 4: a removed id that is back on a list is restored.
  const stillRemoved = removed.filter(id => !onList.has(id));
  const removedChanged = stillRemoved.length !== removed.length;

  const snapshot: Snapshot = {
    month: o.month, fetched_at: o.now, nsfw,
    top_rated: top.entries.map(e => e.id), most_popular: pop.entries.map(e => e.id),
    anime, missing,
  };

  const failures = Object.values(missing).filter(m => m.startsWith("error:") || m === "bad_record").length;
  const outage = failures > OUTAGE_SHARE * droppedOut.length;
  // A repeat means MAL's pages disagreed, so an anime near the cut may be absent from that list this month.
  const repeats = ([["top_rated", top.repeated], ["most_popular", pop.repeated]] as const)
    .filter(([, ids]) => ids.length > 0)
    .map(([kind, ids]) => `. ${kind} repeated ${ids.join(", ")}, extra copies dropped`).join("");
  const summary = `${Object.keys(anime).length} anime recorded, ${Object.keys(missing).length} missing ` +
    `(${droppedOut.length} fetched outside the lists)${repeats}`;

  if (o.dryRun) {
    return { outcome: "dry_run", snapshot, removedChanged, status: status(o, "dry_run", `Dry run for ${o.month}: ${summary}`, snapshot, droppedOut.length) };
  }

  store.writeSnapshot(snapshot);
  if (removedChanged) store.writeRemoved(stillRemoved);
  const outcome = outage ? "saved_with_outage" : "saved";
  const message = outage
    ? `Saved ${o.month} with gaps: ${failures} of ${droppedOut.length} anime outside the lists failed to fetch, likely a MAL outage. ${summary}`
    : `Saved ${o.month}: ${summary}`;
  return { outcome, snapshot, removedChanged, status: status(o, outcome, message, snapshot, droppedOut.length) };
}
