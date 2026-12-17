#!/usr/bin/env bash
# Pulls the private files (habits.json, checks.json, log.json, food.json, weight.json, restores.json, push/subscriptions.json) from <this repo>-data into the
# working directory. Needs GH_TOKEN = a fine-grained token with Contents: read on that repo
# (repo secret DATA_TOKEN; the export job also needs write). Exits 3 if the token is missing, so callers can decide what to skip.
set -euo pipefail
repo="${GITHUB_REPOSITORY}-data"
if [ -z "${GH_TOKEN:-}" ]; then echo "::warning::DATA_TOKEN secret is not set, so private habits can't be read"; exit 3; fi
get(){ gh api "repos/$repo/contents/$1" -H 'Accept: application/vnd.github.raw+json'; }
get habits.json > habits.json
get checks.json > checks.json 2>/dev/null || echo '{}' > checks.json
get snoozes.json > snoozes.json 2>/dev/null || echo '{}' > snoozes.json
get log.json > log.json 2>/dev/null || echo '{}' > log.json
get food.json > food.json 2>/dev/null || echo '{}' > food.json
get weight.json > weight.json 2>/dev/null || echo '{}' > weight.json
get restores.json > restores.json 2>/dev/null || echo '{}' > restores.json
mkdir -p push
get push/subscriptions.json > push/subscriptions.json 2>/dev/null || echo '[]' > push/subscriptions.json
echo "fetched habits.json ($(node -e "console.log(JSON.parse(require('fs').readFileSync('habits.json')).habits.length)") habits) from $repo"
