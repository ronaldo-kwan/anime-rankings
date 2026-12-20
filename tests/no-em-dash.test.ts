import { test, expect } from "bun:test";
import { readFileSync } from "node:fs";

// The owner's writing rule: no em dashes anywhere in the project's own text (code, comments, docs, workflows, UI).
// Skipped: data/ (anime titles come from MyAnimeList), fonts, images and the lockfile.
const EM_DASH = String.fromCharCode(0x2014);
const SKIP = /^(data\/|site\/fonts\/|docs\/images\/)|\.(jpg|png|ttf|ico)$|^bun\.lock$/;

const listed = Bun.spawnSync(["git", "ls-files", "--cached", "--others", "--exclude-standard"]).stdout.toString();
const files = [...new Set(listed.split("\n").filter(f => f !== "" && !SKIP.test(f)))];

test("the project lists files to check", () => {
  expect(files.length).toBeGreaterThan(30);
});

for (const f of files) {
  test(`${f} has no em dashes`, () => {
    let text: string;
    try { text = readFileSync(f, "utf8"); } catch { return; } // listed but deleted in the working tree
    const lines = text.split("\n").flatMap((l, i) => (l.includes(EM_DASH) ? [`${i + 1}: ${l.trim().slice(0, 120)}`] : []));
    expect(lines).toEqual([]);
  });
}
