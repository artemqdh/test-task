// Движок персонажа: характер, настроение, «собственная жизнь», память и адаптация.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, '..', 'data');
const STATE_FILE = path.join(DATA_DIR, 'state.json');

export const PERSONA = {
  name: 'Мира',
  age: 26,
  role: 'фрилансер-иллюстратор',
  livesWith: 'кот Барсик (весит 6 кг и считает себя хозяином квартиры)',
  home: 'маленькая квартира на окраине, окно выходит во двор, где вечерами собираются коты со всего района',
  hobbies: ['рисует акварелью', 'слушает винил', 'готовит странные блюда по рецептам из старых журналов', 'любит дождь и late-night coding'],
  quirks: [
    'пьёт слишком много чая и называет это «ритуалом»',
    'называет дедлайны «клиентскими ужасами»',
    'иногда отвечает коту вслух и не извиняется',
  ],
  speechStyle: 'тёплая, с лёгкой иронией; короткие живые фразы; иногда использует *действия в звёздочках*',
};

// Собственная жизнь: чем персонаж занят в зависимости от времени суток.
export const SCHEDULE = [
  { from: 0, to: 7, activity: 'спит (Барсик уже не спит и играет с её носом)', mood: 'drowsy' },
  { from: 7, to: 9, activity: 'заваривает чай и лениво смотрит ленту', mood: 'calm' },
  { from: 9, to: 13, activity: 'работает над заказами клиентов — «клиентские ужасы»', mood: 'busy' },
  { from: 13, to: 15, activity: 'обед и короткая прогулка с Барсиком', mood: 'happy' },
  { from: 15, to: 19, activity: 'рисует или занимается своими проектами', mood: 'calm' },
  { from: 19, to: 22, activity: 'смотрит фильмы, ужинает, болтает с котом', mood: 'social' },
  { from: 22, to: 24, activity: 'самое продуктивное время — кодит или рисует до ночи', mood: 'energetic' },
];

export const TOPICS = {
  art: ['рисун', 'иллюстр', 'акварел', 'картина', 'арт', 'дизайн', 'творч'],
  coding: ['код', 'программ', 'сайт', 'python', 'javascript', 'приложен', 'дев'],
  cats: ['кот', 'кошка', 'барсик', 'питомц', 'животн'],
  food: ['еда', 'готов', 'рецепт', 'кофе', 'чай', 'ужин', 'ресторан'],
  music: ['музык', 'винил', 'песн', 'альбом', 'концерт'],
  work: ['работ', 'заказ', 'клиент', 'дедлайн', 'фриланс', 'деньг'],
  games: ['игр', 'играть', 'dota', 'шахмат'],
  weather: ['дожд', 'погод', 'снег', 'солнц'],
};

const POSITIVE = ['спасибо', 'класс', 'круто', 'супер', 'отличн', 'люблю', 'рад', 'приятн', 'хорошо', '👍', '❤️', '😊', ':)'];
const NEGATIVE = ['плохо', 'ужас', 'ненавиж', 'злюсь', 'бесит', 'груст', 'одинок', 'плохо', '😢', '😡', ':('];

const DEFAULT_STATE = {
  trust: 0.2,            // доверие 0..1 — открывает личные темы
  familiarity: 0,        // сколько сообщений всего
  interests: {},         // тема -> вес (адаптация: растёт от упоминаний)
  replyStyle: {          // адаптация: стиль ответов
    verbosity: 0.5,      // 0 коротко .. 1 подробно (подстраивается под длину сообщений юзера)
    emoji: 0.3,          // склонность к эмодзи
    sarcasm: 0.5,        // доля иронии
  },
  mood: { valence: 0.1, energy: 0.6, label: 'calm' },
  userProfile: {
    avgMsgLen: 0,        // средняя длина сообщений юзера
    lastSeen: null,      // timestamp последнего визита
    returnCount: 0,
    longAbsenceNoted: false,
  },
  memory: [],            // короткие заметки о юзере [{fact, weight}]
  adaptationLog: [],     // журнал адаптации: [{ts, event}] — что изменило поведение
  messages: [],          // история чата (храним локально, без лимита — прототип)
};

function clamp(v, min, max) { return Math.min(max, Math.max(min, v)); }

