// Комната: список участников (люди и боты), настройки заезда. Главный — хозяин, остальным приходит готовое состояние.
import { hostNet, joinNet } from '../core/net.js';
import { store } from '../core/save.js';
import { PAINTS } from '../data/cars.js';
import { RACE_CARS, raceCarById } from '../data/raceCars.js';
import { CHARACTERS, characterById } from '../data/characters.js';
import { MAPS } from '../data/maps.js';
import { cleanTune, tuneOf, saveTune, randomTune } from '../data/tuning.js';
import { cleanName } from '../core/names.js';
import { cleanFlag, NATIONS } from '../data/flags.js';
import { DUO_CARS, DUO_MAX, ROLES, duoCarById, seatOf, teamOf } from '../data/duo.js';

export const MAX = 6;
export const PLACES = { ...Object.fromEntries(MAPS.map((m) => [m.id, m.name])), random: 'Случайная' };
export const TIMES = { dawn: 'Рассвет', day: 'День', sunset: 'Закат', night: 'Ночь', random: 'Любое' };
export const MODES = { race: 'Гонка', free: 'Покатушки', duo: 'Вдвоём' };
export const LEVELS = { easy: 'Лёгкие', normal: 'Средние', hard: 'Сильные' };
export const LAPS = [1, 3, 5, 10];
export const SLOT_COLORS = ['#ffd23e', '#ff5a6a', '#4aa8ff', '#3ee6a0', '#c58bff', '#ff9a3c'];

const BOT_NAMES = ['Турбо-Валера', 'Бабуля Газ', 'Шумахер Jr', 'Кефирчик', 'Дрифт-Кот', 'Пельмень', 'Инжектор', 'Баранка', 'Гроза ГАИ', 'Чебурек', 'Ракета', 'Сэр Клаксон'];
const COLORS = PAINTS.map((p) => p.c);
const pick = (a) => a[Math.floor(Math.random() * a.length)];

// всё, что пришло по сети, приводим к известным значениям
const cleanPlayer = (m, duo = false) => ({ name: cleanName(m.name), car: (duo ? duoCarById : raceCarById)(m.car).id, color: COLORS.includes(m.color) ? m.color : null, char: characterById(m.char).id, tune: cleanTune(m.tune), flag: cleanFlag(m.flag), ready: !!m.ready });
const oneOf = (v, list, d) => (list.includes(v) ? v : d);
const int = (v, lo, hi, d) => (Number.isInteger(v) ? Math.min(hi, Math.max(lo, v)) : d);
function cleanCfg(c = {}) {
  const duo = c.mode === 'duo', humans = int(c.humans, 1, MAX, 1), bots = int(c.bots, 0, MAX - 1, 0);
  // вдвоём: людей двое или четверо, ботов — экипаж соперников или никого
  const people = humans > 2 ? DUO_MAX : 2;
  return {
    place: oneOf(c.place, Object.keys(PLACES), 'zandvoort'),
    time: oneOf(c.time, Object.keys(TIMES), 'sunset'),
    mode: oneOf(c.mode, Object.keys(MODES), 'race'),
    laps: oneOf(c.laps, LAPS, 3),
    humans: duo ? people : humans,
    bots: duo ? (people < DUO_MAX && bots ? 2 : 0) : bots,
    level: oneOf(c.level, Object.keys(LEVELS), 'normal'),
    equal: !!c.equal,
    roles: oneOf(c.roles, Object.keys(ROLES), 'pick'),
  };
}

function myProfile(duo) {
  const r = store.s.race, car = duo ? duoCarById(r.duoCar) : raceCarById(r.car);
  return cleanPlayer({ name: r.name, car: car.id, color: r.colors[car.id] || (car.model ? null : '#d8342c'), char: store.s.character, tune: tuneOf(car.id), flag: store.s.flag }, duo);
}

export class Room {
  constructor(isHost, net = null) {
    this.isHost = isHost;
    this.net = net;
    this.myId = isHost ? 'host' : null;
    this.cfg = cleanCfg(store.s.race);
    this.players = isHost ? [{ id: 'host', ...myProfile(this.duo), ready: true }] : [];
    this.phase = 'lobby';
    this.loaded = new Set();
    this.onChange = this.onStart = this.onBack = this.onClosed = null;
    this.raceHandler = null;
    this.queue = [];
  }

