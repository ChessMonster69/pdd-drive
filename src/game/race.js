// Заезд: своя машина, боты (их считает хозяин комнаты) и друзья по сети
import * as THREE from 'three';
import { Track } from './track.js';
import { RaceCity } from './raceCity.js';
import { createCar } from './kitCar.js';
import { Runner } from './runner.js';
import { BotDriver, SKILL } from './bot.js';
import { CameraRig, CAMERA_MODES } from './camera.js';
import { RaceHud, lapTime } from './raceHud.js';
import { Effects } from './effects.js';
import { Sparks } from './sparks.js';
import { mapById } from '../data/maps.js';
import { tunedSpec } from '../data/tuning.js';
import { raceCarById } from '../data/raceCars.js';
import { store } from '../core/save.js';
import { count } from '../core/tasks.js';
import { el, esc, wrapAngle } from '../core/utils.js';
import { sfx, startEngine, stopEngine, updateEngine, horn, initAudio, crowd, stopCrowd, boom } from '../core/audio.js';
import { music } from '../core/music.js';
import { flagIcon, flagIndex, COLS, ROWS } from '../data/flags.js';
import { flagAtlas, tickWind } from './flags.js';
import { Podium } from './podium.js';

const IDLE = { steer: 0, throttle: 0, brake: 0, handbrake: false, lookback: false };
const EQUAL = { maxSpeed: 250, accel100: 4.5, handling: 0.95, brake: 0.95 }; // «Равные машины»
const INTRO = 5.8; // облёт трассы перед первым стартом, с
const WAIT_LOAD = 30; // сколько секунд ждать загрузки друзей
export const num = (v, d = 0) => (Number.isFinite(v) ? v : d);
export const r2 = (v) => Math.round(v * 100) / 100;

export class Race {
  // opts: { onLobby, onLeave }
  constructor(engine, input, room, opts) {
    this.engine = engine;
    this.input = input;
    this.room = room;
    this.opts = opts;
    this.cfg = { ...(room.play || room.cfg) }; // play — с уже выбранными «случайными» картой и временем
    this.map = mapById(this.cfg.place);
    this.scene = engine.scene;
    this.free = this.cfg.mode === 'free';
    this.laps = this.free ? 0 : this.cfg.laps;
    this.online = !!room.net;
    this.isHost = room.isHost;
    this.paused = this.ended = false;
    this.menu = null;
    this.timers = [];
    this.cars = []; // все участники
    this.hud = { flash: (t) => this.flash(t) }; // для сообщений главного цикла
  }

