// Комната: список участников (люди и боты), настройки заезда. Главный — хозяин, остальным приходит готовое состояние.
import { hostNet, joinNet } from '../core/net.js';
import { store } from '../core/save.js';
import { PAINTS } from '../data/cars.js';
import { RACE_CARS, raceCarById } from '../data/raceCars.js';
import { CHARACTERS, characterById } from '../data/characters.js';
import { MAPS } from '../data/maps.js';
import { cleanTune, tuneOf, saveTune, randomTune } from '../data/tuning.js';
import { cleanFlag, NATIONS } from '../data/flags.js';

export const MAX = 6;
export const PLACES = { ...Object.fromEntries(MAPS.map((m) => [m.id, m.name])), random: 'Случайная' };
export const TIMES = { dawn: 'Рассвет', day: 'День', sunset: 'Закат', night: 'Ночь', random: 'Любое' };
export const MODES = { race: 'Гонка', free: 'Покатушки' };
export const LEVELS = { easy: 'Лёгкие', normal: 'Средние', hard: 'Сильные' };
export const LAPS = [1, 3, 5, 10];
export const SLOT_COLORS = ['#ffd23e', '#ff5a6a', '#4aa8ff', '#3ee6a0', '#c58bff', '#ff9a3c'];

const BOT_NAMES = ['Турбо-Валера', 'Бабуля Газ', 'Шумахер Jr', 'Кефирчик', 'Дрифт-Кот', 'Пельмень', 'Инжектор', 'Баранка', 'Гроза ГАИ', 'Чебурек', 'Ракета', 'Сэр Клаксон'];
const COLORS = PAINTS.map((p) => p.c);
const pick = (a) => a[Math.floor(Math.random() * a.length)];

export const cleanName = (s) => String(s ?? '').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim().slice(0, 16) || 'Игрок';
// всё, что пришло по сети, приводим к известным значениям
const cleanPlayer = (m) => ({ name: cleanName(m.name), car: raceCarById(m.car).id, color: COLORS.includes(m.color) ? m.color : null, char: characterById(m.char).id, tune: cleanTune(m.tune), flag: cleanFlag(m.flag), ready: !!m.ready });
const oneOf = (v, list, d) => (list.includes(v) ? v : d);
const int = (v, lo, hi, d) => (Number.isInteger(v) ? Math.min(hi, Math.max(lo, v)) : d);
const cleanCfg = (c = {}) => ({
  place: oneOf(c.place, Object.keys(PLACES), 'zandvoort'),
  time: oneOf(c.time, Object.keys(TIMES), 'sunset'),
  mode: oneOf(c.mode, Object.keys(MODES), 'race'),
  laps: oneOf(c.laps, LAPS, 3),
  humans: int(c.humans, 1, MAX, 1),
  bots: int(c.bots, 0, MAX - 1, 0),
  level: oneOf(c.level, Object.keys(LEVELS), 'normal'),
  equal: !!c.equal,
});

function myProfile() {
  const r = store.s.race, car = raceCarById(r.car);
  return cleanPlayer({ name: r.name, car: car.id, color: r.colors[car.id] || (car.model ? null : '#d8342c'), char: store.s.character, tune: tuneOf(car.id), flag: store.s.flag });
}

export class Room {
  constructor(isHost, net = null) {
    this.isHost = isHost;
    this.net = net;
    this.myId = isHost ? 'host' : null;
    this.players = isHost ? [{ id: 'host', ...myProfile(), ready: true }] : [];
    this.cfg = cleanCfg(store.s.race);
    this.phase = 'lobby';
    this.loaded = new Set();
    this.onChange = this.onStart = this.onBack = this.onClosed = null;
    this.raceHandler = null;
    this.queue = [];
  }

  static local(bots) {
    const r = new Room(true);
    r.setCfg({ humans: 1, bots });
    return r;
  }

