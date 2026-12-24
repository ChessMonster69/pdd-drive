// Городской поток: ИИ-машины едут по полосам реальных улиц, соблюдают светофоры и дистанцию
import * as THREE from 'three';
import { CarVisual, BusVisual } from './carModel.js';
import { offsetPolyline, polyLength, samplePolyline } from './map.js';
import { SIGNAL_STATES as PH } from './signals.js';
import { TRAFFIC_COLORS } from '../data/cars.js';
import { clamp, damp, wrapAngle } from '../core/utils.js';

const TYPE_MIX = [
  ['hatch', 24], ['sedan', 30], ['wagon', 8], ['suv', 18], ['ev', 5], ['taxi', 8], ['van', 3], ['sport', 2],
];

function pickType(rnd) {
  const total = TYPE_MIX.reduce((a, t) => a + t[1], 0);
  let r = rnd() * total;
  for (const [t, w] of TYPE_MIX) {
    if ((r -= w) <= 0) return t;
  }
  return 'sedan';
}

function sub(pts, cum, s0, s1) {
  const out = [];
  const a = samplePolyline(pts, cum, s0);
  out.push([a.x, a.z]);
  for (let i = 0; i < pts.length; i++) if (cum[i] > s0 + 0.05 && cum[i] < s1 - 0.05) out.push(pts[i]);
  const b = samplePolyline(pts, cum, s1);
  out.push([b.x, b.z]);
  return out;
}

export class Traffic {
  constructor(map, lights, scene, { density = 1, quality = 'high', region = 77 } = {}) {
    this.map = map;
    this.lights = lights;
    this.scene = scene;
    this.cars = [];
    this.region = region;
    this.shadows = quality === 'high';
    this.maxCars = Math.round((quality === 'low' ? 14 : quality === 'medium' ? 22 : 30) * density);
    this.laneCache = new Map();
    this.pedestrians = null;
    this.night = false;
    this.spawnable = map.edges.filter((e) => !e.minor && !e.covered && e.len > 25);
  }

  lanePiece(e, dir, lane) {
    const key = e.id * 16 + (dir === 1 ? 0 : 8) + lane;
    let p = this.laneCache.get(key);
    if (p) return p;
    const map = this.map;
    const base = dir === 1 ? e.pts : e.pts.slice().reverse();
    const nDir = dir === 1 ? e.lanesF : e.lanesB;
    let off;
    if (e.ow === 0) off = e.w / 2 - (lane + 0.5) * (e.w / 2) / Math.max(1, nDir);
    else off = e.w / 2 - (lane + 0.5) * e.w / Math.max(1, e.lanes);
    const shifted = offsetPolyline(base, off);
    const cum0 = polyLength(shifted);
    const startNode = dir === 1 ? e.a : e.b, endNode = dir === 1 ? e.b : e.a;
    const len0 = cum0[cum0.length - 1];
    let t0 = (map.junctionR.get(startNode) || 0) * 0.9;
    let t1 = len0 - (map.junctionR.get(endNode) || 0) * 0.9;
    if (t1 - t0 < 2) { const m = len0 / 2; t0 = Math.max(0, m - 1); t1 = Math.min(len0, m + 1); }
    const pts = sub(shifted, cum0, t0, t1);
    const cum = polyLength(pts);
    // стоп-линии и переходы в координатах куска
    const toPiece = (s) => (dir === 1 ? s : e.len - s) * (len0 / Math.max(e.len, 0.01)) - t0;
    const stops = e.stops.filter((ap) => ap.dir === dir).map((ap) => ({ ap, s: toPiece(ap.s) })).sort((a, b) => a.s - b.s);
    const cws = e.crossings.map((cw) => ({ cw, s: toPiece(cw.s) })).sort((a, b) => a.s - b.s);
    p = { kind: 'lane', e, dir, lane, pts, cum, len: cum[cum.length - 1], endNode, stops, cws, ms: e.ms };
    this.laneCache.set(key, p);
    return p;
  }

