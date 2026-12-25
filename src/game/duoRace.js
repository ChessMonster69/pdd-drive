// Заезд вдвоём по разрушающемуся мосту: в машине двое, один рулит, второй жмёт педали. Всё движение считает хозяин лобби.
import * as THREE from 'three';
import { Race, nameTag, num, r2 } from './race.js';
import { Bridge } from './bridge.js';
import { Ride, FALL } from './ride.js';
import { WheelBot, PedalBot } from './crew.js';
import { Cockpit } from './cockpit.js';
import { DuoHud } from './duoHud.js';
import { createCar } from './kitCar.js';
import { mountMate } from './driver.js';
import { Effects } from './effects.js';
import { Sparks } from './sparks.js';
import { Podium } from './podium.js';
import { lapTime } from './raceHud.js';
import { duoCarById, seatOf, teamOf } from '../data/duo.js';
import { store } from '../core/save.js';
import { count } from '../core/tasks.js';
import { sfx, updateEngine, horn, boom } from '../core/audio.js';
import { flagIcon } from '../data/flags.js';
import { tickWind } from './flags.js';
import { clamp, damp, esc, wrapAngle } from '../core/utils.js';

const START = 9, INTRO = 5.2;
const calm = () => ({ wheel: 0, gas: 0, stop: 0, back: 0 });

export class DuoRace extends Race {
  constructor(engine, input, room, opts) {
    super(engine, input, room, opts);
    this.free = false;
    this.laps = 1;
    this.touch = {};
    this.ctl = calm(); // моё управление
  }

  async load(progress = () => {}) {
    const quality = store.s.settings.quality, shadows = quality !== 'low';
    this.engine.setQuality(quality);
    this.engine.setRain(false);
    progress('Строим мост…');
    const sky = 'race-' + this.cfg.time;
    await this.engine.loadSky(sky);
    if (this.ended) return;
    this.engine.setTimeOfDay(sky);
    this.level = await Bridge.load(this.scene, this.cfg.level, { shadows, night: this.engine.night, fog: this.scene.fog.color.getHex(), time: this.cfg.time });

    progress('Выкатываем машины…');
    const teams = [];
    for (const p of this.room.players) (teams[teamOf(p.spot)] ||= {})[seatOf(p.spot)] = p;
    await Promise.all(teams.map(async (t, i) => {
      if (!t?.wheel || !t?.pedals) return;
      const own = t.pedals, spec = duoCarById(own.car), mine = [t.wheel.id, own.id].includes(this.room.myId);
      const tune = { ...own.tune, num: own.tune.num || 7 + i, flag: own.tune.flag || (own.flag ? 2 : 0) }; // один номер и один флаг на машину
      const vis = await createCar(spec, t.wheel.char, { color: own.color, tune, flag: own.flag, shadows });
      await mountMate(vis, own.char, shadows);
      const c = {
        id: 't' + i, index: i, crew: { wheel: t.wheel.id, pedals: own.id }, bots: { wheel: !!t.wheel.bot, pedals: !!own.bot }, names: { wheel: t.wheel.name, pedals: own.name },
        name: `${t.wheel.name} + ${own.name}`, chars: [t.wheel.char, own.char], char: t.wheel.char, flag: own.flag, tune, car: spec.id, color: own.color, tint: ['#ffd23e', '#4aa8ff'][i], mine, vis,
        shown: { x: 0, z: 0, heading: 0, speed: 0, steer: 0 }, ctl: calm(), result: null, s: 0, lat: 0, falls: 0, sink: 0,
      };
      if (this.isHost) {
        c.ride = new Ride(spec, vis.dims, this.level);
        c.brain = { wheel: new WheelBot(c.ride, this.cfg.level), pedals: new PedalBot(c.ride, this.cfg.level) };
      }
      if (!mine) {
        c.tag = nameTag(c.name, c.tint, c.flag);
        c.tag.position.y = vis.dims.H + 1.2;
        vis.root.add(c.tag);
      }
      this.cars.push(c);
    }));
    if (this.ended) return;
    this.cars.sort((a, b) => a.index - b.index);
    this.fx = new Effects(this.scene);
    this.sparks = new Sparks(this.scene);
    for (const c of this.cars) {
      this.scene.add(c.vis.root);
      c.flame = this.fx.flame(c.vis);
    }
    this.me = this.cars.find((c) => c.mine);
    this.runner = this.me; // признак, что загрузка закончена
    this.role = this.me.crew.wheel === this.room.myId ? 'wheel' : 'pedals';
    this.rig = { mode: 'duo', first: true, shake: 0 };
    if (this.engine.night > 0.3) {
      const lamp = new THREE.SpotLight(this.me.tune.hc || 0xfff1d6, 42 * this.engine.night, 60, 0.56, 0.6, 1.1);
      lamp.position.set(0, 1.2, this.me.vis.dims.L * 0.45);
      lamp.target.position.set(0, 0, 18);
      this.me.vis.root.add(lamp, lamp.target);
      this.lamp = lamp;
    }
    progress('Сажаем экипаж…');
    this.cockpit = await Cockpit.load(this.engine, { wheel: this.me.chars[0], pedals: this.me.chars[1] }, this.me.color);
    this.buildHud();
    this.engine.view(this.scene, this.engine.camera);
    this.engine.resize();
    this.onSize = () => { this.sizeT = 0; };
    window.addEventListener('resize', this.onSize);
    this.engine.overlay = (R) => this.cockpit.draw(R);
    this.level.begin(this.cfg.seed || 1);
    this.toGrid();
  }

