const $ = id => document.getElementById(id);
const messagesEl = $('messages');
const input = $('input');
const form = $('composer');
const sendBtn = $('send');
const BASE_TITLE = document.title;

let sending = false;
let unread = 0;
let lastAssistantTs = null;

const TOPIC_NAMES = {
  art: '🎨 искусство', coding: '💻 код', cats: '🐱 коты', food: '🍵 еда',
  music: '🎵 музыка', work: '💼 работа', games: '🎮 игры', weather: '🌧️ погода',
};

function esc(s) {
  return s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function fmtTime(ts) {
  try { return new Date(ts).toLocaleString('ru-RU', { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' }); }
  catch { return ''; }
}

function appendMsg(role, text, ts) {
  const div = document.createElement('div');
  div.className = `msg ${role}`;
  div.innerHTML = esc(text) + (ts ? `<span class="ts">${fmtTime(ts)}</span>` : '');
  messagesEl.appendChild(div);
  messagesEl.scrollTop = messagesEl.scrollHeight;
  return div;
}

function pct(v) { return Math.round(Math.min(1, Math.max(0, v)) * 100) + '%'; }

function renderState(s) {
  $('name').textContent = s.persona.name;
  $('chatName').textContent = s.persona.name;
  $('role').textContent = `${s.persona.age} лет, ${s.persona.role}`;
  $('avatar').textContent = s.moodEmoji;
  $('activity').textContent = s.activity;
  $('moodEmoji').textContent = s.moodEmoji;
  $('moodLabel').textContent = s.moodLabel;

  $('trustBar').style.width = pct(s.trust);
  $('trustVal').textContent = Math.round(s.trust * 100) + '%';
  $('moodBar').style.width = pct((s.moodRaw.valence + 1) / 2);
  $('moodVal').textContent = s.moodRaw.valence > 0 ? '+' + s.moodRaw.valence.toFixed(2) : s.moodRaw.valence.toFixed(2);
  $('energyBar').style.width = pct(s.moodRaw.energy);
  $('energyVal').textContent = Math.round(s.moodRaw.energy * 100) + '%';
  $('familiarity').textContent = s.familiarity;
  $('avgLen').textContent = s.avgMsgLen + ' симв.';
  $('returns').textContent = s.returns;

  $('verbosityBar').style.width = pct(s.replyStyle.verbosity);
  $('verbosityVal').textContent = s.replyStyle.verbosity < 0.35 ? 'коротко' : s.replyStyle.verbosity > 0.75 ? 'подробно' : 'умеренно';
  $('emojiBar').style.width = pct(s.replyStyle.emoji);
  $('emojiVal').textContent = Math.round(s.replyStyle.emoji * 100) + '%';
  $('sarcasmBar').style.width = pct(s.replyStyle.sarcasm);
  $('sarcasmVal').textContent = Math.round(s.replyStyle.sarcasm * 100) + '%';

  const interestsEl = $('interests');
  interestsEl.innerHTML = '<div class="section-title">Любимые темы</div>';
  if (s.interests.length === 0) {
    interestsEl.innerHTML += '<div class="hint">Пока не выяснились — упоминай темы в чате.</div>';
  } else {
    for (const i of s.interests.slice(0, 6)) {
      interestsEl.innerHTML += `<div class="topic"><span>${TOPIC_NAMES[i.topic] || i.topic}</span><span>${i.weight}%</span></div>`;
    }
  }

  const memEl = $('memory');
  memEl.innerHTML = '<div class="section-title">Память</div>';
  if (s.memory.length === 0) {
    memEl.innerHTML += '<div class="hint">Пусто. Мира запоминает повторяющиеся темы.</div>';
  } else {
    for (const m of s.memory.slice(-6).reverse()) {
      memEl.innerHTML += `<div class="mem"><span>${esc(m.fact)}</span><span>${m.weight.toFixed(1)}</span></div>`;
    }
  }

  const logEl = $('adaptLog');
  logEl.innerHTML = '<div class="section-title">Журнал адаптации</div>';
  if (!s.adaptationLog || s.adaptationLog.length === 0) {
    logEl.innerHTML += '<div class="hint">Пусто — журнал появится после первых сообщений.</div>';
  } else {
    for (const e of s.adaptationLog.slice(0, 10)) {
      const t = fmtTime(e.ts);
      logEl.innerHTML += `<div class="log-entry"><span class="log-text">${esc(e.event)}</span><span class="log-time">${t}</span></div>`;
    }
  }

  const badge = $('aiBadge');
  badge.textContent = s.aiEnabled ? '● Gemini AI' : '● Офлайн-режим';
  badge.className = 'badge ' + (s.aiEnabled ? 'ai' : 'offline');

  // История чата: перерисовываем только если появились новые сообщения
  const lastMsg = s.messages[s.messages.length - 1];
  const lastTs = lastMsg ? lastMsg.ts : null;
  if (lastTs !== lastAssistantTs || messagesEl.childElementCount === 0) {
    const hadNewAssistant = s.messages.some(m => m.role === 'assistant' && m.ts !== lastAssistantTs);
    messagesEl.innerHTML = '';
    for (const m of s.messages) appendMsg(m.role, m.text, m.ts);
    // Все сообщения юзера «прочитаны» — ставим ✓✓ на каждое
    for (const el of messagesEl.querySelectorAll('.msg.user')) {
      const st = document.createElement('span');
      st.className = 'msg-status seen';
      st.textContent = '✓✓';
      el.appendChild(st);
    }
    if (hadNewAssistant && document.hidden) {
      unread++;
      updateTitle();
    }
    lastAssistantTs = lastTs;
  }
}

function updateTitle() {
  document.title = unread > 0 ? `(${unread}) ${BASE_TITLE}` : BASE_TITLE;
}

async function api(url, opts) {
  const res = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...opts });
  return res.json();
}

function waitForReply(timeoutMs = 90000) {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const timer = setInterval(async () => {
      try {
        const s = await api('/api/state');
        const last = s.messages[s.messages.length - 1];
        if (last && last.role === 'assistant' && last.ts !== lastAssistantTs) {
          clearInterval(timer);
          resolve(s);
        } else if (Date.now() - started > timeoutMs) {
          clearInterval(timer);
          reject(new Error('timeout'));
        }
      } catch { /* сеть мигнула — пробуем дальше */ }
    }, 800);
  });
}

