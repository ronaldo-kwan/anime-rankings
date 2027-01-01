import { test, expect } from "bun:test";
import { validateList, fetchValidatedList, ListValidationError, REFETCH_WAITS_MS } from "../../src/collector/validate";
import { createMalClient, MAX_REPEATED, RequestFailedError, KeyRejectedError, type ListEntry, type MalClient } from "../../src/collector/mal-client";
import { record } from "../helpers/factories";
import { apiNode, fakeFetch, json, rankingPage } from "../helpers/fake-mal";

const list = (n = 1000): ListEntry[] => Array.from({ length: n }, (_, i) => ({ id: i + 1, record: record({ rank: i + 1 }) }));

function client(responses: Array<ListEntry[] | Error>): MalClient & { calls: number } {
  const c = {
    calls: 0,
    async fetchRanking() {
      const r = responses[Math.min(c.calls, responses.length - 1)]!;
      c.calls++;
      if (r instanceof Error) throw r;
      return r;
    },
    async fetchAnime(): Promise<never> { throw new Error("unused"); },
  };
  return c;
}

/** Records each wait instead of waiting. */
function fakeSleep() {
  const waits: number[] = [];
  return { waits, sleep: async (ms: number) => { waits.push(ms); } };
}

/** A list of 1,000 different ids with the first `n` of them repeated at the end. */
const withRepeats = (n: number): ListEntry[] => [...list(), ...list(n)];

test("valid list passes", () => { expect(validateList("top_rated", list())).toEqual([]); });

test("999 entries fails", () => {
  expect(validateList("most_popular", list(999))[0]).toContain("999");
});

test("duplicate id fails", () => {
  const l = list(); l[5] = { ...l[5]!, id: 1 };
  expect(validateList("top_rated", l).join()).toContain("duplicate");
});

test("members 0 fails", () => {
  const l = list(); l[3] = { id: 4, record: record({ members: 0 }) };
  const errs = validateList("most_popular", l);
  expect(errs.join()).toContain("members");
  expect(errs.join()).toContain("4");
});

test("null popularity fails", () => {
  const l = list(); l[0] = { id: 1, record: record({ popularity: null }) };
  expect(validateList("most_popular", l).join()).toContain("popularity");
});

test("top_rated with null mean fails but most_popular with null mean passes", () => {
  const l = list(); l[9] = { id: 10, record: record({ mean: null }) };
  expect(validateList("top_rated", l).join()).toContain("mean");
  expect(validateList("most_popular", l)).toEqual([]);
});

test("error names at most 5 offending ids", () => {
  const l = list().map(e => ({ ...e, record: record({ members: 0 }) }));
  const msg = validateList("most_popular", l).find(e => e.includes("members"))!;
  expect(msg).toContain("1, 2, 3, 4, 5");
  expect(msg).not.toContain("6");
  expect(msg).toContain("1000");
});

test("refetches until valid (fails twice, then valid → 3 calls)", async () => {
  const c = client([list(999), list(998), list()]);
  const r = await fetchValidatedList(c, "top_rated", false, fakeSleep().sleep);
  expect(r.entries).toHaveLength(1000);
  expect(r.repeated).toEqual([]);
  expect(c.calls).toBe(3);
});

test("throws ListValidationError after 1 + 3 attempts", async () => {
  const c = client([list(10)]);
  const err = await fetchValidatedList(c, "most_popular", false, fakeSleep().sleep).catch(e => e);
  expect(err).toBeInstanceOf(ListValidationError);
  expect(err.kind).toBe("most_popular");
  expect(c.calls).toBe(4);
});

test("RequestFailedError/KeyRejectedError propagate without refetch", async () => {
  const a = client([new RequestFailedError("503")]);
  await expect(fetchValidatedList(a, "top_rated", false)).rejects.toBeInstanceOf(RequestFailedError);
  expect(a.calls).toBe(1);
  const b = client([new KeyRejectedError()]);
  await expect(fetchValidatedList(b, "top_rated", false)).rejects.toBeInstanceOf(KeyRejectedError);
  expect(b.calls).toBe(1);
});

test("an entry without a valid id fails validation", () => {
  const l = list();
  l[3] = { id: 0, record: record({ rank: 4 }) };
  expect(validateList("top_rated", l).join(" ")).toContain("invalid id");
});

test("waits longer before each refetch, and not at all for a valid list", async () => {
  const bad = fakeSleep();
  await fetchValidatedList(client([list(10)]), "top_rated", false, bad.sleep).catch(e => e);
  expect(bad.waits).toEqual(REFETCH_WAITS_MS);
  expect(bad.waits).toEqual([60_000, 300_000, 900_000]);
  const good = fakeSleep();
  await fetchValidatedList(client([list()]), "top_rated", false, good.sleep);
  expect(good.waits).toEqual([]);
});

test("a repeat that is gone after a refetch leaves the clean list", async () => {
  const c = client([withRepeats(1), list()]);
  const r = await fetchValidatedList(c, "top_rated", false, fakeSleep().sleep);
  expect(r).toEqual({ entries: list(), repeated: [] });
  expect(c.calls).toBe(2);
});

test("a repeat that stays after every refetch is dropped and reported", async () => {
  const c = client([withRepeats(2)]);
  const r = await fetchValidatedList(c, "top_rated", false, fakeSleep().sleep);
  expect(r).toEqual({ entries: list(), repeated: [1, 2] });
  expect(c.calls).toBe(4);
});

test("dropping a repeat doesn't excuse another problem in the list", async () => {
  const l = withRepeats(1);
  l[3] = { id: 4, record: record({ members: 0 }) };
  const err = await fetchValidatedList(client([l]), "top_rated", false, fakeSleep().sleep).catch(e => e);
  expect(err).toBeInstanceOf(ListValidationError);
  expect(err.message).toContain("members");
});

/** The real client on fake pages of 500 where page two starts with the last `n` anime of page one. */
function overlappingPages(n: number) {
  const { fetch } = fakeFetch(u => {
    const off = Number(u.searchParams.get("offset"));
    const first = off === 0 ? 1 : off + 1 - n;
    return json(rankingPage(Array.from({ length: 500 }, (_, i) => apiNode(first + i)), true));
  });
  return createMalClient({ clientId: "test-id", fetch, minIntervalMs: 0, sleep: async () => {} });
}

test("pages that overlap by one anime (January 2027) still give 1000 different anime in order", async () => {
  const r = await fetchValidatedList(overlappingPages(1), "top_rated", false, fakeSleep().sleep);
  expect(r.entries.map(e => e.id)).toEqual(Array.from({ length: 1000 }, (_, i) => i + 1));
  expect(r.repeated).toEqual([500]);
});

test("more repeats than MAX_REPEATED still fail the run", async () => {
  const ok = await fetchValidatedList(overlappingPages(MAX_REPEATED), "top_rated", false, fakeSleep().sleep);
  expect(ok.repeated).toHaveLength(MAX_REPEATED);
  const err = await fetchValidatedList(overlappingPages(MAX_REPEATED + 1), "top_rated", false, fakeSleep().sleep).catch(e => e);
  expect(err).toBeInstanceOf(ListValidationError);
  expect(err.message).toContain("duplicate id");
});