  async load(progress = () => {}) {
    const quality = store.s.settings.quality;
    const shadows = quality !== 'low';
    this.engine.setQuality(quality);
    this.engine.setRain(false);
    progress(`${this.map.name}: готовим трассу…`);
    const sky = 'race-' + this.cfg.time;
    await this.engine.loadSky(sky);
    if (this.ended) return;
    this.engine.setTimeOfDay(sky);
    const look = { shadows, night: this.engine.night, fog: this.scene.fog.color.getHex(), density: { low: 0.25, medium: 0.5, high: 0.75 }[quality] ?? 0.5 };
    this.level = this.map.id === 'city' ? await RaceCity.load(this.scene, { ...look, free: this.free }) : await Track.load(this.map, this.scene, look);

    progress('Выкатываем машины…');
    const players = this.room.players.map((p, i) => ({ ...p, index: i, tint: this.room.color(p.id) }));
    const spec = (p) => (this.cfg.equal ? { ...raceCarById(p.car), ...EQUAL } : tunedSpec(raceCarById(p.car), p.tune?.set));
    // боты едут на уровне самой быстрой машины среди людей
    const ref = players.filter((p) => !p.bot).map(spec).sort((a, b) => b.maxSpeed - a.maxSpeed)[0];
    await Promise.all(players.map(async (p) => {
      const mine = p.id === this.room.myId;
      const vis = await createCar(raceCarById(p.car), p.char, { color: p.color, tune: p.tune, flag: p.flag, shadows: shadows && (mine || players.length < 5) });
      const c = { ...p, mine, vis, shown: { x: 0, z: 0, heading: 0, speed: 0, steer: 0 }, result: null };
      if (mine) c.runner = new Runner(spec(p), vis.dims, this.level);
      else if (p.bot && this.isHost) {
        const k = SKILL[this.cfg.level].pace;
        c.runner = new Runner({ ...ref, maxSpeed: ref.maxSpeed * k, accel100: ref.accel100 / k }, vis.dims, this.level);
        c.bot = new BotDriver(c.runner, this.cfg.level, p.index);
      }
      if (!mine) {
        c.tag = nameTag(p.name, p.tint, p.flag);
        c.tag.position.y = vis.dims.H + 1.1;
        vis.root.add(c.tag);
      }
      this.cars.push(c);
    }));
    if (this.ended) return; // вышли во время загрузки — dispose() ниже уберёт машины
    this.cars.sort((a, b) => a.index - b.index);
    this.fx = new Effects(this.scene);
    this.sparks = new Sparks(this.scene);
    for (const c of this.cars) {
      this.scene.add(c.vis.root);
      c.flame = this.fx.flame(c.vis);
    }
    this.me = this.cars.find((c) => c.mine);
    this.runner = this.me.runner;
    this.veh = this.runner.veh;
    this.rig = new CameraRig(this.engine.camera);
    this.rig.setMode(store.s.settings.camera || 'chase');
    if (this.engine.night > 0.3) { // свои фары по-настоящему освещают дорогу
      const lamp = new THREE.SpotLight(this.me.tune?.hc || 0xfff1d6, 90 * this.engine.night, 75, 0.52, 0.6, 1.15);
      lamp.position.set(0, 1.1, this.me.vis.dims.L * 0.45);
      lamp.target.position.set(0, 0, 22);
      this.me.vis.root.add(lamp, lamp.target);
      this.lamp = lamp;
    }
    this.buildHud();
    this.engine.view(this.scene, this.engine.camera);
    this.engine.resize();
    this.toGrid();
  }

  start() {
    initAudio();
    startEngine();
    music.play('race', true);
    this.offMusic = music.onTrack((t) => this.ui?.track(t));
    if (music.now) this.ui.track(music.now);
    this.room.listenRace((m, from) => this.onMessage(m, from));
    this.waiting = this.online ? 0 : null;
    if (!this.online) this.go();
    else {
      this.big('Ждём остальных…', true);
      if (!this.isHost) this.room.net?.send({ t: 'loaded' });
    }
  }

  // ---------- старт ----------
  toGrid() {
    this.state = 'wait';
    this.board.hidden = true;
    this.cars.forEach((c, i) => {
      const s = -9 - Math.floor(i / 2) * 9, lat = i % 2 ? 2.6 : -2.6;
      c.result = null;
      if (c.runner) {
        c.runner.place(s, lat);
        if (c.bot instanceof BotDriver) c.bot.restart();
      }
      const p = this.level.at(s, lat);
      c.net = { x: p.x, z: p.z, heading: p.heading, speed: 0, steer: 0, progress: s, brake: false, nitro: false, skid: 0, age: 0 };
      Object.assign(c.shown, c.net);
    });
    this.rig.first = true;
    this.fx?.clear();
    this.sparks?.clear();
    this.auto = null;
    this.podium?.dispose();
    this.podium = null;
    this.ui.$.box.classList.remove('award');
    this.place = 0;
    this.ui.lights(0);
  }