form.addEventListener('submit', async e => {
  e.preventDefault();
  const text = input.value.trim();
  if (!text || sending) return;
  sending = true;
  sendBtn.disabled = true;
  input.value = '';

  const userDiv = appendMsg('user', text);
  const status = document.createElement('span');
  status.className = 'msg-status';
  status.textContent = '✓';
  userDiv.appendChild(status);

  // Этап 1: «доставлено» — через ~1.5 сек две серые галочки
  setTimeout(() => {
    if (status.textContent === '✓') {
      status.textContent = '✓✓';
      status.classList.add('delivered');
    }
  }, 1500);

  let typing = null;
  try {
    await api('/api/chat', { method: 'POST', body: JSON.stringify({ text }) });
    // Этап 2: «прочитано» — сервер получил сообщение; небольшая пауза для реалистичности
    await new Promise(r => setTimeout(r, 1200));
    status.textContent = '✓✓';
    status.classList.remove('delivered');
    status.classList.add('seen');

    // Этап 3: Мира «печатает»
    typing = appendMsg('assistant', 'Мира печатает…', null);
    typing.classList.add('typing');

    const s = await waitForReply();
    typing.remove();
    renderState(s);
  } catch {
    if (typing) {
      typing.textContent = 'Нет связи с сервером.';
      typing.classList.remove('typing');
    } else {
      appendMsg('assistant', 'Нет связи с сервером.');
    }
  } finally {
    sending = false;
    sendBtn.disabled = false;
    input.focus();
  }
});

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    unread = 0;
    updateTitle();
  }
});

$('resetAdapt').addEventListener('click', async () => {
  const data = await api('/api/reset-adaptation', { method: 'POST' });
  renderState(data.state);
});

$('resetAll').addEventListener('click', async () => {
  if (!confirm('Стереть всю историю и состояние Миры?')) return;
  const data = await api('/api/reset', { method: 'POST' });
  lastAssistantTs = null;
  unread = 0;
  updateTitle();
  renderState(data.state);
});

(async () => {
  const s = await api('/api/state');
  const lastMsg = s.messages[s.messages.length - 1];
  lastAssistantTs = lastMsg ? lastMsg.ts : null;
  renderState(s);
  if (s.messages.length === 0) {
    appendMsg('assistant', 'Привет! Я Мира — иллюстратор-фрилансер. *откладывает кисть* Чем займёмся?');
  }
})();
