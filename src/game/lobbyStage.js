// Сцена лобби: персонажи стоят в ряд, за каждым — его машина
import * as THREE from 'three';
import { buildLot, Turner } from './lot.js';
import { createCar } from './kitCar.js';
import { createFigure, freeFigure } from './driver.js';
import { raceCarById } from '../data/raceCars.js';
import { damp } from '../core/utils.js';

const GAP = 3;
// места от центра: 0, −1, +1, −2, +2, −3
const place = (i) => (i % 2 ? -1 : 1) * Math.ceil(i / 2);

export class LobbyStage {
  constructor(engine) {
    this.engine = engine;
    const scene = (this.scene = new THREE.Scene());
    this.lot = buildLot(engine, scene);
    this.camera = new THREE.PerspectiveCamera(34, 1, 0.1, 200);

    this.discGeo = new THREE.RingGeometry(0.72, 0.84, 48).rotateX(-Math.PI / 2);
    this.slots = new Map();
    this.view = { x: 0, dist: 11 };
    this.side = 0; // доля ширины экрана, занятая панелью справа
    this.onFrame = null;
    this.turner = new Turner(0.32); // мышью крутим свою машину
  }

  activate() {
    this.engine.view(this.scene, this.camera);
    this.lot.light();
    this.engine.resize();
    this.turner.on();
  }

  deactivate() {
    this.turner.off();
  }

  // list: игроки [{id, char, car, color, tint, ready}] и пустые места [{id, empty, tint}]; первый — в центре
  set(list) {
    const ids = new Set(list.map((p) => p.id));
    for (const [id, s] of this.slots) {
      if (ids.has(id)) continue;
      this.free(s);
      this.slots.delete(id);
    }
    this.mine = list[0]?.id;
    list.forEach((p, i) => {
      let s = this.slots.get(p.id);
      if (!s) {
        s = { group: new THREE.Group(), ring: new THREE.Mesh(this.discGeo, new THREE.MeshBasicMaterial({ transparent: true })), fig: null, vis: null, char: null, car: null, x: null, pop: 0, ready: p.ready };
        s.ring.position.y = 0.02;
        s.group.add(s.ring);
        this.scene.add(s.group);
        this.slots.set(p.id, s);
      }
      s.tx = p.x ?? place(i) * GAP; // x — готовое место (пары в заезде вдвоём)
      s.tz = p.x === undefined ? -Math.abs(place(i)) * 0.55 : 0;
      s.carX = p.x === undefined ? 0.75 : p.carX + 0.2;
      s.noCar = !!p.noCar;
      if (s.vis) s.vis.root.position.x = s.carX;
      if (s.x === null) {
        s.x = s.tx;
        s.group.position.set(s.tx, 0, s.tz);
      }
      s.ring.material.color.set(p.tint);
      s.ring.material.opacity = p.empty ? 0.3 : 0.95;
      if (p.empty) return;
      s.bot = p.bot;
      this.setChar(s, p.char);
      this.setCar(s, p);
      if (p.ready && !s.ready) s.fig?.play('emote-yes', true);
      s.ready = p.ready;
    });
    this.count = list.length;
  }

  async setChar(s, char) {
    if (s.char === char) return;
    s.char = char;
    const fig = await createFigure(char, 'idle').catch((e) => console.error(e));
    if (!fig || s.dead || s.char !== char) return;
    if (s.fig) {
      s.group.remove(s.fig.root);
      freeFigure(s.fig.root);
    }
    s.fig = fig;
    fig.root.scale.setScalar(2.7);
    s.pop = 0;
    s.group.add(fig.root);
  }

  async setCar(s, p) {
    if (s.car === p.car) {
      s.vis?.setColor(p.color);
      const look = JSON.stringify([p.tune, p.flag]);
      if (s.vis && s.look !== look) s.vis.setTune(p.tune, p.flag);
      s.look = look;
      s.color = p.color;
      return;
    }
    s.car = p.car;
    s.color = p.color;
    const first = (s.look = JSON.stringify([p.tune, p.flag]));
    const vis = await createCar(raceCarById(p.car), null, { color: p.color, tune: p.tune, flag: p.flag }).catch((e) => console.error(e));
    if (!vis) return;
    if (s.dead || s.car !== p.car) return vis.dispose();
    if (s.vis) {
      s.group.remove(s.vis.root);
      s.vis.dispose();
    }
    s.vis = vis;
    vis.setColor(s.color);
    if (s.look !== first) vis.setTune(...JSON.parse(s.look));
    vis.root.position.set(s.carX, 0, -4.2);
    vis.root.rotation.y = 0.32;
    vis.update(0, { speed: 0, steer: 0.3, lights: 0 });
    s.group.add(vis.root);
  }

