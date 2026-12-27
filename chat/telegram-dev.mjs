// Test copy only. Telegram can't reach this computer, so this fetches messages and hands them to the site.
// The live site won't need it: Telegram will call /api/telegram itself.
import { readFileSync } from 'node:fs';

const vars = Object.fromEntries(readFileSync(new URL('.dev.vars', import.meta.url), 'utf8').split('\n').filter(Boolean).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
// Topics give each customer their own thread, and /close goes in the bot's menu. Chats still work if either fails.
for (const [method, body] of [
  ['setMySettings', { has_topics_enabled: true, has_topic_sidebar: true }],
  ['setMyCommands', { commands: [{ command: 'close', description: 'Close this customer\u2019s chat' }] }],
]) {
  await fetch(`https://api.telegram.org/bot${vars.TELEGRAM_TOKEN}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
  }).then((res) => res.json()).then((data) => { if (!data.ok) throw new Error(data.description); })
    .catch((err) => console.error(`${method} didn't work:`, err.message));
}

let offset = 0;
for (;;) {
  try {
    const res = await fetch(`https://api.telegram.org/bot${vars.TELEGRAM_TOKEN}/getUpdates?timeout=10&offset=${offset}&allowed_updates=["message","callback_query"]`, {
      signal: AbortSignal.timeout(20000), // a dropped connection can otherwise sit silent for five minutes
    });
    const data = await res.json();
    if (!data.ok) throw new Error(data.description);
    for (const update of data.result) {
      const passed = await fetch('http://localhost:8788/api/telegram', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': vars.TELEGRAM_SECRET },
        body: JSON.stringify(update),
        signal: AbortSignal.timeout(20000),
      });
      if (!passed.ok) throw new Error(`The site answered ${passed.status}`);
      offset = update.update_id + 1;
    }
  } catch (err) {
    console.error('Telegram:', err.message); // never print the address: it contains the key
    await new Promise((r) => setTimeout(r, 5000));
  }
}
