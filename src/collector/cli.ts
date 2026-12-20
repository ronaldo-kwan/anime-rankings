import { appendFileSync } from "node:fs";
import { createFsStore, currentMonth } from "../store";
import type { Snapshot, Status } from "../types";
import { createMalClient, type MalClient } from "./mal-client";
import { runMonthly } from "./run";

export interface RunEnv { clientId: string; force: boolean; dryRun: boolean; nsfwInput?: boolean }

const flag = (v: string | undefined) => v === "true";

export function parseRunEnv(env: Record<string, string | undefined>): RunEnv {
  const clientId = env.MAL_CLIENT_ID ?? "";
  if (clientId.trim() === "") throw new Error("MAL_CLIENT_ID is not set");
  const nsfw = env.NSFW;
  return {
    clientId,
    force: flag(env.FORCE),
    dryRun: flag(env.DRY_RUN),
    nsfwInput: nsfw === "true" ? true : nsfw === "false" ? false : undefined,
  };
}

const isoSeconds = (d: Date) => d.toISOString().replace(/\.\d{3}Z$/, "Z");

/** Markdown tables of the first 50 entries of each list, for comparing a dry run with MAL's website. */
function dryRunTables(s: Snapshot): string {
  const table = (name: string, ids: number[], field: "rank" | "popularity") => [
    `### ${name} (nsfw ${s.nsfw})`, "", "| Position | MAL # | Title |", "|---|---|---|",
    ...ids.slice(0, 50).map((id, i) => {
      const r = s.anime[id];
      const n = r?.[field];
      return `| ${i + 1} | ${n === null || n === undefined ? "n/a" : `#${n}`} | ${(r?.title ?? "?").replace(/\|/g, "\\|")} |`;
    }),
    "",
  ].join("\n");
  return [`## Dry run ${s.month}`, "", table("Top Rated", s.top_rated, "rank"), table("Most Popular", s.most_popular, "popularity")].join("\n");
}

/** A backup run that skips must not hide the 1st's result (and its missing list) for the same month. */
function keepsSavedStatus(prev: Status | null, month: string): boolean {
  return prev !== null && prev.month === month && (prev.outcome === "saved" || prev.outcome === "saved_with_outage");
}

export async function main(env: Record<string, string | undefined>, deps: {
  root: string; now: Date; client?: MalClient; writeOutput: (k: string, v: string) => void; log: (s: string) => void;
}): Promise<number> {
  const store = createFsStore(deps.root);
  const month = currentMonth(deps.now);
  const now = isoSeconds(deps.now);
  const dryRun = flag(env.DRY_RUN);
  deps.writeOutput("month", month);
  try {
    const e = parseRunEnv(env);
    const client = deps.client ?? createMalClient({ clientId: e.clientId });
    const r = await runMonthly({ month, now, force: e.force, dryRun: e.dryRun, nsfwInput: e.nsfwInput }, { client, store });
    if (r.outcome === "dry_run" && r.snapshot) {
      const md = dryRunTables(r.snapshot);
      deps.log(md);
      if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, md + "\n");
    } else if (!(r.outcome === "skipped" && keepsSavedStatus(store.readStatus(), month))) {
      store.writeStatus(r.status);
    }
    deps.log(r.status.message);
    deps.writeOutput("outcome", r.outcome);
    deps.writeOutput("outage", String(r.outcome === "saved_with_outage"));
    deps.writeOutput("snapshot_written", String(r.outcome === "saved" || r.outcome === "saved_with_outage"));
    return 0;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    deps.log(`Run failed: ${message}`);
    if (!dryRun) {
      const failed: Status = {
        run_at: now, month, outcome: "failed", message,
        counts: { top_rated: 0, most_popular: 0, dropped_out: 0, recorded: 0, missing: 0 }, missing: {},
      };
      store.writeStatus(failed);
    }
    deps.writeOutput("outcome", "failed");
    deps.writeOutput("outage", "false");
    deps.writeOutput("snapshot_written", "false");
    return 1;
  }
}

if (import.meta.main) {
  const code = await main(process.env, {
    root: process.cwd(),
    now: new Date(),
    writeOutput: (k, v) => { if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${k}=${v}\n`); },
    log: s => console.log(s),
  });
  process.exit(code);
}
