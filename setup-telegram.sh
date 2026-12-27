#!/bin/bash
# Connects Telegram to the test site. The key is saved only in chat/.dev.vars on this computer.
cd "$(dirname "$0")/chat" || exit 1
while BOT_TOKEN=$(zenity --entry --hide-text --width=460 --title="Connect Telegram" --ok-label="Connect" \
  --text="Paste the key BotFather gave you, then click Connect.\n\nCtrl+V works here. The key shows as dots.\nIt's fine to paste BotFather's whole message."); do
  export BOT_TOKEN
  /home/james/watch-tracker/.node/bin/node setup-telegram.mjs && break
done