  free(s) {
    s.dead = true;
    this.scene.remove(s.group);
    s.ring.material.dispose();
    s.vis?.dispose();
    if (s.fig) freeFigure(s.fig.root);
  }

  // забавная анимация персонажа (номер из data/emotes.js)
  emote(id, i) {
    this.slots.get(id)?.fig?.emote(i);
  }

  update(dt) {
    this.lot.update(dt);
    this.turner.update(dt);
    const own = this.slots.get(this.mine);
    if (own?.vis) own.vis.root.rotation.y = this.turner.angle;
    for (const s of this.slots.values()) if (s.vis && s !== own) for (const fn of s.vis.ticks) fn(performance.now() / 1000, dt, 0);
    if (own?.vis) for (const fn of own.vis.ticks) fn(performance.now() / 1000, dt, 0);
    // боты скучают и дурачатся
    this.fun = (this.fun ?? 4) - dt;
    if (this.fun < 0) {
      this.fun = 4 + Math.random() * 6;
      const bots = [...this.slots.values()].filter((s) => s.bot && s.fig);
      if (bots.length) bots[Math.floor(Math.random() * bots.length)].fig.emote(Math.random() < 0.5 ? 0 : 1);
    }
    let lo = 0, hi = 0;
    for (const s of this.slots.values()) {
      s.x = damp(s.x, s.tx, 6, dt);
      s.group.position.x = s.x;
      s.group.position.z = damp(s.group.position.z, s.tz, 6, dt);
      if (s.fig) {
        s.fig.mixer.update(dt);
        s.pop = Math.min(1, s.pop + dt * 3.5);
        s.fig.root.scale.setScalar(2.7 * (1 + 0.22 * Math.sin(s.pop * Math.PI)) * (0.6 + 0.4 * s.pop));
      }
      lo = Math.min(lo, s.tx);
      hi = Math.max(hi, s.tx);
    }
    const cam = this.camera;
    this.near = damp(this.near || 0, this.focus ? 1 : 0, 5, dt);
    const t = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
    const use = 1 - this.side; // видимая часть экрана без панели
    const width = hi - lo + 3.6;
    const dist = this.turner.zoom * Math.max(9.5, width / (2 * t * cam.aspect * use) + 2.4);
    this.view.dist = damp(this.view.dist, dist, 4, dt);
    this.view.x = damp(this.view.x, (lo + hi) / 2, 4, dt);
    const d = this.view.dist;
    const shift = d * t * cam.aspect * this.side; // сдвигаем центр влево от панели
    const x = this.view.x + shift;
    cam.position.set(x, 1.5 + d * (0.1 + this.turner.tilt * 0.35), d);
    cam.lookAt(x, 0.95 - d * 0.012, 0);
    if (this.near > 0.002) { // тюнинг: подъезжаем к своей машине
      const c = this.tmp ||= new THREE.Vector3(), t = this.turner, dd = 10.5 * t.zoom;
      const mx = own?.x + own?.carX || 0.75;
      c.set(mx - 0.9, 0.9 + dd * (0.16 + t.tilt * 0.8), -4.2 + dd);
      cam.position.lerp(c, this.near);
      cam.lookAt(THREE.MathUtils.lerp(x, mx, this.near), 0.8, THREE.MathUtils.lerp(0, -4.2, this.near));
    }
    for (const [id, s] of this.slots) {
      if (s.fig) s.fig.root.visible = this.near < 0.35;
      s.ring.visible = this.near < 0.35;
      if (s.vis) s.vis.root.visible = !s.noCar;
      s.group.visible = id === this.mine || this.near < 0.35;
    }
    cam.updateMatrixWorld();
    this.onFrame?.();
  }

  // точка под ногами участника в пикселях экрана
  feet(id, out) {
    const s = this.slots.get(id);
    if (!s) return null;
    out.set(s.group.position.x, 0, s.group.position.z + 0.9).project(this.camera);
    return { x: ((out.x + 1) / 2) * window.innerWidth, y: ((1 - out.y) / 2) * window.innerHeight };
  }
}
