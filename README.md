<div align="center">

# Anime Rankings

**MyAnimeList's top 1,000 anime, recorded every month, with the history MyAnimeList doesn't keep.**

[![Monthly snapshot](https://github.com/ronaldo-kwan/anime-rankings/actions/workflows/monthly.yml/badge.svg)](https://github.com/ronaldo-kwan/anime-rankings/actions/workflows/monthly.yml)
[![Tests](https://github.com/ronaldo-kwan/anime-rankings/actions/workflows/test.yml/badge.svg)](https://github.com/ronaldo-kwan/anime-rankings/actions/workflows/test.yml)
[![Deploy](https://github.com/ronaldo-kwan/anime-rankings/actions/workflows/deploy.yml/badge.svg)](https://github.com/ronaldo-kwan/anime-rankings/actions/workflows/deploy.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
![Bun](https://img.shields.io/badge/Bun-1.5-000?logo=bun)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white)

[**View the live site →**](https://ronaldo-kwan.github.io/anime-rankings/)

<img src="./docs/images/site-list.jpg" alt="The Top Rated list on the Anime Rankings site" width="880">

</div>

## Overview

MyAnimeList shows where an anime ranks *today*. Anime Rankings records both of its top-1,000 lists (**Top Rated** and **Most Popular**) on the 1st of every month, and turns those snapshots into a history for every title: how its rank, score and member count have moved over time.

Everything runs on GitHub. A scheduled workflow collects the data through MyAnimeList's official API, commits it to this repository, and publishes a static site to GitHub Pages. There is no server and no database.

## Features

- **Two lists, one page:** switch between Top Rated and Most Popular, 100 anime per page.
- **Search** across Japanese and English titles, with matches highlighted.
- **History for every anime:** rank in both lists, score and members, month by month.
- **A page for every anime,** with its own link to share, charts and month-by-month table.
- **Month-on-month movement:** ▲/▼ against the previous month, plus `NEW` entries.
- **Shareable state:** the list, page, search and open anime all live in the URL.
- **Continuous history:** once an anime enters either list it keeps being recorded, even after it drops out.

<div align="center">
<img src="./docs/images/site-history.jpg" alt="An anime's history window with rank, score and member charts" width="880">
</div>

## How it works

```mermaid
flowchart LR
    A[GitHub Actions<br/>1st of each month] -->|official API| B[MyAnimeList]
    B --> C[Validate both lists<br/>1,000 entries each]
    C --> D[data/snapshots/YYYY-MM.json<br/>committed to the repo]
    D --> E[Build site data]
    E --> F[GitHub Pages]
```

1. **Collect:** both ranking lists are fetched and validated (exactly 1,000 valid entries each, refetched up to three times with growing waits). Every anime that has ever been on a list but has since dropped out is fetched individually so its history continues.
2. **Store:** the month is saved as one JSON file in [`data/snapshots/`](./data/snapshots). These files *are* the history. Everything else is derived from them.
3. **Publish:** the site is rebuilt from all snapshots and deployed to GitHub Pages.

The job is deliberately gentle on MyAnimeList: about one request per second, once a month. A backup run on the 3rd does nothing if the month is already saved.

## Tech stack

| Layer | Choice |
|---|---|
| Runtime & tooling | [Bun](https://bun.sh) 1.5, TypeScript (strict) |
| Charts | Hand-drawn SVG, no chart library: the site has no runtime dependencies |
| Data collection | MyAnimeList API v2 |
| Automation | GitHub Actions |
| Hosting | GitHub Pages (static) |
| Typeface | Roboto, self-hosted |

## Getting started

Requires [Bun](https://bun.sh) (version pinned in [`.bun-version`](./.bun-version)).

```bash
git clone https://github.com/ronaldo-kwan/anime-rankings.git
cd anime-rankings
bun install
bun test             # never touches the live API
bun run build        # build the site into dist/ from data/snapshots/
bun run serve        # preview at http://localhost:4173
```

## Project structure

```
src/collector/   MyAnimeList client, list validation and the monthly run
src/builder/     snapshots → site data (movement, histories)
src/report/      the monthly review issue for deleted anime
src/remove/      manual removal of anime MyAnimeList deleted
site/            page templates (lists and anime), CSS, TypeScript, fonts
scripts/         site build, local preview, workflow helpers
data/            monthly snapshots and run status
```

## Operating the project

Setup, monthly alerts, reruns and removing deleted anime are covered in **[docs/OPERATIONS.md](./docs/OPERATIONS.md)**.

## Data & attribution

All data comes from [MyAnimeList](https://myanimelist.net) through its official API and remains theirs. This project is free, non-commercial and **not affiliated with MyAnimeList**. Anime that MyAnimeList deletes are removed from the site and the stored data after review.

## License

The code is released under the [MIT License](LICENSE). The data belongs to MyAnimeList and is not covered by it. Roboto is used under the [SIL Open Font License 1.1](./site/fonts/OFL.txt).