  // ---------- старт ----------
  toGrid() {
    this.state = 'wait';
    this.board.hidden = true;
    this.clock = 0;
    for (const c of this.cars) {
      const lat = c.index ? -1.8 : 1.8, p = this.level.at(START, lat);
      Object.assign(c, { result: null, falls: 0, sink: 0, s: START, lat, ctl: calm() });
      c.net = { x: p.x, z: p.z, heading: p.heading, speed: 0, steer: 0, brake: false, skid: 0, age: 0 };
      Object.assign(c.shown, c.net);
      c.ride?.start(START, lat);
      c.brain?.wheel.restart();
      c.brain?.pedals.restart();
    }
    this.rig.first = true;
    this.fx?.clear();
    this.sparks?.clear();
    this.podium?.dispose();
    this.podium = null;
    this.ui.$.box.classList.remove('award');
    this.cockpit.hidden = false;
    this.sizeT = 0;
    this.ui.lights(0);
  }

  restart() {
    const seed = 1 + Math.floor(Math.random() * 1e6);
    this.room.net?.broadcast({ t: 'go', seed });
    this.go(seed);
  }

  go(seed = 1) {
    this.waiting = null;
    this.clearTimers();
    this.level.begin(seed);
    this.toGrid();
    let delay = (this.isHost && this.room.net?.maxRtt() / 2) || 0;
    this.big('');
    if (!this.seen) {
      this.seen = true;
      delay += INTRO * 1000;
      this.intro = 0;
      this.ui.intro('Разрушающийся мост', `${this.level.cfg.name} уровень · ${(this.level.finish / 1000).toFixed(1)} км`);
      this.later(delay, () => this.endIntro());
    }
    this.later(delay + 200, () => this.flash(this.role === 'wheel' ? 'Вы за рулём: A — влево, D — вправо' : 'Вы на педалях: W — газ, F — тормоз, S — назад', 4200));
    [1, 1, 2].forEach((n, i) => this.later(delay + i * 1000, () => { this.ui.lights(n); sfx.light(false); }));
    this.later(delay + 3000, () => {
      this.state = 'run';
      this.ui.lights(3);
      this.big('Поехали!');
      sfx.light(true);
      this.later(1100, () => { this.big(''); this.ui.lights(0); });
    });
  }

  introCamera(dt) {
    const t = (this.intro += dt), cam = this.engine.camera, L = this.level, k = Math.min(1, t / INTRO), e = k * k * (3 - 2 * k);
    const a = L.at(L.finish * 0.42 * (1 - e) + START, 34 - e * 18), b = L.at(L.finish * 0.42 * (1 - e) + START + 46 - e * 38, -4 + e * 4);
    cam.position.set(a.x, 40 - e * 25, a.z);
    cam.lookAt(b.x, 0, b.z);
    cam.fov = 48;
    cam.near = 0.5;
    cam.updateProjectionMatrix();
  }

