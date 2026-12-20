import { test, expect } from "bun:test";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dir, "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");
const monthly = read(".github/workflows/monthly.yml");
const remove = read(".github/workflows/remove.yml");
const deploy = read(".github/workflows/deploy.yml");

test("monthly schedule, concurrency and permissions", () => {
  expect(monthly).toContain(`cron: "17 3 1,3 * *"`);
  expect(monthly).toMatch(/group:\s*data/);
  expect(monthly).toMatch(/cancel-in-progress:\s*false/);
  for (const p of ["contents: write", "issues: write", "actions: write", "pages: write", "id-token: write"]) expect(monthly).toContain(p);
  expect(monthly).toContain("secrets.MAL_CLIENT_ID");
  expect(monthly).toContain("ref: main");
  for (const input of ["force:", "dry_run:", "nsfw:"]) expect(monthly).toContain(input);
});

test("monthly never commits or deploys on a dry run, and alerts on an outage", () => {
  expect(monthly).toContain("inputs.dry_run != true");
  expect(monthly).toContain("uses: ./.github/workflows/deploy.yml");
  expect(monthly).toContain("needs.collect.outputs.outage == 'true'");
  expect(monthly).toContain("gh workflow enable monthly.yml");
});

test("remove shares the data group", () => {
  expect(remove).toMatch(/group:\s*data/);
  expect(remove).toMatch(/cancel-in-progress:\s*false/);
  expect(remove).toContain("workflow_dispatch");
  expect(remove).toContain("uses: ./.github/workflows/deploy.yml");
});

test("deploy uses the pages group and is callable", () => {
  expect(deploy).toMatch(/group:\s*pages/);
  expect(deploy).toContain("workflow_call");
  expect(deploy).toContain("ref: main");
  for (const p of ["site/**", "src/builder/**"]) expect(deploy).toContain(p);
});

test("every workflow pins bun via .bun-version and installs from the lockfile", () => {
  for (const w of [monthly, remove, deploy]) {
    expect(w).toContain("bun-version-file: .bun-version");
    expect(w).toContain("bun install --frozen-lockfile");
  }
});

test("workflow inputs reach shell commands only through env, never inline", () => {
  for (const w of [monthly, remove]) {
    for (const line of w.split("\n").filter(l => l.includes("${{ inputs."))) {
      expect(line).toMatch(/^\s*[A-Z_]+: \$\{\{ inputs\.\w+ \}\}\s*$/);
    }
  }
  expect(remove).toContain("IDS: ${{ inputs.ids }}");
});

test("helper scripts are executable", () => {
  for (const s of ["scripts/commit-push.sh", "scripts/sync-issue.sh"]) {
    expect(statSync(join(root, s)).mode & 0o111).not.toBe(0);
  }
});

test("every workflow is valid YAML with the expected jobs", () => {
  const jobs = (text: string) => Object.keys((Bun.YAML.parse(text) as { jobs: object }).jobs);
  expect(jobs(monthly)).toEqual(["collect", "deploy", "outage-alert"]);
  expect(jobs(remove)).toEqual(["remove", "deploy"]);
  expect(jobs(deploy)).toEqual(["deploy"]);
});

test("tests run on every push and pull request", () => {
  const t = read(".github/workflows/test.yml");
  expect(t).toMatch(/on:\s*\n\s*push:/);
  expect(t).toContain("pull_request:");
  for (const s of ["bun-version-file: .bun-version", "bun install --frozen-lockfile", "bun test", "bun run typecheck"]) expect(t).toContain(s);
  expect(t).toContain("contents: read");
});

test("monthly deploys whenever the month is saved or skipped, even if a later step failed", () => {
  expect(monthly).toContain(`contains(fromJSON('["saved","saved_with_outage","skipped"]'), needs.collect.outputs.outcome)`);
  expect(monthly).toContain("!cancelled()");
});

test("only the deploy jobs get Pages permissions", () => {
  const top = monthly.slice(0, monthly.indexOf("jobs:"));
  expect(top).not.toContain("id-token");
  expect(top).not.toContain("pages: write");
  const collect = monthly.slice(monthly.indexOf("  collect:"), monthly.indexOf("  deploy:"));
  expect(collect).not.toContain("id-token");
  const rtop = remove.slice(0, remove.indexOf("jobs:"));
  expect(rtop).not.toContain("id-token");
});

test("deploy also runs when the builder's shared files change", () => {
  for (const p of ["src/store.ts", "src/types.ts"]) expect(deploy).toContain(p);
});
