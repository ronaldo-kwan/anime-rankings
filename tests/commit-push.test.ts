import { test, expect } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const script = join(import.meta.dir, "../scripts/commit-push.sh");
const me = { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" };

function run(cwd: string, ...cmd: string[]): string {
  const r = Bun.spawnSync(cmd, { cwd, env: { ...process.env, ...me } });
  if (r.exitCode !== 0) throw new Error(`${cmd.join(" ")} failed: ${r.stderr}`);
  return r.stdout.toString();
}

test("commit-push still saves the month when main moved during the run and status.json isn't committed yet", () => {
  const dir = mkdtempSync(join(tmpdir(), "commit-push-"));
  try {
    run(dir, "git", "init", "-q", "--bare", "-b", "main", "origin.git");
    run(dir, "git", "clone", "-q", "origin.git", "owner");
    const owner = join(dir, "owner");
    run(owner, "git", "checkout", "-q", "-B", "main");
    mkdirSync(join(owner, "data"));
    writeFileSync(join(owner, "data/month.json"), "old\n");
    writeFileSync(join(owner, "data/status.json"), "old\n");
    run(owner, "git", "add", ".");
    run(owner, "git", "commit", "-qm", "init");
    run(owner, "git", "push", "-q", "origin", "main");
    run(dir, "git", "clone", "-q", "origin.git", "bot");
    writeFileSync(join(owner, "README"), "pushed while the bot was collecting\n");
    run(owner, "git", "add", ".");
    run(owner, "git", "commit", "-qm", "owner push");
    run(owner, "git", "push", "-q", "origin", "main");

    const bot = join(dir, "bot");
    writeFileSync(join(bot, "data/month.json"), "new\n");
    writeFileSync(join(bot, "data/status.json"), "new\n");
    run(bot, "bash", script, "data: 2027-01", "data/month.json");

    expect(run(dir, "git", "-C", "origin.git", "log", "--format=%s", "main").trim().split("\n")).toEqual(["data: 2027-01", "owner push", "init"]);
    // The status file is still there, uncommitted, for the workflow's next step.
    expect(readFileSync(join(bot, "data/status.json"), "utf8")).toBe("new\n");
    expect(run(bot, "git", "status", "--porcelain").trim()).toBe("M data/status.json");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
