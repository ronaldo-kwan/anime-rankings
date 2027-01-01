# MAL Rankings Tracker: Design

Date: 2026-12-20 · Status: approved by owner 2026-12-20

## Intent

A public GitHub repo that records two MyAnimeList (MAL) lists every month (the
1,000 **top rated** anime and the 1,000 **most popular** anime) and a website
that shows the latest month of each list. Clicking an anime opens a detail view
showing how its **rank, score and member count** have changed month by month.

The point is watching shows rise and fall over time: new seasons climbing,
older favourites slipping. MAL itself only shows today's numbers. This project
keeps the history.

## Goals

- Each month, capture both top-1,000 lists automatically, with no machine of the
  owner's involved.
- Both lists, switchable on one page, each showing the latest month's 1,000
  entries in order (100 per page), with score, member count and movement vs
  the previous month, and a title search.
- A detail view per anime (a modal over the list) with three month-by-month
  charts:
  - **Rank:** two lines, its position in Top Rated and its position in Most Popular.
  - **Score:** MAL mean score.
  - **Members:** number of users with the anime on their list.
- Once an anime has appeared on either list, keep recording it every month even
  after it drops out, so its charts continue instead of stopping.

## Non-goals

- Backfilling history from before the first run. Charts start with one point
  and grow monthly (owner confirmed this is fine).
- Accounts, logins, comments, or any server-side code.
- Search, filtering by genre/season, or lists beyond the two named.
- Tracking anime that have never been in either top 1,000.

## Anti-goals (would make this a failure even if it technically works)

- A failed or partial month silently committed as if it were complete. (A
  month with some anime `missing` is saved, but every gap is recorded with a
  reason and reported.)
- A broken month taking the website down or corrupting existing history.
- Hammering MAL's API (must be slow and polite).
- History that has silent gaps for anime that dropped out of a list.

## Constraints

- **Data source:** MAL official API v2 (`https://api.myanimelist.net/v2`),
  authenticated with a client ID in the `X-MAL-CLIENT-ID` header. The owner
  registers an app on their MAL account to get it. It is stored as the repo
  secret `MAL_CLIENT_ID`. No HTML scraping.
- **Hosting:** GitHub Pages (free), which requires the repo to be **public**.
- **Scheduling:** GitHub Actions scheduled workflow. GitHub can disable schedules
  after 60 days of no repo activity (handled in Edge case 8).