  // ---------- сеть ----------
  onMessage(m, from) {
    if (this.isHost) {
      const c = this.cars.find((q) => q.crew.wheel === from || q.crew.pedals === from);
      if (!c) return;
      if (m.t === 'i' && Array.isArray(m.d)) {
        const v = m.d.map((x) => clamp(num(x), -1, 1));
        if (c.crew.wheel === from) c.ctl.wheel = v[0] ?? 0;
        else Object.assign(c.ctl, { gas: Math.max(0, v[1] ?? 0), stop: Math.max(0, v[2] ?? 0), back: Math.max(0, v[3] ?? 0) });
      } else if (m.t === 'rst') this.rescue(c);
      return;
    }
    if (m.t === 'S' && Array.isArray(m.l)) {
      for (const [id, ...d] of m.l) {
        const c = this.cars.find((q) => q.id === id);
        if (c) this.applyNet(c, d.map((x) => num(x)));
      }
      if (num(m.f) > this.level.front) this.level.collapseTo(num(m.f));
      this.level.hold = num(m.h);
      if (Math.abs(num(m.c) - this.clock) > 0.3) this.clock = num(m.c);
    } else if (m.t === 'go') this.go(num(m.seed, 1));
    else if (m.t === 'br' && Array.isArray(m.l)) m.l.forEach((id) => id >= 0 && id < this.level.fall.length && this.level.crackSlab(id));
    else if (m.t === 'res') {
      const c = this.cars.find((q) => q.id === m.id);
      if (c) this.setResult(c, num(m.time), num(m.falls));
    }
  }

  applyNet(c, d) {
    const n = c.net;
    [n.x, n.z, n.heading, n.speed, n.steer] = d;
    n.brake = !!d[5];
    n.skid = d[6];
    c.s = d[7];
    c.lat = d[8];
    if (d[9] && !c.sink) this.onFall(c);
    if (!d[9] && c.sink) this.onBack(c);
    c.sink = d[9];
    c.falls = d[10];
    const own = c.mine ? this.role : null; // своё управление показываем сразу, без задержки сети
    if (own !== 'wheel') c.ctl.wheel = d[11];
    if (own !== 'pedals') [c.ctl.gas, c.ctl.stop, c.ctl.back] = d.slice(12, 15);
    n.age = 0;
  }

  pack(c) {
    const v = c.ride.veh, k = c.ctl;
    return [r2(v.x), r2(v.z), Math.round(v.heading * 1000) / 1000, r2(v.speed), r2(v.steer), v.braking ? 1 : 0, r2(v.skid), r2(c.s), r2(c.lat), r2(c.sink), c.falls, r2(k.wheel), r2(k.gas), r2(k.stop), r2(k.back)];
  }

  sendState(dt) {
    this.sendT = (this.sendT || 0) + dt;
    if (!this.room.net || this.sendT < (this.isHost ? 0.045 : 0.033)) return;
    this.sendT = 0;
    if (this.isHost) this.room.net.broadcast({ t: 'S', f: r2(this.level.front), h: r2(this.level.hold), c: r2(this.clock), l: this.cars.map((c) => [c.id, ...this.pack(c)]) });
    else this.room.net.send({ t: 'i', d: [r2(this.ctl.wheel), r2(this.ctl.gas), r2(this.ctl.stop), r2(this.ctl.back)] });
  }

  // кто-то вышел: его место в машине занимает бот, чтобы напарник мог доехать
  sync() {
    if (!this.me || this.ended) return;
    const ids = new Set(this.room.players.map((p) => p.id));
    for (const c of this.cars) for (const seat of ['wheel', 'pedals']) if (!c.bots[seat] && !ids.has(c.crew[seat])) {
      c.bots[seat] = true;
      this.flash(`Нет связи с игроком ${c.names[seat]}: теперь ${seat === 'wheel' ? 'рулит' : 'на педалях'} бот`, 4500);
    }
  }

