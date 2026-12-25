// Статистика игрока, ежедневные задания и цели на всё время
import { store } from './save.js';
import { TOPICS } from '../data/curriculum.js';

// k — счётчик из store.s.stats (метры копятся в m)
const DAILY = [
  [
    { id: 'race3', icon: 'flag', t: 'Проехать 3 гонки', k: 'races', n: 3, r: 100 },
    { id: 'win1', icon: 'cup', t: 'Победить в гонке', k: 'wins', n: 1, r: 80 },
    { id: 'win2', icon: 'cup', t: 'Победить в 2 гонках', k: 'wins', n: 2, r: 140 },
  ],
  [
    { id: 'km10', icon: 'wheel', t: 'Проехать 10 км', k: 'm', n: 10, r: 100 },
    { id: 'km15', icon: 'wheel', t: 'Проехать 15 км', k: 'm', n: 15, r: 140 },
  ],
  [
    { id: 'ans15', icon: 'book', t: 'Верно ответить на 15 вопросов', k: 'answers', n: 15, r: 90 },
    { id: 'test1', icon: 'book', t: 'Сдать тест по любой теме', k: 'tests', n: 1, r: 100 },
    { id: 'prac1', icon: 'cone', t: 'Пройти практику', k: 'practice', n: 1, r: 100 },
  ],
];

const GOALS = [
  { id: 'g-race10', icon: 'flag', t: 'Проехать 10 гонок', k: 'races', n: 10, r: 200 },
  { id: 'g-win5', icon: 'cup', t: 'Победить в 5 гонках', k: 'wins', n: 5, r: 250 },
  { id: 'g-win25', icon: 'cup', t: 'Победить в 25 гонках', k: 'wins', n: 25, r: 800 },
  { id: 'g-bridge1', icon: 'duo', t: 'Проехать мост вдвоём с другом', k: 'bridges', n: 1, r: 200 },
  { id: 'g-bridge10', icon: 'duo', t: 'Проехать мост 10 раз', k: 'bridges', n: 10, r: 600 },
  { id: 'g-km50', icon: 'wheel', t: 'Проехать 50 км', k: 'm', n: 50, r: 200 },
  { id: 'g-km300', icon: 'wheel', t: 'Проехать 300 км', k: 'm', n: 300, r: 800 },
  { id: 'g-ans100', icon: 'book', t: 'Верно ответить на 100 вопросов', k: 'answers', n: 100, r: 250 },
  { id: 'g-topics', icon: 'book', t: 'Сдать тесты по всем темам', k: 'topics', n: TOPICS.length, r: 1000 },
  { id: 'g-exam', icon: 'exam', t: 'Сдать экзамен', k: 'exams', n: 1, r: 300 },
];

const value = (k) => {
  const s = store.s;
  if (k === 'topics') return TOPICS.filter((t) => s.topics[t.id]?.testPassed).length;
  if (k === 'exams') return s.exam.passed;
  const v = s.stats[k] || 0;
  return k === 'm' ? v / 1000 : v;
};

export const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// новый день — новые задания; отсчёт идёт от текущих счётчиков
function today() {
  const day = dayKey();
  if (store.s.daily.day !== day) {
    store.s.daily = { day, base: { ...store.s.stats }, got: [] };
    store.save();
  }
  return store.s.daily;
}

const row = (t, v, got) => ({ ...t, v: Math.min(t.n, Math.max(0, v)), done: v >= t.n, got });

export function dailyTasks() {
  const d = today();
  let h = 7;
  for (const c of d.day) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return DAILY.map((g, i) => {
    const t = g[(h >>> (i * 5)) % g.length], base = (d.base[t.k] || 0) / (t.k === 'm' ? 1000 : 1);
    return row(t, value(t.k) - base, d.got.includes(t.id));
  });
}
export const goals = () => GOALS.map((t) => row(t, value(t.k), store.s.goals.includes(t.id)));
export const readyCount = () => [...dailyTasks(), ...goals()].filter((t) => t.done && !t.got).length;

export function claim(id) {
  const t = [...dailyTasks(), ...goals()].find((q) => q.id === id);
  if (!t?.done || t.got) return 0;
  if (id.startsWith('g-')) store.s.goals.push(id);
  else store.s.daily.got.push(id);
  return store.addCoins(t.r);
}

export function hoursLeft() {
  const n = new Date(), end = new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1), m = Math.ceil((end - n) / 60000);
  return m >= 60 ? `${Math.floor(m / 60)} ч` : `${m} мин`;
}

export const tasksHook = { done: null }; // сюда интерфейс вешает уведомление
export function count(k, n = 1) {
  const open = () => [...dailyTasks(), ...goals()].filter((t) => t.done).map((t) => t.id);
  const before = open();
  store.s.stats[k] = (store.s.stats[k] || 0) + n;
  store.save();
  for (const t of [...dailyTasks(), ...goals()]) if (t.done && !t.got && !before.includes(t.id)) tasksHook.done?.(t);
}