- No paid services.
- **MAL API License and Developer Agreement** (last modified 2019-08-08,
  https://myanimelist.net/static/apiagreement.html). Points that shape this design:
  - Its definition of non-commercial use covers free web services and free
    data analysis for the MAL community. The site must stay that way: no
    monthly/quota donations, no paid features. Ads would need notifying MAL.
  - Data must come through the API, never scraping (§4(i)).
  - The site must not look like or claim to be a MAL service, and must not use
    MAL's marks in its name or logo (§3(a)(ix), (xi), §17). Footer:
    "Data from MyAnimeList via its API. Not affiliated with MyAnimeList."
  - If MAL removes an anime, our copies must be removed too (§3(e)). Done by
    the owner via `remove.yml` after the monthly run flags it (see Design).
  - MAL asks to be notified when an app is released (§4(b)), and may revoke the
    client ID or change the terms at any time.
  - The agreement does not address publishing collected data in a public repo.
    Owner's decision on this risk: publish openly (see "Decided by owner" below).
  - Store no user-level data (only anime-level fields are requested).

## Approaches

| # | Approach | Trade-offs | Verdict |
|---|----------|-----------|---------|
| 1 | GitHub Actions monthly job + static site on GitHub Pages, data files stored in the repo | No server, no database, free, every month's data versioned in git. Repo grows a few MB/month | **Picked by owner** |
| 2 | Hosted app (e.g. Render/Fly) with a Postgres database | More moving parts, possible cost, can go down, all for ~1,500 rows/month. Only worth it for logins or cross-anime search, which aren't wanted | Rejected |
| 3 | Same as 1, but scrape MAL's HTML pages instead of the API | No key needed, but breaks when MAL changes its layout, and MAL's terms discourage it | Rejected: owner chose the API |

## Design

Guiding rule (owner's decision, after three edge-case reviews): **keep the
automation simple.** A month is saved whenever the two lists are valid. A
single anime that can't be fetched becomes an explicit gap, never a blocker.
The run never deletes history or stops tracking anything on its own. Anime
MAL has deleted are reported to the owner, who removes them with one manual
run.

### Tech stack (owner's decision)

**Bun + TypeScript everywhere.** The collector, builder and site scripts are
TypeScript run directly by Bun (no compile step for the scripts). The site's
TypeScript is bundled with `bun build` during deploy. Uses Bun's built-ins
(`fetch`, file and JSON handling, `bun test`), and the history charts are
drawn as plain SVG by the site's own code, so the project has no third-party
runtime dependencies. API responses and snapshots get TypeScript
types, so a misnamed field shows up while editing. Workflows install Bun with
the official `oven-sh/setup-bun` action, pinned to a specific Bun version (and
the same version noted for local use).

Stacks considered, as ranked for the owner:

| Rank | Stack | Why not picked |
|---|---|---|
| 1 | **Bun + TypeScript** | **Picked** |
| 2 | Astro + TypeScript | Real per-anime pages give link previews and search indexing, but many npm dependencies. Owner preferred the simpler setup |
| 3 | Node + TypeScript/JS | Same idea as Bun with a little more setup |
| 4 | Python scripts + JS pages | Two languages, a few libraries |
| 5 | Rust scripts + JS pages | Compile time every run, more dependencies, slower to change, still two languages |

Consequence the owner accepted: the site is one page that loads data in the
browser, and an anime's history opens as a modal addressed by the URL
(`#anime-<id>`), so links shared on social sites or found via search show the
site's generic title rather than the anime's.

### Repo layout (builder may adjust names)

```
anime-rankings/
  collector/            TypeScript: fetch from MAL, validate, write snapshot
  builder/              TypeScript: turn snapshots into site data files
  site/                 static HTML/CSS + small TypeScript files, bundled
                        by `bun build` at deploy (no framework)
    index.html          the one page: both lists, search, pages, modal
    anime.html          template for each anime's own page (anime/<mal_id>/)
                        ([popular/]?page=N&q=…#anime-<mal_id>)
    fonts/              self-hosted Roboto (web TTFs) + its licence (OFL.txt)
  data/snapshots/       one JSON file per month: YYYY-MM.json (source of truth)
  data/removed.json     ids the owner removed (not fetched while removed,
                        un-removed if one reappears on a list)
  data/status.json      outcome of the last monthly run
  config.json           settings, currently just `nsfw`
  tests/
  .github/workflows/
    monthly.yml         fetch + save + deploy
    remove.yml          owner's manual removal of deleted anime
    deploy.yml          build + publish the site
```

### Workflows

**`monthly.yml`**: concurrency group `data` (`cancel-in-progress: false`).
- Cron on the 1st and 3rd of each month (UTC, `17 3 1,3 * *`, an odd minute,
  since top-of-the-hour schedules are delayed most, see Edge case 7).
- `workflow_dispatch` inputs: `force` (refetch even if this month exists) and
  `dry_run` + `nsfw` (fetch with the given `nsfw` value and validate only: no
  commits of any kind, no deploy, ignores the "month exists" skip).

**`remove.yml`**: same concurrency group `data`, so it never races a monthly
run. `workflow_dispatch` with input `ids` (comma-separated MAL ids). See
"Removing deleted anime" below.

**`deploy.yml`**: concurrency group `pages` (`cancel-in-progress: false`).
Runs on `push` to `main` touching `site/**` or `builder/**` (this also gives
the site its "no data yet" page before month one) and is called
(`workflow_call`) by the other two workflows, because commits made with the
Actions token don't trigger `push` workflows. It checks out the latest
`main` when it starts, so a deploy never publishes older data than the one
before it. It never touches `status.json`.

**Config:** `config.json` holds `nsfw` (true/false). The collector refuses to
write a snapshot if `nsfw` is not set, or if it differs from the latest
snapshot's `nsfw` unless `force` is set (Edge case 18).

**"Last month"** means the latest snapshot **strictly before** the month
being written, never the file a forced rerun is overwriting.

### Monthly run steps

0. **Start from the latest `main`:** check out `ref: main` (not the triggering
   commit), so a run that waited behind another sees its results. If this
   month's snapshot exists and neither `force` nor `dry_run` is set, skip to
   step 5.
1. **Fetch both lists** from `GET /anime/ranking` with `ranking_type=all`
   (top rated) and `ranking_type=bypopularity` (most popular), `limit=500`,
   offsets 0 and 500, `nsfw` from config (or the dry-run input), fields
   `mean, rank, popularity, num_list_users, main_picture, alternative_titles,
   media_type, start_season`. **Validate immediately:** each list has exactly
   1,000 entries and no duplicate ids. Every entry has `popularity` and
   `members` > 0. Every Top Rated entry has non-null `rank` and `mean`. On
   failure, refetch that list (up to 3 times, after waiting 1, 5 and 15
   minutes), then fail the run. One exception: if the only problem left is up
   to 10 repeated entries, drop the extra copies, fill the list back to 1,000
   from the next page, and name them in the status message.
   **This is the only data check that can stop a month being saved.** It
   also catches a renamed or misspelled field, since list entries use the
   same fields as everything else.
2. **Work out the dropped-out set** (only after both lists are final). Tracked
   = every id in any existing snapshot's `anime` or `missing` (including this
   month's file if a forced rerun is overwriting it), minus ids in
   `data/removed.json`. Dropped-out = tracked minus this month's two lists.
3. **Fetch each dropped-out anime** with `GET /anime/{id}` and the same
   fields, ~1 request per second, retrying with backoff on 429 and 5xx.
   - **Good record** (`popularity` and `members` > 0): record it. `rank` and
     `mean` may be null (see Snapshot format).
   - **Anything else → `missing`** with a reason, shown as a gap in its
     charts: `not_found` (404), `merged:<new id>` (MAL returned a different
     id), `bad_record`, or `error:<status>` after retries. In a forced rerun,
     if the file being overwritten already has a good record for that id,
     keep it instead.
   - **Exception:** a 401/403 stops the whole run (Edge case 9), since that's a
     key or access problem, not a problem with one anime.
   - Nothing is retired, stripped or deleted here. A `missing` id is simply
     tried again next month.
4. **Save:** write `data/snapshots/YYYY-MM.json` (and `data/removed.json`,
   if a removed id reappeared on a list) and commit to `main` as
   the Actions bot (rebase and retry once if `main` moved). A forced rerun
   overwrites that month's file.
5. **Deploy** by calling `deploy.yml`. Never on a dry run.
6. **Report** (`if: always()`, except dry runs):
   - commit `data/status.json` (time, outcome, message, counts, and the
     `missing` ids with reasons) with its own rebase-and-retry. Its failure
     must not hide the run's original error.
   - keep one GitHub issue "Anime deleted on MyAnimeList: review" in step
     with this month: rewrite it to list exactly this month's `not_found` /
     `merged:*` ids, with links and the exact `remove.yml` input to paste, and
     close it when there are none (needs `issues: write`). GitHub emails the
     owner when it opens.
   - if more than 10% of dropped-out anime ended up `missing` for
     `error:*`/`bad_record`, mark the job as failed **after** saving, so the
     owner gets an email about a likely outage without losing the month.
   - re-enable the workflow via the GitHub API (`gh workflow enable`, needs
     `actions: write`) as a margin on the 60-day rule, since GitHub doesn't
     document whether bot commits count as activity.

### Removing deleted anime (`remove.yml`)

The owner runs it with the ids from the issue. For each id it:
- refuses unless the id is `not_found` or `merged:*` in the latest
  snapshot's `missing` (so a stale paste can't delete an anime MAL still
  has).
- adds the id to `data/removed.json`.
- strips the id from every snapshot (its `anime` record, `missing` entry and
  any position in older `top_rated`/`most_popular` arrays, which may then
  hold fewer than 1,000 ids).
- commits, calls `deploy.yml`, and closes the issue if no listed ids remain.

If a removed id later reappears on a list (MAL restored it), the monthly run
records it as normal and drops it from `data/removed.json`.

MAL's terms ask for removal "as soon as reasonably possible" (§3(e)). The
issue plus a one-step manual run is how this design meets that.

### Snapshot format (source of truth)

One file per month, keyed by month:

```json
{
  "month": "2027-01",
  "fetched_at": "2027-01-01T03:17:12Z",
  "nsfw": false,
  "top_rated": [5114, 9253, ...],          // 1,000 MAL ids in list order
  "most_popular": [16498, 1535, ...],      // 1,000 MAL ids in list order
  "anime": {
    "5114": {
      "title": "Fullmetal Alchemist: Brotherhood",
      "title_en": "Fullmetal Alchemist: Brotherhood",
      "picture": "https://cdn.myanimelist.net/...",
      "media_type": "tv",
      "start_season": "2009 spring",
      "mean": 9.1,
      "rank": 2,
      "popularity": 3,
      "members": 3400000
    }
  },
  "missing": { "12345": "error:503", "23456": "not_found" }
}
```

Every tracked id is in either `anime` or `missing`, so the history never has
a silent hole.

`rank` and `popularity` are MAL's own fields, so a dropped-out anime still gets
its true position (e.g. #1,300). `rank` and `mean` can be null, for example a
not-yet-aired sequel that is in Most Popular, or an anime MAL doesn't rank.
Store `null` and show it as a gap in the charts ("not ranked") rather than a
zero. Nulls only fail validation for list entries (step 1).

### Site build (derived, not committed)

The builder reads all snapshots and writes into the Pages artifact:

- `data/meta.json`: latest month and its `fetched_at`.
- `data/top-rated.json`, `data/most-popular.json`: latest month's list, each
  row with title, picture, score, members and **movement vs last month**
  (see Edge cases 2–3).
- `data/anime/<id>.json`: one per tracked anime: latest record plus a
  month-by-month series of `{month, rank, popularity, mean, members}`, with
  `missing` months as explicit gaps.

Derived files are regenerated on every deploy, so only snapshots (and
`removed.json`, `status.json`) are ever committed.

- **Missed months:** a month whose run failed and was never rerun stays
  missing, and nothing backfills it. Charts use a real month-by-month x-axis and
  insert a null point for every missed or `missing` month, so gaps are
  visible rather than drawing December next to February.

### Pages

The look and behaviour follow prototype **1 · Ledger** on the owner's design
canvas (https://claude.ai/artifact/YWTvpsWnms13EUmt8FiSnT#artboard-Main),
chosen 2026-12-20 after comparing ten directions. The canvas is the visual
reference. This section is the spec. Its sample numbers and placeholder
"Sample anime" rows are prototype-only.

**Spirit.** Professional and artistic in the manner of hellomonday.com: a white
page, near-black ink, thin rules, lots of space, one typeface (Roboto,
self-hosted), big light-weight type, a small hand-drawn line motif, and
colour only from the cover art. No rounded cards, no gradients, nothing that
copies MAL's or Hello Monday's own artwork or logo.

**One page, top to bottom:**

```
ANIME                                                   Updated 1 Jan 2027
RANKINGS
/MONTHLY
            MyAnimeList's top 1,000, recorded every month…
            Top Rated                                   (watch party drawing)
            ( Top Rated | Most Popular )   ← switch

  🔍 Search anime titles ______________          ← Previous    Next →
  No.   Anime                         Score   Members   vs Dec 2026
  #1    ▮ Sousou no Frieren            9.30    1.21M        =
          Frieren: Beyond Journey's End
  …                                                    (100 rows)
  ← Previous        1 [2] 3 4 5 6 7 8 9 10        Next →
  Data from MyAnimeList via its API. Not affiliated…   Recorded on the 1st…
```

- **Header:** small stacked wordmark "ANIME / RANKINGS / /MONTHLY" in grey,
  top right "Updated <date of fetched_at>".
- **Hero:** a one-line intro, the current list's name in very large light
  type, and beside it the **watch party** drawing (chosen by the owner,
  2026-12-22): two friends, one standing with a mug and one on a stool with
  popcorn, watch a rank line climb on an old television and cheer when it
  peaks. Black ink on white in the spirit of Hello Monday's illustrations,
  with original characters. `site/src/hero-rig.ts` works out each frame and
  `site/src/hero-art.ts` paints it on a canvas, so no image file ships. Up to
  640 px wide the drawing sits above the text. It is hidden from screen
  readers because it is decoration.
- **List switch:** a pill switch "Top Rated | Most Popular" with a black thumb
  that slides to the chosen side (chosen label white). Switching replaces the
  headline, resets to page 1 and clears nothing else.
- **Top bar:** title search on the left. On the right only a quiet
  "← Previous   Next →" (small grey text, arrows nudge on hover, disabled at
  the ends). No range text, page count or jump box at the top.
- **Table:** columns No. (MAL's number, large light type), Anime (cover
  thumbnail, title, English title under it when different), Score, Members,
  "vs <previous month>". Thin grey rules between rows, black rule under the
  header.
- **Pages of 100:** each list is split into 10 pages (#1–100 … #901–1,000).
  The bottom pager is the full one: "← Previous", the numbers 1–10 (current
  black with a short underline), "Next →". Previous/Next exist at the top
  too. The list, page and search are in the URL (`popular/?page=3&q=…`,
  updated with `history.pushState` for page and list changes and
  `replaceState` while typing a search) so links and the Back button work.
  An out-of-range or non-numeric page means page 1.
- **Search:** case-insensitive substring match on the main title and English
  title, over the current list's 1,000 rows. Results keep their real rank and
  are paged 100 at a time (pager hidden when one page). While searching, a
  short line under the search says "N titles match “q” in Top Rated"
  (`aria-live="polite"`). Otherwise that line is empty. The matched letters
  are marked (medium weight, black underline). No match: "Nothing called
  “q” in Top Rated." with a "Clear the search" link. Esc or Clear empties it.
- **Detail modal:** clicking a row opens a modal over a white-veiled list
  (URL hash `#anime-<id>`, Back or Close returns). Contents: cover, "As of
  <month>" (the latest good record), title, English title, "View on
  MyAnimeList" link, four numbers (Top Rated #, Most Popular #, Score,
  Members) in large light type, then the charts: **Rank** and **Score** side
  by side at the same size, **Members** full width beneath them and the
  shortest of the three. Rank has two lines (Top Rated solid black, Most
  Popular dashed grey), a log scale and an inverted axis with better ranks at
  the top. The axis runs from half the anime's best rank (never above #1) to
  twice its worst, so movement far down the lists still shows.
  Missed or `missing` months show as gaps. A hash with a non-digit or unknown
  id shows "Anime not found" in the modal with a Close button. A file that
  can't be loaded says so instead, and so does a list that can't be loaded.
- **Moving between anime pages:** next and previous slide the way the list's
  pages do (Back and Forward too), with the header staying put. The browser
  keeps the old page up until the new one is ready (cross-document view
  transitions), and Chrome and Edge load the next page when the visitor points
  at its link. Going between a list and an anime's page fades. Browsers without
  the feature, and visitors with reduced motion, change pages without it.
- **Footer:** "Data from MyAnimeList via its API. Not affiliated with
  MyAnimeList." and "Recorded on the 1st of every month".
- **Before the first run** the table area shows a short "no data yet"
  message. Switch, search and pager are hidden.

**Motion** (one easing throughout, `cubic-bezier(.22,1,.36,1)`, quick start
and soft settle):

- **Load:** header and intro fade in, the headline rises from behind a mask,
  the drawing fades in, rows rise in one after another (stagger
  capped at the first dozen rows).
- **Scrolling:** smoothed wheel scrolling like Lenis, written in-house (no
  library): the wheel sets a target and each frame the page covers a fixed
  share of the remaining distance. Owner's setting: **Glide 9** on the
  prototype's 1–10 scale, i.e. about 4.2% per frame. Keyboard, scrollbar
  and touch scroll natively and the glide resumes from wherever they leave
  the page. It is off while the modal is open. Scroll-linked effects (CSS
  scroll-driven animations, progressive enhancement): rows rise in from
  about 90 px below as they enter, covers drift slightly behind their rows,
  the hero drifts up and fades, the drawing lags, and a 2 px progress
  line fills across the top.
- **Header drawing:** a 7-second loop at 12 ticks a second, each drawing made
  from a pose with a slight seeded wobble so it looks redrawn by hand. It
  pauses off screen and in hidden tabs. With reduced motion it is a still
  picture of the cheer.
- **Page change** (after Hello Monday's sidebar menu): the current rows slide
  out together (≈0.34 s, accelerating, fading), the view glides to the top
  of the list, then the new page's rows slide in from 512 px away while
  fading up (≈0.62 s, `cubic-bezier(.16,1,.3,1)`), each row 18 ms after the
  one above. Next exits left and enters from the right. Previous mirrors it.
- **Search:** the search field's grey underline is drawn over in black on
  focus and the magnifier tilts. Whenever the shown results change (not on
  every keystroke) they settle in from just below, one after another, and
  the match underline draws in.
- **List switch:** the thumb slides, the headline rises again, rows rise in.
- **Hover:** a light fill sweeps across the row from the left, the title
  underlines itself, the rank nudges right, the cover tilts.
- **Modal:** the veil fades in, the sheet slides up, its parts rise in turn,
  and each chart's lines draw from left to right. Close's × turns.
- **Reduced motion:** with `prefers-reduced-motion: reduce` every animation
  and the smoothed scroll are off and everything is shown in its final
  place. The setting is watched live.

**Accessibility:** real buttons and links throughout, visible focus rings,
44 px touch targets, the switch and pager expose the current choice
(`aria-pressed`, `aria-current="page"`), the modal is a labelled dialog,
text meets 4.5:1 (grey text is #767676 or darker), and the page works at
phone width (table scrolls horizontally inside its box).

### Edge cases

What you see on the site:

1. **Rank number vs list position.** By default the API's ranking lists leave
   out adult titles, but MAL's `rank`/`popularity` numbers count them, so list
   position and MAL's number can differ. The "#" column and the Rank chart
   show **MAL's own number**, matching MAL's website. Numbers may skip
   (1, 2, 4…). `nsfw` is settled before month one (Edge case 18).
2. **Coming back onto a list.** Movement uses the anime's number last month
   even if it was outside the list then, e.g. "▲ from #1,240". **NEW** only
   for an anime never tracked before. If last month's number was null or the
   anime was `missing` last month, show **"NEW to list"**.
3. **First month.** No earlier snapshot, so the movement column shows "n/a" for
   every row. The column header names the month compared against
   ("vs Dec 2026"), so a gap after a missed month is visible.
4. **Cover images.** Lazy-loaded (`loading="lazy"`), a plain placeholder if
   the image fails to load or `main_picture` is missing (never `src="null"`).
5. **Stale browser cache.** Pages fetch `data/meta.json` with
   `cache: "no-store"`, then load other data files with `?v=<fetched_at>`,
   so every update (including a forced rerun) loads fresh.
6. **Missing English title.** `alternative_titles.en` is often absent or an
   empty string. Treat empty as missing and show only the main title.

Keeping the monthly run alive:

7. **Delayed or skipped schedules.** GitHub can delay or drop scheduled runs.
   The 3rd-of-month run is a backup: it skips fetching if this month's
   snapshot already exists on the latest `main`, but still redeploys.
8. **60-day inactivity.** Every non-dry run commits `status.json`, and step 6
   re-enables the workflow, so a run of failed months can't let GitHub
   switch the schedule off.
9. **Key rejected.** A 401, or a 403 whose body indicates an invalid client
   (e.g. `invalid_client`), stops the run immediately with "MAL client ID
   rejected" and no retries. Any other 403 also stops immediately (no
   retries, to avoid looking abusive) and reports the status and body as-is,
   since it may be a block rather than a bad key.
10. **Overlapping runs.** `monthly.yml` and `remove.yml` share the `data`
    group. Deploys have their own `pages` group, so a site push can't replace
    a waiting monthly run. GitHub keeps only one waiting run per group. If a
    third run replaces a waiting one (monthly or remove), it is simply run
    again. Nothing is corrupted, because each run starts from the latest
    `main` (step 0).
11. **List changes mid-fetch.** Handled by step 1's refetch, and by dropping
    repeats that outlast it. When the two pages disagree, an anime near the cut
    may be absent from that list for the month. If it was already tracked, it
    is still recorded as dropped-out, so its history has no gap. The
    dropped-out set is only worked out after both lists are final.
12. **Failed site deploy.** The snapshot is already saved, so the site is just
    stale. The backup run on the 3rd, any later run, or a manual run
    redeploys from the snapshots.
13. **Push conflict.** If `main` moved during a run (e.g. the owner pushed),
    the commit is rebased onto the latest `main` and pushed again once before
    failing.
14. **An outage during the run.** If MAL errors on many individual anime but
    the lists are fine, the month is still saved with those anime `missing`,
    and the job is marked failed afterwards (step 6) so the owner hears about
    it. A forced rerun later that month can fill the gaps.

Deleted and merged anime:

15. **Deleted on MAL.** Recorded as `missing: not_found`, tried again each
    month, and listed in the review issue until the owner removes it with
    `remove.yml`. A brief MAL glitch therefore costs at most a one-month gap,
    never history.
16. **Merged on MAL.** Recorded as `missing: merged:<new id>` and listed in
    the same issue. The new id is tracked only if it is (or later gets) on a
    list, since tracking anime never in a top 1,000 is a non-goal. The old
    id's history is not carried over.
17. **Restored on MAL.** A removed id that reappears on a list is recorded
    and dropped from `removed.json` (see Removing deleted anime).

Before the first real snapshot:

18. **Settle `nsfw` first.** Switching it after month one would shift list
    membership and cause a wave of false movement. `config.json` ships
    **without** `nsfw`, so scheduled runs fail loudly until it is set. The
    owner runs `dry_run` with each value, compares the printed lists with
    MAL's website, then sets `nsfw`. Each snapshot records the value it used,
    and a later change is refused unless `force` is set.

Repo safety:

19. **Secret in test fixtures.** Recorded API fixtures must not contain the
    `X-MAL-CLIENT-ID` header (hand-written fixtures, or recorded responses
    saved without request headers). A test fails if any fixture contains that header name or the
    client ID value.

Known limitation:

20. **Removed anime in git history.** `remove.yml` strips anime from current
    files and the site, but earlier versions remain in git history. Rewriting
    history is not planned. Accepted for a hobby site (MAL terms §3(e)
    speaks of "copies").

### Testing

Tests never call the live API. The collector runs against recorded or
hand-written responses.

- **List validation:** a short list, more than 10 repeats, a list entry with
  null/0 popularity or members, and a Top Rated entry with null rank/mean
  each trigger a refetch and then fail the run. A successful refetch
  proceeds. Up to 10 repeats left after the last refetch are dropped and
  the list is filled to 1,000.
- **Dropped-out handling:** a good record is saved. 404, a different returned
  id, a bad record and repeated 5xx each become `missing` with the right
  reason and never fail the run. Null rank/mean on a good record is stored.
  A forced rerun keeps an existing good record when the refetch fails, and
  keeps anime seen only in the overwritten month in the tracked set. A
  401/403 during dropped-out fetches stops the run.
- **Run outcome:** more than 10% `error`/`bad_record` saves the snapshot and
  then fails the job. The review issue lists exactly this month's
  `not_found`/`merged` ids and closes when there are none. A reappearing
  removed id is committed out of `removed.json`. A
  failed run writes `status.json` and still exits non-zero. A dry run commits
  and deploys nothing. No snapshot is written while `nsfw` is unset or
  changed without `force`. An existing snapshot makes a scheduled run skip
  fetching but still deploy. 401 and `invalid_client` 403 fail as "key
  rejected" without retry.
- **Removal:** `remove.yml` strips an id from every snapshot (records,
  `missing`, old list arrays) and adds it to `removed.json`. It refuses an id
  that isn't `not_found`/`merged:*` in the latest snapshot. A removed id never gets fetched again unless it reappears
  on a list, which un-removes it.
- **Builder:** movement (up/down/unchanged/NEW/"NEW to list"), "n/a" in month
  one, history across months, anime that drop out and come back, `missing`
  and missed months as null chart points, older lists with fewer than 1,000
  ids after removals.
- **Site:** URL state parsing (bad list or page falls back, `#anime-<id>`
  must be digits, unknown id shows "Anime not found"), paging (10 pages of
  100, last page bounds), search (main and English titles, case-insensitive,
  ranks kept, empty result), match splitting for the highlight, the glide
  step. Empty English title falls back to the main title.
- **Secrets:** no fixture contains the client ID header or value.

## Calls made by Claude (owner can override)

- Repo name `anime-rankings` (chosen by the owner), public (required for free Pages).
- Runs at 03:17 UTC on the 1st (backup on the 3rd). Months are labelled in UTC.
- Plain HTML/CSS with small TypeScript files, no framework.
- One page instead of separate list and detail pages (follows from the
  modal). State in the URL so links and Back work.
- Roboto is self-hosted (web TTF files from Google's Roboto v3.016 release, plus its SIL Open Font License committed
  under `site/fonts/`) rather than loaded from Google Fonts, so visitors make
  no third-party request and the dependency rule stays intact.
- Smoothed scrolling written in-house rather than adding Lenis.
- Previous mirrors Next's slide direction (Hello Monday's menu only moves one
  way). The search match-count line stays while searching.
- Only snapshots, `removed.json` and `status.json` are committed. Site data is
  rebuilt each deploy.
- "vs last month" column on list pages and the "keep tracking after drop-out"
  behaviour (both played back to the owner without objection).
- Footer credit and "not affiliated" line, no MAL logo or look-alike styling.
- Deleted anime handled by a review issue plus a manual `remove.yml` run
  (owner chose the simpler design, and this is the mechanism).
- The 10% outage threshold in step 6 only decides whether the owner gets an
  email. It never blocks saving. Tune freely.
- All Edge case resolutions above.

- **Stopping during an outage** (added after the final review): after 25 fetch
  errors in a row, the run stops fetching individual anime and records the rest
  of the month as `error:skipped`. Without this, a full MyAnimeList outage would
  retry every tracked anime four times and could outlast GitHub's 6-hour job
  limit, losing the month. Skipped anime are gaps for that month and are tried
  again next month. The outage email still goes out.
- **Ranking pages follow MyAnimeList's own `paging.next` offset**, not a count
  of entries received, in case MyAnimeList filters a page after counting it.

## Search engines (added 2026-12-22)

The site still looks and works as one page, but the build writes an HTML file
for each list so search engines don't depend on JavaScript
(`src/builder/page.ts` fills in `site/index.html`):

- **Two addresses:** Top Rated at the site root, Most Popular at `popular/`.
  The switch is made of real links to them. Old `?list=popular` links still
  work and change to the new address.
- **First 100 rows in the HTML**, current as of the build. The script keeps
  them if they are what should be shown.
- **Per page:** its own title, description (with the month and the leading
  titles), canonical address, share tags and structured data
  (`CollectionPage` with the first 100 titles, linking to MAL).
- **`sitemap.xml`** lists both pages and every anime with the date of the data. There is no
  `robots.txt`, because crawlers only read it at the domain's root, which this
  repo doesn't control.
- Page, search and open-anime addresses count as the same page as their list.
- **A page for each anime** at `anime/<mal_id>/` (added 2026-12-22, owner's
  decision), written by `src/builder/anime-page.ts` from `site/anime.html` for
  every anime in the data: cover, titles, a sentence with the latest numbers
  and the change since the first recorded month, the four numbers, the three
  charts, a month-by-month table, and links to the anime above and below it in
  its list. Its title, description, canonical address, share picture (the
  cover) and structured data are its own. No MAL score is marked up as a
  rating, because it isn't this site's rating to claim.
- **The modal stays the way to read history from the list.** Rows are real
  links to the anime's page, but a plain click opens the modal. Opening in a
  new tab, or having no JavaScript, goes to the page. The modal has an "Open
  full page" link. Old `#anime-<mal_id>` links still open the modal.
- Pages are rebuilt from the data on every deploy, so a removed anime's page
  goes away with it.

## Decided by owner

- **Publish openly, as designed** (decided 2026-12-20): monthly snapshots in
  the public repo and the full history on the public site, accepting that
  MAL's terms don't address publishing collected data and that MAL could
  revoke the client ID. Past months stay published even if that happens.
- **Notify MAL at launch** (§4(b)): once the site is live, the owner sends MAL
  a short note about it from their own account. The builder drafts the text.
  The owner sends it.
- **Simpler automation** (decided 2026-12-20, after three edge-case reviews):
  see the guiding rule at the top of Design.
- **Bun + TypeScript** (decided 2026-12-20): see Tech stack.
- **No runtime dependencies** (decided 2026-12-20, after launch): the charts
  were first drawn with uPlot, and are now hand-drawn SVG (`site/src/charts.ts`,
  with the scale and path maths in `site/src/chart-math.ts`). Same three charts,
  log-scale rank with #1 at the top, gaps for missing months, a readout under
  each chart that follows the pointer, touch or the arrow keys.
- **Site look and behaviour** (decided 2026-12-20, over several rounds on the
  prototype canvas): prototype 1 · Ledger. The anime's history in a modal
  with Rank and Score side by side and Members lowest and smallest. A
  professional, artistic look in the spirit of hellomonday.com. Roboto.
  Fluid motion. A switch for the two lists. Hello Monday-style smooth
  scrolling with a strong glide (9). Pages of 100. Previous/Next only at the
  top, full pager at the bottom. Title search with animation. Page changes
  animated like Hello Monday's sidebar. See Pages.

## Left to the builder

- Module structure and exact file names.
- Number formatting (e.g. 1.2M) and the phone-width layout, within the look
  in Pages.
- Exact sizes, spacing and timings not fixed in Pages. Match the prototype.
- How the dry run presents the lists for comparison with MAL's website.
- Exact wording and format of the review issue.