  // ---------- кадр ----------
  controls(dt) {
    const h = this.input.held, t = this.touch, pad = this.input.pad, c = this.ctl;
    if (this.role === 'wheel') {
      // руль крутится с обычной скоростью рук и сам возвращается к прямой
      const key = (h.has('left') || t.left ? 1 : 0) - (h.has('right') || t.right ? 1 : 0), want = key || pad?.steer || 0;
      const rate = (want === 0 ? 2.6 : Math.sign(want) !== Math.sign(c.wheel) && c.wheel ? 4.6 : 2.3) * dt;
      c.wheel += clamp(want - c.wheel, -rate, rate);
    } else {
      const to = { gas: h.has('up') || t.gas ? 1 : pad?.gas || 0, stop: h.has('stop') || t.stop ? 1 : pad?.stop || 0, back: h.has('down') || t.back ? 1 : pad?.back || 0 };
      for (const k in to) c[k] = damp(c[k], to[k], to[k] > c[k] ? 7 : 14, dt);
    }
    const alien = this.role === 'wheel' ? ['up', 'down', 'stop'] : ['left', 'right'];
    if (this.state === 'run' && alien.some((k) => h.has(k)) && !this.told) {
      this.told = true;
      this.flash(this.role === 'wheel' ? 'Педали нажимает ваш напарник, вы — руль: A и D' : 'Рулит ваш напарник, у вас педали: W, F и S', 3500);
    }
  }

  update(dt) {
    const inp = this.input, me = this.me, L = this.level;
    if (inp.consume('pause')) this.togglePause();
    if (this.paused || this.ended) return;
    if (this.waiting !== null && this.isHost) {
      this.waiting += dt;
      if (this.room.humans.every((p) => p.id === 'host' || this.room.loaded.has(p.id)) || this.waiting > 30) this.restart();
    }
    const running = this.state !== 'wait';
    this.controls(dt);
    if (inp.consume('reset') && running && !me.result) {
      if (this.isHost) this.rescue(me);
      else this.room.net?.send({ t: 'rst' });
    }
    horn(inp.horn);
    if (running && !me.result) this.clock += dt;

    if (this.isHost) this.simulate(dt, running);
    else {
      const k = me.ctl, own = this.ctl;
      if (this.role === 'wheel') k.wheel = own.wheel;
      else Object.assign(k, { gas: own.gas, stop: own.stop, back: own.back });
    }
    this.sendState(dt);
    for (const c of this.cars) this.show(c, dt);

    const fell = L.tick(dt);
    if (fell.length) this.rubble(fell);
    this.fx.update(dt);
    this.sparks.update(dt);
    const v = me.shown, kmh = Math.abs(v.speed) * 3.6;
    updateEngine(900 + (kmh % 34) * 55 + me.ctl.gas * 900, running ? me.ctl.gas : 0, kmh * 0.8, me.net.skid || 0);
    tickWind();

    if ((this.sizeT -= dt) <= 0) { // окошки могли сдвинуться
      this.sizeT = 0.7;
      const r = this.ui.rects(), key = r.map((q) => [q.left, q.top, q.width, q.height].map(Math.round)).join() + this.engine.Q.pixelRatio;
      if (key !== this.sizeKey && r[0].width > 4) this.cockpit.place(r);
      this.sizeKey = key;
      this.shift(!this.podium);
    }
    if (this.podium) this.podium.update(dt, this.engine.camera, this.sparks);
    else if (this.intro != null) this.introCamera(dt);
    else this.camera(dt, me);
    this.cockpit.hidden = !!this.podium || this.intro != null || document.hidden;
    if (!this.cockpit.hidden) this.cockpit.update(dt, { ...me.ctl, heading: v.heading, speed: v.speed, bump: this.rig.shake });
    this.engine.followShadow(this.podium?.center || v);
    this.ui.update({ me, list: this.cars, ctl: me.ctl, time: this.clock });
  }

