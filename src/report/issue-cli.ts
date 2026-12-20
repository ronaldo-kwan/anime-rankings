import { rmSync, writeFileSync } from "node:fs";
import { createFsStore } from "../store";
import { issueBody, lastKnownTitles } from "./issue";

/** Writes the review-issue body for the latest snapshot to `outfile`, or deletes `outfile` when there is nothing to review. */
export function writeIssueFile(root: string, outfile: string): void {
  const all = createFsStore(root).readAllSnapshots();
  const latest = all.at(-1);
  const body = latest ? issueBody(latest, lastKnownTitles(all)) : null;
  if (body === null) rmSync(outfile, { force: true });
  else writeFileSync(outfile, body);
}

if (import.meta.main) {
  const out = process.argv[2];
  if (!out) {
    console.error("usage: bun run src/report/issue-cli.ts <outfile>");
    process.exit(2);
  }
  writeIssueFile(process.cwd(), out);
}
