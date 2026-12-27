// Links a Telegram bot to the test site. Run by setup-telegram.sh, which asks for the key.
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';

const box = (kind, text) => [`--${kind}`, '--no-markup', '--width=460', '--title=Connect Telegram', `--text=${text}`];
const stop = (text) => { spawnSync('zenity', box('error', text)); process.exit(1); };

const token = (process.env.BOT_TOKEN || '').match(/\d{6,}:[\w-]{30,}/)?.[0];
if (!token) stop('That didn\'t have a bot key in it.\n\nThe key is in BotFather\'s last message. It\'s a row of numbers, then a colon, then a jumble of letters, like 123456789:AAHk3x...');

const call = async (method) => {
  const data = await (await fetch(`https://api.telegram.org/bot${token}/${method}`)).json();
  if (!data.ok) throw new Error(data.description);
  return data.result;
};

let waiting;
try {
  const bot = await call('getMe');
  const code = randomBytes(3).toString('hex'); // proves the person messaging the bot is the one at this computer
  waiting = spawn('zenity', box('info', `The key works. Your bot is @${bot.username}.\n\nNow open Telegram, search for @${bot.username}, and send it this message:\n\n${code}\n\nLeave this box open. It will change when you're connected.`));
  let closed = false;
  waiting.on('exit', () => { closed = true; });
  let offset = 0;
  for (const end = Date.now() + 900000; Date.now() < end;) {
    for (const u of await call(`getUpdates?timeout=5&offset=${offset}`)) {
      offset = u.update_id + 1;
      if (u.message?.text?.trim().toLowerCase() !== code) continue;
      writeFileSync(new URL('.dev.vars', import.meta.url), `TELEGRAM_TOKEN=${token}\nTELEGRAM_CHAT=${u.message.chat.id}\nTELEGRAM_SECRET=${randomBytes(24).toString('hex')}\n`, { mode: 0o600 });
      await call(`getUpdates?timeout=0&offset=${offset}`);
      await call(`sendMessage?chat_id=${u.message.chat.id}&text=${encodeURIComponent('Connected. New website chats will appear here.')}`);
      waiting.kill();
      spawnSync('zenity', box('info', 'Connected!\n\nNow double-click "Oval Test Site" on your desktop and start a chat.'));
      process.exit(0);
    }
    if (closed) stop('Not connected yet, because the box was closed before your message arrived.\n\nPaste the key again to have another go.');
  }
  waiting.kill();
  stop('Your message didn\'t arrive in 15 minutes. Paste the key again to have another go.');
} catch (err) {
  waiting?.kill();
  stop(err.message === 'Unauthorized'
    ? 'Telegram doesn\'t recognise that key. Copy it again from BotFather, making sure you get all of it.'
    : `That didn't work: ${err.message}\n\nCheck your internet and try again.`);
}
