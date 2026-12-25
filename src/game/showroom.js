// 3D-шоурум для меню и гаража
import * as THREE from 'three';
import { buildLot, Turner } from './lot.js';
import { createCar } from './kitCar.js';
import { createFigure, freeFigure, mountDriver } from './driver.js';
import { raceCarById } from '../data/raceCars.js';
import { randomTune } from '../data/tuning.js';
import { RACE_CARS } from '../data/raceCars.js';
import { NATIONS } from '../data/flags.js';
import { store } from '../core/save.js';

export class Showroom {
  constructor(engine) {
    this.engine = engine;
    const scene = (this.scene = new THREE.Scene());
    this.lot = buildLot(engine, scene);
    this.camera = new THREE.PerspectiveCamera(36, window.innerWidth / window.innerHeight, 0.1, 200);

    this.turntable = new THREE.Group();
    scene.add(this.turntable);
    this.turner = new Turner(0.6);
    this.carId = null;
    this.offsetX = 0; // >0 — машина левее центра экрана, <0 — правее
  }

  // машина с выбранным персонажем за рулём; старая остаётся на месте, пока грузится новая
  async setCar(id, color) {
    this.clearFigure();
    const char = store.s.character;
    const tune = store.s.tuning[id];
    this.want = { id, color, char };
    if (this.vis) this.vis.root.visible = true;
    if (this.carId === id && this.vis) {
      this.vis.setColor(color);
      this.vis.setTune(tune, store.s.flag);
      if (this.charId !== char) {
        this.charId = char;
        await mountDriver(this.vis, char);
      }
      return;
    }
    const want = this.want;
    const vis = await createCar(raceCarById(id), char, { color, tune, flag: store.s.flag }).catch((e) => console.error('Не удалось загрузить машину', e));
    if (!vis) return;
    if (this.want.id !== want.id || this.carId === id) {
      vis.dispose(); // пока грузили, выбрали другую
      return;
    }
    if (this.vis) {
      this.turntable.remove(this.vis.root);
      this.vis.dispose();
    }
    this.vis = vis;
    this.carId = id;
    this.charId = char;
    vis.setColor(this.want.color);
    vis.root.visible = !this.figureId;
    this.turntable.add(vis.root);
    vis.update(0, { speed: 0, steer: 0.25, brake: false, lights: 1, blink: false });
    if (this.want.char !== char) await mountDriver(vis, (this.charId = this.want.char));
  }

  // стартовый экран: соперники на соседних местах, рядом со своей машиной веселится персонаж, над трибунами салют
  async party(on) {
    this.lot.fest = on;
    this.festive = on;
    if (this.guests) this.guests.visible = on;
    if (!on) return;
    if (!this.guests) {
      this.scene.add((this.guests = new THREE.Group()));
      const pick = [...RACE_CARS].sort(() => Math.random() - 0.5), colors = ['#1f6fc4', '#ffc400', '#2f8f5b', '#ff7a1a', '#7a3fc4', '#f4f3ee'];
      const chars = ['robot', 'alien', 'knight', 'zombie', 'male-g', 'female-a'].sort(() => Math.random() - 0.5);
      this.rivals = [];
      [[-5.4, -3.6, 0.12], [5.4, -4.6, -0.16], [-10.6, -5.4, 0.2]].forEach(([x, z, a], i) => {
        const flag = NATIONS[Math.floor(Math.random() * NATIONS.length)];
        createCar(pick[i], chars[i], { color: colors[Math.floor(Math.random() * colors.length)], tune: randomTune(0), flag }).then((v) => {
          v.root.position.set(x, 0, z);
          v.root.rotation.y = a;
          this.guests.add(v.root);
          v.update(0, { speed: 0, steer: 0, brake: false, lights: 1, blink: false });
          this.rivals.push(v);
        }).catch((e) => console.error(e));
      });
    }
    const id = store.s.character;
    if (this.palId === id) return;
    this.palId = id;
    const fig = await createFigure(id, 'idle').catch((e) => console.error(e));
    if (!fig || this.palId !== id) return fig && freeFigure(fig.root);
    if (this.pal) {
      this.guests.remove(this.pal.root);
      freeFigure(this.pal.root);
    }
    fig.root.scale.setScalar(2.25);
    fig.root.position.set(-1.75, 0, 2.3); // между кнопками и машиной
    fig.root.rotation.y = 0.55;
    this.guests.add(fig.root);
    this.pal = fig;
    this.palNext = 1.6;
    this.palTurn = 0;
  }

  // персонаж в полный рост (экран выбора персонажа)
  async setFigure(id) {
    this.figureId = id;
    if (this.vis) this.vis.root.visible = false;
    const fig = await createFigure(id, 'idle');
    if (this.figureId !== id) return;
    if (this.figure) {
      this.turntable.remove(this.figure.root);
      freeFigure(this.figure.root);
    }
    this.figure = fig;
    fig.root.scale.setScalar(3.4);
    this.turntable.add(fig.root);
    this.turner.angle = 0.5;
  }

  clearFigure() {
    this.figureId = null;
    if (this.figure) {
      this.turntable.remove(this.figure.root);
      freeFigure(this.figure.root);
    }
    this.figure = null;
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

  update(dt) {
    const tr = this.turner;
    this.lot.update(dt);
    // при первом показе камера подлетает к машине
    this.fly = Math.min(1, (this.fly || 0) + dt / 2.6);
    const far = (1 - this.fly) ** 3;
    tr.update(dt, 0.18);
    this.turntable.rotation.y = tr.angle;
    this.figure?.mixer.update(dt);
    if (this.festive) {
      for (const v of this.rivals || []) for (const f of v.ticks || []) f(this.time = (this.time || 0) + dt, dt, 0);
      if (this.pal) {
        this.pal.mixer.update(dt);
        if ((this.palNext -= dt) < 0) {
          this.pal.emote(this.palTurn++ % 3);
          this.palNext = 5.5 + Math.random() * 2;
        }
      }
    }
    const d = (this.vis ? 7.2 + this.vis.dims.L * 0.8 : 11) * tr.zoom;
    const w = window.innerWidth / window.innerHeight;
    const dist = (w < 1 ? d * 1.7 : d) * (1 + far * 1.6);
    const a = 0.5 - far * 1.1;
    const rx = Math.cos(a), rz = -Math.sin(a); // вектор «вправо» для камеры
    const sh = w < 1 ? 0 : this.offsetX;
    const up = 0.09 + far * 0.35 + tr.tilt * 0.95, flat = Math.cos(up) * dist;
    this.camera.position.set(Math.sin(a) * flat + rx * sh, 0.55 + Math.sin(up) * dist, Math.cos(a) * flat + rz * sh);
    this.camera.lookAt(rx * sh, 1.05, rz * sh);
  }
}
