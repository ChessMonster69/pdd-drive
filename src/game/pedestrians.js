// Пешеходы: гуляют только по тротуарам и переходят дорогу только по переходам
import * as THREE from 'three';
import { samplePolyline } from './map.js';
import { Crowd, STEPS } from './crowd.js';
import { clamp, wrapAngle } from '../core/utils.js';

const walkway = (e) => (e.rank >= 4 ? 3.2 : e.rank >= 2 ? 2.4 : 1.6); // ширина тротуара
const RUN = 1.7;

export class Pedestrians {
  constructor(map, lights, scene, crowd, { density = 1, quality = 'high' } = {}) {
    this.map = map;
    this.lights = lights;
    this.walkersMax = Math.round((quality === 'low' ? 14 : 30) * density);
    this.crossMax = Math.round(14 * density);
    this.peds = [];
    this.crossFactor = 1;
    this.walkEdges = map.edges.filter((e) => !e.minor && e.len > 20);
    this.spans = new Map();
    this.crowd = new Crowd(crowd, scene, this.walkersMax + this.crossMax + 12, quality !== 'low');
    // переход годится, если с обеих сторон есть где стоять, а не другая проезжая часть
    this.crosswalks = map.crosswalks.filter((cw) => [-1, 1].every((s) => {
      const o = s * (cw.w / 2 + 1.5);
      return map.offRoad(cw.x - cw.dz * o, cw.z + cw.dx * o, 0.3, true);
    }));
    this.tmp = new THREE.Object3D();
  }

  // Непрерывные куски тротуара: без перекрёстков, выездов, чужих дорог и домов
  walkable(e, side) {
    const key = e.id * 2 + (side > 0 ? 1 : 0);
    if (this.spans.has(key)) return this.spans.get(key);
    const map = this.map, sw = walkway(e), off = side * (e.w / 2 + sw * 0.55), out = [];
    const ra = map.junctionR.get(e.a) || 0, rb = map.junctionR.get(e.b) || 0;
    let from = null, s = ra + 0.5;
    const close = (to) => {
      if (from !== null && to - from > 10) out.push([from, to]);
      from = null;
    };
    for (; s < e.len - rb - 0.5; s += 1.5) {
      const p = samplePolyline(e.pts, e.cum, s), x = p.x - p.dz * off, z = p.z + p.dx * off;
      if (map.offRoad(x, z, sw * 0.3 + 0.35) && !map.insideBuilding(x, z)) from ??= s;
      else close(s - 1.5);
    }
    close(s - 1.5);
    this.spans.set(key, out);
    return out;
  }

  newPed(extra) {
    const r = Math.random;
    const p = {
      x: 0, z: 0, heading: 0, speed: 1.1 + r() * 0.5, phase: r() * STEPS, who: Math.floor(r() * this.crowd.kinds),
      scale: 0.92 + r() * 0.16, grow: 0, onRoad: false, down: 0, moving: true, ...extra,
    };
    this.peds.push(p);
    return p;
  }

  spawnWalker(px, pz) {
    for (let t = 0; t < 20; t++) {
      const e = this.walkEdges[Math.floor(Math.random() * this.walkEdges.length)], side = Math.random() < 0.5 ? 1 : -1;
      const m = samplePolyline(e.pts, e.cum, e.len / 2);
      if (Math.hypot(m.x - px, m.z - pz) > 170 + e.len / 2) continue;
      const spans = this.walkable(e, side), span = spans[Math.floor(Math.random() * spans.length)];
      if (!span) continue;
      const s = span[0] + Math.random() * (span[1] - span[0]), p = samplePolyline(e.pts, e.cum, s), d = Math.hypot(p.x - px, p.z - pz);
      if (d < 35 || d > 170) continue;
      const off = side * (e.w / 2 + walkway(e) * (0.4 + Math.random() * 0.3));
      return this.newPed({ kind: 'walk', e, s, span, off, base: off, dir: Math.random() < 0.5 ? 1 : -1, heading: null });
    }
    return null;
  }

