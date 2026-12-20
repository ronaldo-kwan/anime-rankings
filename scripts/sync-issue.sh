#!/usr/bin/env bash
# Usage: sync-issue.sh <body-file>   (needs GH_TOKEN)
# Keeps one open issue labelled mal-deleted in step with this month: edits or opens it when the
# body file exists, and closes it when the file is absent (nothing to review).
set -euo pipefail
body=$1
title="Anime deleted on MyAnimeList — review"
gh label create mal-deleted --force --color B60205 --description "Anime MyAnimeList deleted or merged" >/dev/null
num=$(gh issue list --label mal-deleted --state open --json number --jq '.[0].number // empty')
if [ -f "$body" ]; then
  if [ -n "$num" ]; then
    gh issue edit "$num" --body-file "$body"
  else
    gh issue create --title "$title" --label mal-deleted --body-file "$body"
  fi
elif [ -n "$num" ]; then
  gh issue close "$num" --comment "Nothing left to review this month."
fi