  // отсчёт; хозяин ждёт половину худшего пинга, чтобы старт у всех совпал
  go() {
    this.waiting = null;
    this.clearTimers();
    this.toGrid();
    if (this.free) {
      this.state = 'run';
      this.big('');
      this.flash(`${this.level.name}: катайтесь где угодно`);
      return;
    }
    let delay = (this.isHost && this.room.net?.maxRtt() / 2) || 0;
    this.big('');
    if (!this.seen) { // облёт показываем один раз
      this.seen = true;
      delay += INTRO * 1000;
      this.intro = 0;
      this.ui.intro(this.map, this.laps, this.cfg.time);
      this.later(delay, () => this.endIntro());
    }
    [1, 1, 2].forEach((n, i) => this.later(delay + i * 1000, () => { this.ui.lights(n); sfx.light(false); }));
    this.later(delay + 3000, () => {
      this.state = 'run';
      this.ui.lights(3);
      this.big('Старт!');
      sfx.light(true);
      this.gateFire();
      this.later(1100, () => { this.big(''); this.ui.lights(0); });
    });
  }

  endIntro() {
    if (this.intro === null || this.intro === undefined) return;
    this.intro = null;
    this.rig.first = true;
    this.ui.intro(null);
  }

  // огненные фонтаны у стартовой арки
  gateFire() {
    for (const lat of [-1, 1]) for (const s of [0, 14]) {
      const p = this.level.at(s, lat * ((this.level.wall || 9) + 0.6));
      this.sparks.fountain(p.x, p.z, 2);
    }
  }

  // камера облёта: сверху вдоль прямой → трибуны → решётка
  introCamera(dt) {
    const t = (this.intro += dt), cam = this.engine.camera, L = this.level;
    const set = (s, lat, y, s2, lat2, y2, fov) => {
      const a = L.at(s, lat), b = L.at(s2, lat2);
      cam.position.set(a.x, y, a.z);
      cam.lookAt(b.x, y2, b.z);
      cam.fov = fov;
      cam.near = 0.2;
      cam.updateProjectionMatrix();
    };
    if (t < 2.4) set(170 - t * 34, 2, 30 - t * 6, 0, 0, 4, 52);
    else if (t < 3.9) set(52 + (t - 2.4) * 5, -3.5, 1.7, 80 + (t - 2.4) * 8, 19, 5.5, 46);
    else set(7.5 - (t - 3.9) * 1.7, -4.4 + (t - 3.9) * 1.1, 0.75, -12, 0.6, 0.85, 40);
    this.me.vis.setInteriorView(false);
  }

  restart() {
    this.room.net?.broadcast({ t: 'go' });
    this.go();
  }

  later(ms, fn) {
    this.timers.push(setTimeout(fn, ms));
  }

  clearTimers() {
    this.timers.forEach(clearTimeout);
    this.timers = [];
  }

  // ---------- сеть ----------
  onMessage(m, from) {
    if (this.isHost) {
      const c = this.cars.find((q) => q.id === from);
      if (!c) return;
      if (m.t === 's') this.applyNet(c, m.d);
      else if (m.t === 'fin' && !c.result) this.setResult(c, num(m.time), num(m.best));
      return;
    }
    if (m.t === 'S' && Array.isArray(m.l)) {
      for (const [id, ...d] of m.l) {
        const c = this.cars.find((q) => q.id === id);
        if (c && !c.mine) this.applyNet(c, d);
      }
    } else if (m.t === 'go') this.go();
    else if (m.t === 'res') {
      const c = this.cars.find((q) => q.id === m.id);
      if (c) this.setResult(c, num(m.time), num(m.best));
    }
  }

  applyNet(c, d) {
    if (!Array.isArray(d)) return;
    const n = c.net, v = d.map((x) => num(x, null));
    n.x = v[0] ?? n.x;
    n.z = v[1] ?? n.z;
    n.heading = v[2] ?? n.heading;
    n.speed = v[3] ?? 0;
    n.steer = v[4] ?? 0;
    n.brake = !!v[5];
    n.progress = v[6] ?? n.progress;
    n.nitro = !!v[7];
    n.skid = v[8] ?? 0;
    n.age = 0;
  }

