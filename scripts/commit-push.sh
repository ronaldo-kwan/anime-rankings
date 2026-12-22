#!/usr/bin/env bash
# Usage: commit-push.sh "<message>" <paths...>
# Commits the given paths as the Actions bot and pushes to main, rebasing once if main moved.
set -euo pipefail
msg=$1
shift
git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
git add -- "$@"
if git diff --cached --quiet; then
  echo "Nothing to commit for: $msg"
  exit 0
fi
git commit -m "$msg"
if git push origin HEAD:main; then
  exit 0
fi
echo "main moved; rebasing once and retrying"
# Later steps' files (data/status.json) are still uncommitted here, which a plain rebase refuses.
git pull --rebase --autostash origin main
git push origin HEAD:main
