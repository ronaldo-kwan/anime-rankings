import type { AnimeRecord, ListKind } from "../types";

export const API_BASE = "https://api.myanimelist.net/v2";
export const FIELDS = "mean,rank,popularity,num_list_users,main_picture,alternative_titles,media_type,start_season";
const PAGE_LIMIT = 500;
const LIST_SIZE = 1000;
/** How many repeated entries a list fetch puts up with. More than this means paging itself is broken. */
export const MAX_REPEATED = 10;

export class KeyRejectedError extends Error {
  constructor() { super("MAL client ID rejected"); this.name = "KeyRejectedError"; }
}
export class AccessBlockedError extends Error {
  constructor(public status: number, public body: string) {
    super(`MAL refused access (HTTP ${status}): ${body.slice(0, 300)}`);
    this.name = "AccessBlockedError";
  }
}
export class RequestFailedError extends Error {
  constructor(public status: string) {
    super(`MAL request failed after retries (${status})`);
    this.name = "RequestFailedError";
  }
}

export interface ListEntry { id: number; record: AnimeRecord }
export type AnimeFetchResult =
  | { kind: "ok"; id: number; record: AnimeRecord }
  | { kind: "not_found" }
  | { kind: "error"; status: string };

export interface MalClient {
  /** Entries in list order up to 1,000 different ids. A repeat MAL sent is left in, for the caller to judge. */
  fetchRanking(kind: ListKind, nsfw: boolean): Promise<ListEntry[]>;
  fetchAnime(id: number): Promise<AnimeFetchResult>;
}

export interface MalClientOptions {
  clientId: string;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  minIntervalMs?: number;
  maxAttempts?: number;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null;
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);

/** Turns a MAL anime node into a record. Any absent or odd field becomes null. */
export function toRecord(node: unknown): AnimeRecord {
  const n = isObj(node) ? node : {};
  const pic = isObj(n.main_picture) ? n.main_picture : {};
  const alt = isObj(n.alternative_titles) ? n.alternative_titles : {};
  const season = isObj(n.start_season) ? n.start_season : null;
  const year = season ? num(season.year) : null;
  const seasonName = season ? str(season.season) : null;
  return {
    title: typeof n.title === "string" ? n.title : "",
    title_en: str(alt.en),
    picture: str(pic.medium) ?? str(pic.large),
    media_type: str(n.media_type),
    start_season: year !== null && seasonName ? `${year} ${seasonName}` : null,
    mean: num(n.mean),
    rank: num(n.rank),
    popularity: num(n.popularity),
    members: num(n.num_list_users),
  };
}

/** The offset MAL put in paging.next (it counts the unfiltered list), or null if it can't be read. */
function nextOffset(next: string): number | null {
  try {
    const v = new URL(next).searchParams.get("offset");
    return v !== null && /^\d+$/.test(v) ? Number(v) : null;
  } catch {
    return null;
  }
}

type Outcome = { kind: "json"; body: unknown } | { kind: "status"; status: string; http: number };

export function createMalClient(o: MalClientOptions): MalClient {
  const doFetch = o.fetch ?? fetch;
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>(r => setTimeout(r, ms)));
  const now = o.now ?? Date.now;
  const minInterval = o.minIntervalMs ?? 1000;
  const maxAttempts = o.maxAttempts ?? 4;
  let last: number | null = null;

  async function spaced(url: URL): Promise<Response> {
    if (last !== null) {
      const wait = last + minInterval - now();
      if (wait > 0) await sleep(wait);
    }
    last = now();
    return doFetch(url, { headers: { "X-MAL-CLIENT-ID": o.clientId } });
  }

  /** One request with retries. Throws on a rejected key or a block, otherwise returns JSON or a final status. */
  async function request(url: URL): Promise<Outcome> {
    let outcome: Outcome = { kind: "status", status: "network", http: 0 };
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      if (attempt > 1) await sleep(2000 * 2 ** (attempt - 2));
      let res: Response;
      try {
        res = await spaced(url);
      } catch {
        outcome = { kind: "status", status: "network", http: 0 };
        continue;
      }
      const text = await res.text().catch(() => "");
      if (res.status === 401) throw new KeyRejectedError();
      if (res.status === 403) {
        if (text.includes("invalid_client")) throw new KeyRejectedError();
        throw new AccessBlockedError(403, text);
      }
      if (res.status === 429 || res.status >= 500) {
        outcome = { kind: "status", status: String(res.status), http: res.status };
        continue;
      }
      if (res.status !== 200) return { kind: "status", status: String(res.status), http: res.status };
      try {
        return { kind: "json", body: JSON.parse(text) };
      } catch {
        outcome = { kind: "status", status: "bad_json", http: 200 };
      }
    }
    return outcome;
  }

  return {
    async fetchRanking(kind, nsfw) {
      const out: ListEntry[] = [];
      const ids = new Set<number>();
      const full = () => ids.size >= LIST_SIZE || out.length >= LIST_SIZE + MAX_REPEATED;
      let offset = 0;
      for (;;) {
        const url = new URL(`${API_BASE}/anime/ranking`);
        url.searchParams.set("ranking_type", kind === "top_rated" ? "all" : "bypopularity");
        url.searchParams.set("limit", String(PAGE_LIMIT));
        url.searchParams.set("offset", String(offset));
        url.searchParams.set("fields", FIELDS);
        if (nsfw) url.searchParams.set("nsfw", "true");
        const r = await request(url);
        if (r.kind !== "json") throw new RequestFailedError(r.status);
        const body = isObj(r.body) ? r.body : {};
        const data = Array.isArray(body.data) ? body.data : [];
        for (const item of data) {
          if (full()) break;
          const node = isObj(item) && isObj(item.node) ? item.node : {};
          const id = num(node.id) ?? 0;
          ids.add(id);
          out.push({ id, record: toRecord(node) });
        }
        const paging = isObj(body.paging) ? body.paging : {};
        if (full() || data.length === 0 || typeof paging.next !== "string") break;
        offset = nextOffset(paging.next) ?? offset + data.length;
      }
      return out;
    },

    async fetchAnime(id) {
      const url = new URL(`${API_BASE}/anime/${id}`);
      url.searchParams.set("fields", FIELDS);
      const r = await request(url);
      if (r.kind === "status") return r.http === 404 ? { kind: "not_found" } : { kind: "error", status: r.status };
      const node = isObj(r.body) ? r.body : {};
      const got = num(node.id);
      if (got === null) return { kind: "error", status: "bad_json" };
      return { kind: "ok", id: got, record: toRecord(node) };
    },
  };
}
