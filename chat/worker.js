const json = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
const fail = (status, error) => json({ error }, status);

class BadInput extends Error {}

async function readBody(request, max = 10000) {
  // Asking for JSON also stops other websites posting here with a plain form.
  if (!request.headers.get('Content-Type')?.startsWith('application/json')) throw new BadInput('Expected JSON.');
  const raw = await request.text();
  if (raw.length > max) throw new BadInput('That message is too long.');
  let body = null;
  try { body = JSON.parse(raw); } catch { /* handled below */ }
  if (!body || typeof body !== 'object') throw new BadInput('Expected JSON.');
  return body;
}

function clean(value, label, max) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text) throw new BadInput(`Please add ${label}.`);
  if (text.length > max) throw new BadInput(`Please make ${label} shorter.`);
  return text;
}

// Closing only posts this. The customer can still write, which carries the chat on.
const CLOSED = 'This chat is now closed. Please reply here to open it again, or contact info@ovalservices.co.uk.';

const addMessage = (db, chatId, who, text) =>
  db.prepare('INSERT INTO messages (chat_id, who, text, at) VALUES (?, ?, ?, ?)').bind(chatId, who, text, new Date().toISOString());

const getMessages = async (db, chatId, after = 0) =>
  (await db.prepare('SELECT id, who, text, at FROM messages WHERE chat_id = ? AND id > ? ORDER BY id').bind(chatId, after).all()).results
    .map((m) => ({ ...m, closing: m.who === 'oval' && m.text === CLOSED }));

const getChat = (db, id) => db.prepare('SELECT id, name, contact, created, blocked, topic_id FROM chats WHERE id = ?').bind(id ?? null).first();

/* ---------- Spam checks ---------- */

async function tooFast(limiter, request) {
  const { success } = await limiter.limit({ key: request.headers.get('CF-Connecting-IP') || 'unknown' });
  return !success;
}

async function isHuman(token, request, env) {
  if (!env.TURNSTILE_SECRET) throw new Error('TURNSTILE_SECRET is not set');
  if (typeof token !== 'string' || !token) return false;
  const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ secret: env.TURNSTILE_SECRET, response: token, remoteip: request.headers.get('CF-Connecting-IP') || undefined }),
  });
  return (await res.json()).success === true;
}

const sameContact = (contact) => contact.toLowerCase().replace(/[\s()-]/g, '').replace(/^(\+44|0044)0?/, '0');

async function isBlocked(db, contact) {
  const { results } = await db.prepare('SELECT contact FROM chats WHERE blocked = 1').all();
  return results.some((c) => sameContact(c.contact) === sameContact(contact));
}

/* ---------- Telegram ---------- */

async function telegram(env, method, body) {
  const res = await fetch(`${env.TELEGRAM_API || 'https://api.telegram.org'}/bot${env.TELEGRAM_TOKEN}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT, ...body }),
    signal: AbortSignal.timeout(8000),
  });
  const data = await res.json();
  if (!data.ok) throw new Error(`Telegram ${method}: ${data.description}`);
  return data.result;
}

async function openTopic(env, chat) {
  const topic = await telegram(env, 'createForumTopic', { name: `${chat.name} (${chat.contact})`.slice(0, 128) });
  await env.DB.prepare('UPDATE chats SET topic_id = ? WHERE id = ?').bind(topic.message_thread_id, chat.id).run();
  return topic.message_thread_id;
}

// Each customer gets their own topic. If topics are switched off for the bot, everything goes in one list instead.
// The chat is already saved by now, so a Telegram problem never loses a customer's message.
async function alertOval(env, chatId, text) {
  if (!env.TELEGRAM_TOKEN) return;
  const intro = (chat) => `New website chat from ${chat.name}\n${chat.contact}\n\n${text}`;
  const send = (body) => {
    const go = () => telegram(env, 'sendMessage', { link_preview_options: { is_disabled: true }, ...body });
    return go().catch(go); // one more go if the connection drops
  };
  try {
    const chat = await env.DB.prepare('SELECT id, name, contact, topic_id FROM chats WHERE id = ?').bind(chatId).first();
    let sent = chat.topic_id && await send({ message_thread_id: chat.topic_id, text }).catch(() => null);
    if (!sent) {
      // No topic yet, or it was deleted in Telegram.
      const topic = await openTopic(env, chat).catch((err) => console.error(err));
      sent = topic
        ? await send({ message_thread_id: topic, text: `${intro(chat)}\n\nAnything you type in this topic goes to ${chat.name}. Send /close when you've finished.` })
        : await send({ text: `${intro(chat)}\n\nReply to this message to answer, or reply with /close when you've finished.` });
    }
    await env.DB.prepare('INSERT INTO alerts (telegram_id, chat_id) VALUES (?, ?)').bind(sent.message_id, chatId).run();
  } catch (err) {
    console.error(err);
  }
}