  pack(c) {
    if (!c.runner) return [c.net.x, c.net.z, c.net.heading, c.net.speed, c.net.steer, c.net.brake ? 1 : 0, c.net.progress, c.net.nitro ? 1 : 0, c.net.skid];
    const v = c.runner.veh;
    return [r2(v.x), r2(v.z), Math.round(v.heading * 1000) / 1000, r2(v.speed), r2(v.steer), v.braking ? 1 : 0, r2(c.runner.progress), v.boost, r2(v.skid)];
  }

  sendState(dt) {
    this.sendT = (this.sendT || 0) + dt;
    if (!this.room.net || this.sendT < 0.05) return;
    this.sendT = 0;
    if (this.isHost) this.room.net.broadcast({ t: 'S', l: this.cars.map((c) => [c.id, ...this.pack(c)]) });
    else this.room.net.send({ t: 's', d: this.pack(this.me) });
  }

  // кто-то вышел
  sync() {
    if (!this.me || this.ended) return;
    const ids = new Set(this.room.players.map((p) => p.id));
    for (const c of this.cars.filter((q) => !q.mine && !ids.has(q.id))) {
      this.flash(`${c.name} вышел из игры`, 4000);
      this.removeCar(c);
      this.cars.splice(this.cars.indexOf(c), 1);
    }
    if (this.me.result) this.showResults();
  }

  removeCar(c) {
    this.scene.remove(c.vis.root);
    if (c.tag) {
      c.tag.material.map.dispose();
      c.tag.material.dispose();
    }
    c.vis.dispose();
  }

  // ---------- меню ----------
  togglePause(force) {
    const show = force ?? !this.menu;
    if (show && !this.menu) {
      this.menu = el(`<div class="pause-back"><div class="pause glass"><h2>Меню</h2>
        ${this.online ? '<p class="muted">Игра по сети не останавливается</p>' : ''}
        <button class="btn btn-primary btn-lg" data-act="resume">Продолжить</button>
        ${this.isHost ? `<button class="btn" data-act="restart">Начать заново</button><button class="btn" data-act="lobby">${this.online ? 'Всем в лобби' : 'В лобби'}</button>` : ''}
        <button class="btn btn-ghost" data-act="leave">Выйти в меню</button></div></div>`);
      const on = (a, fn) => { const b = this.menu.querySelector(`[data-act="${a}"]`); if (b) b.onclick = fn; };
      on('resume', () => this.togglePause(false));
      on('restart', () => { this.togglePause(false); this.restart(); });
      on('lobby', () => this.opts.onLobby());
      on('leave', () => this.opts.onLeave());
      document.body.appendChild(this.menu);
      if (!this.online && this.state !== 'wait') {
        this.paused = true;
        stopEngine();
        crowd(0);
        music.duck(true);
      }
    } else if (!show && this.menu) {
      this.menu.remove();
      this.menu = null;
      if (this.paused) {
        this.paused = false;
        startEngine();
        music.duck(false);
      }
    }
  }

