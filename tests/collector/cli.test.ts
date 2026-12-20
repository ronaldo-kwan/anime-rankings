import { test, expect, beforeEach } from "bun:test";
import { mkdtempSync, readFileSync, writeFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { main, parseRunEnv } from "../../src/collector/cli";
import { fakeClient } from "../helpers/fake-client";
import { record, snap } from "../helpers/factories";
import { createFsStore } from "../../src/store";
import type { MalClient } from "../../src/collector/mal-client";

let root: string;
let outputs: Record<string, string>;
let logs: string[];
const now = new Date("2027-01-01T03:17:05.123Z");
const deps = (client: MalClient = fakeClient({})) => ({
  root, now, client, writeOutput: (k: string, v: string) => { outputs[k] = v; }, log: (s: string) => { logs.push(s); },
});
const env = (o: Record<string, string> = {}) => ({ MAL_CLIENT_ID: "test-id", ...o });
const readStatus = () => JSON.parse(readFileSync(join(root, "data/status.json"), "utf8"));
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "mal-cli-"));
  writeFileSync(join(root, "config.json"), JSON.stringify({ nsfw: false }));
  outputs = {};
  logs = [];
});

test("missing client id fails clearly", async () => {
  const code = await main({}, deps());
  expect(code).toBe(1);
  expect(readStatus().outcome).toBe("failed");
  expect(readStatus().message).toContain("MAL_CLIENT_ID is not set");
  expect(outputs.outcome).toBe("failed");
});

test("parseRunEnv reads FORCE/DRY_RUN/NSFW", () => {
  expect(parseRunEnv(env())).toEqual({ clientId: "test-id", force: false, dryRun: false, nsfwInput: undefined });
  expect(parseRunEnv(env({ FORCE: "true", DRY_RUN: "true", NSFW: "false" })))
    .toEqual({ clientId: "test-id", force: true, dryRun: true, nsfwInput: false });
  expect(parseRunEnv(env({ NSFW: "true" })).nsfwInput).toBe(true);
  expect(parseRunEnv(env({ NSFW: "" })).nsfwInput).toBeUndefined();
  expect(() => parseRunEnv({ MAL_CLIENT_ID: "" })).toThrow("MAL_CLIENT_ID is not set");
});

test("saved run writes status counts and outputs", async () => {
  expect(await main(env(), deps())).toBe(0);
  expect(outputs).toEqual({ outcome: "saved", outage: "false", snapshot_written: "true", month: "2027-01" });
  const st = readStatus();
  expect(st.outcome).toBe("saved");
  expect(st.run_at).toBe("2027-01-01T03:17:05Z");
  expect(st.counts.top_rated).toBe(1000);
  expect(createFsStore(root).readSnapshot("2027-01")!.fetched_at).toBe("2027-01-01T03:17:05Z");
});

test("outage run exits 0 with outage=true", async () => {
  const store = createFsStore(root);
  const anime: Record<string, ReturnType<typeof record>> = {};
  for (let i = 5000; i < 5010; i++) anime[i] = record();
  store.writeSnapshot(snap("2026-12", { anime }));
  const errs = Object.fromEntries([5000, 5001].map(id => [id, { kind: "error" as const, status: "503" }]));
  expect(await main(env(), deps(fakeClient({ anime: errs })))).toBe(0);
  expect(outputs.outage).toBe("true");
  expect(outputs.outcome).toBe("saved_with_outage");
});

test("skipped run exits 0 without writing a snapshot", async () => {
  createFsStore(root).writeSnapshot(snap("2027-01"));
  expect(await main(env(), deps())).toBe(0);
  expect(outputs).toMatchObject({ outcome: "skipped", snapshot_written: "false" });
  expect(readStatus().outcome).toBe("skipped");
});

test("ConfigError run writes failed status, exit 1, snapshot_written false", async () => {
  writeFileSync(join(root, "config.json"), "{}");
  expect(await main(env(), deps())).toBe(1);
  expect(outputs).toMatchObject({ outcome: "failed", snapshot_written: "false", outage: "false" });
  expect(readStatus().message).toContain("set nsfw");
  expect(logs.join("\n")).toContain("set nsfw");
});

test("dry run writes no status and no snapshot", async () => {
  const summary = join(root, "summary.md");
  expect(await main(env({ DRY_RUN: "true", NSFW: "true", GITHUB_STEP_SUMMARY: summary }), deps())).toBe(0);
  expect(existsSync(join(root, "data/status.json"))).toBe(false);
  expect(existsSync(join(root, "data/snapshots/2027-01.json"))).toBe(false);
  expect(outputs).toMatchObject({ outcome: "dry_run", snapshot_written: "false" });
  const md = readFileSync(summary, "utf8");
  expect(md).toContain("Top Rated");
  expect(md).toContain("| 50 | #50 | Anime 50 |");
  expect(md).not.toContain("| 51 |");
  expect(logs.join("\n")).toContain("Most Popular");
});

test("failed dry run still writes no status", async () => {
  expect(await main(env({ DRY_RUN: "true" }), deps())).toBe(1);
  expect(existsSync(join(root, "data/status.json"))).toBe(false);
});

test("month comes from UTC now", async () => {
  await main(env(), { ...deps(), now: new Date("2027-02-01T00:10:00+03:00") });
  expect(createFsStore(root).readSnapshot("2027-01")).not.toBeNull();
});

test("no fixture or test file contains the client id header value", () => {
  const header = ["X-MAL", "CLIENT-ID"].join("-") + ":";
  const files: string[] = [];
  const walk = (d: string) => readdirSync(d).forEach(f => {
    const p = join(d, f);
    statSync(p).isDirectory() ? walk(p) : files.push(p);
  });
  walk(join(import.meta.dir, ".."));
  const secret = process.env.MAL_CLIENT_ID;
  for (const f of files) {
    const text = readFileSync(f, "utf8");
    expect(text.toLowerCase().includes(header.toLowerCase())).toBe(false);
    if (secret) expect(text.includes(secret)).toBe(false);
  }
  expect(files.length).toBeGreaterThan(3);
});

test("a skipped backup run keeps the saved status of the same month", async () => {
  const store = createFsStore(root);
  store.writeSnapshot(snap("2027-01"));
  const saved = { run_at: "2027-01-01T03:20:00Z", month: "2027-01", outcome: "saved_with_outage" as const, message: "Saved 2027-01 with gaps",
    counts: { top_rated: 1000, most_popular: 1000, dropped_out: 40, recorded: 1500, missing: 30 }, missing: { "7": "error:503" as const } };
  store.writeStatus(saved);
  expect(await main(env(), deps())).toBe(0);
  expect(outputs.outcome).toBe("skipped");
  expect(readStatus()).toEqual(saved);
});

test("a skipped run still writes status when the saved one is for another month", async () => {
  const store = createFsStore(root);
  store.writeSnapshot(snap("2027-01"));
  store.writeStatus({ run_at: "2026-12-01T03:20:00Z", month: "2026-12", outcome: "saved", message: "old",
    counts: { top_rated: 1000, most_popular: 1000, dropped_out: 0, recorded: 1500, missing: 0 }, missing: {} });
  await main(env(), deps());
  expect(readStatus()).toMatchObject({ month: "2027-01", outcome: "skipped" });
});
