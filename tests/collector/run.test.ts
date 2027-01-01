import { test, expect, beforeEach } from "bun:test";
import { mkdtempSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runMonthly, ConfigError, type RunOptions } from "../../src/collector/run";
import { KeyRejectedError } from "../../src/collector/mal-client";
import { createFsStore, type Store } from "../../src/store";
import { record, snap } from "../helpers/factories";
import { fakeClient, listOf } from "../helpers/fake-client";

let root: string;
let store: Store;
const opts = (o: Partial<RunOptions> = {}): RunOptions =>
  ({ month: "2027-01", now: "2027-01-01T03:17:00Z", force: false, dryRun: false, ...o });
function setNsfw(v: boolean | undefined) {
  writeFileSync(join(root, "config.json"), JSON.stringify(v === undefined ? {} : { nsfw: v }));
}
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "mal-run-"));
  store = createFsStore(root);
  setNsfw(false);
});

/** A previous month tracking ids 1..1000 plus `extra` dropped-out ids. */
function previous(extra: number[], o: Partial<ReturnType<typeof snap>> = {}) {
  const anime: Record<string, ReturnType<typeof record>> = {};
  for (let i = 1; i <= 1000; i++) anime[i] = record();
  for (const id of extra) anime[id] = record();
  store.writeSnapshot(snap("2026-12", { top_rated: [], most_popular: [], anime, ...o }));
}

test("first month saves both lists, no dropped-out fetches", async () => {
  const client = fakeClient({ pop: listOf(501) });
  const r = await runMonthly(opts(), { client, store });
  expect(r.outcome).toBe("saved");
  expect(client.fetched).toEqual([]);
  const s = store.readSnapshot("2027-01")!;
  expect(s.top_rated).toHaveLength(1000);
  expect(s.most_popular[0]).toBe(501);
  expect(Object.keys(s.anime)).toHaveLength(1500);
  expect(s.fetched_at).toBe("2027-01-01T03:17:00Z");
  expect(s.nsfw).toBe(false);
  expect(r.status.counts).toEqual({ top_rated: 1000, most_popular: 1000, dropped_out: 0, recorded: 1500, missing: 0 });
  expect(r.status.outcome).toBe("saved");
});

test("existing month skips with no requests unless force", async () => {
  store.writeSnapshot(snap("2027-01"));
  const client = fakeClient({});
  const r = await runMonthly(opts(), { client, store });
  expect(r.outcome).toBe("skipped");
  expect(client.rankingCalls).toBe(0);
  const forced = await runMonthly(opts({ force: true }), { client, store });
  expect(forced.outcome).toBe("saved");
  expect(client.rankingCalls).toBe(2);
});

test("dry run writes nothing and needs nsfwInput", async () => {
  setNsfw(undefined);
  await expect(runMonthly(opts({ dryRun: true }), { client: fakeClient({}), store })).rejects.toBeInstanceOf(ConfigError);
  const r = await runMonthly(opts({ dryRun: true, nsfwInput: true }), { client: fakeClient({}), store });
  expect(r.outcome).toBe("dry_run");
  expect(r.snapshot!.nsfw).toBe(true);
  expect(store.readSnapshot("2027-01")).toBeNull();
});

test("dry run fetches even when the month exists", async () => {
  store.writeSnapshot(snap("2027-01"));
  const client = fakeClient({});
  const r = await runMonthly(opts({ dryRun: true, nsfwInput: false }), { client, store });
  expect(r.outcome).toBe("dry_run");
  expect(client.rankingCalls).toBe(2);
});

test("unset nsfw throws ConfigError", async () => {
  setNsfw(undefined);
  const err = await runMonthly(opts(), { client: fakeClient({}), store }).catch(e => e);
  expect(err).toBeInstanceOf(ConfigError);
  expect(err.message).toContain("set nsfw in config.json");
});

