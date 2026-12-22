# MAL Rankings Tracker Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A repo whose monthly GitHub Actions job records MyAnimeList's top-1,000 Top Rated and Most Popular lists into JSON snapshots, and a static GitHub Pages site showing the latest lists and each anime's rank/score/member history.

**Architecture:** TypeScript run by Bun. A collector (MAL API client → validation → monthly snapshot), a removal tool, and a builder (snapshots → site JSON) share one set of types and one file store. One static page plus one bundled script read the built JSON: both lists with a switch, title search, pages of 100 and a history modal with hand-drawn SVG charts, in the look and motion of prototype 1 · Ledger. Three workflows: `monthly.yml` (collect + save + report), `remove.yml` (owner's manual removal), `deploy.yml` (build + publish, reusable).

**Tech Stack:** Bun (runtime, `bun test`, `bun build`, built-in `fetch`), TypeScript (no third-party runtime dependencies, charts are hand-drawn SVG), GitHub Actions, GitHub Pages, `gh` CLI inside workflows.

**Spec:** `docs/superpowers/specs/2026-12-20-mal-rankings-design.md` (approved 2026-12-20). Read it before starting. This plan argues from it.

## Global Constraints

- **No `git commit` / `git push` / `gh repo create` by the implementer** unless the owner asks for it in that request (owner's standing rule). Tasks end with a checkpoint (all tests pass), not a commit. Task 11 lists the owner-approved launch actions.
- Never type, store or echo the MAL client ID. It exists only as the repo secret `MAL_CLIENT_ID` (owner sets it) and the env var of the same name.
- API base `https://api.myanimelist.net/v2`, header `X-MAL-CLIENT-ID`, ranking `limit=500`, `ranking_type=all` (Top Rated) and `bypopularity` (Most Popular).
- Fields (exact): `mean,rank,popularity,num_list_users,main_picture,alternative_titles,media_type,start_season`.
- ≥ 1000 ms between any two MAL requests. Retry 429/5xx/network errors with backoff. 401/403 never retried.
- Each list must be exactly 1,000 entries. List refetched up to 3 times on validation failure.
- Outage alert threshold: more than 10% of dropped-out anime `missing` with `error:*` or `bad_record`.
- Cron `17 3 1,3 * *` (UTC). Months are `YYYY-MM` in UTC.
- Concurrency groups: `data` (monthly + remove, `cancel-in-progress: false`), `pages` (deploy job, `cancel-in-progress: false`).
- Footer text, verbatim: `Data from MyAnimeList via its API. Not affiliated with MyAnimeList.`
- Issue title, verbatim: `Anime deleted on MyAnimeList: review`. Label `mal-deleted`.
- `config.json` ships as `{}` (no `nsfw`). Snapshots, `data/removed.json` and `data/status.json` are the only committed data. `dist/` is never committed.
- No runtime dependencies (uPlot was used at first and removed after launch). Only dev dependency: `@types/bun` (as added by `bun init`). Nothing else.
- Render MAL text into HTML only through `escapeHtml` (Task 8).
- Roboto is self-hosted: web TTF files (weights 300, 400, 500) from Google's Roboto v3.016 release and their SIL Open Font License (`OFL.txt`) under `site/fonts/`. At runtime the page requests nothing from third parties except MAL's cover images.
- Every animation, and the smoothed scrolling, runs only under `prefers-reduced-motion: no-preference`, watched live. With `reduce` everything is shown in its final place.
- Look and behaviour: the spec's Pages section, with prototype 1 · Ledger (https://claude.ai/artifact/YWTvpsWnms13EUmt8FiSnT#artboard-Main) as the visual reference. Its sample numbers and "Sample anime" rows are not data.

## Review Focus

1. **MAL omits absent fields instead of sending `null`** (unscored anime have no `mean` key, no `alternative_titles.en`). Expect `null` in records, never `undefined` or a crash. → Task 2 test `normalizes omitted fields to null`.
2. **A ranking page shorter than 500 with `paging.next` present.** Expect the client to keep paging by offset until 1,000 entries or no `next`. → Task 2 test `follows paging until 1000 entries`.
3. **An error response with a non-JSON body** (HTML 503 page from a proxy). Expect it treated as `error:503` / retried, not a JSON parse crash. → Task 2 test `non-JSON error body is an error status`.
4. **Titles containing HTML** (`<`, `&`, quotes). Expect them shown as text, never interpreted. → Task 8 test `rowHtml escapes titles`.
5. **Running without `MAL_CLIENT_ID`** (locally or a missing secret). Expect a clear "MAL_CLIENT_ID is not set" failure before any request, and a failed `status.json`. → Task 5 test `missing client id fails clearly`.

---

## File Structure

```
anime-rankings/
  package.json, bun.lock, tsconfig.json, .bun-version, .gitignore, README.md
  config.json                      {} until the owner sets nsfw
  data/snapshots/.gitkeep
  data/removed.json                []
  src/types.ts                     shared types (Task 1)
  src/store.ts                     file store + month helpers (Task 1)
  src/collector/mal-client.ts      HTTP, paging, retries, rate spacing, normalize (Task 2)
  src/collector/validate.ts        list validation + refetch (Task 3)
  src/collector/run.ts             monthly run orchestration (Task 4)
  src/collector/cli.ts             env parsing, status, GITHUB_OUTPUT, dry-run summary (Task 5)
  src/report/issue.ts              review-issue body (Task 5)
  src/report/issue-cli.ts          writes issue body file from latest snapshot (Task 5)
  src/remove/remove.ts, cli.ts     manual removal (Task 6)
  src/builder/movement.ts          movement rules (Task 7)
  src/builder/build.ts             snapshots → SiteData, writeSiteData (Task 7)
  scripts/build-site.ts            full site build into dist/ (Task 8)
  scripts/serve.ts                 local preview of dist/ (Task 8)
  site/src/lib.ts                  pure helpers: escaping, labels, URL state, paging, search, glide (Task 8)
  site/fonts/                      Roboto web TTFs + OFL.txt (Task 9)
  site/index.html, style.css       the one page (Task 9)
  site/src/app.ts                  list, switch, search, pager, modal, URL/history (Task 9)
  site/src/charts.ts               the three SVG charts (Task 9)
  site/src/chart-math.ts           chart scales, ticks and paths, no DOM (Task 9)
  site/src/smooth-scroll.ts        smoothed wheel scrolling (Task 9)
  scripts/commit-push.sh           add/commit/push with one rebase retry (Task 10)
  scripts/sync-issue.sh            create/edit/close the review issue (Task 10)
  .github/workflows/monthly.yml, remove.yml, deploy.yml (Task 10)
  tests/**                         bun tests, mirroring src/ (+ tests/helpers/)
```

---

### Task 1: Project setup, shared types, file store

**Files:**
- Create: `package.json`, `tsconfig.json`, `.bun-version`, `.gitignore`, `config.json`, `data/removed.json`, `data/snapshots/.gitkeep`
- Create: `src/types.ts`, `src/store.ts`
- Test: `tests/store.test.ts`

**Interfaces:**
- Produces (`src/types.ts`):
  ```ts
  export type ListKind = "top_rated" | "most_popular";
  export interface AnimeRecord {
    title: string; title_en: string | null; picture: string | null;
    media_type: string | null; start_season: string | null;
    mean: number | null; rank: number | null; popularity: number | null; members: number | null;
  }
  export type MissingReason = "not_found" | `merged:${number}` | "bad_record" | `error:${string}`;
  export interface Snapshot {
    month: string; fetched_at: string; nsfw: boolean;
    top_rated: number[]; most_popular: number[];
    anime: Record<string, AnimeRecord>; missing: Record<string, MissingReason>;
  }
  export interface Config { nsfw?: boolean }
  export type RunOutcomeKind = "saved" | "saved_with_outage" | "skipped" | "dry_run" | "failed";
  export interface Status {
    run_at: string; month: string; outcome: RunOutcomeKind; message: string;
    counts: { top_rated: number; most_popular: number; dropped_out: number; recorded: number; missing: number };
    missing: Record<string, MissingReason>;
  }
  ```
- Produces (`src/store.ts`):
  ```ts
  export interface Store {
    readAllSnapshots(): Snapshot[];            // ascending by month
    readSnapshot(month: string): Snapshot | null;
    writeSnapshot(s: Snapshot): void;          // temp file + rename, JSON 2-space + "\n"
    readRemoved(): number[];                   // [] if file absent
    writeRemoved(ids: number[]): void;         // sorted ascending, deduped
    readConfig(): Config;                      // {} if absent
    writeStatus(s: Status): void;
  }
  export function createFsStore(root: string): Store;
  // paths: <root>/data/snapshots/YYYY-MM.json, <root>/data/removed.json,
  //        <root>/config.json, <root>/data/status.json
  export function latestBefore(snapshots: Snapshot[], month: string): Snapshot | null;
  export function monthsBetween(first: string, last: string): string[]; // inclusive
  export function currentMonth(d: Date): string;                       // UTC "YYYY-MM"
  ```

- [ ] **Step 1: Prerequisite check.** Run `bun --version`. If Bun is missing, stop and ask the owner to install it (installing it yourself needs their OK). Run `git init` in `mal-rankings/` if `.git` is absent (no commit).
- [ ] **Step 2: Scaffold.** `bun init -y`, then make `package.json` `"private": true` with scripts `test: "bun test"`, `build: "bun run scripts/build-site.ts"`, `collect: "bun run src/collector/cli.ts"`, `remove: "bun run src/remove/cli.ts"`, `serve: "bun run scripts/serve.ts"`. Write `.bun-version` with the output of `bun --version`. `tsconfig.json`: `strict: true`, `noUncheckedIndexedAccess: true`, `lib: ["ESNext","DOM"]`. `.gitignore`: `node_modules/`, `dist/`. `config.json` = `{}`, `data/removed.json` = `[]`. Delete any `index.ts` that `bun init` created.
- [ ] **Step 3: Write the failing tests** in `tests/store.test.ts` (use `mkdtempSync` temp roots):
  ```ts
  test("snapshots round-trip and list ascending", () => {
    store.writeSnapshot(snap("2027-02")); store.writeSnapshot(snap("2026-12"));
    expect(store.readAllSnapshots().map(s => s.month)).toEqual(["2026-12", "2027-02"]);
    expect(store.readSnapshot("2027-02")).toEqual(snap("2027-02"));
    expect(store.readSnapshot("2027-05")).toBeNull();
  });
  test("removed defaults to [] and is written sorted+deduped", () => {
    expect(store.readRemoved()).toEqual([]);
    store.writeRemoved([30, 10, 30]); expect(store.readRemoved()).toEqual([10, 30]);
  });
  test("config without nsfw reads as {}", () => { expect(store.readConfig().nsfw).toBeUndefined(); });
  test("snapshot file ends with newline and is 2-space JSON", () => { /* read raw text */ });
  test("latestBefore is strictly before", () => {
    const all = [snap("2026-12"), snap("2027-01")];
    expect(latestBefore(all, "2027-01")?.month).toBe("2026-12");
    expect(latestBefore(all, "2026-12")).toBeNull();
  });
  test("monthsBetween crosses a year", () => {
    expect(monthsBetween("2026-11", "2027-02")).toEqual(["2026-11","2026-12","2027-01","2027-02"]);
  });
  test("currentMonth uses UTC", () => {
    expect(currentMonth(new Date("2027-01-01T00:30:00+05:00"))).toBe("2026-12");
  });
  ```
  `snap(month)` is a helper in `tests/helpers/factories.ts` returning a minimal valid `Snapshot` (also add `record(overrides)` returning an `AnimeRecord`, and later tasks reuse both).
- [ ] **Step 4: Run** `bun test tests/store.test.ts`: expect FAIL (module not found).
- [ ] **Step 5: Implement** `src/types.ts` and `src/store.ts` with the signatures above (`node:fs` sync APIs).
- [ ] **Step 6: Run** `bun test`: expect PASS. Checkpoint (no commit).

---

### Task 2: MAL API client

**Files:**
- Create: `src/collector/mal-client.ts`
- Test: `tests/collector/mal-client.test.ts`, `tests/helpers/fake-mal.ts`

**Interfaces:**
- Consumes: `AnimeRecord`, `ListKind` (Task 1).
- Produces:
  ```ts
  export const FIELDS = "mean,rank,popularity,num_list_users,main_picture,alternative_titles,media_type,start_season";
  export class KeyRejectedError extends Error {}                       // "MAL client ID rejected"
  export class AccessBlockedError extends Error { constructor(public status: number, public body: string) }
  export class RequestFailedError extends Error { constructor(public status: string) } // ranking failure after retries
  export interface ListEntry { id: number; record: AnimeRecord }
  export type AnimeFetchResult =
    | { kind: "ok"; id: number; record: AnimeRecord }   // id = id MAL returned
    | { kind: "not_found" }
    | { kind: "error"; status: string };                // "503", "network", "bad_json"
  export interface MalClient {
    fetchRanking(kind: ListKind, nsfw: boolean): Promise<ListEntry[]>;  // pages until 1000 or no next
    fetchAnime(id: number): Promise<AnimeFetchResult>;
  }
  export interface MalClientOptions {
    clientId: string; fetch?: typeof fetch; sleep?: (ms: number) => Promise<void>;
    minIntervalMs?: number;  // default 1000
    maxAttempts?: number;    // default 4 (backoff 2s, 4s, 8s via sleep)
  }
  export function createMalClient(o: MalClientOptions): MalClient;
  export function toRecord(node: unknown): AnimeRecord;
  ```
- `tests/helpers/fake-mal.ts` produces `fakeFetch(routes: (url: URL) => Response | Promise<Response>): { fetch: typeof fetch; calls: URL[]; headers: Headers[] }` and `apiNode(id, overrides?)` building a MAL-shaped node (`{ id, title, main_picture: { medium }, alternative_titles: { en }, mean, rank, popularity, num_list_users, media_type, start_season: { year, season } }`) and `rankingPage(nodes, next?: boolean)` → `{ data: [{ node, ranking: { rank } }], paging: { next? } }`.

- [ ] **Step 1: Write the failing tests:**
  ```ts
  test("ranking uses ranking_type, limit, offset, fields, nsfw and the header", async () => {
    // fake returns 2 pages of 500
    await client.fetchRanking("top_rated", true);
    const u = calls[0]!;
    expect(u.pathname).toBe("/v2/anime/ranking");
    expect(u.searchParams.get("ranking_type")).toBe("all");
    expect(u.searchParams.get("limit")).toBe("500");
    expect(u.searchParams.get("offset")).toBe("0");
    expect(u.searchParams.get("fields")).toBe(FIELDS);
    expect(u.searchParams.get("nsfw")).toBe("true");
    expect(calls[1]!.searchParams.get("offset")).toBe("500");
    expect(headers[0]!.get("X-MAL-CLIENT-ID")).toBe("test-id");
  });
  test("most_popular maps to bypopularity and omits nsfw when false", ...);
  test("follows paging until 1000 entries", ...);           // pages of 100 with next → 10 calls, 1000 entries
  test("stops when paging.next is absent", ...);            // returns what it has (validation judges length)
  test("uses node.rank/node.popularity, not ranking.rank", ...);
  test("normalizes omitted fields to null", () => {
    const r = toRecord({ id: 1, title: "X" });
    expect(r).toEqual({ title: "X", title_en: null, picture: null, media_type: null,
      start_season: null, mean: null, rank: null, popularity: null, members: null });
  });
  test("empty English title becomes null; start_season formats as '2009 spring'", ...);
  test("waits >= minIntervalMs between requests", ...);     // fake sleep records ms, fake clock
  test("retries 429 and 5xx with backoff then succeeds", ...);
  test("non-JSON error body is an error status", async () => {
    // fetchAnime: 503 text/html every attempt → { kind: "error", status: "503" }, 4 attempts
  });
  test("fetchAnime 404 → not_found without retry", ...);
  test("fetchAnime returns MAL's id (merge detection is the caller's job)", ...);
  test("401 throws KeyRejectedError without retry", ...);
  test("403 with invalid_client body throws KeyRejectedError; other 403 throws AccessBlockedError with body", ...);
  test("ranking still failing after retries throws RequestFailedError", ...);
  ```
- [ ] **Step 2: Run** `bun test tests/collector/mal-client.test.ts`: expect FAIL.
- [ ] **Step 3: Implement** per the interface. Track the last request time and `sleep` the remainder before each request (including retries). `picture` = `main_picture.medium ?? main_picture.large ?? null`. A 200 whose body fails `JSON.parse` → `error:bad_json` (retried like 5xx). Network exceptions → status `network`.
- [ ] **Step 4: Run** `bun test`: expect PASS. Checkpoint.

---

### Task 3: List validation with refetch

**Files:**
- Create: `src/collector/validate.ts`
- Test: `tests/collector/validate.test.ts`

**Interfaces:**
- Consumes: `MalClient`, `ListEntry` (Task 2).
- Produces:
  ```ts
  export function validateList(kind: ListKind, entries: ListEntry[]): string[];  // [] = valid
  export class ListValidationError extends Error { constructor(public kind: ListKind, public errors: string[]) }
  export function fetchValidatedList(client: MalClient, kind: ListKind, nsfw: boolean, maxRefetches?: number /*3*/): Promise<ListEntry[]>;
  ```
  Rules: length exactly 1000, no duplicate ids, every entry `popularity > 0` and `members > 0`, and `top_rated` entries also need non-null `rank` and `mean`. Error strings name the rule and up to 5 offending ids.

- [ ] **Step 1: Write the failing tests:** `valid list passes`, `999 entries fails`, `duplicate id fails`, `members 0 fails`, `null popularity fails`, `top_rated with null mean fails but most_popular with null mean passes`, `refetches until valid (fails twice, then valid → 3 calls)`, `throws ListValidationError after 1 + 3 attempts`, `RequestFailedError/KeyRejectedError propagate without refetch`.
- [ ] **Step 2: Run**: expect FAIL. **Step 3: Implement.** **Step 4: Run** `bun test`: expect PASS. Checkpoint.

---

### Task 4: Monthly run orchestration

**Files:**
- Create: `src/collector/run.ts`
- Test: `tests/collector/run.test.ts`

**Interfaces:**
- Consumes: `Store`, `latestBefore` (Task 1), `MalClient` (Task 2), `fetchValidatedList` (Task 3).
- Produces:
  ```ts
  export interface RunOptions { month: string; now: string; force: boolean; dryRun: boolean; nsfwInput?: boolean }
  export class ConfigError extends Error {}
  export interface RunResult {
    outcome: "saved" | "saved_with_outage" | "skipped" | "dry_run";
    snapshot: Snapshot | null;        // what was written (or would be, for dry_run)
    removedChanged: boolean;
    status: Status;                   // outcome copied in, message human-readable
  }
  export function runMonthly(o: RunOptions, deps: { client: MalClient; store: Store }): Promise<RunResult>;
  ```
  Order (spec "Monthly run steps"): (0) if `store.readSnapshot(month)` exists and `!force && !dryRun` → `skipped`, no requests. nsfw: dry run uses `nsfwInput` (ConfigError if absent). Otherwise `config.nsfw` must be a boolean (ConfigError "set nsfw in config.json" otherwise) and must equal `latestBefore(all, month)?.nsfw` unless `force` (ConfigError naming both values). (1) both lists via `fetchValidatedList`. (2) tracked = ids in every snapshot's `anime` ∪ `missing` (including this month's existing file) minus removed, and dropped-out = tracked minus list ids. (3) per dropped-out id, `fetchAnime`: `ok` with same id and `popularity>0 && members>0` → record, `ok` with other id → `merged:<id>`, `ok` failing the check → `bad_record`, `not_found` → `not_found`, `error` → `error:<status>`. If this month's existing file has a record for an id that now lands in `missing`, keep that record instead. (4) removed ids present in a list are dropped from removed (`removedChanged`). Outage when `count(error:* | bad_record) > 0.10 * droppedOut.length`. Write snapshot (+ removed) unless dry run. `fetched_at = now`.

- [ ] **Step 1: Write the failing tests** (temp-dir store + fake client implementing `MalClient` directly, no HTTP):
  ```ts
  test("first month saves both lists, no dropped-out fetches", ...);       // outcome "saved", 2000-ish records
  test("existing month skips with no requests unless force", ...);
  test("dry run writes nothing and needs nsfwInput", ...);
  test("unset nsfw throws ConfigError", ...);
  test("nsfw differing from last month throws unless force", ...);
  test("dropped-out anime fetched and recorded with its MAL numbers", ...);
  test("404 → missing not_found; other id → merged:<id>; members 0 → bad_record; error → error:503", ...);
  test("null rank/mean on a good dropped-out record is stored", ...);
  test("removed ids are not fetched", ...);
  test("removed id back on a list is recorded and removedChanged", ...);
  test("forced rerun keeps ids seen only in the overwritten month", ...);
  test("forced rerun keeps an existing good record when refetch fails", ...);
  test("KeyRejectedError during dropped-out fetches propagates and writes nothing", ...);
  test("outage: 11 of 100 dropped-out error → saved_with_outage, snapshot still written", ...);
  test("10 of 100 is not an outage", ...);
  test("every tracked id ends in anime or missing", ...);
  ```
- [ ] **Step 2: Run**: expect FAIL. **Step 3: Implement.** **Step 4: Run** `bun test`: expect PASS. Checkpoint.

---

### Task 5: Collector CLI, status file, review-issue body

**Files:**
- Create: `src/collector/cli.ts`, `src/report/issue.ts`, `src/report/issue-cli.ts`
- Test: `tests/collector/cli.test.ts`, `tests/report/issue.test.ts`

**Interfaces:**
- Consumes: Tasks 1–4.
- Produces:
  ```ts
  // cli.ts
  export interface RunEnv { clientId: string; force: boolean; dryRun: boolean; nsfwInput?: boolean }
  export function parseRunEnv(env: Record<string, string | undefined>): RunEnv;
  //   reads MAL_CLIENT_ID, FORCE, DRY_RUN, NSFW ("true"/"false"/""), throws "MAL_CLIENT_ID is not set"
  export function main(env: Record<string, string | undefined>, deps: {
    root: string; now: Date; client?: MalClient; writeOutput: (k: string, v: string) => void; log: (s: string) => void;
  }): Promise<number>;  // exit code: 0 saved/saved_with_outage/skipped/dry_run, 1 any failure
  // issue.ts
  export function issueBody(snapshot: Snapshot, titles: Map<number, string>): string | null; // null = close issue
  export function lastKnownTitles(snapshots: Snapshot[]): Map<number, string>;
  ```
  `main` always writes `data/status.json` except on dry run, including on any thrown error (outcome `failed`, message = error message. The error is still returned as exit 1, not swallowed). Outputs via `writeOutput`: `outcome`, `outage` (`true`/`false`), `snapshot_written` (`true`/`false`). On dry run, log a markdown table of the first 50 entries of each list (position, MAL number, title) and append it to `$GITHUB_STEP_SUMMARY` when set. When run as a script (`import.meta.main`), wire real env, `Date`, `GITHUB_OUTPUT` appends, `console.log`, root = cwd.
  `issueBody` lists every `not_found`/`merged:*` id of the snapshot as a line with `https://myanimelist.net/anime/<id>`, last known title, reason, then the exact input line `ids: <comma-separated ids>` for `remove.yml`. `issue-cli.ts <outfile>` writes the body for the latest snapshot to `<outfile>`, or deletes `<outfile>` and writes nothing when `issueBody` is null.

- [ ] **Step 1: Write the failing tests:**
  ```ts
  test("missing client id fails clearly", async () => {
    const code = await main({}, deps);
    expect(code).toBe(1);
    expect(readStatus().outcome).toBe("failed");
    expect(readStatus().message).toContain("MAL_CLIENT_ID is not set");
  });
  test("parseRunEnv reads FORCE/DRY_RUN/NSFW", ...);
  test("saved run writes status counts and outputs", ...);           // outcome saved, outage false, snapshot_written true
  test("outage run exits 0 with outage=true", ...);
  test("ConfigError run writes failed status, exit 1, snapshot_written false", ...);
  test("dry run writes no status and no snapshot", ...);
  test("month comes from UTC now", ...);
  test("issueBody lists not_found and merged ids with remove input", () => {
    expect(body).toContain("https://myanimelist.net/anime/23456");
    expect(body).toContain("ids: 23456,34567");
  });
  test("issueBody is null when nothing to review (error:* only)", ...);
  test("no fixture or test file contains the client id header value", () => {
    // scan tests/** text: no "X-MAL-CLIENT-ID:" header dumps, and if env MAL_CLIENT_ID is set, its value never appears
  });
  ```
- [ ] **Step 2: Run**: expect FAIL. **Step 3: Implement.** **Step 4: Run** `bun test`: expect PASS. Checkpoint.

---

### Task 6: Manual removal

**Files:**
- Create: `src/remove/remove.ts`, `src/remove/cli.ts`
- Test: `tests/remove/remove.test.ts`

**Interfaces:**
- Consumes: `Store` (Task 1).
- Produces:
  ```ts
  export class RemovalRefusedError extends Error { constructor(public ids: number[]) }
  export function parseIds(input: string): number[];          // "123, 456" → [123, 456], throws on non-digits or empty
  export function removeIds(ids: number[], store: Store): number[]; // returns ids removed
  ```
  All-or-nothing: if any id is not `not_found`/`merged:*` in the latest snapshot's `missing`, throw `RemovalRefusedError` listing those ids and change nothing. Otherwise strip each id from every snapshot (`anime`, `missing`, `top_rated`, `most_popular`), write them, and add ids to `removed.json`. `cli.ts` reads `IDS` env, runs, prints the removed ids. Exit 1 on refusal or parse error.

- [ ] **Step 1: Write the failing tests:** `parseIds accepts spaces and rejects junk`, `strips id from records, missing and old list arrays in every snapshot`, `old list can hold 999 ids after removal`, `adds to removed.json`, `refuses an id that is on a current list or has a record, changing nothing`, `refuses an error:* id`, `accepts merged:* id`.
- [ ] **Step 2: Run**: expect FAIL. **Step 3: Implement.** **Step 4: Run** `bun test`: expect PASS. Checkpoint.

---

### Task 7: Site data builder

**Files:**
- Create: `src/builder/movement.ts`, `src/builder/build.ts`
- Test: `tests/builder/movement.test.ts`, `tests/builder/build.test.ts`

**Interfaces:**
- Consumes: `Snapshot`, `ListKind`, `monthsBetween` (Task 1).
- Produces:
  ```ts
  // movement.ts
  export type Movement =
    | { kind: "none" }            // first month: shown "n/a"
    | { kind: "new" }             // never tracked in any earlier snapshot
    | { kind: "new_to_list" }     // tracked, but last month's number null or id missing/absent last month
    | { kind: "same" }
    | { kind: "up" | "down"; by: number; from: number; wasOnList: boolean };
  export function computeMovement(id: number, list: ListKind, current: Snapshot, prev: Snapshot | null, trackedBefore: Set<number>): Movement;
  // number used: list "top_rated" → record.rank, "most_popular" → record.popularity, lower = better = "up".
  // wasOnList = id was in prev's same list array.
  // build.ts
  export interface Meta { month: string | null; fetched_at: string | null }
  export interface ListRow { id: number; number: number | null; title: string; title_en: string | null; picture: string | null; mean: number | null; members: number | null; movement: Movement }
  export interface ListPage { month: string; compared_to: string | null; rows: ListRow[] }
  export interface SeriesPoint { month: string; rank: number | null; popularity: number | null; mean: number | null; members: number | null }
  export interface AnimeDetail { id: number; title: string; title_en: string | null; picture: string | null;
    latest: SeriesPoint; series: SeriesPoint[] }   // latest = last point with a record
  export interface SiteData { meta: Meta; topRated: ListPage | null; mostPopular: ListPage | null; anime: Map<number, AnimeDetail> }
  export function buildSiteData(snapshots: Snapshot[]): SiteData;
  export function writeSiteData(d: SiteData, outDir: string): void;
  // writes outDir/meta.json, top-rated.json, most-popular.json, anime/<id>.json (lists omitted when null)
  ```
  `series` covers every calendar month from the first snapshot to the latest (`monthsBetween`), all-null for missed months and months where the id is `missing` or untracked. `compared_to` = `latestBefore`'s month. Anime detail files for every id with at least one record, title/picture from the latest record.

- [ ] **Step 1: Write the failing tests:**
  ```ts
  test("first month → none for every row, compared_to null", ...);
  test("moved within list → up by 2, wasOnList true", ...);
  test("entered list from #1,240 → up, from 1240, wasOnList false", ...);
  test("never tracked → new", ...);
  test("missing last month → new_to_list; null rank last month → new_to_list", ...);
  test("compares against latest earlier snapshot across a missed month", ...);
  test("rows keep list order and use MAL's number", ...);
  test("series fills missed months and missing months with nulls", () => {
    // snapshots 2026-12 and 2027-02 → series months ["2026-12","2027-01","2027-02"], middle all null
  });
  test("latest is the last month with a record", ...);
  test("no snapshots → meta month null, no lists", ...);
  test("old list with 999 ids after removal builds fine", ...);
  test("writeSiteData writes the expected files", ...);
  ```
- [ ] **Step 2: Run**: expect FAIL. **Step 3: Implement.** **Step 4: Run** `bun test`: expect PASS. Checkpoint.

---

### Task 8: Site helpers and site build

**Files:**
- Create: `site/src/lib.ts`, `scripts/build-site.ts`, `scripts/serve.ts`
- Test: `tests/site/lib.test.ts`, `tests/site/build-site.test.ts`

**Interfaces:**
- Consumes: `buildSiteData`, `writeSiteData`, `Movement`, `ListRow`, `AnimeDetail` types (Task 7), `createFsStore` (Task 1).
- Produces (`site/src/lib.ts`, pure, no DOM):
  ```ts
  export function escapeHtml(s: string): string;
  export function displayTitles(title: string, en: string | null): { main: string; sub: string | null }; // sub only if non-empty and different
  export function movementLabel(m: Movement): string;
  //   none "n/a", new "NEW", new_to_list "NEW to list", same "=", up on list "▲2",
  //   up from outside "▲ from #1,240", down mirrors with "▼"
  export function monthLabel(month: string): string;                   // "2026-12" → "Dec 2026"
  export function formatMembers(n: number | null): string;              // 3400000 → "3.4M", 12500 → "12.5K", null → "n/a"
  export function dataUrl(path: string, fetchedAt: string): string;      // `${path}?v=${encodeURIComponent(fetchedAt)}`
  export function rowHtml(row: ListRow, q?: string): string;              // every text part via escapeHtml, the q match wrapped in <mark class="hit">, img only when picture
  export function staleLabel(latestMonth: string, siteMonth: string): string | null; // "As of Nov 2026" or null

  export type ListParam = "top" | "popular";                             // top → top-rated.json, popular → most-popular.json
  export interface ViewState { list: ListParam; page: number; q: string; anime: number | "bad" | null }
  export function parseState(search: string, hash: string): ViewState;
  //   unknown list → "top", page digits only, else 1 (clamped later by pageSlice), q trimmed,
  //   "#anime-5114" → 5114, "#anime-12a"/"#anime-" → "bad", other or empty hash → null
  export function stateToUrl(v: ViewState): string;                       // "?list=popular&page=3&q=gin#anime-5114", defaults (top, 1, "", null) omitted, q URL-encoded
  export const PER_PAGE = 100;
  export function pageSlice<T>(rows: T[], page: number): { rows: T[]; page: number; pages: number }; // pages = max(1, ceil(n/100)), page clamped to 1..pages
  export function searchRows(rows: ListRow[], q: string): ListRow[];      // case-insensitive substring of title or title_en, order kept, "" → all
  export function splitMatch(text: string, q: string): [string, string, string]; // [before, match, after], no match → [text, "", ""]
  export const GLIDE = 9;                                                 // owner's setting
  export function glideStep(cur: number, target: number, glide?: number): number;
  //   moves cur toward target by (0.14 - (glide - 1) * 0.0122) of the gap (glide 9 → 4.24%), returns target once within 0.5 px
  ```
  `scripts/build-site.ts` exports `buildSite(root: string, outDir: string): Promise<void>`: builder over `createFsStore(root)` snapshots → `outDir/data/`, copies `site/index.html`, `site/style.css` and `site/fonts/`, `Bun.build({ entrypoints: ["site/src/app.ts"], outdir: outDir + "/assets", minify: true })`. Script mode: `buildSite(cwd, "dist")`. Until Task 9 adds the real page, the test uses a stub `site/index.html`, `style.css`, `fonts/` and `src/app.ts` in its temp root.

- [ ] **Step 1: Write the failing tests:**
  ```ts
  test("rowHtml escapes titles", () => {
    const html = rowHtml({ ...row, title: `<script>alert(1)</script> & "x"` });
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
  });
  test("rowHtml marks the match and still escapes", () => {
    const html = rowHtml({ ...row, title: `Gin<tama>` }, "gin");
    expect(html).toContain(`<mark class="hit">Gin</mark>&lt;tama&gt;`);
  });
  test("rowHtml has no img when picture is null", ...);
  test("displayTitles hides empty or identical English title", ...);
  test("movementLabel covers every kind", ...);              // exact strings above
  test("monthLabel, formatMembers, dataUrl, staleLabel", ...);
  test("parseState reads list, page, q and the anime hash", () => {
    expect(parseState("?list=popular&page=3&q=%20gin%20", "#anime-5114")).toEqual({ list: "popular", page: 3, q: "gin", anime: 5114 });
    expect(parseState("?list=nope&page=abc", "")).toEqual({ list: "top", page: 1, q: "", anime: null });
    expect(parseState("", "#anime-12a").anime).toBe("bad");
    expect(parseState("", "#other").anime).toBe(null);
  });
  test("stateToUrl omits defaults and round-trips", ...);
  test("pageSlice splits 1,000 rows into 10 pages and clamps", () => {
    // page 3 → rows 201..300, page 11 → page 10, page 0 → page 1, 0 rows → { rows: [], page: 1, pages: 1 }, 150 rows → 2 pages
  });
  test("searchRows matches main or English title, any case, keeps order", ...); // "gin" → Gintama rows, "LOVE IS WAR" → Kaguya by title_en, "" → all
  test("splitMatch", ...);                                    // ("Gintama", "TAMA") → ["Gin", "tama", ""]
  test("glideStep eases toward the target and snaps", () => {
    expect(glideStep(0, 400)).toBeCloseTo(16.96, 2);
    expect(glideStep(399.6, 400)).toBe(400);
  });
  test("buildSite produces the page, assets, fonts and data from two snapshots", async () => {
    // temp root with 2 snapshots and stub site files. Expect: index.html, style.css, fonts/LICENSE,
    // assets/app.js, data/meta.json, data/top-rated.json, data/most-popular.json, data/anime/<id>.json
  });
  test("buildSite with no snapshots writes meta with month null", ...);
  ```
- [ ] **Step 2: Run**: expect FAIL. **Step 3: Implement** the helpers, `buildSite`, and `scripts/serve.ts` (`Bun.serve` static server over `dist/` on port 4173).
- [ ] **Step 4: Run** `bun test`: expect PASS. Checkpoint.

---

### Task 9: The page (list, switch, search, pager, modal, charts and motion)

**Files:**
- Create: `site/index.html`, `site/style.css`, `site/src/app.ts`, `site/src/charts.ts`, `site/src/smooth-scroll.ts`, `site/fonts/` (Roboto 300/400/500 web TTFs + `OFL.txt`)

**Interfaces:**
- Consumes: everything in `site/src/lib.ts` (Task 8), `buildSite` (Task 8), data files from Task 7.
- Produces: `app.ts` is the only bundle entry. `charts.ts` exports `drawCharts(el: HTMLElement, d: AnimeDetail): () => void` (returns a cleanup that removes the charts and their resize observers). `smooth-scroll.ts` exports `startSmoothScroll(isPaused: () => boolean): { glideTo(y: number): void; stop(): void }`, using `glideStep` and `GLIDE`.
- Behaviour is the spec's Pages section, item by item. The canvas prototype is the visual reference. Fixed points:
  - On load: `fetch("data/meta.json", { cache: "no-store" })`, then the current list via `dataUrl`. `meta.month` null → "no data yet" and no switch, search or pager.
  - State lives in the URL via `parseState` / `stateToUrl`: page and list changes `history.pushState`, search typing `history.replaceState`, opening the modal sets `#anime-<id>`. `popstate` re-renders from the URL (Back closes the modal or returns to the previous page). `anime === "bad"` or an id without a data file → modal with "Anime not found" and Close.
  - The rows shown are `pageSlice(searchRows(list.rows, q), page)`. Its `pages` drives both pagers (pager hidden when 1 while searching) and the match-count line. The modal's "As of" uses `staleLabel`.
  - Rows render with `rowHtml(row, q)`. The modal's text goes through `escapeHtml`. Covers `loading="lazy"` with a CSS placeholder on missing or failed image (Edge case 4).
  - Page change: add the exit class to the rows, `glideTo` the list top, after 330 ms render the new page with the entry class (direction from Next/Previous or number order), stagger `min(i, 20) * 18` ms. Search re-animates only when the shown ids change.
  - Charts (plain SVG, maths in `chart-math.ts`): Rank with two series (Top Rated solid #111111, Most Popular dashed #8f8f8f) on a log scale with #1 at the top. Score. Members with about two thirds of the others' height. Null points as gaps. Rank and Score in one row, Members full width below.
  - Smooth scroll: a non-passive `wheel` listener on the page. Ignore `ctrlKey`, mainly horizontal wheels, an open modal and reduced motion. A `scroll` event not caused by the glide resets cur and target to `scrollY`.

- [ ] **Step 1: Fonts (ask first).** Downloading the Roboto files is a download: ask the owner, naming the files and their source (Google's official Roboto release), before fetching. Place them and the licence in `site/fonts/`, declared with `@font-face` (`font-display: swap`).
- [ ] **Step 2: Implement** `index.html`, `style.css`, `app.ts`, `charts.ts`, `smooth-scroll.ts`. All motion CSS sits inside `@media (prefers-reduced-motion: no-preference)`. `smooth-scroll.ts` and the page-change timer check `matchMedia("(prefers-reduced-motion: reduce)")` live and skip motion when it matches.
- [ ] **Step 3: Run** `bun test` (expect PASS) and `bun run build`.
- [ ] **Step 4: Visual check.** Write two sample snapshots into a temp root (reuse test factories, with 1,000 rows each so all 10 pages exist, and include a long title, an HTML-ish title, a null picture, a title with an English name, a missed month), build against it, `bun run serve`, and check in the browser beside the canvas prototype:
  - **Switch and pager:** the switch slides and swaps the headline. The top bar shows only search and Previous/Next. The bottom pager shows 1–10 with the current page underlined.
  - **Page change and URL:** pages slide out and in as specified in both directions. `?list=popular&page=3` loads directly. Back steps back through pages and closes the modal.
  - **Search:** marks matches. An English-only match is marked on the second line. A nonsense query shows the empty state. Esc clears it.
  - **Modal:** Rank and Score sit side by side with Members below and shorter. The rank axis is inverted log with two lines. The gap shows. `#anime-abc` shows "Anime not found".
  - **Scrolling:** the wheel glides and settles. Keyboard and scrollbar still work.
  - **Reduced motion:** with it emulated, nothing animates and the scroll is native.
  - **Phone and text:** at 375 px wide the table scrolls inside its box and nothing overlaps. HTML-ish titles show as text. The footer text is present.

  Delete the sample root afterwards. Checkpoint.

---

### Task 10: Workflows and their helper scripts

**Files:**
- Create: `.github/workflows/deploy.yml`, `.github/workflows/monthly.yml`, `.github/workflows/remove.yml`
- Create: `scripts/commit-push.sh`, `scripts/sync-issue.sh`
- Test: `tests/workflows.test.ts`

**Interfaces:**
- Consumes: `bun run collect` / `remove` / `build` (Tasks 5, 6, 8), `src/report/issue-cli.ts` (Task 5).
- Produces:
  - `scripts/commit-push.sh "<message>" <paths...>`: `git add -- <paths>`, exit 0 if nothing staged, commit as `github-actions[bot]` (`41898282+github-actions[bot]@users.noreply.github.com`), `git push` or once `git pull --rebase origin main && git push`, else exit 1.
  - `scripts/sync-issue.sh <body-file>`: needs `GH_TOKEN`. `gh label create mal-deleted --force`. Find open issue with label `mal-deleted`. If body file exists → edit that issue's body or create one titled `Anime deleted on MyAnimeList: review`. If absent → close the open one (if any).
- Workflow decisions (use current major versions of `actions/checkout`, `oven-sh/setup-bun` with `bun-version-file: .bun-version`, `actions/upload-pages-artifact`, `actions/deploy-pages`, and every job runs `bun install --frozen-lockfile`):
  - **deploy.yml**: triggers: `push` to `main` with paths `site/**`, `src/builder/**`, `scripts/build-site.ts`, `package.json`, `bun.lock` (the spec's `builder/**` lives under `src/` here), `workflow_call`, `workflow_dispatch`. One job, job-level `concurrency: { group: pages, cancel-in-progress: false }`, permissions `pages: write`, `id-token: write`, `contents: read`, environment `github-pages`. Checkout with `ref: main`, `bun run build`, upload `dist`, deploy.
  - **monthly.yml**: triggers: `schedule: cron "17 3 1,3 * *"`, `workflow_dispatch` inputs `force` (boolean), `dry_run` (boolean), `nsfw` (choice `""`/`true`/`false`). Workflow-level `concurrency: { group: data, cancel-in-progress: false }`. Permissions: `contents: write`, `issues: write`, `actions: write`, `pages: write`, `id-token: write`.
    - Job `collect` (outputs `outcome`, `outage`, `snapshot_written`, `dry_run`): checkout `ref: main`, bun, step `collect` = `bun run collect` with env `MAL_CLIENT_ID: ${{ secrets.MAL_CLIENT_ID }}`, `FORCE`, `DRY_RUN`, `NSFW` from inputs. Then, `if: always() && inputs.dry_run != true`: `commit-push.sh "data: <month>" data/snapshots data/removed.json` only when `snapshot_written == 'true'`. `commit-push.sh "status" data/status.json`. When `snapshot_written == 'true'`: `bun run src/report/issue-cli.ts issue.md` then `sync-issue.sh issue.md` (env `GH_TOKEN: ${{ github.token }}`). `gh workflow enable monthly.yml`.
    - Job `deploy`: `needs: collect`, `if: success() && inputs.dry_run != true`, `uses: ./.github/workflows/deploy.yml`.
    - Job `outage-alert`: `needs: [collect, deploy]`, `if: always() && needs.collect.outputs.outage == 'true'`, step prints "Saved with gaps: many anime failed to fetch. See data/status.json" and `exit 1`.
  - **remove.yml**: `workflow_dispatch` input `ids` (string, required), same `data` concurrency, permissions `contents: write`, `issues: write`, `pages: write`, `id-token: write`. Job `remove`: checkout `ref: main`, bun, `bun run remove` with env `IDS`, `commit-push.sh "remove: <ids>" data`, `issue-cli.ts issue.md` + `sync-issue.sh issue.md`. Job `deploy`: `needs: remove`, `uses: ./.github/workflows/deploy.yml`.

- [ ] **Step 1: Write the failing test** `tests/workflows.test.ts` reading the YAML files as text (no YAML dependency) and asserting the pinned values:
  ```ts
  test("monthly schedule, concurrency and permissions", () => {
    expect(monthly).toContain(`cron: "17 3 1,3 * *"`);
    expect(monthly).toMatch(/group:\s*data/);
    expect(monthly).toMatch(/cancel-in-progress:\s*false/);
    for (const p of ["contents: write", "issues: write", "actions: write"]) expect(monthly).toContain(p);
    expect(monthly).toContain("secrets.MAL_CLIENT_ID");
    expect(monthly).toContain("ref: main");
  });
  test("remove shares the data group", ...);
  test("deploy uses the pages group and is callable", () => {
    expect(deploy).toMatch(/group:\s*pages/); expect(deploy).toContain("workflow_call");
  });
  test("every workflow pins bun via .bun-version", ...);
  ```
- [ ] **Step 2: Run**: expect FAIL. **Step 3: Implement** the workflows and scripts (`chmod +x` both scripts).
- [ ] **Step 4: Run** `bun test`: expect PASS. If `actionlint` is installed, run `actionlint` and fix findings. Otherwise note that it wasn't run. Run `bash -n scripts/*.sh`. Checkpoint.

---

### Task 11: README and launch checklist

**Files:**
- Create: `README.md`, `docs/launch-note-to-mal.md`

- [ ] **Step 1: README:** what the site is. The footer line. Local commands (`bun install`, `bun test`, `bun run build`, `bun run serve`). Owner runbook: setting `MAL_CLIENT_ID`, the `nsfw` dry runs, reading the review issue and running `remove.yml`, what an outage email means, `force` reruns.
- [ ] **Step 2: Draft** `docs/launch-note-to-mal.md`: a short, plain note to MAL announcing a free, non-commercial site built on their API (§4(b)), with the site URL placeholder. The owner sends it. Never send it.
- [ ] **Step 3: Full check.** `bun test` (all pass), `bun run build` with no snapshots (site shows "no data yet"). Report results with output.
- [ ] **Step 4: Stop and hand the owner the launch list.** Each item is an outward or account action: ask before doing any of them, one approval per item, and the owner does the ones marked *(owner)* themselves.
  1. Commit the project (owner asks for the commit).
  2. Create the public GitHub repo `anime-rankings` and push.
  3. *(owner)* Register a MAL API app and run `gh secret set MAL_CLIENT_ID` themselves.
  4. Set GitHub Pages' source to GitHub Actions (repo setting change).
  5. Run `monthly.yml` with `dry_run` twice (`nsfw` false and true). Owner compares with MAL's website and picks the value.
  6. Set `nsfw` in `config.json`, commit and push (owner approves).
  7. Run `monthly.yml` manually once to save month one. Check the live site.
  8. *(owner)* Send the launch note to MAL.

---

## Self-review notes

- Spec coverage: workflows (T10), run steps 0–6 (T4, T5, T10), removal incl. all-or-nothing refusal (T6), snapshot format (T1, T4), site build and missed months (T7), page look and behaviour, footer (T8 helpers, T9 page), edge cases 1–20 (1–6: T7/T8/T9. 7–8, 10, 12–13: T10. 9: T2. 11: T3/T4. 14: T4/T10. 15–17: T4/T6. 18: T4/T5. 19: T5. 20: README), testing section (per task), owner decisions (T11).
- Calls made in this plan (beyond the spec): Task 8/9 split so the pure helpers are tested before the page is built. `drawCharts` / `startSmoothScroll` module boundaries. The font download asked for in Task 9. Unchanged movement shown as "=". Removal is all-or-nothing. Dry-run summary = first 50 rows per list. Members formatted as "3.4M"/"12.5K". Local preview on port 4173.
