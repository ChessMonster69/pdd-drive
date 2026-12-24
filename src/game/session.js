// Игровая сессия: свободная езда или практическое задание
import * as THREE from 'three';
import { CityMap, samplePolyline } from './map.js';
import { World } from './world.js';
import { TrafficLights, TrafficLightsView } from './signals.js';
import { Traffic } from './traffic.js';
import { Pedestrians } from './pedestrians.js';
import { loadCrowd } from './crowd.js';
import { createCar } from './kitCar.js';
import { Vehicle } from './vehicle.js';
import { CameraRig, CAMERA_MODES } from './camera.js';
import { Rules } from './rules.js';
import { Mission } from './missions.js';
import { Hud } from './hud.js';
import { loadMap, loadSigns, cityById } from '../core/data.js';
import { carById } from '../data/cars.js';
import { store } from '../core/save.js';
import { sfx, startEngine, stopEngine, updateEngine, horn, initAudio } from '../core/audio.js';

export class Session {
  constructor(engine, input, opts) {
    this.engine = engine;
    this.input = input;
    this.opts = opts; // { city, mode: 'free'|'mission', mission, car, color, time, weather, onEnd, onPause }
    this.scene = engine.scene;
    this.paused = false;
    this.ended = false;
    this.time = 0;
    this.objects = [];
    this.region = cityById(opts.city).regions[0];
  }

  async load(progress = () => {}) {
    const o = this.opts;
    progress('Загружаем карту реальных улиц…');
    const [data, signs] = await Promise.all([loadMap(o.city), loadSigns().catch(() => [])]);
    const extra = Promise.all([World.load(), loadCrowd(), this.engine.loadSky(o.time || 'day')]);
    await tick();
    progress('Строим дорожный граф…');
    this.map = new CityMap(data);
    this.lights = new TrafficLights(this.map);
    await tick();
    progress('Возводим здания и прокладываем дороги…');
    const quality = store.s.settings.quality;
    this.engine.setQuality(quality);
    const night = o.time === 'night' || o.time === 'evening';
    const [tex, crowd] = await extra;
    this.world = new World(this.map, this.scene, { quality, signs, tex });
    await tick();
    progress('Сажаем деревья…');
    await this.world.decorate();
    progress('Ставим светофоры…');
    this.lightsView = new TrafficLightsView(this.lights, this.scene, { shadows: quality !== 'low' });
    progress('Выпускаем машины и пешеходов…');
    const city = cityById(o.city);
    const density = (store.s.settings.traffic ?? 1) * (o.mission?.traffic || 1);
    this.traffic = new Traffic(this.map, this.lights, this.scene, { density, quality, region: city.regions });
    this.traffic.night = night;
    this.peds = new Pedestrians(this.map, this.lights, this.scene, crowd, { density: Math.min(1.5, density), quality });
    this.peds.crossFactor = o.mission?.pedestrians || 1;

    // машина игрока
    const spec = carById(o.car);
    this.spec = spec;
    this.vis = await createCar(spec, store.s.character, { color: o.color, region: city.regions[0], shadows: quality !== 'low', tune: store.s.tuning[spec.id], flag: store.s.flag });
    this.scene.add(this.vis.root);
    this.veh = new Vehicle(spec, this.vis.dims);
    this.headlights = this.makeHeadlights();

    // время суток
    this.setTime(o.time || 'day');
    this.engine.setRain(o.weather === 'rain');
    if (o.weather === 'rain') this.veh.grip = 0.62;

    // старт
    let start;
    if (o.mode === 'mission') {
      this.mission = new Mission(o.mission, this.map, this.scene, this);
      start = this.mission.setup();
    } else {
      start = this.randomStart();
    }
    this.veh.place(start.x, start.z, start.heading);

    this.ctl = {
      turnL: false, turnR: false, hazard: false,
      lights: o.mode === 'free' && night ? 1 : 0,
      seatbelt: false, parkingBrake: false, triangle: false,
    };
    this.rules = new Rules(this.map, this.lights, {
      strictSpeed: o.mission?.strictSpeed,
      checkPriority: o.mission?.checkPriority,
      startSignal: o.mission?.require?.startSignal,
      night: night || o.weather === 'rain',
    });
    this.rules.on((v) => this.onViolation(v));

    this.rig = new CameraRig(this.engine.camera);
    this.rig.setMode(store.s.settings.camera || 'chase');

    this.hud = new Hud(document.getElementById('hud'), {
      map: this.map, mode: o.mode, mission: this.mission, input: this.input,
      onPause: () => this.togglePause(),
      onCamera: () => this.cycleCamera(),
      carMax: spec.maxSpeed,
    });
    this.hud.setCamera(this.rig.mode);
    this.free = { coins: 0, dist: 0, clean: 0, time: 0 };
    this.engine.view(this.scene, this.engine.camera);
    this.engine.resize();
    // прогрев трафика
    for (let i = 0; i < 4; i++) this.traffic.update(0.05, this.veh, i * 0.05);
    progress('Готово!');
  }