  static async join(code) {
    const net = await joinNet(code);
    const r = new Room(false, net);
    net.onClose = () => r.closed('Хозяин закрыл лобби или связь прервалась');
    // ждём первое состояние: нас могли и не пустить
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('Хозяин лобби не отвечает')), 10000);
      r.onChange = () => { clearTimeout(t); r.onChange = null; resolve(); };
      r.onClosed = (why) => { clearTimeout(t); reject(new Error(why)); };
      net.listen((m) => r.fromHost(m));
      net.send({ t: 'me', ...myProfile(), ready: false });
    }).catch((e) => { net.close(); throw e; });
    r.onClosed = null;
    return r;
  }

  // открыть комнату для друзей
  async openOnline() {
    if (this.net) return;
    const net = await hostNet();
    if (this.dead) { net.close(); return; }
    this.net = net;
    net.onJoin = () => {}; // добавим в список, когда игрок представится
    net.onMsg = (id, m) => this.fromGuest(id, m);
    net.onLeave = (id) => {
      this.players = this.players.filter((p) => p.id !== id);
      this.changed();
    };
    this.setCfg({ humans: Math.max(2, this.cfg.humans) });
  }

  get code() { return this.net?.code || null; }
  get me() { return this.players.find((p) => p.id === this.myId); }
  get humans() { return this.players.filter((p) => !p.bot); }
  get allReady() { return this.humans.every((p) => p.ready || p.id === 'host'); }
  color(id) { return SLOT_COLORS[Math.max(0, this.players.findIndex((p) => p.id === id)) % MAX]; }

  changed() {
    if (this.isHost) this.net?.broadcast({ t: 'lobby', players: this.players, cfg: this.cfg });
    this.onChange?.();
  }

  // мои ник, машина, цвет, персонаж, готовность
  setMe(patch) {
    const me = this.me;
    if (!me) return;
    const { car, color, char, name, tune, flag } = patch;
    const r = store.s.race;
    if (name !== undefined) r.name = cleanName(name);
    if (char) store.s.character = char;
    if (flag !== undefined) store.s.flag = cleanFlag(flag);
    if (car) r.car = car;
    if (tune) saveTune(r.car, tune);
    if (color !== undefined) r.colors[r.car] = color || undefined;
    store.save();
    Object.assign(me, myProfile(), { ready: patch.ready ?? me.ready });
    if (this.isHost) this.changed();
    else {
      this.net?.send({ t: 'me', ...me });
      this.onChange?.();
    }
  }

  setCfg(patch) {
    if (!this.isHost) return;
    const c = cleanCfg({ ...this.cfg, ...patch });
    c.humans = Math.max(c.humans, this.humans.length);
    // всего мест шесть: прибавили людей — убавились боты, и наоборот
    if (c.humans + c.bots > MAX) {
      if ('bots' in patch) c.humans = Math.max(this.humans.length, MAX - c.bots);
      c.bots = Math.min(c.bots, MAX - c.humans);
    }
    this.cfg = c;
    Object.assign(store.s.race, { place: c.place, time: c.time, mode: c.mode, laps: c.laps, level: c.level, equal: c.equal });
    store.save();
    this.syncBots();
    this.changed();
  }

  syncBots() {
    const bots = this.players.filter((p) => p.bot).slice(0, this.cfg.bots);
    while (bots.length < this.cfg.bots) {
      let k = 1;
      while (bots.some((b) => b.id === 'b' + k)) k++;
      bots.push(this.newBot('b' + k, bots));
    }
    this.players = [...this.humans, ...bots];
  }

  newBot(id, others) {
    const names = BOT_NAMES.filter((n) => !others.some((b) => b.name === n));
    const chars = CHARACTERS.filter((c) => !this.players.concat(others).some((p) => p.char === c.id));
    const car = pick(RACE_CARS.slice(0, 12));
    return { id, bot: true, ready: true, name: pick(names), char: pick(chars).id, car: car.id, color: car.model && !car.paint ? null : pick(COLORS), tune: randomTune(), flag: this.botFlag(others) };
  }

  // у ботов флаги не повторяются
  botFlag(others) {
    return pick(NATIONS.filter((c) => !this.players.concat(others).some((p) => p.flag === c)));
  }

  // хозяин может поменять боту флаг
  setBotFlag(id, flag) {
    const b = this.isHost && this.players.find((p) => p.id === id && p.bot);
    if (!b) return;
    b.flag = cleanFlag(flag);
    this.changed();
  }

  // забавная анимация персонажа видна всем в лобби
  emote(i) {
    if (this.isHost) this.net?.broadcast({ t: 'em', id: this.myId, i });
    else this.net?.send({ t: 'em', i });
    this.onEmote?.(this.myId, i);
  }

  shuffleBots() {
    this.players = this.humans;
    this.syncBots();
    this.changed();
  }

  // ---------- сообщения ----------
  fromGuest(id, m) {
    if (m.t === 'me') {
      const p = this.players.find((q) => q.id === id);
      if (p) Object.assign(p, cleanPlayer(m));
      else if (this.phase !== 'lobby') return this.net.refuse(id, 'Гонка уже идёт — попробуйте чуть позже');
      else if (this.humans.length >= this.cfg.humans) return this.net.refuse(id, 'В лобби нет свободных мест');
      else {
        this.players = [...this.humans, { id, ...cleanPlayer(m) }, ...this.players.filter((q) => q.bot)];
        this.net.send(id, { t: 'you', id });
      }
      this.changed();
    } else if (!this.players.some((q) => q.id === id)) return;
    else if (m.t === 'em') {
      const i = int(m.i, 0, 9, 0);
      this.net.broadcast({ t: 'em', id, i });
      this.onEmote?.(id, i);
    } else if (m.t === 'loaded') this.loaded.add(id);
    else this.toRace(m, id);
  }

  fromHost(m) {
    if (m.t === 'you') this.myId = String(m.id);
    else if (m.t === 'no') this.closed(String(m.why).slice(0, 100));
    else if (m.t === 'lobby' || m.t === 'start') {
      if (!Array.isArray(m.players)) return;
      this.players = m.players.slice(0, MAX).map((p) => ({ id: String(p.id).slice(0, 8), bot: !!p.bot, ...cleanPlayer(p) }));
      this.cfg = cleanCfg(m.cfg);
      if (m.t === 'start') {
        this.play = this.cfg;
        this.phase = 'race';
        this.queue = [];
        this.onStart?.();
      } else if (this.me) this.onChange?.();
    } else if (m.t === 'em') {
      if (m.id !== this.myId) this.onEmote?.(String(m.id), int(m.i, 0, 9, 0));
    } else if (m.t === 'back') {
      this.phase = 'lobby';
      this.onBack?.();
    } else this.toRace(m, 'host');
  }

  toRace(m, from) {
    if (this.raceHandler) this.raceHandler(m, from);
    else if (m.t !== 'S' && m.t !== 's' && this.queue.length < 50) this.queue.push([m, from]);
  }

  listenRace(fn) {
    this.raceHandler = fn;
    while (fn && this.queue.length) fn(...this.queue.shift());
  }

  // ---------- ход игры ----------
  start() {
    this.phase = 'race';
    this.loaded.clear();
    this.queue = [];
    // «случайные» карту и время выбирает хозяин; прошлую карту не повторяем
    const roll = (list, last) => pick(Object.keys(list).filter((k) => k !== 'random' && k !== last));
    const c = this.cfg;
    this.play = { ...c, place: c.place === 'random' ? roll(PLACES, this.play?.place) : c.place, time: c.time === 'random' ? roll(TIMES, this.play?.time) : c.time };
    this.net?.broadcast({ t: 'start', players: this.players, cfg: this.play });
    this.onStart?.();
  }

  backToLobby() {
    this.phase = 'lobby';
    for (const p of this.players) p.ready = !!p.bot || p.id === 'host';
    this.net?.broadcast({ t: 'back' });
    this.changed();
    this.onBack?.();
  }

  closed(why) {
    if (this.dead) return;
    this.close();
    this.onClosed?.(why);
  }

  close() {
    this.dead = true;
    this.raceHandler = null;
    this.net?.close();
    this.net = null;
  }
}