test("nsfw differing from last month throws unless force", async () => {
  store.writeSnapshot(snap("2026-12", { nsfw: true }));
  const err = await runMonthly(opts(), { client: fakeClient({}), store }).catch(e => e);
  expect(err).toBeInstanceOf(ConfigError);
  expect(err.message).toContain("true");
  expect(err.message).toContain("false");
  const r = await runMonthly(opts({ force: true }), { client: fakeClient({}), store });
  expect(r.outcome).toBe("saved");
});

test("dropped-out anime fetched and recorded with its MAL numbers", async () => {
  previous([5000]);
  const client = fakeClient({});
  await runMonthly(opts(), { client, store });
  expect(client.fetched).toEqual([5000]);
  expect(store.readSnapshot("2027-01")!.anime["5000"]).toMatchObject({ rank: 1500, popularity: 2500 });
});

test("404 → missing not_found, other id → merged:<id>, members 0 → bad_record, error → error:503", async () => {
  previous([5001, 5002, 5003, 5004]);
  const client = fakeClient({ anime: {
    5001: { kind: "not_found" },
    5002: { kind: "ok", id: 7777, record: record() },
    5003: { kind: "ok", id: 5003, record: record({ members: 0 }) },
    5004: { kind: "error", status: "503" },
  } });
  const r = await runMonthly(opts(), { client, store });
  const s = store.readSnapshot("2027-01")!;
  expect(s.missing).toEqual({ "5001": "not_found", "5002": "merged:7777", "5003": "bad_record", "5004": "error:503" });
  expect(s.anime["5001"]).toBeUndefined();
  expect(s.anime["7777"]).toBeUndefined();
  expect(r.status.missing).toEqual(s.missing);
  expect(r.status.counts.missing).toBe(4);
});

test("null rank/mean on a good dropped-out record is stored", async () => {
  previous([5000]);
  const client = fakeClient({ anime: { 5000: { kind: "ok", id: 5000, record: record({ rank: null, mean: null }) } } });
  await runMonthly(opts(), { client, store });
  expect(store.readSnapshot("2027-01")!.anime["5000"]).toMatchObject({ rank: null, mean: null });
});

test("removed ids are not fetched", async () => {
  previous([5000, 5001]);
  store.writeRemoved([5001]);
  const client = fakeClient({});
  const r = await runMonthly(opts(), { client, store });
  expect(client.fetched).toEqual([5000]);
  expect(r.removedChanged).toBe(false);
  expect(store.readSnapshot("2027-01")!.missing["5001"]).toBeUndefined();
});

test("removed id back on a list is recorded and removedChanged", async () => {
  store.writeRemoved([7, 9999]);
  const r = await runMonthly(opts(), { client: fakeClient({}), store });
  expect(r.removedChanged).toBe(true);
  expect(store.readRemoved()).toEqual([9999]);
  expect(store.readSnapshot("2027-01")!.anime["7"]).toBeDefined();
});

test("forced rerun keeps ids seen only in the overwritten month", async () => {
  store.writeSnapshot(snap("2027-01", { anime: { "6000": record() }, missing: { "6001": "error:503" } }));
  const client = fakeClient({});
  await runMonthly(opts({ force: true }), { client, store });
  expect(client.fetched.sort()).toEqual([6000, 6001]);
  const s = store.readSnapshot("2027-01")!;
  expect(s.anime["6000"]).toBeDefined();
  expect(s.anime["6001"]).toBeDefined();
});

test("forced rerun keeps an existing good record when refetch fails", async () => {
  store.writeSnapshot(snap("2027-01", { anime: { "6000": record({ rank: 1234 }) } }));
  const client = fakeClient({ anime: { 6000: { kind: "error", status: "502" } } });
  await runMonthly(opts({ force: true }), { client, store });
  const s = store.readSnapshot("2027-01")!;
  expect(s.anime["6000"]!.rank).toBe(1234);
  expect(s.missing["6000"]).toBeUndefined();
});

