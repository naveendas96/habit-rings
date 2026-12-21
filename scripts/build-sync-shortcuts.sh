#!/bin/sh
# Build and sign every "Habit Rings Sync" shortcut variant, and "Trainerize Sync", into shortcuts/ (needs macOS: `shortcuts sign`).
# Settings → Apple Health in the app links to the one that fits: smart scale? food app? cycling?
set -e
cd "$(dirname "$0")/.."
mkdir -p shortcuts
tmp=$(mktemp -d)
for scale in "" scale; do for food in "" food; do for cycling in "" cycling; do
  name=habit-rings-sync
  for f in $scale $food $cycling; do name="$name-$f"; done
  python3 scripts/build-sync-shortcut.py "$tmp/$name.shortcut" ${scale:+--scale} ${food:+--food} ${cycling:+--cycling} >/dev/null
  shortcuts sign --mode anyone --input "$tmp/$name.shortcut" --output "shortcuts/$name.shortcut"
  echo "signed shortcuts/$name.shortcut"
done; done; done
python3 scripts/build-trainerize-shortcut.py "$tmp/trainerize-sync.shortcut"
shortcuts sign --mode anyone --input "$tmp/trainerize-sync.shortcut" --output shortcuts/trainerize-sync.shortcut
echo "signed shortcuts/trainerize-sync.shortcut"
rm -rf "$tmp"
