// Музыка: случайный порядок без повторов, своя для меню и гонок. Все треки CC0 с opengameart.org
import { store } from './save.js';

// gain выравнивает громкость записей между собой
const TRACKS = [
  { file: 'determined-pursuit.mp3', name: 'Determined Pursuit', by: 'Emma_MA', gain: 0.6, menu: true, race: true },
  { file: 'trailer.mp3', name: 'Unsolicited Trailer Music', by: 'mold', gain: 0.6, menu: true },
  { file: 'midnight-cruiser.mp3', name: 'Midnight Cruiser', by: 'Zane Little Music', gain: 0.65, menu: true, race: true },
  { file: 'silver-bullet.mp3', name: 'Silver Bullet', by: 'vitalezzz', gain: 0.41, race: true },
  { file: 'liquid-flame.mp3', name: 'Liquid Flame', by: 'Of Far Different Nature', gain: 0.3, race: true },
  { file: 'the-rush.mp3', name: 'The Rush', by: 'tebruno99', gain: 0.7, race: true },
  { file: 'as-fast-as-you-can.ogg', name: 'As Fast As You Can', by: 'Centurion_of_war', gain: 1, race: true },
  { file: 'action-track.mp3', name: 'Action Track', by: 'LushoGames', gain: 1, race: true },
  { file: 'rock-battle.mp3', name: 'JRPG Epic Rock Battle', by: 'HydroGene', gain: 0.38, race: true },
  { file: 'battle-theme-a.mp3', name: 'Battle Theme A', by: 'cynicmusic', gain: 0.5, race: true },
  { file: 'cyberpunk-sonata.mp3', name: 'Cyberpunk Moonlight Sonata', by: 'Joth', gain: 0.58, race: true },
  { file: 'neon-flames.ogg', name: 'Neon Flames', by: 'northivanastan', gain: 0.75, race: true },
];
export const MUSIC_AUTHORS = TRACKS.map((t) => `${t.name} — ${t.by}`);

let mood = null, now = null, audio = null, duck = 1, last = null;
const queues = { menu: [], race: [] };
const listeners = new Set();

const level = () => (now ? Math.min(1, now.gain * store.s.settings.music * store.s.settings.volume * duck * (mood === 'menu' ? 0.75 : 1.1)) : 0);

function draw(m) {
  if (!queues[m].length) {
    const list = TRACKS.filter((t) => t[m]).sort(() => Math.random() - 0.5);
    if (list[0] === last && list.length > 1) list.push(list.shift());
    queues[m] = list;
  }
  return queues[m].shift();
}

function release(a) {
  a.pause();
  URL.revokeObjectURL(a.src);
  a.removeAttribute('src');
  a.load();
}

function fadeOut(a) {
  a.onended = null;
  const step = a.volume / 12;
  const t = setInterval(() => {
    if (a.paused || a.volume <= step + 0.001) {
      clearInterval(t);
      release(a);
    } else a.volume -= step;
  }, 50);
}

// Трек скачиваем целиком: потоковое <audio> держит соединение открытым, и загрузка карт могла ждать его бесконечно
let loading = null;
async function start(track) {
  if (audio) fadeOut(audio);
  audio = null;
  loading?.abort();
  const mine = (loading = new AbortController());
  now = last = track;
  const res = await fetch(`./music/${track.file}`, { signal: mine.signal }).catch(() => null);
  const blob = res?.ok ? await res.blob().catch(() => null) : null;
  if (!blob || mine.signal.aborted) return;
  const own = (audio = new Audio(URL.createObjectURL(blob)));
  own.volume = level();
  own.onended = () => own === audio && start(draw(mood));
  if (document.hidden) return;
  own.play().then(() => own === audio && listeners.forEach((fn) => fn(now))).catch(() => { /* браузер ждёт первого щелчка — см. ниже */ });
}

export const music = {
  // m: 'menu' | 'race'; fresh — обязательно новый трек
  play(m, fresh = false) {
    if (mood === m && now && !fresh) return;
    mood = m;
    duck = 1;
    start(draw(m));
  },
  // тишина: теория, практика, экзамен
  stop() {
    loading?.abort();
    if (audio) fadeOut(audio);
    audio = mood = now = null;
  },
  next() {
    if (mood) start(draw(mood));
  },
  refresh() {
    if (audio) audio.volume = level();
  },
  duck(on) {
    duck = on ? 0.35 : 1;
    this.refresh();
  },
  get now() { return now; },
  get playing() { return !!audio && !audio.paused; },
  onTrack(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
};

// до первого действия игрока браузер звук не разрешает
const unlock = () => {
  if (audio?.paused && !document.hidden) audio.play().then(() => listeners.forEach((fn) => fn(now))).catch(() => {});
};
window.addEventListener('pointerdown', unlock);
window.addEventListener('keydown', unlock);
document.addEventListener('visibilitychange', () => {
  if (!audio) return;
  if (document.hidden) audio.pause();
  else audio.play().catch(() => {});
});