  // ---------- кадр ----------
  update(dt) {
    const inp = this.input, me = this.runner, v = this.veh;
    if (inp.consume('pause')) this.togglePause();
    if (this.paused || this.ended) return;
    if (this.waiting !== null && this.isHost) {
      this.waiting += dt;
      const ready = this.room.humans.every((p) => p.id === 'host' || this.room.loaded.has(p.id));
      if (ready || this.waiting > WAIT_LOAD) this.restart();
    }
    if (inp.consume('camera')) {
      this.setCamera(CAMERA_MODES[(CAMERA_MODES.indexOf(this.rig.mode) + 1) % CAMERA_MODES.length]);
    }
    CAMERA_MODES.forEach((m, i) => inp.consume('cam' + i) && this.setCamera(m));
    if (inp.consume('music')) music.next();
    if (this.intro != null && !this.online && (inp.consume('confirm') || inp.held.has('handbrake'))) {
      this.endIntro();
      this.go();
    }
    if (inp.consume('map')) this.ui.whole = !this.ui.whole;
    const running = this.state !== 'wait';
    if (inp.consume('reset') && running) me.reset();

    const wasBoost = v.boost;
    if (!this.free) me.slipstream(dt, this.cars.filter((c) => !c.mine).map((c) => c.shown));
    this.bump(me.drive(dt, !running ? IDLE : this.auto ? this.auto.think(dt, []) : inp), 3);
    if (v.boost && !wasBoost) sfx.nitro();
    horn(inp.horn);
    const event = me.track(dt, this.laps, running);
    if (event === 'lap') {
      this.flash(`${me.lap === this.laps ? 'ПОСЛЕДНИЙ КРУГ' : `Круг ${me.lap} из ${this.laps}`} · прошлый ${lapTime(me.last)}`, 3500);
      if (me.lap === this.laps) sfx.checkpoint();
      sfx.coin();
    } else if (event === 'finish') this.onFinish();
    if (this.laps && me.off > 1.5 && running) {
      me.off = -2;
      this.flash('Вы не на маршруте — вернитесь или нажмите R');
    }

    for (const c of this.cars) if (c.bot instanceof BotDriver) this.updateBot(c, dt, running);
    for (const c of this.cars) if (!c.mine) this.updateOther(c, dt);
    this.sendState(dt);

    this.me.shown.x = v.x;
    this.me.shown.z = v.z;
    this.me.vis.root.position.set(v.x, 0, v.z);
    this.me.vis.root.rotation.y = v.heading;
    this.me.vis.update(dt, { speed: v.speed, steer: v.steer, brake: v.braking, lights: this.engine.night > 0.3 ? 1 : 0, pitch: v.pitch, roll: -v.roll });
    this.effects(this.me, v, v.skid, v.boost, dt, v.braking);
    this.fx.update(dt);
    this.atmosphere(dt, v);
    this.sparks.update(dt);
    updateEngine(v.rpm, running ? inp.throttle : 0, v.kmh, v.skid);
    tickWind();
    if (this.podium) {
      this.podium.update(dt, this.engine.camera, this.sparks);
      this.me.vis.setInteriorView(false);
    } else if (this.intro != null) this.introCamera(dt);
    else if (this.auto) this.orbit(dt, v);
    else this.rig.update(dt, v, this.me.vis, inp);
    this.engine.followShadow(this.podium?.center || v);
    this.ui.update(dt, { me: this.me, list: this.free ? this.cars : this.standings(), laps: this.laps, runner: me });
  }

  // трибуны шумят, когда рядом машины; сообщения об обгонах
  atmosphere(dt, v) {
    const c = this.level.crowd;
    this.cheer = Math.max(0.12, (this.cheer || 0) - dt * 0.22);
    if (c) {
      const near = c.near(v.x, v.z), hype = Math.min(1, this.cheer + near * (0.35 + Math.min(0.5, v.kmh / 400)));
      c.update(dt, hype);
      crowd(near * (0.35 + hype * 0.65));
      // вспышки фотокамер
      if (Math.random() < dt * (this.engine.night > 0.3 ? 16 : 5)) {
        const s = c.spots[Math.floor(Math.random() * c.spots.length)];
        if (s && Math.hypot(s.x - v.x, s.z - v.z) < 160) this.sparks.spawn({ x: s.x + (Math.random() - 0.5) * 13, y: s.y + (Math.random() - 0.3) * 3, z: s.z + (Math.random() - 0.5) * 13, g: 0, life: 0.14, size: 1.9, color: '#ffffff', power: 3 });
      }
    }
    if (this.free || this.state !== 'run' || this.cars.length < 2) return;
    const place = this.standings().indexOf(this.me) + 1;
    if (place !== this.place) this.placeT = (this.placeT || 0) + dt;
    else this.placeT = 0;
    if (this.placeT > 0.5) { // место держится полсекунды — значит, правда обогнали
      if (this.place && place < this.place && this.runner.time > 4) {
        this.flash(place === 1 ? 'Вы лидер!' : `Обгон! Вы ${place}-й`, 1800);
        sfx.checkpoint();
        this.cheer = Math.min(1, this.cheer + 0.4);
      }
      this.place = place;
    }
  }