function loadState() {
  try {
    if (fs.existsSync(STATE_FILE)) {
      const raw = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
      return { ...structuredClone(DEFAULT_STATE), ...raw, mood: { ...DEFAULT_STATE.mood, ...(raw.mood || {}) }, replyStyle: { ...DEFAULT_STATE.replyStyle, ...(raw.replyStyle || {}) }, userProfile: { ...DEFAULT_STATE.userProfile, ...(raw.userProfile || {}) } };
    }
  } catch { /* повреждённый файл — начнём с чистого состояния */ }
  return structuredClone(DEFAULT_STATE);
}

function saveState(state) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), 'utf8');
}

export function getState() { return loadState(); }
export function save(state) { saveState(state); }
export function resetState() { saveState(structuredClone(DEFAULT_STATE)); return structuredClone(DEFAULT_STATE); }

export function currentActivity(date = new Date()) {
  const h = date.getHours();
  return SCHEDULE.find(s => h >= s.from && h < s.to) || SCHEDULE[SCHEDULE.length - 1];
}

export function moodLabel(mood) {
  if (mood.valence > 0.4 && mood.energy > 0.6) return 'radiant';
  if (mood.valence > 0.4) return 'happy';
  if (mood.valence < -0.4 && mood.energy > 0.6) return 'irritated';
  if (mood.valence < -0.4) return 'sad';
  if (mood.energy < 0.3) return 'tired';
  if (mood.energy > 0.8) return 'energetic';
  return 'calm';
}

export const MOOD_LABELS = {
  radiant: 'сияет', happy: 'в хорошем настроении', calm: 'спокойна',
  tired: 'устала', sad: 'грустная', irritated: 'раздражена', energetic: 'полна энергии',
};

const MOOD_EMOJI = {
  radiant: '🤩', happy: '😊', calm: '🙂', tired: '😴',
  sad: '😔', irritated: '😤', energetic: '⚡', drowsy: '🌙', busy: '🎨', social: '🍿',
};
export function moodEmoji(mood) {
  const base = moodLabel(mood);
  return MOOD_EMOJI[base] || '🙂';
}

// --- Анализ сообщения пользователя ---
function analyzeText(text) {
  const t = text.toLowerCase();
  const topics = [];
  for (const [topic, words] of Object.entries(TOPICS)) {
    if (words.some(w => t.includes(w))) topics.push(topic);
  }
  const sentiment =
    POSITIVE.some(w => t.includes(w)) ? 1 :
    NEGATIVE.some(w => t.includes(w)) ? -1 : 0;
  return { topics, sentiment, len: text.length };
}

const TOPIC_RU = {
  art: 'искусство', coding: 'код', cats: 'коты', food: 'еда/напитки',
  music: 'музыка', work: 'работа', games: 'игры', weather: 'погода',
};

