import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Config, Snapshot, Status } from "./types";

export interface Store {
  readAllSnapshots(): Snapshot[];
  readSnapshot(month: string): Snapshot | null;
  writeSnapshot(s: Snapshot): void;
  readRemoved(): number[];
  writeRemoved(ids: number[]): void;
  readConfig(): Config;
  readStatus(): Status | null;
  writeStatus(s: Status): void;
}

const MONTH_FILE = /^\d{4}-\d{2}\.json$/;

function readJson<T>(path: string, fallback: T): T {
  if (!existsSync(path)) return fallback;
  return JSON.parse(readFileSync(path, "utf8")) as T;
}

/** Writes 2-space JSON plus a newline via a temp file and rename, so a crash never leaves half a file. */
function writeJson(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp-${process.pid}`;
  writeFileSync(tmp, JSON.stringify(value, null, 2) + "\n");
  renameSync(tmp, path);
}

export function createFsStore(root: string): Store {
  const snapDir = join(root, "data", "snapshots");
  const snapPath = (month: string) => join(snapDir, `${month}.json`);
  const removedPath = join(root, "data", "removed.json");
  return {
    readAllSnapshots() {
      if (!existsSync(snapDir)) return [];
      return readdirSync(snapDir).filter(f => MONTH_FILE.test(f)).sort()
        .map(f => JSON.parse(readFileSync(join(snapDir, f), "utf8")) as Snapshot);
    },
    readSnapshot(month) {
      return readJson<Snapshot | null>(snapPath(month), null);
    },
    writeSnapshot(s) { writeJson(snapPath(s.month), s); },
    readRemoved() { return readJson<number[]>(removedPath, []); },
    writeRemoved(ids) { writeJson(removedPath, [...new Set(ids)].sort((a, b) => a - b)); },
    readConfig() { return readJson<Config>(join(root, "config.json"), {}); },
    readStatus() { return readJson<Status | null>(join(root, "data", "status.json"), null); },
    writeStatus(s) { writeJson(join(root, "data", "status.json"), s); },
  };
}

/** The latest snapshot strictly before `month`, or null. */
export function latestBefore(snapshots: Snapshot[], month: string): Snapshot | null {
  let best: Snapshot | null = null;
  for (const s of snapshots) if (s.month < month && (!best || s.month > best.month)) best = s;
  return best;
}

/** Every "YYYY-MM" from first to last, inclusive. */
export function monthsBetween(first: string, last: string): string[] {
  const out: string[] = [];
  let [y, m] = first.split("-").map(Number) as [number, number];
  const end = last;
  for (;;) {
    const cur = `${y}-${String(m).padStart(2, "0")}`;
    if (cur > end) break;
    out.push(cur);
    m += 1;
    if (m === 13) { m = 1; y += 1; }
  }
  return out;
}

export function currentMonth(d: Date): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}