const isClosing = (text) => /^\/close(@\w+)?$/i.test(text.trim());

async function saveReply(env, chatId, message) {
  // Telegram repeats a message if it thinks we missed it, so each one is only saved once.
  const { meta } = await env.DB.prepare("INSERT OR IGNORE INTO messages (chat_id, who, text, at, telegram_id) VALUES (?, 'oval', ?, ?, ?)")
    .bind(chatId, isClosing(message.text) ? CLOSED : message.text, new Date().toISOString(), message.message_id).run();
  await env.DB.prepare('UPDATE chats SET seen_id = (SELECT MAX(id) FROM messages WHERE chat_id = ?1) WHERE id = ?1').bind(chatId).run();
  await telegram(env, 'setMessageReaction', { message_id: message.message_id, reaction: [{ type: 'emoji', emoji: '\u{1F44D}' }] })
    .catch((err) => console.error(err)); // the thumbs up is only a nicety
  return meta.changes > 0;
}

// Oval typed outside a customer's topic, was asked who it was for, and has now pressed a name.
async function pickedCustomer(env, press) {
  if (String(press.from?.id) !== env.TELEGRAM_CHAT || !press.message) return;
  const typed = press.message.reply_to_message;
  let chat = await getChat(env.DB, press.data);
  if (chat && typed?.text) {
    const isNew = await saveReply(env, chat.id, typed);
    // Two quick presses only send once, so say who really got it.
    chat = await env.DB.prepare('SELECT c.name, c.topic_id FROM messages m JOIN chats c ON c.id = m.chat_id WHERE m.telegram_id = ?').bind(typed.message_id).first();
    if (isNew && chat.topic_id) {
      // Copy it into their topic, so the whole conversation is in one place.
      await telegram(env, 'sendMessage', {
        message_thread_id: chat.topic_id,
        text: isClosing(typed.text) ? 'You closed this chat.' : `You: ${typed.text}`,
        disable_notification: true,
        link_preview_options: { is_disabled: true },
      }).catch((err) => console.error(err)); // the customer already has it
    }
  } else {
    chat = null;
  }
  await telegram(env, 'editMessageText', {
    message_id: press.message.message_id,
    text: !chat ? 'Not sent. That chat or message is no longer there.' : isClosing(typed.text) ? `Closed ${chat.name}'s chat.` : `Sent to ${chat.name}.`,
    ...(chat?.topic_id && { reply_markup: { inline_keyboard: [[{ text: `Open ${chat.name.slice(0, 40)}'s topic`, url: `https://t.me/${press.message.from.username}/${chat.topic_id}` }]] } }),
  });
  await telegram(env, 'answerCallbackQuery', { callback_query_id: press.id }).catch((err) => console.error(err)); // only stops the button spinning
}