  spawnCrosser(cw) {
    const side = Math.random() < 0.5 ? 1 : -1, half = cw.w / 2 + 1.5;
    const ped = this.newPed({ kind: 'cross', cw, side, across: side * half, target: -side * half, wait: 1 + Math.random() * 4, along: (Math.random() - 0.5) * 2.4, speed: 1.25 + Math.random() * 0.4, state: 'wait' });
    cw.peds.push(ped);
    return ped;
  }

  remove(p) {
    this.peds.splice(this.peds.indexOf(p), 1);
    this.leave(p);
  }

  leave(p) {
    if (p.cw) p.cw.peds.splice(p.cw.peds.indexOf(p), 1);
    p.cw = null;
  }

  // Можно ли ступить на дорогу: каждая машина либо успеет спокойно остановиться, либо уже стоит
  roadSafe(cw, cars) {
    for (const c of cars) {
      const dx = cw.x - c.x, dz = cw.z - c.z, d = Math.hypot(dx, dz), v = Math.abs(c.speed);
      if (d > 90 || v < 0.6) continue;
      const toward = (dx * Math.sin(c.heading) + dz * Math.cos(c.heading)) * Math.sign(c.speed || 1);
      if (toward < -5) continue;
      if (Math.abs(dx * cw.dx + dz * cw.dz) > 80) continue;
      if (d < 6 + v * 1.3 + (v * v) / 7) return false;
    }
    return true;
  }

  // Что делать посреди дороги: 0 — подождать машину, 1 — идти, RUN — поспешить
  pace(p, rx, rz, dir, cars) {
    let k = 1;
    for (const c of cars) {
      const v = Math.abs(c.speed);
      if (v < 0.6) continue;
      const s = Math.sign(c.speed), fx = Math.sin(c.heading) * s, fz = Math.cos(c.heading) * s, dx = p.x - c.x, dz = p.z - c.z;
      const ahead = dx * fx + dz * fz;
      if (ahead < -1 || ahead > 5 + v * 1.8) continue;
      const lat = -dx * fz + dz * fx, step = (-rx * fz + rz * fx) * dir; // сдвиг от оси машины и его изменение за метр пути
      if (Math.abs(lat) < 1.5) k = RUN;
      else if (lat * step < 0 && Math.abs(lat) < 4.2) return 0;
    }
    return k;
  }

  update(dt, player, traffic) {
    const px = player.x, pz = player.z;
    for (const p of [...this.peds]) if (Math.hypot(p.x - px, p.z - pz) > 220 && p.state !== 'cross') this.remove(p);
    let walkers = 0, crossers = 0;
    for (const p of this.peds) (p.kind === 'walk' ? walkers++ : crossers++);
    const room = () => this.peds.length < this.crowd.max; // перешедшие дорогу тоже гуляют дальше
    if (walkers < this.walkersMax && room()) this.spawnWalker(px, pz);
    if (crossers < this.crossMax) {
      for (const cw of this.crosswalks) {
        const d = Math.hypot(cw.x - px, cw.z - pz);
        if (d < 25 || d > 150 || cw.peds.length >= 2) continue;
        if (room() && Math.random() < 0.6 * dt * this.crossFactor) {
          this.spawnCrosser(cw);
          if (++crossers >= this.crossMax) break;
        }
      }
    }
    const cars = traffic ? [...traffic.cars, player] : [player];
    for (const p of [...this.peds]) {
      p.grow = Math.min(1, p.grow + dt * 2);
      if (p.down > 0) {
        p.down -= dt;
        p.moving = false;
        if (p.down <= 0) this.remove(p);
      } else if (p.kind === 'walk') this.walk(p, dt);
      else this.cross(p, dt, cars);
    }
    this.render(dt);
  }

  walk(p, dt) {
    p.moving = true;
    p.onRoad = false;
    p.s += p.dir * p.speed * dt;
    if (p.s < p.span[0] || p.s > p.span[1]) {
      p.dir = p.s < p.span[0] ? 1 : -1;
      p.s = clamp(p.s, p.span[0], p.span[1]);
    }
    p.off += clamp(p.base - p.off, -dt, dt); // отошёл от машины — возвращается на свою линию
    const sp = samplePolyline(p.e.pts, p.e.cum, p.s);
    p.x = sp.x - sp.dz * p.off;
    p.z = sp.z + sp.dx * p.off;
    this.face(p, Math.atan2(sp.dx * p.dir, sp.dz * p.dir), dt);
  }

