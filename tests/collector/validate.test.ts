import { test, expect } from "bun:test";
import { validateList, fetchValidatedList, ListValidationError } from "../../src/collector/validate";
import { RequestFailedError, KeyRejectedError, type ListEntry, type MalClient } from "../../src/collector/mal-client";
import { record } from "../helpers/factories";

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
  expect(await fetchValidatedList(c, "top_rated", false)).toHaveLength(1000);
  expect(c.calls).toBe(3);
});

test("throws ListValidationError after 1 + 3 attempts", async () => {
  const c = client([list(10)]);
  const err = await fetchValidatedList(c, "most_popular", false).catch(e => e);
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
