(function () {
  'use strict';

  const KEY = 'ovalChat'; // lets a customer see replies if they come back later
  const SEEN = 'ovalChatSeen'; // the last reply they have looked at
  const EMAIL = 'info@ovalservices.co.uk';
  const NO_ANSWER = 3 * 60 * 1000;
  const el = (tag, props, ...kids) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...kids);
    return node;
  };

  /* ---------- Build the panel ---------- */
  const log = el('div', { className: 'chat-log' });
  log.setAttribute('role', 'log');
  const choices = el('div', { className: 'chat-choices' });
  const input = el('input', { type: 'text', id: 'chat-input', maxLength: 1000, autocomplete: 'off' });
  const label = el('label', { htmlFor: 'chat-input', className: 'visually-hidden', textContent: 'Your message' });
  const send = el('button', { type: 'submit', className: 'btn btn-primary btn-small', textContent: 'Send' });
  // People never see this box. Simple bots fill in everything they find.
  const trap = el('input', { type: 'text', name: 'website', tabIndex: -1, autocomplete: 'off', className: 'visually-hidden' });
  trap.setAttribute('aria-hidden', 'true');
  const checkBox = el('div', { className: 'chat-check' });
  const form = el('form', { className: 'chat-form', hidden: true, noValidate: true }, label, trap, input, send);
  const reset = el('button', { type: 'button', className: 'chat-reset', textContent: 'Start again' });
  const close = el('button', { type: 'button', className: 'chat-close', textContent: '\u00d7' });
  close.setAttribute('aria-label', 'Close chat');
  const title = el('h2', { id: 'chat-title', textContent: 'Oval Services' });
  const panel = el('section', { className: 'chat-panel', id: 'chat-panel', hidden: true },
    el('header', { className: 'chat-head' }, el('div', {}, title, el('p', { textContent: 'Quick help with your move' })), reset, close),
    log, checkBox, choices, form);
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-labelledby', 'chat-title');

  const openers = ['btn btn-primary chat-open', 'btn chat-open-bar'].map(function (className) {
    const button = el('button', { type: 'button', className: className, textContent: 'Chat with us' });
    button.setAttribute('aria-controls', 'chat-panel');
    button.setAttribute('aria-expanded', 'false');
    button.addEventListener('click', function () { toggle(panel.hidden, button); });
    return button;
  });
  document.body.append(openers[0], panel);
  document.querySelector('.action-bar').prepend(openers[1]);

  let opener = openers[0];
  function toggle(open, from) {
    if (from) opener = from;
    panel.hidden = !open;
    document.body.classList.toggle('chat-is-open', open);
    openers.forEach(function (b) {
      b.setAttribute('aria-expanded', String(open));
    });
    if (!open) return opener.focus();
    markRead();
    if (!started) guide();
    focusNext();
  }
  close.addEventListener('click', function () { toggle(false); });
  panel.addEventListener('keydown', function (e) { if (e.key === 'Escape') toggle(false); });

  function focusNext() {
    if (panel.hidden) return;
    log.scrollTop = log.scrollHeight; // the box below may have just changed size
    (form.hidden ? choices.querySelector('button') || close : input).focus();
  }

  function say(who, text) {
    const bubble = el('p', { className: 'chat-msg ' + who });
    if (who !== 'note') bubble.append(el('span', { className: 'visually-hidden', textContent: who === 'customer' ? 'You: ' : 'Oval Services: ' }));
    text.split(EMAIL).forEach(function (part, i) {
      if (i) bubble.append(el('a', { href: 'mailto:' + EMAIL, textContent: EMAIL }));
      bubble.append(part);
    });
    log.append(bubble);
    if (dots.isConnected) log.append(dots); // keep the dots at the bottom
    log.scrollTop = log.scrollHeight;
  }

  /* ---------- Moving dots: thinking, or waiting for a person ---------- */
  const dotsText = el('span', {});
  const dotsMoving = el('span', { className: 'chat-dots' }, el('i', {}), el('i', {}), el('i', {}));
  dotsMoving.setAttribute('aria-hidden', 'true');
  const dots = el('p', { className: 'chat-msg oval chat-waiting' }, dotsText, dotsMoving);

  function showDots(text) {
    dotsText.textContent = text;
    log.append(dots);
    log.scrollTop = log.scrollHeight;
  }

  /* ---------- Guided questions ---------- */
  const STOPPED = {}; // thrown when "Start again" is pressed, to end the old set of questions
  let run = 0;
  let started = false;
  let onText = null;

  async function reply(text) {
    const me = run;
    showDots('');
    await new Promise(function (r) { setTimeout(r, 600); });
    if (me !== run) return;
    dots.remove();
    say('oval', text);
  }

  function choose(options) {
    form.hidden = true;
    return new Promise(function (resolve) {
      choices.replaceChildren(...options.map(function (option) {
        const button = el('button', { type: 'button', textContent: option });
        button.addEventListener('click', function () {
          choices.replaceChildren();
          say('customer', option);
          resolve(option);
        });
        return button;
      }));
      focusNext();
    });
  }

  function typed(question, check) {
    label.textContent = question;
    form.hidden = false;
    focusNext();
    return new Promise(function (resolve) {
      onText = function (text) {
        say('customer', text);
        const problem = check && check(text);
        if (problem) return say('oval', problem);
        onText = null;
        resolve(text);
      };
    });
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    const text = input.value.trim();
    if (!text || !onText) return;
    input.value = '';
    onText(text);
  });

  const isContact = function (text) {
    const phone = /^[\d\s()+-]+$/.test(text) && text.replace(/\D/g, '').length >= 10;
    return phone || /^\S+@\S+\.\S+$/.test(text) ? '' : 'That doesn\u2019t look like a full phone number or email address. Please try again.';
  };

  // The answers come from the FAQ on the page, so there is only one copy to keep right.
  const faqs = new Map([...document.querySelectorAll('#faq details')].map(function (d) {
    return [d.querySelector('summary').textContent.trim(), d.querySelector('p').textContent.trim()];
  }));

  async function guide() {
    const me = ++run;
    started = true;
    const now = async function (step) {
      const result = await step;
      if (me !== run) throw STOPPED;
      return result;
    };
    const tell = function (text) { return now(reply(text)); };
    const pickFrom = function (options) { return now(choose(options)); };
    const ask = async function (question, check) {
      await tell(question);
      return now(typed(question, check));
    };

    try {
      await tell('Hi, I\u2019m Oval\u2019s automatic helper. I can answer common questions or pass you on to a person. What would you like to do?');
      let pick = await pickFrom(['Get a quote', 'Ask a question', 'Talk to a person']);

      while (pick === 'Ask a question' || pick === 'Ask another question') {
        await tell('What would you like to know?');
        const question = await pickFrom([...faqs.keys(), 'Something else']);
        if (question === 'Something else') break;
        await tell(faqs.get(question));
        pick = await pickFrom(['Ask another question', 'Get a quote', 'Talk to a person']);
      }

      let text;
      if (pick === 'Get a quote') {
        await tell('Great. A few quick questions first. What are you moving?');
        const what = await pickFrom(['Office', 'School', 'Factory or warehouse', 'Laboratory', 'Something else']);
        const size = await ask('Roughly how big is the move? For example, 20 desks or 3 classrooms.');
        const where = await ask('Where are you moving from and to? The towns are fine.');
        const when = await ask('Roughly when would you like to move?');
        text = 'Quote request\nMoving: ' + what + '\nSize: ' + size + '\nFrom and to: ' + where + '\nWhen: ' + when;
      } else {
        text = await ask('Of course. What would you like to ask?');
      }
      const name = await ask('Thanks. What\u2019s your name?');
      const contact = await ask('What\u2019s the best phone number or email to reach you on, in case you leave this page?', isContact);

      for (;;) {
        form.hidden = true;
        showDots('Sending your message');
        try {
          const token = await now(humanCheck());
          const chat = await now(api('', { name: name, contact: contact, text: text, website: trap.value, token: token }));
          dots.remove();
          store(KEY, chat.id);
          say('oval', 'Thanks, ' + name + '. I\u2019ve passed that on. If you have to go, we\u2019ll get in touch on ' + contact + '.');
          return live(chat.id);
        } catch (err) {
          if (me !== run) throw STOPPED;
          console.error(err);
          dots.remove();
          say('oval', 'Sorry, that didn\u2019t send. Please try again, or email ' + EMAIL + '.');
          await pickFrom(['Try again']);
        }
      }
    } catch (err) {
      if (err !== STOPPED) throw err;
    }
  }

  // Cloudflare Turnstile. It only shows anything if it isn't sure the visitor is a person.
  let script = null;
  async function humanCheck() {
    const siteKey = (await api('')).siteKey;
    script = script || new Promise(function (resolve, reject) {
      document.head.append(el('script', {
        src: 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit',
        onload: resolve,
        onerror: function () { script = null; reject(new Error('The spam check did not load')); }
      }));
    });
    await script;
    let widget;
    let timeout;
    try {
      return await new Promise(function (resolve, reject) {
        timeout = setTimeout(function () { reject(new Error('The spam check timed out')); }, 60000);
        widget = window.turnstile.render(checkBox, {
          sitekey: siteKey,
          size: 'flexible',
          appearance: 'interaction-only',
          callback: resolve,
          'error-callback': function (code) { reject(new Error('Spam check failed: ' + code)); return true; }
        });
      });
    } finally {
      clearTimeout(timeout);
      if (widget) window.turnstile.remove(widget);
    }
  }

  /* ---------- Talking to a person ---------- */
  let timer = 0;
  let checkNow = null;
  let lastReply = 0;
  let unread = 0;
  const pageTitle = document.title;

  async function api(path, body) {
    const res = await fetch('/api/chat' + path, body && {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    });
    if (!res.ok) throw Object.assign(new Error('Chat returned ' + res.status), { status: res.status });
    return res.json();
  }

  function store(key, value) {
    try { value ? localStorage.setItem(key, value) : localStorage.removeItem(key); } catch (e) { /* private browsing */ }
  }
  function load(key) {
    try { return localStorage.getItem(key); } catch (e) { return null; }
  }

  function showUnread() {
    openers.forEach(function (b) {
      b.replaceChildren('Chat with us');
      if (!unread) return;
      b.replaceChildren(unread === 1 ? 'New reply ' : 'New replies ', el('span', { className: 'chat-badge', textContent: unread }));
    });
    document.title = (unread ? '(' + unread + ') New reply | ' : '') + pageTitle;
  }

  const looking = function () { return !panel.hidden && !document.hidden && document.hasFocus(); };

  function markRead() {
    if (!looking()) return;
    unread = 0;
    if (lastReply) store(SEEN, lastReply);
    showUnread();
  }

  // Browsers slow down background tabs, so catch up as soon as this one is looked at.
  function lookedAt() {
    if (document.hidden) return;
    markRead();
    if (checkNow) checkNow();
  }
  document.addEventListener('visibilitychange', lookedAt);
  window.addEventListener('focus', lookedAt);

  function live(id, resumed) {
    const me = ++run;
    let last = 0;
    let checking = false;
    let first = true;
    let answered = false; // has a person replied at all yet?
    let waitingSince = 0; // when the customer started waiting for a reply, or 0
    started = true;
    reset.textContent = 'End chat';
    choices.replaceChildren();
    label.textContent = 'Your message';
    form.hidden = false;

    function wait(since) {
      if (waitingSince) return;
      waitingSince = since;
      showDots(answered ? 'Waiting for a reply' : 'Connecting you to someone at Oval');
    }

    function giveUp() {
      if (!dots.isConnected || !waitingSince || Date.now() - waitingSince < NO_ANSWER) return;
      dots.remove();
      say('oval', 'We\u2019re really sorry, but no one is available to take your chat right now. Please email ' + EMAIL +
        ' with your phone number to request a call back.\n\nWe\u2019ve kept your message, and any reply will still appear here.');
    }

    async function check() {
      if (checking) return;
      checking = true;
      try {
        const data = await api('/' + id + '?after=' + last);
        if (me !== run) return;
        const seen = Number(load(SEEN)) || 0;
        let fresh = 0;
        data.messages.forEach(function (m) {
          last = m.id;
          if (m.who === 'customer') {
            if (first && resumed) { say('customer', m.text); wait(Date.parse(m.at)); }
            return; // anything newer was put on screen when it was typed
          }
          dots.remove();
          waitingSince = 0;
          if (!answered && !m.closing) {
            say('note', 'You\u2019re now chatting with a person at Oval Services.');
            answered = true;
          }
          say('oval', m.text);
          lastReply = m.id;
          if (m.id > seen) fresh++;
        });
        if (first && !resumed) wait(Date.now());
        if (fresh) {
          unread += fresh;
          showUnread();
          if (looking()) markRead();
          else if (!first) window.ovalChime();
        }
        first = false;
      } catch (err) {
        if (me === run && err.status === 404) { store(KEY, null); restart(); }
      } finally {
        checking = false;
        if (me === run) giveUp();
      }
    }

    onText = async function (text) {
      send.disabled = true;
      try {
        await api('/' + id, { text: text });
        if (me !== run) return;
        say('customer', text);
        wait(Date.now());
      } catch (err) {
        console.error(err);
        if (me !== run) return;
        input.value = text; // keep what they typed
        say('note', 'That didn\u2019t send. Please try again, or email ' + EMAIL + '.');
      } finally {
        send.disabled = false;
      }
    };

    clearInterval(timer);
    timer = setInterval(check, 3000);
    checkNow = check;
    check();
    focusNext();
  }

  function restart() {
    clearInterval(timer);
    checkNow = null;
    run++;
    onText = null;
    started = false;
    unread = 0;
    lastReply = 0;
    showUnread();
    input.value = '';
    log.replaceChildren();
    choices.replaceChildren();
    form.hidden = true;
    reset.textContent = 'Start again';
    if (!panel.hidden) guide();
  }
  reset.addEventListener('click', function () { store(KEY, null); store(SEEN, null); restart(); });

  const saved = load(KEY);
  if (saved) live(saved, true);
})();