  // после финиша: машина едет сама, камера летает вокруг
  orbit(dt, v) {
    this.spin = (this.spin || 0) + dt * 0.4;
    const a = v.heading + Math.PI + this.spin, cam = this.engine.camera, d = 5 + v.dims.L * 0.55;
    cam.position.set(v.x + Math.sin(a) * d, 1.9 + v.dims.H * 0.5 + Math.sin(this.spin * 0.7) * 0.5, v.z + Math.cos(a) * d);
    cam.lookAt(v.x, 1, v.z);
    cam.fov = 52;
    cam.near = 0.2;
    cam.updateProjectionMatrix();
    this.me.vis.setInteriorView(false);
  }

  bump(force, min) {
    if (force <= min) return;
    if (force > 4) this.sparks.impact(this.veh.x + this.veh.fx * 1.5, 0.5, this.veh.z + this.veh.fz * 1.5, this.veh.vx, this.veh.vz, Math.min(40, force * 3));
    sfx.crash(Math.min(1, force / 14));
    this.rig.shake = Math.min(1, force / 10);
  }

  updateBot(c, dt, running) {
    const r = c.runner, b = r.veh;
    const others = this.cars.filter((q) => q !== c).map((q) => q.runner?.veh || q.shown);
    if (!this.free) r.slipstream(dt, others);
    r.drive(dt, running ? c.bot.think(dt, others) : IDLE);
    for (const q of this.cars) {
      if (q === c) continue;
      const o = q.runner?.veh || q.shown, d = q.vis.dims;
      if (Math.abs(o.x - b.x) > 9 || Math.abs(o.z - b.z) > 9) continue;
      const fx = Math.sin(o.heading), fz = Math.cos(o.heading);
      b.collideCar(o.x, o.z, fx, fz, d.L, d.W, fx * o.speed, fz * o.speed);
    }
    if (r.track(dt, this.laps, running) === 'finish') this.setResult(c, r.finish.time, r.finish.best);
  }

  // чужая машина: бот хозяина — точное положение, остальные достраиваем между пакетами и сглаживаем
  updateOther(c, dt) {
    const s = c.shown, d = c.vis.dims;
    let brake, skid, nitro;
    if (c.runner) {
      const v = c.runner.veh;
      Object.assign(s, { x: v.x, z: v.z, heading: v.heading, speed: v.speed, steer: v.steer });
      brake = v.braking;
      skid = v.skid;
      nitro = v.boost;
    } else {
      const n = c.net;
      n.age += dt;
      const lead = n.speed * Math.min(n.age, 0.4);
      const tx = n.x + Math.sin(n.heading) * lead, tz = n.z + Math.cos(n.heading) * lead;
      const k = Math.hypot(tx - s.x, tz - s.z) > 12 ? 1 : 1 - Math.exp(-14 * dt);
      s.x += (tx - s.x) * k;
      s.z += (tz - s.z) * k;
      s.heading += wrapAngle(n.heading - s.heading) * k;
      s.speed = n.speed;
      s.steer = n.steer;
      brake = n.brake;
      skid = n.skid;
      nitro = n.nitro;
    }
    const fx = Math.sin(s.heading), fz = Math.cos(s.heading);
    if (Math.abs(s.x - this.veh.x) < 9 && Math.abs(s.z - this.veh.z) < 9) this.bump(this.veh.collideCar(s.x, s.z, fx, fz, d.L, d.W, fx * s.speed, fz * s.speed), 2);
    c.vis.root.position.set(s.x, 0, s.z);
    c.vis.root.rotation.y = s.heading;
    c.vis.update(dt, { speed: s.speed, steer: s.steer, brake, lights: this.engine.night > 0.3 ? 1 : 0 });
    this.effects(c, s, skid, nitro, dt, brake);
  }

