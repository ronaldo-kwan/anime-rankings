import { test, expect } from "bun:test";
import {
  createMalClient, toRecord, FIELDS, MAX_REPEATED, KeyRejectedError, AccessBlockedError, RequestFailedError,
} from "../../src/collector/mal-client";
import { fakeFetch, apiNode, rankingPage, json } from "../helpers/fake-mal";

/** A client on a fake clock: sleep advances time instantly and records each wait. */
function setup(routes: (url: URL) => Response | Promise<Response>, minIntervalMs = 1000) {
  const f = fakeFetch(routes);
  let t = 0;
  const sleeps: number[] = [];
  const client = createMalClient({
    clientId: "test-id", fetch: f.fetch, minIntervalMs,
    sleep: async ms => { sleeps.push(ms); t += ms; },
    now: () => t,
  });
  return { client, ...f, sleeps };
}

const ids = (from: number, n: number) => Array.from({ length: n }, (_, i) => apiNode(from + i));

test("ranking uses ranking_type, limit, offset, fields, nsfw and the header", async () => {
  const { client, calls, headers } = setup(u =>
    json(rankingPage(ids(Number(u.searchParams.get("offset")) + 1, 500), u.searchParams.get("offset") === "0")));
  const out = await client.fetchRanking("top_rated", true);
  expect(out).toHaveLength(1000);
  const u = calls[0]!;
  expect(u.origin + u.pathname).toBe("https://api.myanimelist.net/v2/anime/ranking");
  expect(u.searchParams.get("ranking_type")).toBe("all");
  expect(u.searchParams.get("limit")).toBe("500");
  expect(u.searchParams.get("offset")).toBe("0");
  expect(u.searchParams.get("fields")).toBe(FIELDS);
  expect(u.searchParams.get("nsfw")).toBe("true");
  expect(calls[1]!.searchParams.get("offset")).toBe("500");
  expect(headers[0]!.get("X-MAL-CLIENT-ID")).toBe("test-id");
});

test("most_popular maps to bypopularity and omits nsfw when false", async () => {
  const { client, calls } = setup(() => json(rankingPage(ids(1, 3))));
  await client.fetchRanking("most_popular", false);
  expect(calls[0]!.searchParams.get("ranking_type")).toBe("bypopularity");
  expect(calls[0]!.searchParams.has("nsfw")).toBe(false);
});

test("follows paging until 1000 entries", async () => {
  const { client, calls } = setup(u => {
    const off = Number(u.searchParams.get("offset"));
    return json(rankingPage(ids(off + 1, 100), true));
  });
  const out = await client.fetchRanking("top_rated", false);
  expect(calls).toHaveLength(10);
  expect(out).toHaveLength(1000);
  expect(out[999]!.id).toBe(1000);
});

test("stops when paging.next is absent", async () => {
  const { client, calls } = setup(u =>
    json(rankingPage(ids(Number(u.searchParams.get("offset")) + 1, 300), u.searchParams.get("offset") === "0")));
  const out = await client.fetchRanking("top_rated", false);
  expect(calls).toHaveLength(2);
  expect(out).toHaveLength(600);
});

test("uses node.rank/node.popularity, not ranking.rank", async () => {
  const { client } = setup(() => json(rankingPage([apiNode(7, { rank: 3, popularity: 44 })])));
  const [e] = await client.fetchRanking("top_rated", false);
  expect(e!.id).toBe(7);
  expect(e!.record.rank).toBe(3);
  expect(e!.record.popularity).toBe(44);
});

test("normalizes omitted fields to null", () => {
  const r = toRecord({ id: 1, title: "X" });
  expect(r).toEqual({ title: "X", title_en: null, picture: null, media_type: null,
    start_season: null, mean: null, rank: null, popularity: null, members: null });
});

test("empty English title becomes null, start_season formats as '2009 spring'", () => {
  const r = toRecord(apiNode(1, { alternative_titles: { en: "" } }));
  expect(r.title_en).toBeNull();
  expect(r.start_season).toBe("2009 spring");
  expect(r.picture).toBe("https://cdn.example/1.jpg");
  expect(r.members).toBe(100001);
  expect(toRecord(apiNode(2, { main_picture: { large: "L" } })).picture).toBe("L");
});

test("waits >= minIntervalMs between requests", async () => {
  const { client, sleeps } = setup(u => json(apiNode(Number(u.pathname.split("/").pop()))));
  await client.fetchAnime(1);
  await client.fetchAnime(2);
  await client.fetchAnime(3);
  expect(sleeps).toEqual([1000, 1000]);
});

test("retries 429 and 5xx with backoff then succeeds", async () => {
  const statuses = [429, 502];
  const { client, calls, sleeps } = setup(() => {
    const s = statuses.shift();
    return s ? new Response("slow down", { status: s }) : json(apiNode(5));
  }, 0);
  const r = await client.fetchAnime(5);
  expect(r.kind).toBe("ok");
  expect(calls).toHaveLength(3);
  expect(sleeps).toEqual([2000, 4000]);
});

