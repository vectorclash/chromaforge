#!/bin/bash
# Puts this checkout on https://v2.chromaforge.app, for trying v2 on a real phone.
#   scripts/deploy-v2-test.sh [--dry-run]
# It goes to public_html/v2-test and nowhere else. That folder lies INSIDE the live site's, whose own deploy
# (upload.yml, rsync --delete-after) must exclude it. Accounts, pieces and orders there are the real ones.
# Goes when v2 is launched.
set -euo pipefail
cd "$(dirname "$0")/.."
OUT=dist-v2-test
TO=domains/chromaforge.app/public_html/v2-test/
KEY="${CF_SSH_KEY:-$HOME/.ssh/chromaforge_hostinger}"
HOSTS=$(mktemp)
trap 'rm -f "$HOSTS"' EXIT
# The server's key, as pinned for the live site
sed -n "s/.*echo '\(\[45\.137\.159\.160\]:65002 ssh-ed25519 [^']*\)'.*/\1/p" .github/workflows/upload.yml > "$HOSTS"
test -s "$HOSTS"

npx vite build --outDir "$OUT" --emptyOutDir > /dev/null
test -s "$OUT/index.html"
grep -q 'supabase.co' -r "$OUT/assets" # built with its settings
rm -f "$OUT/sitemap.xml"
# Not for search engines
printf '\n<IfModule mod_headers.c>\n  Header always set X-Robots-Tag "noindex, nofollow"\n</IfModule>\n' >> "$OUT/.htaccess"

rsync -azc --delete-after --exclude=/default.php --timeout=60 --stats "$@" \
  -e "ssh -i $KEY -p 65002 -o UserKnownHostsFile=$HOSTS -o StrictHostKeyChecking=yes -o BatchMode=yes -o ConnectTimeout=15" \
  "$OUT/" "u141529136@45.137.159.160:$TO" | grep -E 'Number of (regular )?files|deleted|transferred'

# What arrives has to be what was sent (public/.htaccess, "no-transform")
MAP=$(cd "$OUT" && ls instant-mockups/654/*place*.png | head -1)
if [ "$(curl -s -m 20 -H 'Accept: image/webp,*/*' "https://v2.chromaforge.app/$MAP" | shasum)" != "$(shasum < "$OUT/$MAP")" ]; then
  echo "FAIL: $MAP is altered on its way: product photos will be scrambled"
  exit 1
fi
echo "PASS: https://v2.chromaforge.app"