  effects(c, s, skid, nitro, dt, brake) {
    // фары и стоп-сигналы
    const S = c.vis.shape, d = c.vis.dims, night = this.engine.night >= 0.3, open = raceCarById(c.car).open;
    const fx = Math.sin(s.heading), fz = Math.cos(s.heading), base = this.cars.indexOf(c) * 5;
    const put = (k, x, y, z, color, size, a) => this.sparks.glow(base + k, s.x + fx * z + fz * x, y, s.z + fz * z - fx * x, color, size, a);
    const cam = this.engine.camera.position, look = ((cam.x - s.x) * fx + (cam.z - s.z) * fz) / Math.max(1, Math.hypot(cam.x - s.x, cam.z - s.z));
    const ahead = Math.max(0, look), behind = Math.max(0, -look); // ореол виден только со своей стороны
    if (c.tag) c.tag.visible = Math.hypot(cam.x - s.x, cam.z - s.z) > 11;
    const inside = c.mine && (this.rig.mode === 'fpv' || this.rig.mode === 'hood') && this.intro == null && !this.auto;
    for (const k of [0, 1]) {
      const x = (k ? -1 : 1) * d.W * 0.33;
      if (!open) put(k, x, d.H * 0.42, S.front + 0.12, c.tune?.hc || '#fff3d8', night ? 1.7 : 0.7, (inside ? 0 : night ? 0.9 : 0.25) * ahead);
      put(k + 2, open ? 0 : x, open ? 0.62 : d.H * 0.45, S.rear - 0.12, '#ff1a10', brake ? 1.25 : 0.7, (inside ? 0 : brake ? 0.95 : night ? 0.6 : 0) * behind);
    }
    this.fx.wheels(c.id, s, c.vis.dims, skid, dt, c.tune?.sm || '#ffffff');
    c.flame.visible = !!nitro;
    if (nitro) c.flame.scale.z = 0.75 + Math.random() * 0.6;
  }

  // ---------- итоги ----------
  onFinish() {
    const { time, best } = this.runner.finish;
    this.state = 'done';
    const rec = store.s.race.best, key = this.cfg.place;
    this.record = !(rec[key] <= best);
    if (this.record) {
      rec[key] = best;
      store.save();
    }
    if (!this.isHost) this.room.net?.send({ t: 'fin', time, best });
    this.setResult(this.me, time, best);
    count('races');
    if (this.cars.length > 1 && this.standings()[0].mine) count('wins');
    this.auto = new BotDriver(this.runner, 'easy', 2);
    this.spin = 0;
    this.cheer = 1;
    this.gateFire();
    this.sparks.confetti(this.veh.x + this.veh.fx * 8, 5, this.veh.z + this.veh.fz * 8, 120);
    this.later(3200, () => {
      this.podium = new Podium(this.level, this.scene, this.engine.sunDir);
      this.podium.set(this.standings());
      this.ui.$.box.classList.add('award');
    });
    const top = this.level.at(60);
    if (this.standings().indexOf(this.me) < 3) this.sparks.show(top.x, top.z, 9, () => boom(0.16));
    if (this.standings()[0].mine) sfx.success();
    else sfx.coin();
  }

  setResult(c, time, best) {
    c.result = { time, best };
    if (this.isHost) this.room.net?.broadcast({ t: 'res', id: c.id, time, best });
    this.podium?.set(this.standings());
    if (this.me.result) this.showResults();
    else if (!c.mine) this.flash(`${c.name} финишировал!`);
  }

  // сначала финишировавшие по времени, потом остальные по пройденному пути
  standings() {
    const way = (c) => (c.runner ? c.runner.progress : c.net.progress);
    return [...this.cars].sort((a, b) => (a.result && b.result ? a.result.time - b.result.time : a.result ? -1 : b.result ? 1 : way(b) - way(a)));
  }