// Telegram calls this when Oval sends the bot a message or presses one of its buttons.
async function fromTelegram(request, env) {
  if (!env.TELEGRAM_SECRET || request.headers.get('X-Telegram-Bot-Api-Secret-Token') !== env.TELEGRAM_SECRET) return fail(403, 'Not allowed.');
  const { message, callback_query: press } = await readBody(request, 100000);
  if (press) {
    await pickedCustomer(env, press);
    return json({ ok: true });
  }
  // Anyone can find a bot and write to it, so only Oval's own Telegram counts.
  if (!message || String(message.chat?.id) !== env.TELEGRAM_CHAT) return json({ ok: true });

  const answer = (text, extra) => telegram(env, 'sendMessage', { text, message_thread_id: message.message_thread_id, reply_parameters: { message_id: message.message_id, allow_sending_without_reply: true }, ...extra });
  if (!message.text && Object.keys(message).some((key) => key.startsWith('forum_topic_'))) return json({ ok: true }); // Telegram's own notes
  if (!message.text || message.text.length > 2000) {
    await answer(message.text ? 'Not sent. Please keep it under 2,000 characters.' : 'Not sent. The website chat can only show text.');
    return json({ ok: true });
  }
  if (message.text.startsWith('/') && !isClosing(message.text)) {
    await answer('Not sent, because it starts with a /. To close a chat, send /close.');
    return json({ ok: true });
  }
  const topic = message.message_thread_id &&
    await env.DB.prepare('SELECT id AS chat_id FROM chats WHERE topic_id = ?').bind(message.message_thread_id).first();
  const alert = topic || message.reply_to_message &&
    await env.DB.prepare('SELECT chat_id FROM alerts WHERE telegram_id = ?').bind(message.reply_to_message.message_id).first();
  if (alert) {
    await saveReply(env, alert.chat_id, message);
    return json({ ok: true });
  }
  const { results } = await env.DB.prepare(`
    SELECT c.id, c.name, c.contact FROM chats c WHERE c.blocked = 0
    ORDER BY (SELECT MAX(id) FROM messages WHERE chat_id = c.id) DESC LIMIT 5`).all();
  if (!results.length) await answer('Not sent. There are no website chats yet.');
  else {
    await answer(isClosing(message.text) ? 'Which chat do you want to close?' : 'Not sent yet. Who is this for?', {
      reply_markup: { inline_keyboard: results.map((c) => [{ text: `${c.name} (${c.contact})`.slice(0, 60), callback_data: c.id }]) },
    });
  }
  return json({ ok: true });
}

// The customer's side. The random chat id is their key: nobody can list or guess chats.
async function customer(request, env, ctx, id, after) {
  const db = env.DB;
  if (!id) {
    if (request.method === 'GET') return json({ siteKey: env.TURNSTILE_SITE_KEY });
    if (request.method !== 'POST') return fail(405, 'Not allowed.');
    if (await tooFast(env.NEW_CHATS, request)) return fail(429, 'Please wait a minute and try again.');
    const body = await readBody(request);
    if (body.website) return fail(400, 'That could not be sent.'); // hidden box that only bots fill in
    const name = clean(body.name, 'your name', 100);
    const contact = clean(body.contact, 'a phone number or email', 200);
    const text = clean(body.text, 'a message', 2000);
    if (!(await isHuman(body.token, request, env)) || (await isBlocked(db, contact))) return fail(403, 'That could not be sent.');
    const chatId = crypto.randomUUID();
    const now = new Date();
    const yearAgo = new Date(now);
    yearAgo.setFullYear(now.getFullYear() - 1);
    await db.batch([
      db.prepare('DELETE FROM chats WHERE created < ?').bind(yearAgo.toISOString()), // privacy policy: 12 months
      db.prepare('INSERT INTO chats (id, name, contact, created) VALUES (?, ?, ?, ?)').bind(chatId, name, contact, now.toISOString()),
      addMessage(db, chatId, 'customer', text),
    ]);
    ctx.waitUntil(alertOval(env, chatId, text));
    return json({ id: chatId }, 201);
  }

  const chat = await getChat(db, id);
  if (!chat) return fail(404, 'Chat not found.');
  if (request.method === 'GET') return json({ messages: await getMessages(db, id, after) });
  if (request.method !== 'POST') return fail(405, 'Not allowed.');
  if (chat.blocked) return fail(403, 'That could not be sent.');
  if (await tooFast(env.MESSAGES, request)) return fail(429, 'Please wait a minute and try again.');
  const text = clean((await readBody(request)).text, 'a message', 2000);
  const { n } = await db.prepare("SELECT COUNT(*) AS n FROM messages WHERE chat_id = ? AND who = 'customer'").bind(id).first();
  if (n >= 100) return fail(429, 'This chat is full. Please email us instead.');
  await addMessage(db, id, 'customer', text).run();
  ctx.waitUntil(alertOval(env, id, text));
  return json({ ok: true }, 201);
}