  // считает хозяин
  simulate(dt, running) {
    const L = this.level, going = this.cars.filter((c) => !c.result && !c.sink);
    if (running && going.length) {
      const cracks = L.advance(dt, going.map((c) => ({ s: c.s, speed: c.ride.veh.speed })));
      if (cracks.length) this.room.net?.broadcast({ t: 'br', l: cracks });
    }
    for (const c of this.cars) {
      const r = c.ride, k = c.ctl, rivals = this.cars.filter((q) => q !== c), others = rivals.map((q) => ({ s: q.s, lat: q.lat, speed: q.ride.veh.speed }));
      if (c.mine) {
        if (this.role === 'wheel') k.wheel = this.ctl.wheel;
        else Object.assign(k, { gas: this.ctl.gas, stop: this.ctl.stop, back: this.ctl.back });
      }
      const auto = !!c.result; // после финиша машина останавливается сама
      if (running && (c.bots.wheel || auto)) k.wheel = c.brain.wheel.think(dt, others);
      if (running && (c.bots.pedals || auto)) {
        const f = c.brain.pedals.think(dt);
        Object.assign(k, auto ? { gas: 0, stop: 1, back: 0 } : f);
      }
      const out = r.step(dt, k.wheel, k, running, others);
      if (!c.sink && !r.sink) for (const q of rivals) if (!q.sink) {
        const o = q.ride.veh;
        if (Math.abs(o.x - r.veh.x) < 9 && Math.abs(o.z - r.veh.z) < 9) out.hit = Math.max(out.hit, r.veh.collideCar(o.x, o.z, o.fx, o.fz, q.vis.dims.L, q.vis.dims.W, o.fx * o.speed, o.fz * o.speed));
      }
      if (c.mine) this.bump(out.hit, 2.5);
      for (const t of r.knocked || []) L.scatterThing(t, r.veh);
      r.knocked = null;
      Object.assign(c, { s: r.s, lat: r.lat, falls: r.falls, sink: r.sink });
      if (out.event === 'fall') this.onFall(c);
      else if (out.event === 'back') {
        c.brain.wheel.restart();
        c.brain.pedals.restart();
        L.hold = Math.max(L.hold, 3.5); // даём время тронуться
        this.onBack(c);
      } else if (out.event === 'finish') this.setResult(c, r.result.time, r.result.falls);
      Object.assign(c.net, { x: r.veh.x, z: r.veh.z, heading: r.veh.heading, speed: r.veh.speed, steer: r.veh.steer, brake: r.veh.braking, skid: r.veh.skid });
    }
  }

  // R — вернуть застрявшую машину на полосу
  rescue(c) {
    if (c.sink || c.result || this.state === 'wait' || this.clock - (c.saved ?? -9) < 4) return;
    c.saved = this.clock;
    const to = this.level.spot(c.s, this.cars.filter((q) => q !== c));
    c.ride.place(to.s, to.lat);
    c.jump = true;
  }

  onFall(c) {
    if (c.mine) {
      sfx.fail();
      this.flash('Машина упала! Возвращаем на мост…', 2200);
      this.rig.shake = 1;
    } else this.flash(`${c.name}: упали с моста`, 2000);
    c.wet = false;
  }

  onBack(c) {
    c.jump = true;
    if (c.mine) sfx.checkpoint();
  }

  bump(force, min) {
    if (force <= min) return;
    const v = this.me.shown;
    if (force > 4) this.sparks.impact(v.x + Math.sin(v.heading) * 1.8, 0.5, v.z + Math.cos(v.heading) * 1.8, 0, 0, Math.min(26, force * 3));
    sfx.crash(Math.min(1, force / 14));
    this.rig.shake = Math.min(1, Math.max(this.rig.shake, force / 11));
  }