  static local(bots, mode) {
    const r = new Room(true);
    r.setCfg({ humans: 1, bots, ...(mode && { mode }) });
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
      if (this.phase === 'lobby') this.seat();
      this.changed();
    };
    this.setCfg({ humans: Math.max(2, this.cfg.humans) });
  }

  get code() { return this.net?.code || null; }
  get duo() { return this.cfg.mode === 'duo'; }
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
    const key = this.duo ? 'duoCar' : 'car';
    if (car) r[key] = car;
    if (tune) saveTune(me.car, tune);
    if (color !== undefined) r.colors[me.car] = color || undefined;
    store.save();
    Object.assign(me, myProfile(this.duo), { ready: patch.ready ?? me.ready });
    if (this.isHost) this.changed();
    else {
      this.net?.send({ t: 'me', ...me });
      this.onChange?.();
    }
  }

  setCfg(patch) {
    if (!this.isHost) return;
    const was = this.cfg.mode, limit = patch.mode === 'duo' || (this.duo && !patch.mode) ? DUO_MAX : MAX;
    if (this.humans.length > limit) return; // в заезд вдвоём больше четырёх человек не помещаются
    if (patch.mode === 'duo' && was !== 'duo') patch = { humans: Math.max(2, this.humans.length), bots: this.humans.length > 2 ? 0 : 2, ...patch };
    const c = cleanCfg({ ...this.cfg, ...patch });
    if (c.mode === 'duo') {
      if (this.humans.length > 2) Object.assign(c, { humans: DUO_MAX, bots: 0 });
    } else c.humans = Math.max(c.humans, this.humans.length);
    // всего мест шесть: прибавили людей — убавились боты, и наоборот
    if (c.humans + c.bots > MAX) {
      if ('bots' in patch) c.humans = Math.max(this.humans.length, MAX - c.bots);
      c.bots = Math.min(c.bots, MAX - c.humans);
    }
    this.cfg = c;
    Object.assign(store.s.race, { place: c.place, time: c.time, mode: c.mode === 'duo' ? store.s.race.mode : c.mode, laps: c.laps, level: c.level, equal: c.equal, roles: c.roles });
    store.save();
    if ((was === 'duo') !== (c.mode === 'duo')) { // у режима свой список машин
      this.players = this.humans.map((p) => (p.id === this.myId ? { ...p, ...myProfile(this.duo), ready: true } : { ...p, ...cleanPlayer(p, this.duo), ready: false }));
    }
    this.syncBots();
    this.changed();
  }

  // Места в заезде вдвоём: 0 — руль и 1 — педали первой машины, 2 и 3 — второй. Боты сидят только со своими.
  seat() {
    if (!this.duo) return this.players.forEach((p) => delete p.spot);
    const taken = new Set();
    const put = (p, list) => {
      if (!list.includes(p.spot) || taken.has(p.spot)) p.spot = list.find((i) => !taken.has(i));
      taken.add(p.spot);
    };
    const people = this.cfg.humans > 2 ? [0, 1, 2, 3] : [0, 1];
    // сначала те, кто уже сидит на допустимом месте
    for (const p of [...this.humans].sort((a, b) => (people.includes(b.spot) ? 1 : 0) - (people.includes(a.spot) ? 1 : 0))) put(p, people);
    for (const p of this.players.filter((q) => q.bot)) put(p, [2, 3]);
    this.players.sort((a, b) => (a.bot ? 1 : 0) - (b.bot ? 1 : 0));
  }

  // пересесть; если место занято человеком — меняемся
  move(id, spot) {
    const p = this.humans.find((q) => q.id === id), max = this.cfg.humans > 2 ? 4 : 2;
    if (!this.duo || !p || !Number.isInteger(spot) || spot < 0 || spot >= max || p.spot === spot || this.cfg.roles === 'random') return;
    const other = this.players.find((q) => q.spot === spot);
    if (other) other.spot = p.spot;
    p.spot = spot;
    this.changed();
  }

  sit(spot) {
    if (this.isHost) this.move(this.myId, spot);
    else this.net?.send({ t: 'spot', i: spot });
  }

  // напарник по машине
  mate(p) { return this.players.find((q) => q !== p && teamOf(q.spot) === teamOf(p.spot)); }
  // машину, номер и флаг выбирает тот, у кого педали; если места раздаст случай — каждый выбирает свою
  get choosesCar() { return !this.duo || this.cfg.roles === 'random' || seatOf(this.me.spot) === 'pedals'; }
  // почему заезд вдвоём ещё нельзя начать
  get blocker() {
    if (!this.duo) return null;
    const n = this.humans.length;
    if (n === 2 && teamOf(this.humans[0].spot) !== teamOf(this.humans[1].spot)) return 'Сядьте вдвоём в одну машину';
    return n === 2 || n === 4 ? null : n === 1 ? 'Нужен второй игрок: пригласите друга' : 'Нужно чётное число игроков: двое или четверо';
  }

  syncBots() {
    const bots = this.players.filter((p) => p.bot).slice(0, this.cfg.bots);
    while (bots.length < this.cfg.bots) {
      let k = 1;
      while (bots.some((b) => b.id === 'b' + k)) k++;
      bots.push(this.newBot('b' + k, bots));
    }
    this.players = [...this.humans, ...bots];
    this.seat();
  }

  newBot(id, others) {
    const names = BOT_NAMES.filter((n) => !others.some((b) => b.name === n));
    const chars = CHARACTERS.filter((c) => !this.players.concat(others).some((p) => p.char === c.id));
    const car = pick(this.duo ? DUO_CARS : RACE_CARS.slice(0, 12));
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
      if (p) Object.assign(p, cleanPlayer(m, this.duo));
      else if (this.phase !== 'lobby') return this.net.refuse(id, 'Гонка уже идёт — попробуйте чуть позже');
      else if (this.humans.length >= this.cfg.humans) return this.net.refuse(id, 'В лобби нет свободных мест');
      else {
        this.players = [...this.humans, { id, ...cleanPlayer(m, this.duo) }, ...this.players.filter((q) => q.bot)];
        this.seat();
        this.net.send(id, { t: 'you', id });
      }
      this.changed();
    } else if (!this.players.some((q) => q.id === id)) return;
    else if (m.t === 'em') {
      const i = int(m.i, 0, 9, 0);
      this.net.broadcast({ t: 'em', id, i });
      this.onEmote?.(id, i);
    } else if (m.t === 'spot') {
      if (this.phase === 'lobby') this.move(id, m.i);
    } else if (m.t === 'loaded') this.loaded.add(id);
    else this.toRace(m, id);
  }

  fromHost(m) {
    if (m.t === 'you') this.myId = String(m.id);
    else if (m.t === 'no') this.closed(String(m.why).slice(0, 100));
    else if (m.t === 'lobby' || m.t === 'start') {
      if (!Array.isArray(m.players)) return;
      const was = this.duo;
      this.cfg = cleanCfg(m.cfg);
      this.players = m.players.slice(0, MAX).map((p, i) => ({ id: String(p.id).slice(0, 8), bot: !!p.bot, ...cleanPlayer(p, this.duo), ...(this.duo && { spot: int(p.spot, 0, 3, i % 4) }) }));
      if (this.duo !== was && m.t === 'lobby') this.net?.send({ t: 'me', ...myProfile(this.duo), ready: false }); // в этом режиме у меня другая машина
      if (m.t === 'start') {
        this.play = { ...this.cfg, seed: int(m.cfg?.seed, 1, 1e6, 1) };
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
    this.play = { ...c, place: c.place === 'random' && !this.duo ? roll(PLACES, this.play?.place) : c.place, time: c.time === 'random' ? roll(TIMES, this.play?.time) : c.time };
    if (this.duo) {
      this.play.seed = 1 + Math.floor(Math.random() * 1e6);
      if (c.roles === 'random') { // роли раздаёт случай: люди тасуются между своими местами
        const people = this.humans, spots = people.map((p) => p.spot).sort(() => Math.random() - 0.5);
        people.forEach((p, i) => (p.spot = spots[i]));
      }
    }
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