// Oval's side: every chat, so it must never be open to the public.
async function inbox(request, db, id, action) {
  if (!id) {
    if (request.method !== 'GET') return fail(405, 'Not allowed.');
    const { results } = await db.prepare(`
      SELECT c.id, c.name, c.contact, c.blocked, m.text AS last, m.who AS lastWho, m.at AS lastAt,
        (SELECT COUNT(*) FROM messages u WHERE u.chat_id = c.id AND u.who = 'customer' AND u.id > c.seen_id) AS unread,
        (SELECT MAX(id) FROM messages u WHERE u.chat_id = c.id AND u.who = 'customer') AS lastCustomer
      FROM chats c JOIN messages m ON m.id = (SELECT MAX(id) FROM messages WHERE chat_id = c.id)
      ORDER BY m.id DESC LIMIT 200`).all();
    return json({ chats: results });
  }

  const chat = await getChat(db, id);
  if (!chat) return fail(404, 'Chat not found.');
  if (request.method === 'GET') {
    const messages = await getMessages(db, id);
    await db.prepare('UPDATE chats SET seen_id = ? WHERE id = ?').bind(messages.at(-1)?.id ?? 0, id).run();
    return json({ chat, messages });
  }
  if (request.method !== 'POST') return fail(405, 'Not allowed.');
  const body = await readBody(request);
  if (action === 'block') {
    await db.prepare('UPDATE chats SET blocked = ? WHERE id = ?').bind(body.blocked ? 1 : 0, id).run();
    return json({ ok: true });
  }
  if (action === 'close') {
    await addMessage(db, id, 'oval', CLOSED).run();
    return json({ ok: true });
  }
  await addMessage(db, id, 'oval', clean(body.text, 'a message', 2000)).run();
  return json({ ok: true }, 201);
}

async function route(request, env, ctx, url) {
  const [, top, area, id, action] = url.pathname.split('/');
  if (top !== 'api') return env.ASSETS.fetch(request);
  try {
    if (action === undefined && area === 'chat') return await customer(request, env, ctx, id, Number(url.searchParams.get('after')) || 0);
    if (id === undefined && area === 'telegram' && request.method === 'POST') return await fromTelegram(request, env);
    if ([undefined, 'block', 'close'].includes(action) && area === 'inbox') {
      // shortcut: only opens on this computer (start-dev.sh sets this), add Cloudflare Access login before it goes live
      if (env.INBOX_OPEN !== 'yes') return fail(403, 'Please sign in.');
      return await inbox(request, env.DB, id, action);
    }
    return fail(404, 'Not found.');
  } catch (err) {
    if (err instanceof BadInput) return fail(400, err.message);
    console.error(err);
    return fail(500, 'Something went wrong. Please try again.');
  }
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.protocol === 'http:' && url.hostname !== 'localhost') {
      // Plain http can be read by anyone on the same Wi-Fi.
      url.protocol = 'https:';
      return Response.redirect(url.href, 308);
    }
    const res = await route(request, env, ctx, url);
    const safe = new Response(res.body, res);
    safe.headers.set('Strict-Transport-Security', 'max-age=31536000'); // browsers then go straight to https
    safe.headers.set('X-Frame-Options', 'DENY'); // no other site can show ours inside its own page
    safe.headers.set('X-Content-Type-Options', 'nosniff');
    return safe;
  },
};
