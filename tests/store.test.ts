import { test, expect, beforeEach } from "bun:test";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createFsStore, latestBefore, monthsBetween, currentMonth, type Store } from "../src/store";
import { snap } from "./helpers/factories";

let root: string;
let store: Store;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "mal-store-"));
  store = createFsStore(root);
});

test("snapshots round-trip and list ascending", () => {
  store.writeSnapshot(snap("2027-02")); store.writeSnapshot(snap("2026-12"));
  expect(store.readAllSnapshots().map(s => s.month)).toEqual(["2026-12", "2027-02"]);
  expect(store.readSnapshot("2027-02")).toEqual(snap("2027-02"));
  expect(store.readSnapshot("2027-05")).toBeNull();
});

test("no snapshots directory reads as none", () => {
  expect(store.readAllSnapshots()).toEqual([]);
});

test("removed defaults to [] and is written sorted+deduped", () => {
  expect(store.readRemoved()).toEqual([]);
  store.writeRemoved([30, 10, 30]); expect(store.readRemoved()).toEqual([10, 30]);
});

test("config without nsfw reads as {}", () => { expect(store.readConfig().nsfw).toBeUndefined(); });

test("snapshot file ends with newline and is 2-space JSON", () => {
  store.writeSnapshot(snap("2026-12"));
  const raw = readFileSync(join(root, "data/snapshots/2026-12.json"), "utf8");
  expect(raw.endsWith("}\n")).toBe(true);
  expect(raw).toBe(JSON.stringify(snap("2026-12"), null, 2) + "\n");
});

test("status is written to data/status.json", () => {
  store.writeStatus({ run_at: "x", month: "2026-12", outcome: "saved", message: "",
    counts: { top_rated: 1, most_popular: 1, dropped_out: 0, recorded: 1, missing: 0 }, missing: {} });
  expect(JSON.parse(readFileSync(join(root, "data/status.json"), "utf8")).outcome).toBe("saved");
});

test("latestBefore is strictly before", () => {
  const all = [snap("2026-12"), snap("2027-01")];
  expect(latestBefore(all, "2027-01")?.month).toBe("2026-12");
  expect(latestBefore(all, "2026-12")).toBeNull();
});

test("monthsBetween crosses a year", () => {
  expect(monthsBetween("2026-11", "2027-02")).toEqual(["2026-11", "2026-12", "2027-01", "2027-02"]);
});

test("currentMonth uses UTC", () => {
  expect(currentMonth(new Date("2027-01-01T00:30:00+05:00"))).toBe("2026-12");
});