  // положение машины на экране
  show(c, dt) {
    const s = c.shown, n = c.net, was = s.speed;
    if (this.isHost || c.jump) Object.assign(s, { x: n.x, z: n.z, heading: n.heading, speed: n.speed, steer: n.steer });
    else {
      n.age += dt;
      const lead = c.sink ? 0 : n.speed * Math.min(n.age, 0.3), tx = n.x + Math.sin(n.heading) * lead, tz = n.z + Math.cos(n.heading) * lead;
      const k = Math.hypot(tx - s.x, tz - s.z) > 9 ? 1 : 1 - Math.exp(-13 * dt);
      s.x += (tx - s.x) * k;
      s.z += (tz - s.z) * k;
      s.heading += wrapAngle(n.heading - s.heading) * k;
      s.speed = n.speed;
      s.steer = n.steer;
      for (const t of this.level.knock(s, c.vis.dims)) {
        this.level.scatterThing(t, s);
        if (c.mine) this.bump(3.5, 2);
      }
      if (c.mine && was - s.speed > 3 && !c.sink) this.bump(was - s.speed, 2.5);
    }
    if (c.jump) {
      c.jump = false;
      if (c.mine) this.rig.first = true;
    }
    c.drop = c.sink ? (c.drop || 0) + dt : 0;
    const t = c.drop, v = c.ride?.veh, root = c.vis.root;
    root.visible = t < FALL + 0.3;
    root.position.set(s.x, -5.5 * t * t, s.z);
    root.rotation.set(t * 0.55, s.heading, t * 0.25, 'YXZ');
    if (t > 1.9 && !c.wet) {
      c.wet = true;
      for (let i = 0; i < 14; i++) this.fx.puff(s.x + (Math.random() - 0.5) * 4, -18, s.z + (Math.random() - 0.5) * 4, 0, 0, 0.5, '#e8f4fa');
    }
    c.vis.update(dt, { speed: s.speed, steer: s.steer, brake: n.brake, lights: this.engine.night > 0.3 ? 1 : 0, pitch: v?.pitch || 0, roll: -(v?.roll || 0) });
    if (t) for (let k = 0; k < 4; k++) this.sparks.glow(c.index * 5 + k, 0, -99, 0, '#000', 0.1, 0);
    else this.effects(c, s, 0, false, dt, n.brake);
    if (c.tag) c.tag.visible = !t;
    if (n.skid > 0.35 && !t && Math.random() < dt * 22) this.fx.puff(s.x - Math.sin(s.heading) * 1.4, 0.25, s.z - Math.cos(s.heading) * 1.4, 0, 0, 0.25 * n.skid, c.tune.sm || '#ffffff');
  }

  // пыль и грохот от сорвавшихся плит
  rubble(list) {
    const v = this.me.shown;
    let near = 1e9;
    for (const p of list) {
      const d = Math.hypot(p.x - v.x, p.z - v.z);
      near = Math.min(near, d);
      if (d < 130) for (let i = 0; i < 3; i++) this.fx.puff(p.x + (Math.random() - 0.5) * 5, -0.4, p.z + (Math.random() - 0.5) * 5, 0, 0, 0.34, '#d8cfc0');
    }
    const now = performance.now();
    if (near < 90 && now - (this.boomT || 0) > 260) {
      this.boomT = now;
      boom(0.05 + 0.2 * (1 - near / 90));
      if (near < 30) this.rig.shake = Math.max(this.rig.shake, 0.35 * (1 - near / 30));
    }
  }

  // вид сверху-сбоку: камера справа от дороги, машина едет по экрану вправо и вверх
  camera(dt, me) {
    const cam = this.engine.camera, s = me.shown, rig = this.rig, L = this.level;
    if (this.input.mouse.wheel) rig.zoom = clamp((rig.zoom || 1) + this.input.mouse.wheel * 0.07, 0.75, 1.45);
    const z = rig.zoom || 1, ahead = L.at(me.s + 12), road = ahead.heading;
    if (rig.first) {
      rig.yaw = road;
      rig.pos = new THREE.Vector3(s.x, 0, s.z);
      rig.lat = me.lat;
      rig.first = false;
    }
    rig.yaw += wrapAngle(road - rig.yaw) * (1 - Math.exp(-1.7 * dt));
    rig.lat = damp(rig.lat, me.lat * 0.5, 2.5, dt);
    const k = 1 - Math.exp(-7 * dt);
    rig.pos.x += (s.x - rig.pos.x) * k;
    rig.pos.z += (s.z - rig.pos.z) * k;
    rig.shake = Math.max(0, rig.shake - dt * 2);
    const j = () => (Math.random() - 0.5) * rig.shake * 0.5, fx = Math.sin(rig.yaw), fz = Math.cos(rig.yaw), rx = -fz, rz = fx;
    const side = 17 * z, back = 11 * z, up = 15.5 * z, tall = window.innerHeight > window.innerWidth, fwd = tall ? 4 : 8.5;
    cam.position.set(rig.pos.x + rx * side - fx * back + j(), up + j(), rig.pos.z + rz * side - fz * back + j());
    cam.lookAt(rig.pos.x + fx * fwd, 0, rig.pos.z + fz * fwd);
    cam.fov = tall ? 72 : 45;
    cam.near = 0.5;
    cam.updateProjectionMatrix();
  }

