import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PERSONA, getState, save, resetState,
  currentActivity, moodLabel, moodEmoji, MOOD_LABELS,
  generateOfflineReply, buildPromptContext, systemPrompt, processUserMessage,
} from './lib/engine.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const GEMINI_KEY = process.env.GEMINI_API_KEY || '';
// Lite — быстрая и с большим лимитом; 3.8-flash — fallback (thinking отключён).
const GEMINI_MODELS = [
  { id: 'gemini-3.5-flash-lite', thinking: false },
  { id: 'gemini-3.8-flash', thinking: true },
];

async function callGemini(messages, ctx) {
  const contents = messages.map(m => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: m.text }],
  }));
  for (const model of GEMINI_MODELS) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model.id}:generateContent?key=${GEMINI_KEY}`;
      const generationConfig = { temperature: 0.9, maxOutputTokens: 1500 };
      if (model.thinking) generationConfig.thinkingConfig = { thinkingBudget: 0 };
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(60000),
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt(ctx) }] },
          contents,
          generationConfig,
        }),
      });
      if (!res.ok) continue;
      const data = await res.json();
      const text = data?.candidates?.[0]?.content?.parts?.find(p => p.text)?.text;
      if (text) return { text: text.trim(), model };
    } catch { /* пробуем следующую модель */ }
  }
  return null;
}

function publicState(state) {
  const act = currentActivity();
  const label = moodLabel(state.mood);
  return {
    persona: PERSONA,
    activity: act.activity,
    moodLabel: MOOD_LABELS[label] || label,
    moodEmoji: moodEmoji(state.mood),
    moodRaw: state.mood,
    trust: state.trust,
    familiarity: state.familiarity,
    interests: Object.entries(state.interests)
      .sort((a, b) => b[1] - a[1])
      .filter(([, v]) => v > 0.15)
      .map(([k, v]) => ({ topic: k, weight: Math.round(v * 100) })),
    replyStyle: state.replyStyle,
    memory: state.memory.filter(m => m.weight > 0.5).slice(-10),
    adaptationLog: (state.adaptationLog || []).slice(0, 15),
    avgMsgLen: Math.round(state.userProfile.avgMsgLen),
    returns: state.userProfile.returnCount,
    aiEnabled: Boolean(GEMINI_KEY),
    messages: state.messages.slice(-100),
  };
}

app.get('/api/state', (_req, res) => res.json(publicState(getState())));

app.post('/api/chat', (req, res) => {
  const text = String(req.body?.text || '').trim();
  if (!text) return res.status(400).json({ error: 'Пустое сообщение' });
  if (text.length > 2000) return res.status(400).json({ error: 'Слишком длинное сообщение' });

  const state = getState();
  const now = new Date();
  const { analysis, absenceNote } = processUserMessage(state, text, now);
  analysis.absenceNote = absenceNote;
  state.messages.push({ role: 'user', text, ts: now.toISOString() });
  save(state); // «прочитано» — сразу сохраняем
  res.json({ ok: true });

  // Ответ генерируем в фоне — клиент увидит «печатает…» через polling
  (async () => {
    const s = getState();
    const ctx = buildPromptContext(s, new Date());
    let reply = null;
    if (GEMINI_KEY) {
      const history = s.messages.slice(-12).map(m => ({ role: m.role, text: m.text }));
      const result = await callGemini(history, ctx);
      if (result) reply = result.text;
    }
    if (!reply) reply = generateOfflineReply(s, analysis, text, now);
    // «Человеческая» задержка: Мира «печатает» ~15мс на символ, мин 1.2с, макс 7с
    const typingMs = Math.min(7000, Math.max(1200, reply.length * 15));
    await new Promise(r => setTimeout(r, typingMs));
    s.messages.push({ role: 'assistant', text: reply, ts: new Date().toISOString() });
    save(s);
  })().catch(async () => {
    try {
      const s = getState();
      s.messages.push({ role: 'assistant', text: '…что-то у меня сломалось. Напиши ещё раз?', ts: new Date().toISOString() });
      save(s);
    } catch { /* ignore */ }
  });
});

app.post('/api/reset', (_req, res) => {
  const state = resetState();
  res.json({ ok: true, state: publicState(state) });
});

app.post('/api/reset-adaptation', (_req, res) => {
  // Сброс только адаптации: настроение, интересы, стиль, память — история чата сохраняется
  const state = getState();
  const fresh = resetState();
  state.trust = fresh.trust;
  state.interests = fresh.interests;
  state.replyStyle = fresh.replyStyle;
  state.memory = fresh.memory;
  state.mood = fresh.mood;
  state.adaptationLog = fresh.adaptationLog;
  state.userProfile.avgMsgLen = fresh.userProfile.avgMsgLen;
  save(state);
  res.json({ ok: true, state: publicState(state) });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Живой собеседник запущен: http://localhost:${PORT}`);
  console.log(GEMINI_KEY ? 'AI-режим: Gemini API' : 'AI-режим: офлайн (добавьте GEMINI_API_KEY в .env для живого ИИ)');
});