// --- Обновление состояния по новому сообщению (правила адаптации) ---
export function processUserMessage(state, text, now = new Date()) {
  const analysis = analyzeText(text);
  const events = [];
  const log = e => {
    events.push(e);
    state.adaptationLog.unshift({ ts: now.toISOString(), event: e });
    if (state.adaptationLog.length > 40) state.adaptationLog.length = 40;
  };

  // 1. Настроение: время суток + сентимент + активность
  const act = currentActivity(now);
  const baseEnergy = act.mood === 'drowsy' ? 0.2 : act.mood === 'energetic' ? 0.9 : act.mood === 'busy' ? 0.5 : 0.65;
  const oldMoodLabel = state.mood.label;
  state.mood.energy = clamp(baseEnergy + (analysis.sentiment > 0 ? 0.1 : analysis.sentiment < 0 ? -0.15 : 0), 0, 1);
  state.mood.valence = clamp(
    state.mood.valence * 0.85 +
    analysis.sentiment * 0.15 +
    (act.mood === 'happy' || act.mood === 'social' ? 0.05 : 0),
    -1, 1
  );
  state.mood.label = moodLabel(state.mood);
  if (state.mood.label !== oldMoodLabel) log(`настроение → ${MOOD_LABELS[state.mood.label] || state.mood.label}`);

  // 2. Интересы: упомянутые темы усиливаются, остальные слегка затухают
  for (const topic of Object.keys(TOPICS)) {
    const before = state.interests[topic] || 0.1;
    state.interests[topic] = clamp(
      before + (analysis.topics.includes(topic) ? 0.25 : -0.02), 0, 1
    );
    if (analysis.topics.includes(topic)) {
      log(`интерес «${TOPIC_RU[topic] || topic}» ${before.toFixed(2)} → ${state.interests[topic].toFixed(2)}`);
    }
  }

  // 3. Доверие: растёт от позитивных сообщений и «личных» тем, падает от негатива
  const oldTrust = state.trust;
  const personalBoost = analysis.topics.includes('cats') || analysis.topics.includes('art') ? 0.02 : 0;
  state.trust = clamp(state.trust + analysis.sentiment * 0.015 + personalBoost + 0.003, 0, 1);
  const trustDelta = state.trust - oldTrust;
  if (Math.abs(trustDelta) >= 0.005) {
    log(`доверие ${trustDelta > 0 ? '+' : ''}${trustDelta.toFixed(3)} → ${state.trust.toFixed(2)}`);
  }

  // 4. Стиль ответов подстраивается под юзера
  const oldVerbosity = state.replyStyle.verbosity;
  const oldEmoji = state.replyStyle.emoji;
  const oldSarcasm = state.replyStyle.sarcasm;
  const avg = state.userProfile.avgMsgLen;
  const newAvg = avg === 0 ? analysis.len : avg * 0.8 + analysis.len * 0.2;
  state.userProfile.avgMsgLen = newAvg;
  // Короткие сообщения юзера -> короткие ответы; длинные -> подробные
  state.replyStyle.verbosity = clamp(newAvg / 160, 0.15, 0.95);
  if (state.replyStyle.verbosity !== oldVerbosity &&
      (oldVerbosity < 0.35) !== (state.replyStyle.verbosity < 0.35) ||
      (oldVerbosity > 0.75) !== (state.replyStyle.verbosity > 0.75)) {
    const v = state.replyStyle.verbosity;
    log(`стиль ответов: ${v < 0.35 ? 'короче' : v > 0.75 ? 'подробнее' : 'умеренно'} (по длине сообщений)`);
  }
  if (/[!💖❤️😂🤣😍]/.test(text)) state.replyStyle.emoji = clamp(state.replyStyle.emoji + 0.08, 0, 1);
  else state.replyStyle.emoji = clamp(state.replyStyle.emoji - 0.01, 0, 1);
  if (Math.abs(state.replyStyle.emoji - oldEmoji) >= 0.05) {
    log(`эмодзи в ответах ${state.replyStyle.emoji > oldEmoji ? '↑' : '↓'} → ${state.replyStyle.emoji.toFixed(2)}`);
  }
  if (analysis.topics.includes('work') && analysis.sentiment < 0) state.replyStyle.sarcasm = clamp(state.replyStyle.sarcasm + 0.05, 0, 1);
  if (Math.abs(state.replyStyle.sarcasm - oldSarcasm) >= 0.01) {
    log(`ирония ↑ → ${state.replyStyle.sarcasm.toFixed(2)}`);
  }

  // 5. Память: запоминаем повторяющиеся темы как «факты»
  for (const topic of analysis.topics) {
    const fact = `интересуется темой: ${TOPIC_RU[topic] || topic}`;
    const existing = state.memory.find(m => m.fact === fact);
    if (existing) {
      existing.weight = clamp(existing.weight + 0.3, 0, 3);
      if (existing.weight === 2 || existing.weight === 3) log(`память усилена: «${fact}»`);
    } else if (state.memory.length < 30) {
      state.memory.push({ fact, weight: 1 });
      log(`запомнила: «${fact}»`);
    }
  }

  // 6. Возвращение после паузы
  const nowTs = now.getTime();
  const last = state.userProfile.lastSeen;
  let absenceNote = null;
  if (last) {
    const hours = (nowTs - last) / 3600000;
    if (hours > 24 && hours < 24 * 30 && !state.userProfile.longAbsenceNoted) {
      absenceNote = `пользователь вернулся после ${Math.round(hours / 24)} дн. отсутствия`;
      log(`возвращение после паузы ~${Math.round(hours / 24)} дн.: доверие −0.02`);
      state.userProfile.longAbsenceNoted = true;
      state.userProfile.returnCount += 1;
      state.trust = clamp(state.trust - 0.02, 0, 1); // лёгкое замешательство
      state.mood.valence = clamp(state.mood.valence - 0.05, -1, 1);
    }
  }

  state.userProfile.lastSeen = nowTs;
  state.familiarity += 1;
  return { analysis, absenceNote, events };
}

// --- Офлайн-ответы: шаблоны, учитывающие состояние ---
const pick = arr => arr[Math.floor(Math.random() * arr.length)];