  cross(p, dt, cars) {
    const cw = p.cw, rx = -cw.dz, rz = cw.dx, dir = Math.sign(p.target - p.across) || -p.side;
    p.moving = false;
    if (p.state === 'wait') {
      p.wait -= dt;
      if (p.wait <= 0) {
        const need = cw.w / p.speed;
        if ((!cw.ctrl || this.lights.pedGreen(cw, Math.min(need, 7))) && this.roadSafe(cw, cars)) p.state = 'cross';
        else p.wait = 0.25;
      }
    } else {
      let k = this.pace(p, rx, rz, dir, cars);
      if (k === 1 && cw.ctrl && !this.lights.pedGreen(cw)) k = RUN; // зелёный кончился — поторопиться
      p.across += dir * p.speed * k * dt;
      p.moving = k > 0;
      if ((p.target - p.across) * dir <= 0) return this.arrive(p);
    }
    p.x = cw.x + rx * p.across + cw.dx * p.along;
    p.z = cw.z + rz * p.across + cw.dz * p.along;
    this.face(p, Math.atan2(rx * dir, rz * dir), dt);
    p.onRoad = p.state === 'cross' && Math.abs(p.across) < cw.w / 2 + 0.5;
  }

  // перешёл дорогу — дальше идёт по тротуару
  arrive(p) {
    const { e, s } = p.cw, side = Math.sign(p.target), at = s + p.along;
    const span = this.walkable(e, side).find(([a, b]) => at > a - 4 && at < b + 4);
    if (!span) return this.remove(p);
    this.leave(p);
    Object.assign(p, { kind: 'walk', state: null, onRoad: false, e, span, s: clamp(at, ...span), off: p.across, base: side * (e.w / 2 + walkway(e) * (0.4 + Math.random() * 0.3)), dir: Math.random() < 0.5 ? 1 : -1 });
  }

  face(p, a, dt) {
    p.heading = p.heading === null ? a : p.heading + wrapAngle(a - p.heading) * Math.min(1, dt * 7);
  }

  // Наезд: проверка пересечения с машиной игрока
  checkHit(vehicle) {
    const fx = Math.sin(vehicle.heading), fz = Math.cos(vehicle.heading), { L, W } = vehicle.dims;
    for (const p of this.peds) {
      if (p.down > 0 || p.grow < 1) continue;
      const dx = p.x - vehicle.x, dz = p.z - vehicle.z;
      if (Math.abs(dx * fx + dz * fz) > L / 2 + 0.25 || Math.abs(dx * fz - dz * fx) > W / 2 + 0.25) continue;
      if (Math.abs(vehicle.speed) > 1.2) {
        p.down = 6;
        p.state = 'down';
        return p;
      }
      if (p.kind === 'walk') p.off += Math.sign(p.off) * 0.05; // машина почти стоит — пешеход отходит
    }
    return null;
  }

  render(dt) {
    const t = this.tmp, n = Math.min(this.peds.length, this.crowd.max);
    for (let i = 0; i < n; i++) {
      const p = this.peds[i];
      t.position.set(p.x, p.down > 0 ? 0.2 : 0.02, p.z);
      t.rotation.set(p.down > 0 ? -Math.PI / 2 : 0, p.heading || 0, 0, 'YXZ');
      t.scale.setScalar(p.scale * Math.max(0.01, p.grow));
      t.updateMatrix();
      if (p.moving) p.phase = (p.phase + dt * p.speed * 8) % STEPS;
      this.crowd.set(i, p.who, p.moving ? Math.floor(p.phase) : STEPS, t.matrix);
    }
    this.crowd.rest(n);
  }

  dispose() {
    this.crowd.dispose();
    for (const cw of this.map.crosswalks) cw.peds.length = 0;
  }
}
