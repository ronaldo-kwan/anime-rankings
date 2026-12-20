import { test, expect } from "bun:test";
import { mkdtempSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { issueBody, lastKnownTitles } from "../../src/report/issue";
import { writeIssueFile } from "../../src/report/issue-cli";
import { createFsStore } from "../../src/store";
import { record, snap } from "../helpers/factories";

const s = snap("2027-01", { missing: { "23456": "not_found", "34567": "merged:999", "45678": "error:503" } });
const titles = new Map([[23456, "Old Show"], [34567, "Twin <Show>"]]);

test("issueBody lists not_found and merged ids with remove input", () => {
  const body = issueBody(s, titles)!;
  expect(body).toContain("https://myanimelist.net/anime/23456");
  expect(body).toContain("Old Show");
  expect(body).toContain("https://myanimelist.net/anime/999");
  expect(body).toContain("ids: 23456,34567");
  expect(body).not.toContain("45678");
});

test("issueBody writes each entry as id, title, then what happened", () => {
  const body = issueBody(s, titles)!;
  expect(body).toContain("- [23456](https://myanimelist.net/anime/23456): Old Show, deleted on MyAnimeList (not found)");
  expect(body).toContain("- [34567](https://myanimelist.net/anime/34567): Twin <Show>, merged into [999](https://myanimelist.net/anime/999)");
});

test("issueBody is null when nothing to review (error:* only)", () => {
  expect(issueBody(snap("2027-01", { missing: { "1": "error:503", "2": "bad_record" } }), new Map())).toBeNull();
});

test("lastKnownTitles takes the latest record's title", () => {
  const t = lastKnownTitles([
    snap("2026-11", { anime: { "5": record({ title: "Old name" }) } }),
    snap("2026-12", { anime: { "5": record({ title: "New name" }) } }),
    snap("2027-01", { anime: {}, missing: { "5": "not_found" } }),
  ]);
  expect(t.get(5)).toBe("New name");
});

test("writeIssueFile writes the body, or deletes the file when there is nothing to review", () => {
  const root = mkdtempSync(join(tmpdir(), "mal-issue-"));
  const store = createFsStore(root);
  const out = join(root, "issue.md");
  store.writeSnapshot(snap("2026-12", { anime: { "23456": record({ title: "Old Show" }) } }));
  store.writeSnapshot(snap("2027-01", { missing: { "23456": "not_found" } }));
  writeIssueFile(root, out);
  expect(readFileSync(out, "utf8")).toContain("Old Show");
  store.writeSnapshot(snap("2027-02"));
  writeIssueFile(root, out);
  expect(existsSync(out)).toBe(false);
  writeFileSync(out, "stale");
  writeIssueFile(mkdtempSync(join(tmpdir(), "mal-empty-")), out);
  expect(existsSync(out)).toBe(false);
});