  showResults() {
    const list = this.standings(), place = list.indexOf(this.me) + 1;
    const title = list.length === 1 ? 'Финиш!' : place === 1 ? 'Победа!' : `${place}-е место`;
    this.board.innerHTML = `<h2>${title}</h2>
      ${list.map((c, i) => `<div class="race-row ${c.mine ? 'mine' : ''}"><b><i style="background:${c.tint}"></i>${i + 1}. ${flagIcon(c.flag)} ${esc(c.name)}</b><span>${c.result ? lapTime(c.result.time) : 'едет…'}</span></div>`).join('')}
      <p class="${this.record ? 'race-rec' : 'muted'}">Ваш лучший круг ${lapTime(this.me.result.best)}${this.record ? ' — новый рекорд!' : ''}</p>
      <div class="res-btns">${this.isHost ? `<button class="btn btn-primary" data-act="again">Ещё раз</button><button class="btn" data-act="lobby">В лобби</button>` : '<span class="muted">Дальше решает хозяин лобби</span><button class="btn" data-act="leave">Выйти</button>'}</div>`;
    this.board.hidden = false;
    const on = (a, fn) => { const b = this.board.querySelector(`[data-act="${a}"]`); if (b) b.onclick = fn; };
    on('again', () => this.restart());
    on('lobby', () => this.opts.onLobby());
    on('leave', () => this.opts.onLeave());
  }

  // ---------- интерфейс ----------
  buildHud() {
    this.ui = new RaceHud(document.getElementById('hud'), this.level, this.free, {
      camera: (m) => this.setCamera(m),
      menu: () => this.togglePause(),
      nitro: (on) => (this.input.virtual.nitro = on),
    });
    this.board = this.ui.board;
    this.ui.camera(this.rig.mode);
  }

  setCamera(mode) {
    this.rig.setMode(mode);
    this.ui.camera(mode);
    store.s.settings.camera = mode;
    store.save();
  }

  big(text, small) { this.ui.big(text, small); }

  flash(text, ms) { this.ui?.flash(text, ms); }

  dispose() {
    this.ended = true;
    this.clearTimers();
    this.input.virtual.nitro = false;
    this.ui?.dispose();
    this.room.listenRace(null);
    this.menu?.remove();
    this.offMusic?.();
    stopCrowd();
    stopEngine();
    horn(false);
    this.lamp?.dispose();
    this.podium?.dispose();
    this.sparks?.dispose();
    this.fx?.dispose();
    this.level?.dispose();
    for (const c of this.cars) this.removeCar(c);
    this.cars = [];
    document.getElementById('hud').innerHTML = '';
  }
}

// ник над машиной
export function nameTag(name, color, flag) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 96;
  const g = c.getContext('2d');
  g.font = '800 62px "Sofia Sans Extra Condensed Variable", sans-serif';
  const pad = flag ? 84 : 0, tw = Math.min(410, g.measureText(name).width), w = tw + 46 + pad, x = 256 - w / 2;
  g.fillStyle = '#23262a';
  g.fillRect(x, 12, w, 72);
  g.fillStyle = color;
  g.fillRect(x, 12, 14, 72);
  g.fillStyle = '#f4f3ee';
  g.textAlign = 'left';
  g.textBaseline = 'middle';
  g.fillText(name, x + 30 + pad, 51, 410);
  const map = new THREE.CanvasTexture(c);
  if (flag) { // флаг слева от ника; лист с флагами мог ещё не загрузиться
    const draw = (im) => { const i = flagIndex(flag), fw = im.width / COLS, fh = im.height / ROWS; g.drawImage(im, (i % COLS) * fw, Math.floor(i / COLS) * fh, fw, fh, x + 26, 21, 72, 54); map.needsUpdate = true; };
    const im = flagAtlas().image;
    if (im?.width) draw(im);
    else { const own = new Image(); own.onload = () => draw(own); own.src = './flags.webp'; }
  }
  map.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, depthWrite: false, toneMapped: false, fog: false }));
  s.scale.set(3.4, 0.64, 1);
  return s;
}
