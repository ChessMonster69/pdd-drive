// Прогресс игрока: монеты, темы, гараж, настройки (localStorage)
const KEY = 'pdd-drive-save-v1';

const DEFAULT = {
  coins: 150,
  totalEarned: 150,
  topics: {}, // id -> { theory: bool, step: n, testBest: n, testPassed: bool, practiceBest: n, practicePassed: bool }
  cars: { owned: ['compact'], selected: 'compact', colors: { compact: '#d8342c' }, ownedColors: ['#d8342c', '#f2f2f2', '#1d1f24'] },
  character: 'male-f',
  flag: null, // код флага из data/flags.js
  tuning: {}, // id машины -> data/tuning.js
  race: { car: 'k-race', duoCar: 'suv', roles: 'pick', colors: {}, place: 'zandvoort', time: 'sunset', mode: 'race', laps: 3, level: 'normal', equal: false, name: '', best: {} },
  stats: {}, // races, wins, bridges, m (метры), answers, tests, practice
  daily: { day: '', base: {}, got: [] }, // задания дня, см. core/tasks.js
  goals: [], // за какие цели награда уже взята
  exam: { attempts: 0, passed: 0, best: null },
  freeride: { distance: 0 },
  settings: {
    quality: 'high',
    autoQuality: true, // подбирать качество автоматически, пока игрок не выбрал сам
    volume: 0.7,
    music: 0.6,
    city: 'moscow',
    camera: 'chase',
    unlockAll: false,
    showHints: true,
    traffic: 1,
  },
};

let state = load();
const listeners = new Set();

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return structuredClone(DEFAULT);
    return normalize(JSON.parse(raw));
  } catch {
    return structuredClone(DEFAULT);
  }
}

function normalize(s) {
    return {
      ...structuredClone(DEFAULT),
      ...s,
      cars: { ...structuredClone(DEFAULT.cars), ...s.cars },
      settings: { ...DEFAULT.settings, ...s.settings },
      race: { ...structuredClone(DEFAULT.race), ...s.race },
      exam: { ...DEFAULT.exam, ...s.exam },
      freeride: { ...DEFAULT.freeride, ...s.freeride },
    };
}

// всё, что переезжает вместе с аккаунтом; настройки графики и звука остаются у каждого устройства свои
export function progressOf(data) {
  const { settings, ...rest } = normalize(data);
  return JSON.stringify(rest);
}

export function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* приватный режим — работаем без сохранения */
  }
  for (const fn of listeners) fn(state);
}

export const store = {
  get s() {
    return state;
  },
  onChange(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  topic(id) {
    if (!state.topics[id]) state.topics[id] = { theory: false, step: 0, testBest: 0, testPassed: false, practiceBest: 0, practicePassed: false };
    return state.topics[id];
  },
  addCoins(n) {
    n = Math.round(n);
    if (n <= 0) return 0;
    state.coins += n;
    state.totalEarned += n;
    save();
    return n;
  },
  spend(n) {
    if (state.coins < n) return false;
    state.coins -= n;
    save();
    return true;
  },
  // прогресс из аккаунта
  replace(json) {
    const settings = state.settings;
    state = { ...normalize(JSON.parse(json)), settings };
    save();
  },
  progress: () => progressOf(state),
  blank: () => progressOf({}),
  reset() {
    state = structuredClone(DEFAULT);
    save();
  },
  save,
};