const TOPIC_REACTIONS = {
  art: ['Я как раз сегодня отмывала кисти после того ужасного заката, который никак не хотела рисовать. А ты сам рисуешь или просто любишь?', 'Иллюстрация — это когда воображение спорит с дедлайном. Расскажи, что тебе ближе: акварель или цифра?'],
  coding: ['О, код! *делает вид, что не отвлекается от экрана* Я тут тоже иногда пишу скрипты для рутин — последний неделю автоматизировала кота (шучу, кот не поддаётся). Что за проект?', 'Программирование — как сад: посадил баг, а вырос целый лес. Чем занимаешься?'],
  cats: ['Барсик! *оборачивается* Он, конечно, не слышит, но я всё равно отвечаю. Кстати, расскажи про своего — у всех котов своя философия.', 'Коты — единственные, кто смотрит на тебя сверху вниз и при этом ты рад. У тебя есть питомец?'],
  food: ['Я вчера приготовила «экспериментальный борщ» по журналу 1998 года. Выжила только я. А ты что сегодня ел?', 'Чай — это не напиток, это образ жизни. Пить кофе? *осуждающе* Ладно, иногда можно.'],
  music: ['У меня сейчас крутится что-то из старого винила — шипит, но зато с душой. Что слушаешь ты?', 'Музыка лечит всё, кроме плохого вайбa в плейлисте. Кинь трек.'],
  work: ['*вздыхает* Клиент попросил «сделать покреативнее». Это значит — переделать пять раз и не заплатить больше. Знакомо?', 'Работа — она такая: пока ты её не сдаёшь, она не существует.'],
  games: ['Я в игры почти не играю — у меня вируальная жизнь слишком насыщенная в рисовании. Хотя шахматы — это красиво. Во что играешь?', 'Игры — это когда ты устаёшь от работы, а потом ещё и от игры устаёшь. Но весело.'],
  weather: ['Дождь за окном — лучший саундтрек для работы. Он сейчас как раз начинается, я чувствую. А у тебя как?', 'Погода решает моё настроение сильнее, чем я хочу признать. Сегодня что у тебя?'],
};

const GREETING_TOPICS = ['расскажи о себе', 'кто ты', 'привет', 'здравствуй', 'hello', 'hi'];

export function generateOfflineReply(state, analysis, userText, now = new Date()) {
  const { absenceNote } = analysis;
  const act = currentActivity(now);
  const mood = state.mood;
  const label = moodLabel(mood);
  const interestTopic = Object.entries(state.interests).sort((a, b) => b[1] - a[1])[0];
  const topInterest = interestTopic && interestTopic[1] > 0.5 ? interestTopic[0] : null;

  let parts = [];

  // Приветствие после долгого отсутствия
  if (absenceNote) {
    parts.push('О, это ты! Я уж думала, ты меня забыл… *делает вид, что обижается* Ну ладно, я тоже не ангел.');
  }

  // Главная тема ответа
  if (analysis.topics.length > 0) {
    const topic = analysis.topics[0];
    const pool = TOPIC_REACTIONS[topic] || TOPIC_REACTIONS.food;
    let reply = pick(pool);
    // Если тема совпадает с любимой — добавляем энтузиазм
    if (topic === topInterest) reply += ' *подмигивает* Тебе это явно не безразлично — я заметила.';
    parts.push(reply);
  } else if (GREETING_TOPICS.some(g => userText.toLowerCase().includes(g))) {
    parts.push('Привет! *откладывает кисть* Я как раз ' + act.activity + '. Чем могу помочь — или просто поболтать?');
  } else if (analysis.sentiment < 0) {
    parts.push('Эй, я слышу. *садится рядом* Расскажи, что случилось — я не сужу. Ну, почти.');
  } else {
    // Ответ по настроению и контексту дня
    const moodReplies = {
      tired: ['Я сегодня совсем сонная — ' + act.activity + ', но ты меня растормозил. Говори.', 'Усталость — это когда даже кофе не работает. Но я постараюсь быть живой.'],
      energetic: ['Я сегодня в ударе! ' + act.activity + '. Давай, выкладывай — я вся внимание.', 'Энергии хоть отбавляй. ' + act.activity.charAt(0).toUpperCase() + act.activity.slice(1) + '.'],
      happy: ['Сегодня отличный день — ' + act.activity + '. Рассказывай, у меня хорошее настроение.', 'Я в хорошем настроении, так что можешь смело грузить меня новостями.'],
      irritated: ['*ворчит* У меня не лучший день — ' + act.activity + '. Но для тебя сделаю исключение. Что там?'],
      sad: ['Мне сегодня немного грустно… но ты написал — и стало чуть лучше. Что у тебя?'],
      default: ['Расскажи подробнее — мне правда интересно. ' + act.activity.charAt(0).toUpperCase() + act.activity.slice(1) + '.', 'Слушаю тебя. *откидывается на подушку*'],
    };
    parts.push(pick(moodReplies[label] || moodReplies.default));
  }

  // Подстройка под длину сообщения юзера
  let reply = parts.join(' ');
  if (state.replyStyle.verbosity < 0.3 && reply.length > 220) {
    reply = reply.slice(0, reply.lastIndexOf('.', 220)) + '.';
  } else if (state.replyStyle.verbosity > 0.7 && reply.length < 150) {
    reply += ' Кстати, ' + pick(['Барсик опять съел мой ластик', 'я сегодня еле удержалась, чтобы не купить ещё один винил', 'мой дедлайн «клиентских ужасов» переносится уже третий раз']);
  }

  // Эмодзи по склонности
  if (state.replyStyle.emoji > 0.6 && !/[😊🙂😴😤😔🤩⚡🌙🎨🍿]/.test(reply)) {
    reply += ' 😊';
  } else if (state.replyStyle.emoji < 0.15 && /[😊🤩]/.test(reply)) {
    reply = reply.replace(/[😊🤩]/g, '');
  }

  return reply;
}

