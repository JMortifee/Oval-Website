// Checks the chat rules on a throwaway copy with a stand-in for Telegram: node chat/test.mjs (needs wrangler on the PATH)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const sent = [];
let telegramDown = false;
let topics = false; // whether topics are switched on for the bot
let deleted = 0;
const fake = createServer(async (req, res) => {
  let raw = '';
  for await (const part of req) raw += part;
  const call = { method: req.url.split('/').pop(), ...JSON.parse(raw), message_id_sent: 1000 + sent.length };
  if (call.method === 'createForumTopic' && !topics) return res.end(JSON.stringify({ ok: false, description: 'the chat is not a forum' }));
  if (deleted && call.message_thread_id === deleted) return res.end(JSON.stringify({ ok: false, description: 'message thread not found' }));
  if (!telegramDown) sent.push(call);
  res.end(JSON.stringify(telegramDown ? { ok: false, description: 'down' } : { ok: true, result: { message_id: call.message_id_sent, message_thread_id: call.message_id_sent } }));
}).listen(8797);

const cwd = fileURLToPath(new URL('.', import.meta.url));
const data = mkdtempSync(tmpdir() + '/oval-chat-test-');
const env = { ...process.env, CI: '1' };
await new Promise((ok, bad) => spawn('wrangler', ['d1', 'migrations', 'apply', 'oval-chats', '--local', '--persist-to', data], { cwd, env }).on('exit', (c) => (c ? bad(new Error('migrations failed')) : ok())));
const vars = { INBOX_OPEN: 'yes', TURNSTILE_SITE_KEY: 'key', TURNSTILE_SECRET: process.argv[2] === 'bot' ? '2x0000000000000000000000000000000AA' : '1x0000000000000000000000000000000AA', TELEGRAM_TOKEN: 'T', TELEGRAM_CHAT: '42', TELEGRAM_SECRET: 'S', TELEGRAM_API: 'http://localhost:8797' };
const port = process.argv[2] === 'bot' ? 8796 : 8798;
const server = spawn('wrangler', ['dev', '--port', port, '--inspector-port', port + 1000, '--persist-to', data, ...Object.entries(vars).flatMap(([k, v]) => ['--var', `${k}:${v}`])], { cwd, env, detached: true });
let output = '';
server.stdout.on('data', (d) => (output += d));
server.stderr.on('data', (d) => (output += d));
const base = `http://localhost:${port}/api`;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