  // центр картинки сдвигаем вправо, потому что слева окошки экипажа
  shift(on) {
    const cam = this.engine.camera, w = window.innerWidth, h = window.innerHeight, r = this.ui.rects()[0];
    if (on && r.width > 4 && w > h) cam.setViewOffset(w, h, -r.right / 2, 0, w, h);
    else if (on && r.width > 4) cam.setViewOffset(w, h, 0, (h - r.top) / 2, w, h); // телефон стоймя: окошки снизу
    else cam.clearViewOffset();
  }

  // ---------- итоги ----------
  setResult(c, time, falls) {
    if (c.result) return;
    c.result = { time, falls };
    c.falls = falls;
    if (this.isHost) this.room.net?.broadcast({ t: 'res', id: c.id, time, falls });
    if (c.mine) this.onFinish();
    else if (!this.me.result) this.flash(`${c.name} уже на берегу!`);
    this.podium?.set(this.standings());
    if (this.me.result) this.showResults();
  }

  onFinish() {
    count('bridges');
    count('races');
    if (this.cars.length > 1 && this.standings()[0].mine) count('wins');
    const { time } = this.me.result, best = store.s.race.best, key = 'bridge-' + this.level.level;
    this.state = 'done';
    this.record = !(best[key] <= time);
    if (this.record) {
      best[key] = time;
      store.save();
    }
    const v = this.me.shown;
    this.sparks.confetti(v.x + Math.sin(v.heading) * 6, 5, v.z + Math.cos(v.heading) * 6, 120);
    sfx.success();
    const p = this.level.at(this.level.finish + 20);
    this.sparks.show(p.x, p.z, 8, () => boom(0.14));
    this.later(3600, () => {
      this.podium = new Podium({ at: () => this.level.at(this.level.finish) }, this.scene, this.engine.sunDir);
      this.podium.set(this.standings());
      this.shift(false);
      this.ui.$.box.classList.add('award');
    });
  }

  standings() {
    return [...this.cars].sort((a, b) => (a.result && b.result ? a.result.time - b.result.time : a.result ? -1 : b.result ? 1 : b.s - a.s));
  }

  showResults() {
    const list = this.standings(), won = list[0].mine;
    this.board.innerHTML = `<h2>${list.length === 1 ? 'Проехали!' : won ? 'Победа!' : '2-е место'}</h2>
      ${list.map((c, i) => `<div class="race-row ${c.mine ? 'mine' : ''}"><b><i style="background:${c.tint}"></i>${list.length > 1 ? i + 1 + '. ' : ''}${flagIcon(c.flag)} ${esc(c.name)}</b><span>${c.result ? lapTime(c.result.time) : 'едут…'}</span></div>`).join('')}
      <p>Падений: ${this.me.result.falls}</p>
      <p class="${this.record ? 'race-rec' : 'muted'}">${this.record ? 'Новый рекорд этого моста!' : `Рекорд ${lapTime(store.s.race.best['bridge-' + this.level.level])}`}</p>
      <div class="res-btns">${this.isHost ? '<button class="btn btn-primary" data-act="again">Ещё раз</button><button class="btn" data-act="lobby">В лобби</button>' : '<span class="muted">Дальше решает хозяин лобби</span><button class="btn" data-act="leave">Выйти</button>'}</div>`;
    this.board.hidden = false;
    const on = (a, fn) => { const b = this.board.querySelector(`[data-act="${a}"]`); if (b) b.onclick = fn; };
    on('again', () => this.restart());
    on('lobby', () => this.opts.onLobby());
    on('leave', () => this.opts.onLeave());
  }

  // ---------- интерфейс ----------
  buildHud() {
    this.ui = new DuoHud(document.getElementById('hud'), this.level, this.me.names, this.role, { menu: () => this.togglePause(), touch: (k, on) => (this.touch[k] = on) });
    this.ui.cars(this.cars);
    this.board = this.ui.board;
  }

  setCamera() {}

  dispose() {
    window.removeEventListener('resize', this.onSize);
    this.engine.overlay = null;
    this.engine.camera.clearViewOffset();
    this.cockpit?.dispose();
    super.dispose();
  }
}