  turnPiece(from, to) {
    const a = from.pts[from.pts.length - 1], a2 = from.pts[from.pts.length - 2] || from.pts[0];
    const b = to.pts[0], b2 = to.pts[1] || to.pts[0];
    let d0 = [a[0] - a2[0], a[1] - a2[1]];
    let d2 = [b2[0] - b[0], b2[1] - b[1]];
    const n0 = Math.hypot(...d0) || 1, n2 = Math.hypot(...d2) || 1;
    d0 = [d0[0] / n0, d0[1] / n0];
    d2 = [d2[0] / n2, d2[1] / n2];
    const dist = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const k = dist * 0.45;
    const c1 = [a[0] + d0[0] * k, a[1] + d0[1] * k];
    const c2 = [b[0] - d2[0] * k, b[1] - d2[1] * k];
    const pts = [];
    const N = 10;
    for (let i = 0; i <= N; i++) {
      const t = i / N, u = 1 - t;
      pts.push([
        u * u * u * a[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * b[0],
        u * u * u * a[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * b[1],
      ]);
    }
    const cum = polyLength(pts);
    const turn = wrapAngle(Math.atan2(d2[0], d2[1]) - Math.atan2(d0[0], d0[1]));
    return { kind: 'turn', pts, cum, len: Math.max(0.5, cum[cum.length - 1]), turn, stops: [], cws: [], ms: from.ms, node: from.endNode };
  }

  chooseNext(piece, rnd = Math.random) {
    const map = this.map;
    const node = piece.endNode;
    const list = (map.adj.get(node) || []).filter(({ e, dir }) => map.allowed(e, dir) && !e.minor && !(e === piece.e && dir === -piece.dir));
    if (!list.length) {
      // тупик — разворот
      if (map.allowed(piece.e, -piece.dir)) return { e: piece.e, dir: -piece.dir };
      return null;
    }
    const a = piece.pts[piece.pts.length - 1], a2 = piece.pts[piece.pts.length - 2];
    const h0 = Math.atan2(a[0] - a2[0], a[1] - a2[1]);
    const weights = list.map(({ e, dir }) => {
      const pts = dir === 1 ? e.pts : e.pts.slice().reverse();
      const h1 = Math.atan2(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]);
      const d = Math.abs(wrapAngle(h1 - h0));
      return 0.25 + Math.max(0, Math.cos(d)) * 2 + e.rank * 0.15;
    });
    let r = rnd() * weights.reduce((x, y) => x + y, 0);
    for (let i = 0; i < list.length; i++) if ((r -= weights[i]) <= 0) return list[i];
    return list[0];
  }

  spawnOnPiece(e, dir, s, mood = 0.5, type = null) {
    const nl = dir === 1 ? e.lanesF : e.lanesB;
    const piece = this.lanePiece(e, dir, Math.max(0, nl - 1) > 0 ? Math.floor(Math.random() * nl) : 0);
    s = Math.max(1, Math.min(piece.len - 1, s));
    const p = samplePolyline(piece.pts, piece.cum, s);
    if (this.cars.some((c) => Math.hypot(c.x - p.x, c.z - p.z) < 10)) return null;
    const vis = this.makeCar(type || (Math.random() < 0.5 ? 'van' : 'hatch'));
    const car = {
      vis, type, piece, s, queue: [], x: p.x, z: p.z, heading: Math.atan2(p.dx, p.dz),
      speed: 4, len: vis.dims.L, w: vis.dims.W, mood, braking: false, turnSide: 0, stopped: 0, hit: 0,
      vx: 0, vz: 0, steer: 0, slow: true,
    };
    this.cars.push(car);
    return car;
  }

  get regionCode() {
    const r = this.region;
    return Array.isArray(r) ? r[Math.floor(Math.random() * r.length)] : r;
  }

  makeCar(type) {
    const color = TRAFFIC_COLORS[Math.floor(Math.random() * TRAFFIC_COLORS.length)];
    const region = this.regionCode;
    let vis;
    if (type === 'bus') vis = new BusVisual({ shadows: this.shadows, region });
    else if (type === 'taxi') vis = new CarVisual('sedan', { taxi: true, shadows: this.shadows, region });
    else if (type === 'van') vis = new CarVisual('van', { color: '#f2f2f2', shadows: this.shadows, region });
    else vis = new CarVisual(type, { color, shadows: this.shadows, region });
    this.scene.add(vis.root);
    return vis;
  }

  spawn(px, pz, minD = 90, maxD = 300, tries = 40) {
    const map = this.map;
    for (let t = 0; t < tries; t++) {
      const e = this.spawnable[Math.floor(Math.random() * this.spawnable.length)];
      const dirs = [1, -1].filter((d) => map.allowed(e, d));
      if (!dirs.length) continue;
      const dir = dirs[Math.floor(Math.random() * dirs.length)];
      const nl = dir === 1 ? e.lanesF : e.lanesB;
      const lane = Math.floor(Math.random() * Math.max(1, nl));
      const piece = this.lanePiece(e, dir, lane);
      if (piece.len < 8) continue;
      const s = 2 + Math.random() * (piece.len - 4);
      const p = samplePolyline(piece.pts, piece.cum, s);
      const d = Math.hypot(p.x - px, p.z - pz);
      if (d < minD || d > maxD) continue;
      if (this.cars.some((c) => Math.hypot(c.x - p.x, c.z - p.z) < 14)) continue;
      const big = e.rank >= 4 && Math.random() < 0.07;
      const type = big ? 'bus' : pickType(Math.random);
      const vis = this.makeCar(type);
      const car = {
        vis, type,
        piece, s, queue: [],
        x: p.x, z: p.z, heading: Math.atan2(p.dx, p.dz),
        speed: (piece.ms / 3.6) * 0.6,
        len: vis.dims.L, w: vis.dims.W,
        mood: 0.82 + Math.random() * 0.22,
        braking: false, blink: 0, turnSide: 0,
        stopped: 0, hit: 0,
        vx: 0, vz: 0, steer: 0,
      };
      this.cars.push(car);
      return car;
    }
    return null;
  }

  removeCar(c) {
    this.scene.remove(c.vis.root);
    c.vis.dispose();
    this.cars.splice(this.cars.indexOf(c), 1);
  }

  ensureQueue(c) {
    while (c.queue.length < 2) {
      const last = c.queue.length ? c.queue[c.queue.length - 1] : c.piece;
      if (last.kind === 'turn') {
        const nx = last.next;
        c.queue.push(nx);
      } else {
        const choice = this.chooseNext(last);
        if (!choice) return false;
        const nl = choice.dir === 1 ? choice.e.lanesF : choice.e.lanesB;
        const lane = Math.min(last.lane ?? 0, Math.max(0, nl - 1));
        const nextLane = this.lanePiece(choice.e, choice.dir, lane);
        const turn = this.turnPiece(last, nextLane);
        turn.next = nextLane;
        c.queue.push(turn);
      }
    }
    return true;
  }

  update(dt, player, time) {
    const px = player.x, pz = player.z;
    // поддерживаем число машин вокруг игрока
    for (const c of [...this.cars]) {
      if (Math.hypot(c.x - px, c.z - pz) > (c.slow ? 600 : 380)) this.removeCar(c);
    }
    let guard = 0;
    while (this.cars.length < this.maxCars && guard++ < 3) {
      if (!this.spawn(px, pz, this.cars.length < this.maxCars * 0.5 && time < 2 ? 25 : 110, 320)) break;
    }

    const all = this.cars;
    for (const c of all) {
      if (!this.ensureQueue(c)) {
        c.dead = true;
        continue;
      }
      const fx = Math.sin(c.heading), fz = Math.cos(c.heading);
      let target = (c.piece.ms / 3.6) * c.mood;
      if (c.piece.kind === 'turn') target = Math.min(target, Math.abs(c.piece.turn) > 0.6 ? 6 : 10);
      // впереди поворот — притормозить
      const next = c.queue[0];
      const toEnd = c.piece.len - c.s;
      if (c.piece.kind === 'lane' && next?.kind === 'turn' && Math.abs(next.turn) > 0.6) {
        target = Math.min(target, 6 + toEnd * 0.35);
        c.turnSide = toEnd < 35 ? Math.sign(next.turn) : 0;
      } else if (c.piece.kind === 'lane') c.turnSide = 0;
      // светофоры
      for (const st of c.piece.stops) {
        const d = st.s - c.s;
        if (d < -0.5 || d > 60) continue;
        const state = this.lights.apState(st.ap);
        const mustStop = state === PH.RED || state === PH.RY || (state === PH.YELLOW && d > 8) || (state === PH.BLINK && d > 25);
        if (mustStop) target = Math.min(target, Math.sqrt(Math.max(0, 2 * 3.2 * (d - 1.2))));
        break;
      }
      // пешеходы на переходах
      for (const k of c.piece.cws) {
        const d = k.s - c.s;
        if (d < -1 || d > 30) continue;
        if (k.cw.peds.some((p) => p.onRoad)) target = Math.min(target, Math.sqrt(Math.max(0, 2 * 3.5 * (d - 4.5))));
        break;
      }
      // машина впереди (включая игрока)
      let gapMin = Infinity, leadSpeed = 0;
      const check = (ox, oz, olen, ospeed) => {
        const rx = ox - c.x, rz = oz - c.z;
        const along = rx * fx + rz * fz;
        if (along <= 0 || along > 45) return;
        const lat = Math.abs(rx * fz - rz * fx);
        if (lat > 2.1) return;
        const gap = along - (c.len + olen) / 2;
        if (gap < gapMin) { gapMin = gap; leadSpeed = ospeed; }
      };
      for (const o of all) if (o !== c) check(o.x, o.z, o.len, o.speed);
      check(player.x, player.z, player.dims.L, Math.max(0, player.speed));
      if (this.extraObstacles) for (const o of this.extraObstacles) check(o.x, o.z, o.len, o.speed || 0);
      if (gapMin < Infinity) {
        const safe = Math.max(0, (gapMin - 2.2) / 1.3);
        target = Math.min(target, Math.max(0, Math.min(safe, leadSpeed + gapMin * 0.25)));
        if (gapMin < 1.5) target = 0;
      }
      if (c.hit > 0) {
        c.hit -= dt;
        target = 0;
      }
      const acc = target > c.speed ? 2.6 : -7;
      const prev = c.speed;
      c.speed += clamp(target - c.speed, Math.min(0, acc) * dt * 1.4, Math.max(0, acc) * dt);
      c.speed = Math.max(0, c.speed);
      c.braking = c.speed < prev - 0.01 || (c.speed < 0.3 && target < 0.5);
      // движение по куску
      c.s += c.speed * dt;
      while (c.s > c.piece.len) {
        c.s -= c.piece.len;
        c.piece = c.queue.shift();
        if (!c.piece) break;
        this.ensureQueue(c);
      }
      if (!c.piece) { c.dead = true; continue; }
      const p = samplePolyline(c.piece.pts, c.piece.cum, c.s);
      const h = Math.atan2(p.dx, p.dz);
      const dh = wrapAngle(h - c.heading);
      c.heading += dh * (1 - Math.exp(-10 * dt));
      c.vx = (p.x - c.x) / Math.max(dt, 1e-3);
      c.vz = (p.z - c.z) / Math.max(dt, 1e-3);
      c.x = p.x;
      c.z = p.z;
      c.steer = damp(c.steer, clamp(dh * 4, -0.5, 0.5), 8, dt);
      c.vis.root.position.set(c.x, 0, c.z);
      c.vis.root.rotation.y = c.heading;
      c.vis.update(dt, {
        speed: c.speed,
        steer: c.steer,
        brake: c.braking,
        lights: this.night ? 1 : 0,
        turnL: c.turnSide > 0,
        turnR: c.turnSide < 0,
        blink: Math.floor(time * 2.6) % 2 === 0,
        pitch: 0,
        roll: 0,
      });
    }
    for (const c of [...this.cars]) if (c.dead) this.removeCar(c);
  }

  // ТС, приближающиеся к узлу (для проверки приоритета)
  approachingNode(node, maxTime = 4) {
    const res = [];
    for (const c of this.cars) {
      if (c.piece.kind === 'lane' && c.piece.endNode === node) {
        const d = c.piece.len - c.s;
        const t = d / Math.max(c.speed, 0.5);
        if (t < maxTime && c.speed > 1.5) res.push({ car: c, t, rank: c.piece.e.rank, e: c.piece.e });
      } else if (c.piece.kind === 'turn' && c.piece.node === node) {
        res.push({ car: c, t: 0, rank: c.queue[0]?.e?.rank ?? 0, e: null, inside: true });
      }
    }
    return res;
  }

  dispose() {
    for (const c of [...this.cars]) this.removeCar(c);
  }
}