let ip = 0;
const call = async (path, body, headers = {}) => {
  const res = await fetch(base + path, { ...(body && { method: 'POST', body: JSON.stringify(body) }), headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': `10.0.${ip >> 8}.${ip++ & 255}`, ...headers } });
  return { status: res.status, ...(await res.json()) };
};
const ok = { name: 'Sarah', contact: '07700 900123', text: 'Hello', token: 'XXXX.DUMMY.TOKEN.XXXX' };
const tell = (message, secret = 'S') => call('/telegram', { update_id: 1, message: { message_id: 1, chat: { id: 42 }, ...message } }, { 'X-Telegram-Bot-Api-Secret-Token': secret });

try {
  for (let i = 0; i < 60 && !(await fetch(base).catch(() => null)); i++) await wait(500);

  if (process.argv[2] === 'bot') {
    assert.equal((await call('/chat', ok)).status, 403, 'a failed Turnstile check is refused');
    console.log('failed spam check: refused');
  } else {
    assert.equal((await call('/chat', { ...ok, name: ' ' })).status, 400, 'a name is needed');
    assert.equal((await call('/chat', { ...ok, text: 'x'.repeat(2001) })).status, 400, 'long messages are refused');
    assert.equal((await call('/chat', ok, { 'Content-Type': 'text/plain' })).status, 400, 'plain forms are refused');
    assert.equal((await call('/chat', { ...ok, token: '' })).status, 403, 'no Turnstile token, no chat');
    assert.equal((await call('/chat', { ...ok, website: 'spam' })).status, 400, 'the hidden box catches bots');
    assert.equal((await call('/chat/not-a-chat')).status, 404, 'unknown chats are not found');
    assert.equal(sent.length, 0, 'none of that reached Telegram');

    const { id } = await call('/chat', ok);
    const other = await call('/chat', { ...ok, name: 'Bob', contact: 'bob@example.com' });
    await wait(500);
    assert.match(sent[0].text, /Sarah[^]*07700 900123[^]*Hello/, 'Telegram gets the alert');
    assert.equal(sent[0].chat_id, '42');
    const about = { reply_to_message: { message_id: sent.find((s) => s.text.includes('Sarah')).message_id_sent } };

    assert.equal((await tell({ ...about, text: 'x' }, 'wrong')).status, 403, 'only Telegram can call the bot address');
    await tell({ ...about, text: 'stranger', chat: { id: 99 } });
    await tell({ ...about, message_id: 7, text: 'Hi Sarah' });
    await tell({ ...about, message_id: 7, text: 'Hi Sarah' }); // Telegram repeating itself
    const texts = async (c) => (await call('/chat/' + c)).messages.map((m) => m.text);
    assert.deepEqual(await texts(id), ['Hello', 'Hi Sarah'], 'one reply, from Oval only, to the right customer');
    assert.deepEqual(await texts(other.id), ['Hello'], 'and nobody else sees it');
    await tell({ message_id: 8, text: 'no reply' });
    const asked = sent.at(-1);
    assert.match(asked.text, /Who is this for/, 'a message typed outside a topic asks who it is for');
    assert.ok(asked.reply_markup.inline_keyboard.some(([b]) => b.callback_data === other.id), 'and offers the customers');
    const press = (from, data, typed = { message_id: 8, text: 'no reply' }) => call('/telegram', { update_id: 2, callback_query: { id: 'q', from: { id: from }, data, message: { message_id: 50, from: { username: 'bot' }, reply_to_message: typed } } }, { 'X-Telegram-Bot-Api-Secret-Token': 'S' });
    await press(666, other.id);
    assert.deepEqual(await texts(other.id), ['Hello'], 'a stranger pressing a button does nothing');
    await press(42, other.id);
    await press(42, id);
    assert.deepEqual(await texts(other.id), ['Hello', 'no reply'], 'pressing a name sends it to that customer');
    assert.deepEqual(await texts(id), ['Hello', 'Hi Sarah'], 'once only, and to nobody else');
    await press(42, 'gone', { message_id: 60, text: 'x' });
    assert.match(sent.filter((s) => s.method === 'editMessageText').at(-1).text, /^Not sent/, 'a chat that has gone is explained');
    await tell({ ...about, message_id: 9, photo: [] });
    assert.match(sent.at(-1).text, /only show text/, 'so is a photo');

    telegramDown = true;
    assert.equal((await call('/chat/' + id, { text: 'Still here' })).status, 201);
    telegramDown = false;
    assert.equal((await texts(id)).at(-1), 'Still here', 'a Telegram fault never loses a message');

    topics = true;
    const three = [];
    for (const name of ['Ann', 'Ben', 'Cat']) three.push((await call('/chat', { ...ok, name, contact: name + '@example.com' })).id);
    await wait(700);
    const threads = ['Ann', 'Ben', 'Cat'].map((name) => sent.find((s) => s.method === 'sendMessage' && s.text.includes(name + '@')).message_thread_id);
    assert.equal(new Set(threads).size, 3, 'three customers, three topics');
    await tell({ message_id: 21, message_thread_id: threads[1], text: 'For Ben' });
    await tell({ message_id: 22, message_thread_id: threads[2], text: 'For Cat' });
    assert.deepEqual(await Promise.all(three.map(texts)), [['Hello'], ['Hello', 'For Ben'], ['Hello', 'For Cat']], 'typing in a topic reaches that customer only');
    await tell({ message_id: 23, message_thread_id: threads[2], text: '/clsoe' });
    assert.match(sent.at(-1).text, /^Not sent/, 'a mistyped command never reaches the customer');
    await tell({ message_id: 24, message_thread_id: threads[2], text: '/close' });
    await tell({ message_id: 24, message_thread_id: threads[2], text: '/close' });
    const cat = (await call('/chat/' + three[2])).messages;
    assert.deepEqual(cat.map((m) => m.closing), [false, false, true], 'closed once, with the closing message');
    assert.equal((await call('/chat/' + three[2], { text: 'One more thing' })).status, 201);
    await wait(300);
    assert.deepEqual([sent.at(-1).message_thread_id, sent.at(-1).text], [threads[2], 'One more thing'], 'replying carries on in the same topic');
    await press(42, three[0], { message_id: 25, text: 'For Ann' });
    await press(42, three[0], { message_id: 25, text: 'For Ann' });
    assert.deepEqual(await texts(three[0]), ['Hello', 'For Ann']);
    assert.deepEqual(sent.filter((s) => s.text === 'You: For Ann').map((s) => s.message_thread_id), [threads[0]], 'a message sent by button is copied into the topic once');
    await call('/chat/' + three[1], { text: 'Thanks' });
    await wait(300);
    assert.deepEqual([sent.at(-1).message_thread_id, sent.at(-1).text], [threads[1], 'Thanks'], 'their next message stays in their topic');
    deleted = threads[1];
    await call('/chat/' + three[1], { text: 'Are you there?' });
    await wait(500);
    assert.match(sent.at(-1).text, /Ben@example.com[^]*Are you there/, 'a deleted topic is opened again');
    assert.notEqual(sent.at(-1).message_thread_id, deleted);

    assert.equal((await call('/inbox')).chats.find((c) => c.id === id).unread, 1);
    await call('/inbox/' + id);
    assert.equal((await call('/inbox')).chats.find((c) => c.id === id).unread, 0, 'opening it marks it read');
    await call('/inbox/' + id + '/block', { blocked: true });
    assert.equal((await call('/chat/' + id, { text: 'x' })).status, 403, 'a blocked chat is closed');
    assert.equal((await call('/chat', { ...ok, contact: '+44 7700 900-123' })).status, 403, 'and the same number cannot start another');
    await call('/inbox/' + id + '/block', { blocked: false });
    assert.equal((await call('/chat/' + id, { text: 'x' })).status, 201, 'unblocking works');

    const same = { 'CF-Connecting-IP': '9.9.9.9' };
    const statuses = [];
    for (let i = 0; i < 8; i++) statuses.push((await call('/chat', ok, same)).status);
    assert.ok(statuses.includes(429), 'one connection cannot open chat after chat: ' + statuses);
    for (let i = 0; i < 97; i++) await call('/chat/' + id, { text: 'again' });
    assert.equal((await call('/chat/' + id, { text: 'too many' })).status, 429, 'one chat cannot grow for ever');
    console.log('chat rules: all pass');
  }
} catch (err) {
  console.error(err, output.slice(-1500));
  process.exitCode = 1;
} finally {
  process.kill(-server.pid);
  fake.close();
}