test("KeyRejectedError during dropped-out fetches propagates and writes nothing", async () => {
  previous([5000]);
  const client = fakeClient({ anime: { 5000: new KeyRejectedError() } });
  await expect(runMonthly(opts(), { client, store })).rejects.toBeInstanceOf(KeyRejectedError);
  expect(existsSync(join(root, "data/snapshots/2027-01.json"))).toBe(false);
});

const errorsFor = (ids: number[], n: number) =>
  Object.fromEntries(ids.slice(0, n).map(id => [id, { kind: "error" as const, status: "503" }]));
const hundred = Array.from({ length: 100 }, (_, i) => 5000 + i);

test("outage: 11 of 100 dropped-out error → saved_with_outage, snapshot still written", async () => {
  previous(hundred);
  const r = await runMonthly(opts(), { client: fakeClient({ anime: errorsFor(hundred, 11) }), store });
  expect(r.outcome).toBe("saved_with_outage");
  expect(r.status.outcome).toBe("saved_with_outage");
  expect(store.readSnapshot("2027-01")).not.toBeNull();
});

test("10 of 100 is not an outage", async () => {
  previous(hundred);
  const r = await runMonthly(opts(), { client: fakeClient({ anime: errorsFor(hundred, 10) }), store });
  expect(r.outcome).toBe("saved");
});

test("not_found does not count toward an outage", async () => {
  previous(hundred);
  const anime = Object.fromEntries(hundred.slice(0, 50).map(id => [id, { kind: "not_found" as const }]));
  const r = await runMonthly(opts(), { client: fakeClient({ anime }), store });
  expect(r.outcome).toBe("saved");
});

test("every tracked id ends in anime or missing", async () => {
  previous([5000, 5001], { missing: { "5002": "error:503" } });
  const client = fakeClient({ anime: { 5001: { kind: "not_found" } } });
  await runMonthly(opts(), { client, store });
  const s = store.readSnapshot("2027-01")!;
  for (const id of [...Array.from({ length: 1000 }, (_, i) => i + 1), 5000, 5001, 5002]) {
    expect(s.anime[id] !== undefined || s.missing[id] !== undefined).toBe(true);
  }
});

test("a run of consecutive fetch errors stops fetching and marks the rest error:skipped", async () => {
  previous(hundred);
  const errs = Object.fromEntries(hundred.map(id => [id, { kind: "error" as const, status: "503" }]));
  const client = fakeClient({ anime: errs });
  const r = await runMonthly(opts(), { client, store });
  expect(client.fetched).toHaveLength(25);
  const s = store.readSnapshot("2027-01")!;
  expect(s.missing["5024"]).toBe("error:503");
  expect(s.missing["5025"]).toBe("error:skipped");
  expect(s.missing["5099"]).toBe("error:skipped");
  expect(r.outcome).toBe("saved_with_outage");
});

test("a success resets the consecutive-error count", async () => {
  previous(hundred);
  const errs: Record<number, { kind: "error"; status: string }> = {};
  for (const id of hundred) if (id % 20 !== 0) errs[id] = { kind: "error", status: "503" };
  const client = fakeClient({ anime: errs });
  await runMonthly(opts(), { client, store });
  expect(client.fetched).toHaveLength(100);
});

test("a list with a repeated anime is saved, and the message says which one was dropped", async () => {
  const top = [...listOf(1), ...listOf(486, 1)];
  const r = await runMonthly(opts(), { client: fakeClient({ top }), store, sleep: async () => {} });
  expect(r.outcome).toBe("saved");
  expect(store.readSnapshot("2027-01")!.top_rated).toEqual(listOf(1).map(e => e.id));
  expect(r.status.message).toContain("top_rated repeated 486");
});

test("the message says nothing about repeats when there are none", async () => {
  const r = await runMonthly(opts(), { client: fakeClient({}), store });
  expect(r.status.message).not.toContain("repeated");
});