  setTime(name) {
    this.engine.setTimeOfDay(name);
    this.world.horizon(this.engine.T.fog, this.engine.night);
  }

  makeHeadlights() {
    const make = (side) => {
      const l = new THREE.SpotLight(0xfff1d8, 0, 70, 0.55, 0.45, 1.6);
      l.position.set(side * 0.6, 0.75, this.vis.dims.L / 2 - 0.1);
      l.target.position.set(side * 0.8, 0, this.vis.dims.L / 2 + 20);
      this.vis.root.add(l, l.target);
      return l;
    };
    return [make(1), make(-1)];
  }

  randomStart() {
    const edges = this.map.edges.filter((e) => !e.minor && !e.covered && e.len > 40 && e.rank >= 2);
    const e = edges[Math.floor(Math.random() * edges.length)] || this.map.edges[0];
    const dir = this.map.allowed(e, 1) ? 1 : -1;
    const s = e.len * 0.4;
    const p = samplePolyline(e.pts, e.cum, s);
    const fx = p.dx * dir, fz = p.dz * dir;
    const lat = e.ow === 0 ? e.w / 4 : 0;
    return { x: p.x + -fz * lat, z: p.z + fx * lat, heading: Math.atan2(fx, fz) };
  }

  respawn() {
    const v = this.veh;
    const loc = this.map.locate(v.x, v.z, Math.sin(v.heading), Math.cos(v.heading), 200);
    if (!loc) {
      const s = this.randomStart();
      v.place(s.x, s.z, s.heading);
      return;
    }
    const e = loc.e;
    const dir = this.map.allowed(e, loc.dir) ? loc.dir : -loc.dir;
    const p = samplePolyline(e.pts, e.cum, loc.s);
    const fx = p.dx * dir, fz = p.dz * dir;
    const lat = e.ow === 0 ? e.w / 4 : 0;
    v.place(p.x + -fz * lat, p.z + fx * lat, Math.atan2(fx, fz));
    this.hud.flash('Автомобиль возвращён на дорогу', 'info');
  }

  start() {
    initAudio();
    startEngine();
    if (this.mission) {
      this.hud.flash(this.mission.spec.title, 'big', 3);
      setTimeout(() => !this.ended && this.hud.flash('Пристегните ремень — клавиша B', 'info', 3), 1500);
    } else {
      this.hud.flash(`Свободная езда — ${this.map.name}`, 'big', 3);
      setTimeout(() => !this.ended && !this.ctl.seatbelt && this.hud.flash('Не забудьте пристегнуться — клавиша B', 'info', 3), 1500);
    }
  }

  cycleCamera() {
    this.setCamera(CAMERA_MODES[(CAMERA_MODES.indexOf(this.rig.mode) + 1) % CAMERA_MODES.length]);
  }

  setCamera(m) {
    this.rig.setMode(m);
    this.hud.setCamera(m);
    store.s.settings.camera = m;
    store.save();
  }

  togglePause(force) {
    if (this.ended) return;
    this.paused = force ?? !this.paused;
    if (this.paused) {
      stopEngine();
      this.opts.onPause?.(true);
    } else {
      startEngine();
      this.opts.onPause?.(false);
    }
  }

  onViolation(v) {
    sfx.violation();
    this.hud.violation(v);
    this.mission?.addViolation(v);
    this.free.clean = 0;
    (this.allViolations ||= []).push(v);
  }

