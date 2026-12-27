#!/bin/bash
# Publishes the test copy to Cloudflare. Only the files named here go online, so keys and saved chats can't.
set -e
cd "$(dirname "$(realpath "$0")")"
export PATH="/home/james/watch-tracker/.node/bin:/home/james/watch-tracker/node_modules/.bin:$PATH"
site=$(mktemp -d)
trap 'rm -r "$site"' EXIT
cp -r index.html privacy.html inbox.html styles.css script.js chat.js chime.js inbox.js images "$site"
cd chat
wrangler d1 migrations apply oval-chats-test --remote --env online
wrangler deploy --env online --assets "$site" "$@"
