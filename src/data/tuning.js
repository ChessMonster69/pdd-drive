// Тюнинг: внешний вид и настройка машины. Всё бесплатно, хранится отдельно для каждой машины.
import { store } from '../core/save.js';

export const NEONS = ['#ff2a3c', '#ff7a1a', '#ffd21a', '#b6ff2a', '#3dff6e', '#1affc6', '#1ad6ff', '#2f6bff', '#b43cff', '#ff4fc0', '#ffffff'];
export const TINTS = ['#f4f3ee', '#17191c', '#d5261c', '#ff7a1a', '#ffc400', '#a4c639', '#2f8f5b', '#1fb5b0', '#1f6fc4', '#1b2f6e', '#7a3fc4', '#ff4fc0', '#ffb3c7', '#c0c6cc', '#6b7077', '#d4af37', '#8a4b2a', '#f2e2b8'];
export const SMOKES = ['#ffffff', '#ff5a5a', '#ffa040', '#ffe14a', '#6dff7a', '#5ad8ff', '#5a7bff', '#c070ff', '#ff78d0', '#3a3a3e'];

export const PARTS = {
  finish: ['Глянец', 'Матовый', 'Металлик', 'Хром', 'Перламутр', 'Сатин'],
  stripe: ['Нет', 'Две полосы', 'Широкая', 'Сбоку', 'Три тонких', 'Со смещением'],
  art: ['Нет', 'Шашки', 'Пламя', 'Карбон', 'Молния', 'Звёзды', 'Камуфляж', 'Соты'],
  nf: ['Круг', 'Квадрат', 'Без фона', 'Ромб'],
  flag: ['Нет', 'На капоте', 'На крыше', 'Флажки на крыльях', 'Большой сзади'],
  wing: ['Нет', 'Утиный хвост', 'Крыло GT', 'Биплан', 'Лебединая шея', 'Плавник'],
  kit: ['Нет', 'Юбки и сплиттер', 'Широкие арки', 'Полный обвес'],
  hood: ['Нет', 'Воздухозаборник', 'Компрессор', 'Жабры'],
  pipe: ['Заводской', 'Две трубы', 'Четыре трубы', 'Боковой', 'Трубы вверх'],
  top: ['Нет', 'Багажник', 'Люстра', 'Уточка', 'Рога', 'Корона', 'Пропеллер', 'Акула'],
  low: ['Обычная', 'Занижена', 'Стэнс', 'Приподнята'],
  rims: ['Заводские', 'Пять лучей', 'Спицы', 'Диски', 'Три луча', 'Турбина', 'Сетка', 'Звезда'],
  nm: ['Горит', 'Пульсирует', 'Радуга'],
  set: ['Баланс', 'Скорость', 'Сцепление', 'Занос', 'Разгон'],
};
export const SET_NOTES = [
  'Заводские настройки',
  'Выше максимальная скорость, хуже держит в поворотах',
  'Цепко проходит повороты, но медленнее на прямых',
  'Легко срывается в занос. Нитро в заносе копится быстрее',
  'Быстрее уходит со старта и из поворотов, но ниже максимальная скорость',
];
const DEFAULT = {
  ...Object.fromEntries(Object.keys(PARTS).map((k) => [k, 0])),
  sc: '#f4f3ee', ac: '#17191c', wc: '#17191c', rc: '#c0c6cc', nc: '#17191c', tc: null, hc: null, fc: null, sm: null, neon: null, num: 0,
};
// цвета: полосы, рисунок, детали, диски, номер — обязательные; резина, фары, пламя нитро, дым, неон — можно без них
const NEED = { sc: TINTS, ac: TINTS, wc: TINTS, rc: TINTS, nc: TINTS };
const MAYBE = { tc: TINTS, hc: NEONS, fc: NEONS, sm: SMOKES, neon: NEONS };

// приводим к известным значениям (в том числе то, что пришло по сети)
export function cleanTune(t) {
  const out = { ...DEFAULT };
  if (!t || typeof t !== 'object') return out;
  for (const k in PARTS) if (Number.isInteger(t[k]) && t[k] >= 0 && t[k] < PARTS[k].length) out[k] = t[k];
  for (const [k, list] of Object.entries({ ...NEED, ...MAYBE })) if (list.includes(t[k])) out[k] = t[k];
  if (Number.isInteger(t.num) && t.num >= 0 && t.num < 100) out.num = t.num;
  return out;
}

export const tuneOf = (carId) => cleanTune(store.s.tuning?.[carId]);
export function saveTune(carId, tune) {
  (store.s.tuning ||= {})[carId] = cleanTune(tune);
  store.save();
}

const any = (n) => Math.floor(Math.random() * n), one = (a) => a[any(a.length)];
const maybe = (p, k) => (Math.random() < p ? 1 + any(PARTS[k].length - 1) : 0);
export function randomTune(set = any(PARTS.set.length), flag = maybe(0.6, 'flag')) {
  const stripe = maybe(0.45, 'stripe'), wc = one(TINTS);
  return cleanTune({
    finish: maybe(0.5, 'finish'), stripe, sc: one(TINTS), art: stripe ? 0 : maybe(0.5, 'art'), ac: one(TINTS),
    nf: any(4), nc: one(TINTS.slice(0, 3)), num: 1 + any(99), flag, wing: maybe(0.7, 'wing'), wc, kit: maybe(0.6, 'kit'), hood: maybe(0.45, 'hood'),
    pipe: maybe(0.6, 'pipe'), top: maybe(0.35, 'top'), low: one([0, 1, 1, 2, 3]), rims: maybe(0.8, 'rims'), rc: one(TINTS), tc: Math.random() < 0.2 ? one(TINTS) : null,
    hc: Math.random() < 0.3 ? one(NEONS) : null, fc: Math.random() < 0.6 ? one(NEONS) : null, sm: Math.random() < 0.5 ? one(SMOKES) : null,
    neon: Math.random() < 0.6 ? one(NEONS) : null, nm: any(3), set,
  });
}

// характеристики с учётом настройки
export function tunedSpec(spec, set) {
  const s = { ...spec };
  if (set === 1) Object.assign(s, { maxSpeed: s.maxSpeed * 1.06, handling: s.handling - 0.12 });
  if (set === 2) Object.assign(s, { maxSpeed: s.maxSpeed * 0.95, handling: s.handling + 0.16, brake: s.brake + 0.08 });
  if (set === 3) Object.assign(s, { accel100: s.accel100 * 0.94, tail: 0.94 });
  if (set === 4) Object.assign(s, { accel100: s.accel100 * 0.84, maxSpeed: s.maxSpeed * 0.95 });
  return s;
}
