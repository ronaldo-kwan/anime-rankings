import type { ListKind } from "../types";
import type { ListEntry, MalClient } from "./mal-client";

export class ListValidationError extends Error {
  constructor(public kind: ListKind, public errors: string[]) {
    super(`${kind} list failed validation: ${errors.join(". ")}`);
    this.name = "ListValidationError";
  }
}

const LIST_SIZE = 1000;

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

/** Fetches a list, refetching up to `maxRefetches` times while it fails validation. Client errors propagate at once. */
export async function fetchValidatedList(client: MalClient, kind: ListKind, nsfw: boolean, maxRefetches = 3): Promise<ListEntry[]> {
  let errors: string[] = [];
  for (let attempt = 0; attempt <= maxRefetches; attempt++) {
    const entries = await client.fetchRanking(kind, nsfw);
    errors = validateList(kind, entries);
    if (errors.length === 0) return entries;
  }
  throw new ListValidationError(kind, errors);
}
