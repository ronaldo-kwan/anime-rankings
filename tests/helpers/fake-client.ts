import type { AnimeFetchResult, ListEntry, MalClient } from "../../src/collector/mal-client";
import type { ListKind } from "../../src/types";
import { record } from "./factories";

/** Ids from..from+n-1 as a valid list whose MAL number is the position. */
export function listOf(from: number, n = 1000, field: "rank" | "popularity" = "rank"): ListEntry[] {
  return Array.from({ length: n }, (_, i) => ({
    id: from + i,
    record: record({ title: `Anime ${from + i}`, [field]: i + 1 }),
  }));
}

export interface FakeClient extends MalClient {
  rankingCalls: number;
  fetched: number[];
}

/** A MalClient with fixed lists and per-id anime answers (default: a good record with that id). */
export function fakeClient(o: {
  top?: ListEntry[]; pop?: ListEntry[];
  anime?: Record<number, AnimeFetchResult | Error>;
}): FakeClient {
  const top = o.top ?? listOf(1, 1000, "rank");
  const pop = o.pop ?? listOf(1, 1000, "popularity");
  const c: FakeClient = {
    rankingCalls: 0,
    fetched: [],
    async fetchRanking(kind: ListKind) {
      c.rankingCalls++;
      return kind === "top_rated" ? top : pop;
    },
    async fetchAnime(id: number) {
      c.fetched.push(id);
      const r = o.anime?.[id];
      if (r instanceof Error) throw r;
      return r ?? { kind: "ok", id, record: record({ title: `Anime ${id}`, rank: 1500, popularity: 2500, members: 900 }) };
    },
  };
  return c;
}