  placeTriangle() {
    const v = this.veh;
    const g = new THREE.Group();
    const shape = new THREE.Shape();
    shape.moveTo(-0.25, 0);
    shape.lineTo(0.25, 0);
    shape.lineTo(0, 0.43);
    shape.lineTo(-0.25, 0);
    const hole = new THREE.Path();
    hole.moveTo(-0.15, 0.05);
    hole.lineTo(0.15, 0.05);
    hole.lineTo(0, 0.31);
    hole.lineTo(-0.15, 0.05);
    shape.holes.push(hole);
    const mesh = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshStandardMaterial({ color: 0xff2a1a, emissive: 0xff2a1a, emissiveIntensity: 1.5, side: THREE.DoubleSide }));
    mesh.position.y = 0.05;
    g.add(mesh);
    const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
    g.position.set(v.x - fx * 15, 0, v.z - fz * 15);
    g.rotation.y = v.heading + Math.PI;
    this.scene.add(g);
    this.triangle = g;
  }

  removeTriangle() {
    if (this.triangle) {
      this.scene.remove(this.triangle);
      this.triangle = null;
    }
  }

  spawnSlowCars(mission) {
    let ahead = 40;
    let count = 0;
    for (const st of mission.route.steps) {
      if (st.e.minor) continue;
      if (st.e.len > 40 && count < 3) {
        const s = st.dir === 1 ? Math.min(st.e.len * 0.4, 30) : Math.max(st.e.len * 0.6, st.e.len - 30);
        if (this.traffic.spawnOnPiece(st.e, st.dir, st.dir === 1 ? s : st.e.len - s, 0.38, Math.random() < 0.5 ? 'van' : 'sedan')) count++;
      }
      ahead += st.e.len;
      if (ahead > 700) break;
    }
  }

  update(dt) {
    if (this.paused || this.ended) return;
    const inp = this.input;
    this.time += dt;
    const c = this.ctl;
    // действия
    if (inp.consume('turnL')) { c.turnL = !c.turnL; c.turnR = false; sfx.click(); }
    if (inp.consume('turnR')) { c.turnR = !c.turnR; c.turnL = false; sfx.click(); }
    if (inp.consume('hazard')) { c.hazard = !c.hazard; sfx.click(); }
    if (inp.consume('lights')) { c.lights = c.lights ? 0 : 1; sfx.click(); }
    if (inp.consume('highbeam')) { c.lights = c.lights === 2 ? 1 : 2; sfx.click(); }
    if (inp.consume('seatbelt')) {
      c.seatbelt = !c.seatbelt;
      sfx.seatbelt();
      this.hud.flash(c.seatbelt ? 'Ремень пристёгнут' : 'Ремень отстёгнут', c.seatbelt ? 'ok' : 'warn', 1.4);
    }
    if (inp.consume('parking')) { c.parkingBrake = !c.parkingBrake; sfx.click(); }
    c.triangle = inp.consume('triangle');
    if (inp.consume('camera')) this.cycleCamera();
    CAMERA_MODES.forEach((m, i) => inp.consume('cam' + i) && this.setCamera(m));
    if (inp.consume('reset')) this.respawn();
    if (inp.consume('night') && !this.mission) {
      const order = ['day', 'evening', 'night'];
      const next = order[(order.indexOf(this.nextTime || this.engine.timeOfDay) + 1) % 3];
      this.engine.loadSky(next).then(() => !this.ended && this.setTime(next));
      this.traffic.night = next !== 'day';
      this.rules.opts.night = next !== 'day';
      this.nextTime = next;
      this.hud.flash(next === 'day' ? 'День' : next === 'evening' ? 'Вечер' : 'Ночь', 'info');
    }
    if (inp.consume('pause')) {
      this.togglePause();
      return;
    }
    // автоотключение поворотника после манёвра
    const v = this.veh;
    if ((c.turnL && v.yawRate > 0.18) || (c.turnR && v.yawRate < -0.18)) this.signalArmed = true;
    if (this.signalArmed && Math.abs(v.yawRate) < 0.03 && Math.abs(v.speed) > 3) {
      c.turnL = c.turnR = false;
      this.signalArmed = false;
    }

    v.parkingBrake = c.parkingBrake;
    v.update(dt, inp, this.map);
    horn(inp.horn);

    // столкновения с машинами
    for (const car of this.traffic.cars) {
      if (Math.abs(car.x - v.x) > 8 || Math.abs(car.z - v.z) > 8) continue;
      const hit = v.collideCar(car.x, car.z, Math.sin(car.heading), Math.cos(car.heading), car.len, car.w, car.vx, car.vz);
      if (hit > 0.5) {
        car.hit = 3;
        car.speed *= 0.3;
        if (hit > 2) {
          sfx.crash(Math.min(1, hit / 10));
          this.rig.shake = Math.min(1, hit / 8);
          this.rules.emit('crashCar', 4);
        }
      }
    }
    if (v.lastImpact > 4) {
      sfx.crash(Math.min(1, v.lastImpact / 14));
      this.rig.shake = Math.min(1, v.lastImpact / 10);
      this.rules.emit('crash', 4);
    } else if (v.lastImpact > 1.2) sfx.crash(0.15);
    const ped = this.peds.checkHit(v);
    if (ped) {
      sfx.crash(0.6);
      this.rules.emit('pedHit', 10);
    }

    this.traffic.update(dt, v, this.time);
    this.peds.update(dt, v, this.traffic, this.time);
    this.lights.update(dt);
    this.lightsView.update(this.lights.time);
    this.rules.update(dt, { veh: v, ctl: c, traffic: this.traffic, peds: this.peds, time: this.time });
    if (this.mission) {
      this.mission.update(dt, v, c, this.time);
      if (this.mission.state !== 'running') this.end();
    } else {
      this.free.time += dt;
      const d = Math.abs(v.speed) * dt;
      this.free.dist += d;
      this.free.clean += d;
      if (this.free.clean > 400) {
        this.free.clean = 0;
        this.free.coins += 3;
        store.addCoins(3);
        sfx.coin();
        this.hud.flash('+3 монеты за аккуратную езду', 'coin', 1.6);
      }
    }

    // визуал машины
    const blink = Math.floor(this.time * 2.6) % 2 === 0;
    if (blink !== this.lastBlink && (c.turnL || c.turnR || c.hazard)) sfx.tick(blink);
    this.lastBlink = blink;
    this.vis.root.position.set(v.x, 0, v.z);
    this.vis.root.rotation.y = v.heading;
    this.vis.update(dt, {
      speed: v.speed, steer: v.steer, brake: v.braking || (inp.brake > 0.1 && v.speed > 0.3),
      lights: c.lights, turnL: c.turnL || c.hazard, turnR: c.turnR || c.hazard, blink,
      pitch: v.pitch, roll: -v.roll,
    });
    const hl = c.lights === 2 ? 260 : c.lights === 1 ? 120 : 0;
    for (const l of this.headlights) {
      l.intensity = hl * (this.engine.night > 0.3 ? 1 : 0.15);
      l.distance = c.lights === 2 ? 120 : 60;
      l.angle = c.lights === 2 ? 0.45 : 0.6;
    }
    updateEngine(v.rpm, inp.throttle, Math.abs(v.speed) * 3.6, v.skid);

    this.rig.update(dt, v, this.vis, inp);
    this.engine.followShadow(v);
    this.engine.updateRain(dt, this.engine.camera.position);
    this.world.update(dt, this.engine.night, !!this.engine.rain, this.engine.camera.position, this.engine.scene.fog?.far ?? 1e9);

    this.hud.update({
      kmh: v.kmh, gear: v.gear, rpm: v.rpm, limit: this.rules.limit, warn: this.rules.warnSpeed,
      street: this.rules.street, ctl: c, blink, engineOn: v.engineOn,
      mission: this.mission, free: this.mission ? null : this.free,
    });
    this.hud.minimap.draw(v, this.mission?.pts, this.mission?.target, this.traffic.cars);
  }

  end() {
    if (this.ended) return;
    this.ended = true;
    stopEngine();
    const res = this.mission ? this.mission.result() : { free: true, ...this.free, violations: this.allViolations || [] };
    if (this.mission) {
      if (res.passed) sfx.success();
      else sfx.fail();
    }
    setTimeout(() => this.opts.onEnd?.(res), this.mission ? 1200 : 0);
  }

  quit() {
    this.ended = true;
    stopEngine();
  }

  dispose() {
    stopEngine();
    this.mission?.dispose();
    this.removeTriangle();
    this.world?.dispose();
    this.lightsView?.dispose(this.scene);
    this.traffic?.dispose();
    this.peds?.dispose();
    if (this.vis) {
      this.scene.remove(this.vis.root);
      this.vis.dispose();
    }
    this.hud?.dispose();
    this.engine.setRain(false);
  }
}

const tick = () => new Promise((r) => setTimeout(r, 16));
