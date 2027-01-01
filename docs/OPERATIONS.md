# Operating Anime Rankings

How to set up, monitor and maintain the monthly collection. For what the project is and how to run it locally, see the [README](../README.md).

## First-time setup

1. **API key.** Register an app at MyAnimeList (Account settings → API) to get a client ID, then store it as a repository secret yourself. It never goes in a file:

   ```bash
   gh secret set MAL_CLIENT_ID
   ```

2. **GitHub Pages.** In the repo's Settings → Pages, set the source to **GitHub Actions**.
3. **Decide `nsfw` before the first real month.** `config.json` ships without it, so scheduled runs fail loudly until it is set. Run `monthly` from the Actions tab twice with **dry_run** ticked, once with `nsfw = false` and once with `true`. Each run prints the first 50 entries of both lists on its Summary page (visible when signed in to GitHub). Compare them with MyAnimeList's own top lists and pick the value that matches. Then set it:

   ```json
   { "nsfw": false }
   ```

   Changing it later is refused unless you rerun with **force**, because it would shift the lists and show false movement.

4. **Tell MyAnimeList.** Their API terms (§4(b)) ask to be told when an app goes live. A draft is in [`launch-note-to-mal.md`](launch-note-to-mal.md).

## Each month

Nothing to do. GitHub emails you when:

- **The run failed.** Open the run's log or `data/status.json` for the message. "MAL client ID rejected" means the secret is wrong or revoked, and "set nsfw in config.json" means step 3 above isn't done.
  "List failed validation" means MyAnimeList kept sending a broken list for over 20 minutes. Run `monthly` again later (no **force** needed), or leave it to the backup run on the 3rd.
- **"Saved with gaps"** (the `outage-alert` job failed). More than 10% of the anime outside the lists failed to fetch, which usually means MyAnimeList was having problems. The month is saved anyway. If 25 fetches fail in a row, the run stops asking MyAnimeList and records the rest of the month as `error:skipped` rather than retrying for hours. To fill the gaps, run `monthly` again later that month with **force** ticked.
- **The review issue opened** ("Anime deleted on MyAnimeList: review").

If MyAnimeList keeps sending the same anime twice in a list, the month is still saved with the extra copy dropped, and the message in `data/status.json` names it. An anime near position 500 may then be absent from that list for the month.

## Removing anime MyAnimeList deleted

MyAnimeList's terms ask for deleted data to be removed promptly. When the review issue lists anime:

1. Check the links in the issue.
2. Go to Actions → **remove** → Run workflow, and paste the ids from the issue (for example `23456,34567`).

The workflow refuses any id that MyAnimeList still has, removes the rest from every snapshot and from the site, and closes the issue when nothing is left. Removed anime stay in older git history. If MyAnimeList restores one and it returns to a list, it is tracked again automatically.

## Rerunning a month

Run `monthly` with **force** ticked. It refetches and overwrites this month's file, keeping any good record it already had for an anime that fails this time.

## Getting listed on Google

Do this once. Google may find the site by itself, but this is faster and shows how it's doing.

1. In [Google Search Console](https://search.google.com/search-console), add a property of type **URL prefix**: `https://ronaldo-kwan.github.io/anime-rankings/`.
2. Choose the **HTML tag** check and add the tag it gives you to the `<head>` of `site/index.html`. Push, wait for the deploy, then press **Verify**. Keep the tag in place afterwards.
3. Under **Sitemaps**, submit `sitemap.xml`.

The sitemap and the titles in each page are rebuilt after every monthly run, so there's nothing to do after that.

## Where things are

| What | Where |
|---|---|
| Monthly snapshots | [`data/snapshots/`](../data/snapshots) |
| Result of the latest run | [`data/status.json`](../data/status.json) |
| Adult-titles setting | [`config.json`](../config.json) |
| Workflows | [`monthly.yml`](../.github/workflows/monthly.yml), [`remove.yml`](../.github/workflows/remove.yml), [`deploy.yml`](../.github/workflows/deploy.yml) |
| Design and decisions | [`docs/superpowers/specs/`](superpowers/specs) |
