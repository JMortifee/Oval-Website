(function () {
  'use strict';

  const $ = function (id) { return document.getElementById(id); };
  let current = null;
  let shown = '';
  let newest = null; // the latest customer message we know about

  async function api(path, body) {
    const res = await fetch('/api/inbox' + path, body && {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    });
    if (!res.ok) throw new Error((await res.json().catch(function () { return {}; })).error || 'Something went wrong. Please try again.');
    return res.json();
  }

  function problem(text) {
    $('problem').textContent = text || '';
    $('problem').hidden = !text;
  }

  const when = function (iso) {
    return new Date(iso).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  };

  function make(tag, className, text) {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = text;
    return node;
  }

  async function showList() {
    const chats = (await api('')).chats;
    const waiting = chats.filter(function (c) { return c.unread && !c.blocked; }).length;
    document.title = (waiting ? '(' + waiting + ') ' : '') + 'Customer chats | Oval Services';
    const latest = Math.max(0, ...chats.map(function (c) { return c.unread && !c.blocked ? c.lastCustomer : 0; }));
    if (newest !== null && latest > newest) window.ovalChime();
    newest = Math.max(newest || 0, latest);
    const focused = document.activeElement && document.activeElement.dataset.id;
    $('list').replaceChildren(...chats.map(function (c) {
      const button = make('button', 'inbox-item' + (c.unread && !c.blocked ? ' unread' : ''), '');
      button.type = 'button';
      button.dataset.id = c.id;
      if (c.id === current) button.setAttribute('aria-current', 'true');
      button.append(make('strong', '', c.name + (c.blocked ? ' (blocked)' : c.unread ? ' (new)' : '')), make('span', 'inbox-last', (c.lastWho === 'oval' ? 'You: ' : '') + c.last), make('small', '', when(c.lastAt)));
      button.addEventListener('click', function () { open(c.id); });
      return button;
    }));
    if (!chats.length) $('list').append(make('p', '', 'No chats yet. New ones will appear here.'));
    if (focused) $('list').querySelector('[data-id="' + focused + '"]')?.focus();
  }

  async function showThread() {
    const id = current;
    const data = await api('/' + id);
    if (id !== current) return;
    $('who').textContent = data.chat.name;
    $('contact').textContent = data.chat.contact;
    $('contact').href = data.chat.contact.includes('@') ? 'mailto:' + data.chat.contact : 'tel:' + data.chat.contact.replace(/[^\d+]/g, '');
    $('block').textContent = data.chat.blocked ? 'Unblock' : 'Block';
    const key = id + ':' + data.messages.length;
    if (key === shown) return;
    shown = key;
    // Oval's own messages sit on the right here, so the two sides swap over.
    $('log').replaceChildren(...data.messages.map(function (m) {
      const bubble = make('p', 'chat-msg ' + (m.who === 'oval' ? 'customer' : 'oval'), m.text);
      bubble.append(make('small', '', when(m.at)));
      return bubble;
    }));
    $('log').scrollTop = $('log').scrollHeight;
  }

  async function refresh() {
    try {
      if (current && !document.hidden) await showThread();
      await showList();
      problem('');
    } catch (err) {
      console.error(err);
      problem(err instanceof TypeError ? 'Can\u2019t reach the website. Check your internet connection.' : err.message);
    }
  }

  function open(id) {
    if (id !== current) $('text').value = '';
    current = id;
    $('thread').hidden = !id;
    document.body.classList.toggle('reading', Boolean(id));
    return refresh();
  }
  async function act(action, body) {
    try {
      await api('/' + current + action, body);
      await refresh();
    } catch (err) {
      console.error(err);
      problem(err.message);
    }
  }
  $('block').addEventListener('click', function () { act('/block', { blocked: $('block').textContent === 'Block' }); });
  $('close').addEventListener('click', function () { act('/close', {}); });
  $('back').addEventListener('click', function () { open(null); });

  $('reply').addEventListener('submit', async function (e) {
    e.preventDefault();
    const text = $('text').value.trim();
    if (!text) return;
    const button = e.target.querySelector('button');
    button.disabled = true;
    try {
      await api('/' + current, { text: text });
      $('text').value = '';
      await refresh();
    } catch (err) {
      console.error(err);
      problem('Your reply was not sent. ' + (err instanceof TypeError ? 'Check your internet connection.' : err.message));
    } finally {
      button.disabled = false;
    }
  });

  refresh();
  setInterval(refresh, 3000);
  // Browsers slow down background tabs, so catch up as soon as this one is looked at.
  document.addEventListener('visibilitychange', function () { if (!document.hidden) refresh(); });
})();
