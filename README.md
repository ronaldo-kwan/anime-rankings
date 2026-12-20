# Anime Rankings

A free, non-commercial site that records MyAnimeList's **top 1,000 Top Rated** and **top 1,000 Most Popular** anime once a month, and shows each anime's rank, score and member count over time.

- Data comes from MyAnimeList's official API (never scraped), collected by a GitHub Actions job on the 1st of each month (the 3rd is a backup).
- Each month is saved as one JSON file in `data/snapshots/`. Those files are the history; the site is rebuilt from them.
- The site is one static page on GitHub Pages: both lists with a switch, title search, pages of 100, and a history modal for every anime.

> Data from MyAnimeList via its API. Not affiliated with MyAnimeList.

## Local commands

Needs [Bun](https://bun.sh) (the version in `.bun-version`).

```bash
bun install            # install (uPlot is the only dependency)
bun test               # run all tests (never call the live API)
bun run typecheck      # TypeScript check
bun run build          # build the site into dist/ from data/snapshots/
bun run serve          # preview dist/ at http://localhost:4173
```

## How the monthly run works

1. `monthly.yml` fetches both ranking lists, checks each has exactly 1,000 valid entries (refetching up to 3 times), and fails the run if they don't.
2. Every anime that was ever on a list but has dropped out is fetched one by one, so its history keeps going (#1,300 and so on).
3. The month's snapshot and `data/status.json` are committed, the review issue is updated, and the site is redeployed.

If one anime can't be fetched it is saved as a gap for that month and tried again next month. A month is only refused when the lists themselves are broken.

## Owner runbook

### First-time setup

1. **API key.** Register an app at MyAnimeList (Account settings → API) to get a client ID, then store it as a repository secret yourself — it never goes in a file:

   ```bash
   gh secret set MAL_CLIENT_ID
   ```

2. **GitHub Pages.** In the repo's Settings → Pages, set the source to **GitHub Actions**.
3. **Decide `nsfw` before the first real month.** `config.json` ships without it, so scheduled runs fail loudly until it is set. Run `monthly` from the Actions tab twice with **dry_run** ticked, once with `nsfw = false` and once with `true`. Each run prints the first 50 entries of both lists in its summary; compare them with MyAnimeList's own top lists and pick the value that matches. Then set it:

   ```json
   { "nsfw": false }
   ```

   Changing it later is refused unless you rerun with **force**, because it would shift the lists and show false movement.

4. **Tell MyAnimeList.** Their API terms (§4(b)) ask to be told when an app goes live. A draft is in `docs/launch-note-to-mal.md`.

### Each month

Nothing to do. GitHub emails you when:

- **The run failed.** Open the run's log or `data/status.json` for the message. "MAL client ID rejected" means the secret is wrong or revoked; "set nsfw in config.json" means step 3 above isn't done.
- **"Saved with gaps"** (the `outage-alert` job failed). More than 10% of the anime outside the lists failed to fetch, which usually means MyAnimeList was having problems. The month is saved anyway. To fill the gaps, run `monthly` again later that month with **force** ticked.
- **The review issue opened** ("Anime deleted on MyAnimeList — review").

### Removing anime MyAnimeList deleted

MyAnimeList's terms ask for deleted data to be removed promptly. When the review issue lists anime:

1. Check the links in the issue.
2. Go to Actions → **remove** → Run workflow, and paste the ids from the issue (for example `23456,34567`).

The workflow refuses any id that MyAnimeList still has, removes the rest from every snapshot and from the site, and closes the issue when nothing is left. Removed anime stay in older git history. If MyAnimeList restores one and it returns to a list, it is tracked again automatically.

### Rerunning a month

Run `monthly` with **force** ticked. It refetches and overwrites this month's file, keeping any good record it already had for an anime that fails this time.

## Layout

```
src/collector/   MyAnimeList client, list validation, the monthly run and its CLI
src/remove/      the manual removal tool
src/report/      the review-issue text
src/builder/     snapshots → the site's data files (movement, histories)
site/            the page: index.html, style.css, src/*.ts, fonts/
scripts/         site build, local preview, and the workflow helper scripts
data/            snapshots/, removed.json, status.json (the only committed data)
docs/            design doc and build plan
```