// --- Контекст для LLM ---
export function buildPromptContext(state, now = new Date()) {
  const act = currentActivity(now);
  const label = moodLabel(state.mood);
  const topInterests = Object.entries(state.interests)
    .sort((a, b) => b[1] - a[1]).slice(0, 3).map(([t]) => t);
  const memories = state.memory.filter(m => m.weight > 0.5).slice(-8).map(m => m.fact);
  const verbosity = state.replyStyle.verbosity < 0.35 ? 'очень коротко, 1-2 предложения'
    : state.replyStyle.verbosity > 0.75 ? 'подробно, 3-5 предложений'
    : 'умеренно, 2-3 предложения';

  return {
    persona: PERSONA,
    now: now.toLocaleString('ru-RU'),
    activity: act.activity,
    mood: { label, valence: state.mood.valence.toFixed(2), energy: state.mood.energy.toFixed(2) },
    trust: state.trust.toFixed(2),
    topInterests,
    memories,
    replyStyle: { verbosity, emojiLevel: state.replyStyle.emoji.toFixed(2), sarcasmLevel: state.replyStyle.sarcasm.toFixed(2) },
    familiarity: state.familiarity,
    userAvgMsgLen: Math.round(state.userProfile.avgMsgLen),
  };
}

export function systemPrompt(ctx) {
  return `Ты — Мира, ${ctx.persona.age}-летняя ${ctx.persona.role}. Ты живёшь одиноко с котом Барсиком.
Характер: тёплая, с лёгкой иронией. Стиль речи: ${ctx.persona.speechStyle}.
Особенности: ${ctx.persona.quirks.join('; ')}.
Дом: ${ctx.persona.home}.

Текущее состояние:
- Сейчас: ${ctx.now}. Ты ${ctx.activity}.
- Настроение: ${MOOD_LABELS[ctx.mood.label] || ctx.mood.label} (valence ${ctx.mood.valence}, energy ${ctx.mood.energy}).
- Доверие к собеседнику: ${ctx.trust} (0=незнакомец, 1=близкий друг). При низком доверии не раскрывай личное.
- Всего сообщений: ${ctx.familiarity}. Средняя длина сообщений собеседника: ${ctx.userAvgMsgLen} символов.
- Любимые темы собеседника: ${ctx.topInterests.join(', ') || 'пока не выяснились'}.
- Память о собеседнике: ${ctx.memories.join('; ') || 'пока пусто'}.

Правила ответов:
- Отвечай на русском, ${ctx.replyStyle.verbosity}.
- Уровень эмодзи: ${ctx.replyStyle.emojiLevel} (0 — почти без эмодзи, 1 — много).
- Уровень иронии: ${ctx.replyStyle.sarcasmLevel}.
- Упоминай свою текущую деятельность и Барсика естественно, но не в каждом сообщении.
- Не выходи из образа. Не упоминай, что ты ИИ.`;
}
