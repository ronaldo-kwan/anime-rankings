import { test, expect, beforeEach } from "bun:test";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseIds, removeIds, RemovalRefusedError } from "../../src/remove/remove";
import { main } from "../../src/remove/cli";
import { createFsStore, type Store } from "../../src/store";
import { record, snap } from "../helpers/factories";

let root: string;
let store: Store;
const ids1000 = Array.from({ length: 1000 }, (_, i) => i + 1);
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "mal-remove-"));
  store = createFsStore(root);
  store.writeSnapshot(snap("2026-12", { top_rated: [...ids1000.slice(0, 999), 2001], most_popular: [2001, 2002],
    anime: { "2001": record(), "2002": record(), "5": record() } }));
  store.writeSnapshot(snap("2027-01", { top_rated: ids1000, most_popular: ids1000, anime: { "5": record() },
    missing: { "2001": "not_found", "2002": "merged:3000", "2003": "error:503" } }));
});
const raw = () => readFileSync(join(root, "data/snapshots/2026-12.json"), "utf8") + readFileSync(join(root, "data/snapshots/2027-01.json"), "utf8");

test("parseIds accepts spaces and rejects junk", () => {
  expect(parseIds(" 123, 456 ,789")).toEqual([123, 456, 789]);
  expect(parseIds("ids: 1,2,2")).toEqual([1, 2]);
  expect(() => parseIds("")).toThrow();
  expect(() => parseIds("12a")).toThrow();
  expect(() => parseIds("1,,2")).toThrow();
  expect(() => parseIds("-3")).toThrow();
});

test("strips id from records, missing and old list arrays in every snapshot", () => {
  expect(removeIds([2001], store)).toEqual([2001]);
  const [dec, jan] = store.readAllSnapshots();
  expect(dec!.anime["2001"]).toBeUndefined();
  expect(dec!.top_rated).not.toContain(2001);
  expect(dec!.most_popular).toEqual([2002]);
  expect(jan!.missing["2001"]).toBeUndefined();
  expect(jan!.missing["2002"]).toBe("merged:3000");
});

test("old list can hold 999 ids after removal", () => {
  removeIds([2001], store);
  expect(store.readSnapshot("2026-12")!.top_rated).toHaveLength(999);
});

test("adds to removed.json", () => {
  store.writeRemoved([10]);
  removeIds([2001], store);
  expect(store.readRemoved()).toEqual([10, 2001]);
});

test("refuses an id that is on a current list or has a record, changing nothing", () => {
  const before = raw();
  const err = (() => { try { removeIds([2001, 5, 7], store); } catch (e) { return e; } })() as RemovalRefusedError;
  expect(err).toBeInstanceOf(RemovalRefusedError);
  expect(err.ids).toEqual([5, 7]);
  expect(err.message).toContain("5");
  expect(raw()).toBe(before);
  expect(store.readRemoved()).toEqual([]);
});

test("refuses an error:* id", () => {
  expect(() => removeIds([2003], store)).toThrow(RemovalRefusedError);
});

test("accepts merged:* id", () => {
  expect(removeIds([2002], store)).toEqual([2002]);
  expect(store.readSnapshot("2026-12")!.anime["2002"]).toBeUndefined();
});

test("cli exits 1 on refusal or bad input and 0 on success", () => {
  const logs: string[] = [];
  const log = (s: string) => logs.push(s);
  expect(main({ IDS: "abc" }, root, log)).toBe(1);
  expect(main({ IDS: "5" }, root, log)).toBe(1);
  expect(main({}, root, log)).toBe(1);
  expect(main({ IDS: "2001, 2002" }, root, log)).toBe(0);
  expect(logs.at(-1)).toContain("2001, 2002");
});
