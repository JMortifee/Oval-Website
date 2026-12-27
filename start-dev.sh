#!/bin/bash
# Starts the test copy of the website and opens it. Close this window to stop it.
# Borrows Node and wrangler from the watch tracker, so there is nothing else to install.
me=$(realpath "$0")
cd "$(dirname "$me")/chat" || exit 1
export PATH="/home/james/watch-tracker/.node/bin:/home/james/watch-tracker/node_modules/.bin:$PATH"
site=http://localhost:8788
open_pages() { xdg-open "$site/inbox"; sleep 1; xdg-open "$site"; }
# Close any copy that's already running, so this always starts with the latest changes.
mine=$(ps -o pgid= $$ | tr -d ' ')
for pid in $(pgrep -f "^/bin/bash $me"); do
  group=$(ps -o pgid= "$pid" | tr -d ' ')
  [ -n "$group" ] && [ "$group" != "$mine" ] && kill -- "-$group" 2>/dev/null
done
for _ in $(seq 20); do curl -s -m 2 -o /dev/null $site || break; sleep 0.5; done
[ "$1" = --no-open ] || (for _ in $(seq 60); do curl -s -o /dev/null $site && open_pages && break; sleep 1; done) &
if [ -f .dev.vars ]; then
  (until curl -s -o /dev/null $site; do sleep 1; done; exec node telegram-dev.mjs) &
  trap 'kill $!' EXIT
fi
# These are Cloudflare's public test keys: they let everyone through.
CI=1 wrangler d1 migrations apply oval-chats --local && wrangler dev --var INBOX_OPEN:yes \
  --var TURNSTILE_SITE_KEY:1x00000000000000000000AA --var TURNSTILE_SECRET:1x0000000000000000000000000000000AA || read -rp "The test site didn't start. Press Enter to close."
