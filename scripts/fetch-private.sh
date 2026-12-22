#!/usr/bin/env bash
# Pulls the private files (habits.json, checks.json, snoozes.json, log.json, food.json, weight.json, restores.json,
# push/subscriptions.json) from <this repo>-data into the working directory. Needs GH_TOKEN = a fine-grained token with
# Contents: read on that repo (repo secret DATA_TOKEN; the export job also needs write).
#
# Exit codes: 0 = all read; 3 = no token (callers may skip); 1 = a file could not be read or is not valid JSON.
# Only a file that does not exist (HTTP 404) falls back to an empty default. Any other failure (401, 403, 5xx, rate
# limit, network, bad JSON) fails the whole fetch, and nothing is written: a failed read is never turned into "no data"
# (which would make reminders nag for done habits, or exports show empty history).
set -euo pipefail
repo="${GITHUB_REPOSITORY}-data"
if [ -z "${GH_TOKEN:-}" ]; then echo "::warning::DATA_TOKEN secret is not set, so private habits can't be read"; exit 3; fi
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/push"

# get <path> <default or empty for required>
get(){
  local path="$1" default="${2-}" err="$tmp/err"
  if gh api "repos/$repo/contents/$path" -H 'Accept: application/vnd.github.raw+json' > "$tmp/$path" 2> "$err"; then
    if ! node -e "JSON.parse(require('fs').readFileSync(process.argv[1], 'utf8'))" "$tmp/$path" 2>/dev/null; then
      echo "::error::$path in $repo is not valid JSON"; return 1
    fi
    return 0
  fi
  if grep -q 'HTTP 404' "$err" && [ -n "$default" ]; then echo "$default" > "$tmp/$path"; echo "$path: not in the repo yet, using an empty default"; return 0; fi
  # the reason, without the response body (which could echo request details)
  echo "::error::could not read $path from $repo: $(grep -oE 'HTTP [0-9]{3}' "$err" | head -1 || echo 'network error')"
  return 1
}
ok=1
get habits.json || ok=0
for f in checks.json snoozes.json log.json food.json weight.json restores.json; do get "$f" '{}' || ok=0; done
get push/subscriptions.json '[]' || ok=0
if [ "$ok" != 1 ]; then echo "::error::private data not fetched: one or more files could not be read (see above). Nothing was written."; exit 1; fi

cp "$tmp"/*.json .
mkdir -p push && cp "$tmp/push/subscriptions.json" push/subscriptions.json
echo "fetched habits.json ($(node -e "console.log(JSON.parse(require('fs').readFileSync('habits.json')).habits.length)") habits) from $repo"