test("non-JSON error body is an error status", async () => {
  const { client, calls } = setup(() =>
    new Response("<html>bad gateway</html>", { status: 503, headers: { "content-type": "text/html" } }), 0);
  expect(await client.fetchAnime(9)).toEqual({ kind: "error", status: "503" });
  expect(calls).toHaveLength(4);
});

test("200 with a body that isn't JSON is bad_json after retries", async () => {
  const { client, calls } = setup(() => new Response("<html>", { status: 200 }), 0);
  expect(await client.fetchAnime(9)).toEqual({ kind: "error", status: "bad_json" });
  expect(calls).toHaveLength(4);
});

test("network exceptions become status network", async () => {
  const { client } = setup(() => { throw new TypeError("fetch failed"); }, 0);
  expect(await client.fetchAnime(9)).toEqual({ kind: "error", status: "network" });
});

test("fetchAnime 404 → not_found without retry", async () => {
  const { client, calls } = setup(() => json({ error: "not_found" }, 404), 0);
  expect(await client.fetchAnime(9)).toEqual({ kind: "not_found" });
  expect(calls).toHaveLength(1);
  expect(calls[0]!.pathname).toBe("/v2/anime/9");
  expect(calls[0]!.searchParams.get("fields")).toBe(FIELDS);
});

test("fetchAnime returns MAL's id (merge detection is the caller's job)", async () => {
  const { client } = setup(() => json(apiNode(77)), 0);
  const r = await client.fetchAnime(9);
  expect(r).toMatchObject({ kind: "ok", id: 77 });
});

test("401 throws KeyRejectedError without retry", async () => {
  const { client, calls } = setup(() => json({ error: "invalid_token" }, 401), 0);
  await expect(client.fetchAnime(1)).rejects.toBeInstanceOf(KeyRejectedError);
  await expect(client.fetchRanking("top_rated", false)).rejects.toThrow("MAL client ID rejected");
  expect(calls).toHaveLength(2);
});

test("403 with invalid_client body throws KeyRejectedError, other 403 throws AccessBlockedError with body", async () => {
  const a = setup(() => json({ error: "invalid_client" }, 403), 0);
  await expect(a.client.fetchAnime(1)).rejects.toBeInstanceOf(KeyRejectedError);
  const b = setup(() => new Response("Forbidden by WAF", { status: 403 }), 0);
  const err = await b.client.fetchAnime(1).catch(e => e);
  expect(err).toBeInstanceOf(AccessBlockedError);
  expect(err.status).toBe(403);
  expect(err.body).toBe("Forbidden by WAF");
  expect(b.calls).toHaveLength(1);
});

test("ranking still failing after retries throws RequestFailedError", async () => {
  const { client, calls } = setup(() => new Response("down", { status: 500 }), 0);
  const err = await client.fetchRanking("top_rated", false).catch(e => e);
  expect(err).toBeInstanceOf(RequestFailedError);
  expect(err.status).toBe("500");
  expect(calls).toHaveLength(4);
});

test("next page offset comes from MAL's paging.next, not the count so far", async () => {
  // MAL counts offsets over the unfiltered list: page 0 yields 497 entries but next says offset=500.
  const { client, calls } = setup(u => {
    const off = Number(u.searchParams.get("offset"));
    const n = off === 0 ? 497 : 503;
    const page = rankingPage(ids(off + 1, n), off === 0);
    if (off === 0) page.paging = { next: "https://api.myanimelist.net/v2/anime/ranking?offset=500&limit=500" };
    return json(page);
  });
  const out = await client.fetchRanking("top_rated", false);
  expect(calls[1]!.searchParams.get("offset")).toBe("500");
  expect(new Set(out.map(e => e.id)).size).toBe(1000);
});

test("an anime repeated across pages doesn't use up a place: fetching goes on to 1000 different ids", async () => {
  // As if MAL's pages were from different moments: 486 is on page 0 and again on the page at 500.
  const { client, calls } = setup(u => {
    const off = Number(u.searchParams.get("offset"));
    const nodes = ids(off + 1, 500);
    if (off === 500) nodes[5] = apiNode(486);
    return json(rankingPage(nodes, true));
  });
  const out = await client.fetchRanking("top_rated", false);
  expect(calls.map(u => u.searchParams.get("offset"))).toEqual(["0", "500", "1000"]);
  expect(out).toHaveLength(1001);
  expect(new Set(out.map(e => e.id)).size).toBe(1000);
  expect(out.at(-1)!.id).toBe(1001);
});

test("a page MAL keeps repeating doesn't loop forever", async () => {
  const { client, calls } = setup(() => {
    if (calls.length > 10) throw new Error("still fetching");
    return json(rankingPage(ids(1, 500), true));
  });
  const out = await client.fetchRanking("top_rated", false);
  expect(calls).toHaveLength(3);
  expect(out).toHaveLength(1000 + MAX_REPEATED);
});
