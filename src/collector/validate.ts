import type { ListKind } from "../types";
import type { ListEntry, MalClient } from "./mal-client";

export class ListValidationError extends Error {
  constructor(public kind: ListKind, public errors: string[]) {
    super(`${kind} list failed validation: ${errors.join(". ")}`);
    this.name = "ListValidationError";
  }
}

const LIST_SIZE = 1000;
/**
 * The wait before each refetch. The run of 2027-01-01 was lost to one repeated anime that was still there after
 * three refetches within seconds. Most likely MAL served the list's two pages from different moments.
 */
export const REFETCH_WAITS_MS = [60_000, 300_000, 900_000];

function rule(name: string, ids: number[]): string[] {
  if (ids.length === 0) return [];
  const shown = ids.slice(0, 5).join(", ");
  return [`${name}: ${ids.length} entries (ids ${shown}${ids.length > 5 ? ", …" : ""})`];
}

const positive = (n: number | null) => n !== null && n > 0;

/** Checks a fetched list against the spec's rules. [] means valid. */
export function validateList(kind: ListKind, entries: ListEntry[]): string[] {
  const errors: string[] = [];
  if (entries.length !== LIST_SIZE) errors.push(`expected ${LIST_SIZE} entries, got ${entries.length}`);
  errors.push(...rule("invalid id", entries.filter(e => !Number.isInteger(e.id) || e.id <= 0).map(e => e.id)));
  const seen = new Set<number>();
  const dupes: number[] = [];
  for (const e of entries) {
    if (seen.has(e.id)) dupes.push(e.id);
    seen.add(e.id);
  }
  errors.push(...rule("duplicate id", dupes));
  errors.push(...rule("missing or zero popularity", entries.filter(e => !positive(e.record.popularity)).map(e => e.id)));
  errors.push(...rule("missing or zero members", entries.filter(e => !positive(e.record.members)).map(e => e.id)));
  if (kind === "top_rated") {
    errors.push(...rule("top rated entry without rank", entries.filter(e => e.record.rank === null).map(e => e.id)));
    errors.push(...rule("top rated entry without mean", entries.filter(e => e.record.mean === null).map(e => e.id)));
  }
  return errors;
}

export interface ValidatedList { entries: ListEntry[]; repeated: number[] }

/** Keeps the first copy of each id. */
function dropRepeats(entries: ListEntry[]): ValidatedList {
  const seen = new Set<number>();
  const repeated: number[] = [];
  const unique = entries.filter(e => {
    if (seen.has(e.id)) {
      repeated.push(e.id);
      return false;
    }
    seen.add(e.id);
    return true;
  });
  return { entries: unique, repeated };
}

/**
 * Fetches a list, waiting and refetching while it fails validation. If repeated entries are still the only problem
 * after the last refetch, they are dropped and reported. Client errors propagate at once.
 */
export async function fetchValidatedList(
  client: MalClient, kind: ListKind, nsfw: boolean,
  sleep: (ms: number) => Promise<void> = ms => new Promise(r => setTimeout(r, ms)),
): Promise<ValidatedList> {
  let entries = await client.fetchRanking(kind, nsfw);
  for (const wait of REFETCH_WAITS_MS) {
    if (validateList(kind, entries).length === 0) break;
    await sleep(wait);
    entries = await client.fetchRanking(kind, nsfw);
  }
  const list = dropRepeats(entries);
  if (validateList(kind, list.entries).length === 0) return list;
  throw new ListValidationError(kind, validateList(kind, entries));
}
