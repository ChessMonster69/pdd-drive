// Разрушающийся мост без графики: изгибы, полосы, препятствия, какие плиты уже упали. Одинаково считается у всех игроков.
import { clamp, mulberry32, closestOnSeg } from '../core/utils.js';

export const STEP = 3;
export const LANES = 4, LANE = 3.6, HALF = (LANES * LANE) / 2;
export const ROW = 6; // длина плиты
export const LEAD_IN = 42; // берег перед мостом
export const LEAD_OUT = 130; // берег после моста, финиш на нём
const GROUND = 24; // финиш стоит за столько метров от конца моста

// front — скорость обрушения (м/с), wait — сколько секунд до его начала, r — радиусы поворотов, gap — между препятствиями, warn — сколько плита трещит до падения
export const BRIDGE = {
  easy: { name: 'Лёгкий', front: 5.5, wait: 9, turns: 9, r: [62, 95], bend: [28, 50], flat: [35, 70], gap: 46, block: [1, 2], weak: 0.12, hole: 0.12, warn: 3.2, seed: 5 },
  normal: { name: 'Средний', front: 7, wait: 8, turns: 13, r: [46, 78], bend: [34, 62], flat: [28, 60], gap: 40, block: [1, 3], weak: 0.2, hole: 0.18, warn: 2.8, seed: 12 },
  hard: { name: 'Сложный', front: 8.5, wait: 7, turns: 17, r: [34, 62], bend: [40, 74], flat: [22, 48], gap: 35, block: [2, 3], weak: 0.26, hole: 0.22, warn: 2.4, seed: 23 },
};
// size — [вдоль, поперёк] половины размеров; soft — сбивается: во сколько раз машина замедлится
export const THINGS = {
  block: { size: [0.45, 1.45] },
  wreck: { size: [2.05, 0.95] },
  cones: { size: [0.4, 1.3], soft: 0.86 },
  crates: { size: [0.8, 1.2], soft: 0.66 },
};

export class BridgePlan {
  constructor(level) {
    this.level = BRIDGE[level] ? level : 'normal';
    this.cfg = BRIDGE[this.level];
    this.wall = HALF + 0.3;
    this.bounds = { minX: -1e5, minZ: -1e5, maxX: 1e5, maxZ: 1e5 };
    this.path();
    this.r0 = LEAD_IN / ROW;
    this.r1 = Math.floor((this.length - LEAD_OUT) / ROW); // мост — плиты рядов r0…r1−1
    this.finish = this.r1 * ROW + GROUND;
    this.reset(1);
  }

  // чередуем повороты влево и вправо, не разворачиваясь назад: мост не пересекает сам себя
  path() {
    const C = this.cfg, rnd = mulberry32(C.seed), mix = ([a, b]) => a + (b - a) * rnd(), rad = Math.PI / 180;
    const curve = []; // кривизна на каждый шаг
    const put = (len, k) => { for (let d = 0; d < len; d += STEP) curve.push(k); };
    put(LEAD_IN + 36, 0);
    let h = 0, side = 1;
    for (let i = 0; i < C.turns; i++) {
      const r = mix(C.r);
      let a = mix(C.bend) * rad;
      if (Math.abs(h + side * a) > 62 * rad) a = 62 * rad - side * h;
      put(a * r, side / r);
      h += side * a;
      put(mix(C.flat), 0);
      if (rnd() < 0.82 || Math.abs(h) > 30 * rad) side = h > 0 ? -1 : 1;
    }
    put(LEAD_OUT, 0);
    const soft = curve.map((_, i) => { let s = 0; for (let k = -3; k <= 3; k++) s += curve[clamp(i + k, 0, curve.length - 1)]; return s / 7; }); // плавный вход в поворот
    this.pts = [];
    let x = 0, z = 0;
    h = 0;
    for (const k of soft) {
      this.pts.push({ x, z, dx: Math.sin(h), dz: Math.cos(h) });
      const m = h + (k * STEP) / 2;
      x += Math.sin(m) * STEP;
      z += Math.cos(m) * STEP;
      h += k * STEP;
    }
    this.turn = soft; // плюс — налево
    this.n = this.pts.length;
    this.length = (this.n - 1) * STEP;
  }

  // точка на расстоянии s от начала, смещённая вправо на lat; за краями дорога продолжается прямо
  at(s, lat = 0) {
    const f = clamp(s / STEP, 0, this.n - 1), i = Math.min(this.n - 2, Math.floor(f)), t = f - i, over = s - f * STEP;
    const p = this.pts[i], q = this.pts[i + 1], dx = p.dx + (q.dx - p.dx) * t, dz = p.dz + (q.dz - p.dz) * t;
    return { x: p.x + (q.x - p.x) * t - dz * lat + dx * over, z: p.z + (q.z - p.z) * t + dx * lat + dz * over, heading: Math.atan2(dx, dz) };
  }

  locate(x, z, hint = null) {
    let best = 0, bd = Infinity;
    const from = hint === null ? 0 : Math.max(0, hint - 25), to = hint === null ? this.n - 1 : Math.min(this.n - 1, hint + 25);
    for (let i = from; i <= to; i++) {
      const p = this.pts[i], d = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    const p = this.pts[best];
    return { i: best, s: best * STEP + (x - p.x) * p.dx + (z - p.z) * p.dz, lat: (x - p.x) * -p.dz + (z - p.z) * p.dx, p };
  }

  // перила: возвращает силу удара
  contain(v, hint) {
    const half = v.dims.W / 2, end = v.dims.L / 2 - half;
    let hit = 0;
    for (const o of [end, -end]) {
      const loc = this.locate(v.x + v.fx * o, v.z + v.fz * o, hint), over = Math.abs(loc.lat) - (this.wall - 0.15 - half);
      if (over <= 0) continue;
      const side = Math.sign(loc.lat), nx = loc.p.dz * side, nz = -loc.p.dx * side;
      v.x += nx * over;
      v.z += nz * over;
      hit = Math.max(hit, v.hit(nx, nz, o));
    }
    return hit;
  }

  // ---------- раскладка заезда ----------
  // seed у каждого заезда свой: препятствия и слабые плиты каждый раз в других местах
  reset(seed) {
    const C = this.cfg, rnd = mulberry32(seed), n = (this.r1 - this.r0) * LANES;
    this.seed = seed;
    this.swept = undefined;
    this.time = 0;
    this.front = LEAD_IN - ROW; // докуда мост уже обрушился, м
    this.hold = C.wait;
    this.fall = new Float32Array(n).fill(Infinity); // когда плита падает
    this.crack = new Float32Array(n).fill(Infinity); // когда начинает трещать
    this.weak = new Uint8Array(n);
    this.things = [];
    const int = ([a, b]) => a + Math.floor(rnd() * (b - a + 1));
    let path = rnd() < 0.5 ? 1 : 2, last = '';
    for (let s = LEAD_IN + 58; s < this.r1 * ROW - 30; s += C.gap * (0.85 + rnd() * 0.4)) {
      const next = clamp(path + (rnd() < 0.72 ? (rnd() < 0.5 ? -1 : 1) : 0), 0, LANES - 1);
      const free = new Set([next]);
      const others = [0, 1, 2, 3].filter((l) => l !== next).sort(() => rnd() - 0.5);
      if (next !== path) others.sort((a) => (a === path ? -1 : 1)); // прежняя полоса перекрыта — нужно рулить
      const lanes = others.slice(0, int(C.block)), roll = rnd();
      let kind = roll < C.hole ? 'hole' : roll < C.hole + C.weak ? 'weak' : ['block', 'wreck', 'cones', 'crates'][Math.floor(rnd() * 4)];
      if (kind === last) kind = kind === 'cones' ? 'block' : 'cones';
      last = kind;
      for (const lane of lanes) {
        const row = Math.floor(s / ROW), id = this.slab(row, lane);
        if (kind === 'hole') {
          this.fall[id] = this.crack[id] = -100;
          if (this.level === 'hard' && rnd() < 0.5) this.fall[id + LANES] = this.crack[id + LANES] = -100;
        } else if (kind === 'weak') this.weak[id] = 1;
        else this.put(kind, s + (rnd() - 0.5) * 3, lane, rnd);
      }
      path = next;
      free.clear();
    }
    this.version = (this.version || 0) + 1;
  }

  put(kind, s, lane, rnd) {
    const T = THINGS[kind], lat = this.mid(lane), p = this.at(s, lat), a = p.heading + (kind === 'wreck' ? (rnd() - 0.5) * 0.9 : (rnd() - 0.5) * 0.24);
    const [l, w] = T.size, fx = Math.sin(a), fz = Math.cos(a), at = (u, v) => [p.x + fx * u + fz * v, p.z + fz * u - fx * v];
    const c = [at(l, w), at(l, -w), at(-l, -w), at(-l, w)];
    const edges = c.map(([ax, az], i) => ({ ax, az, bx: c[(i + 1) % 4][0], bz: c[(i + 1) % 4][1] }));
    this.things.push({ kind, s, lane, lat, x: p.x, z: p.z, a, edges, soft: T.soft || 0, look: rnd(), slab: this.slab(Math.floor(s / ROW), lane), hit: false });
  }

  mid(lane) { return -HALF + LANE * (lane + 0.5); }
  laneOf(lat) { return clamp(Math.floor((lat + HALF) / LANE), 0, LANES - 1); }
  // номер плиты; −1 — под колёсами берег
  slab(row, lane) { return row < this.r0 || row >= this.r1 ? -1 : (row - this.r0) * LANES + lane; }
  gone(id, t = this.time) { return id >= 0 && t > this.fall[id] + 0.15; }
  // плита упадёт раньше, чем до неё доедут
  bad(id) { return id >= 0 && (this.weak[id] === 1 || this.crack[id] <= this.time); }

  // твёрдые препятствия рядом — для столкновений машины
  wallsNear(x, z, len) {
    const out = [];
    for (const t of this.things) if (!t.soft && !this.gone(t.slab) && Math.abs(t.x - x) < len + 3 && Math.abs(t.z - z) < len + 3) out.push(...t.edges);
    return out;
  }

  // сбитые машиной конусы и ящики; pos — {x, z, heading}, dims — её размеры
  knock(pos, dims) {
    const out = [], fx = Math.sin(pos.heading), fz = Math.cos(pos.heading), e = dims.L / 2 - dims.W / 2;
    for (const t of this.things) {
      if (!t.soft || t.hit || Math.abs(t.x - pos.x) > 6 || Math.abs(t.z - pos.z) > 6) continue;
      const touch = [e, 0, -e].some((o) => t.edges.some((w) => closestOnSeg(pos.x + fx * o, pos.z + fz * o, w.ax, w.az, w.bx, w.bz).d < dims.W / 2));
      if (touch) {
        t.hit = true;
        out.push(t);
      }
    }
    return out;
  }

  // ---------- обрушение ----------
  // плиты до отметки s рушатся: сначала трещат, потом падают вразнобой
  collapseTo(s) {
    this.front = Math.max(this.front, s);
    const row = Math.min(this.r1, Math.floor(this.front / ROW) + 2);
    for (let r = this.swept ?? this.r0; r < row; r++) for (let l = 0; l < LANES; l++) {
      const id = this.slab(r, l), j = ((r * 7 + l * 13 + this.seed) % 10) / 10;
      if (this.crack[id] === Infinity) this.crack[id] = this.time;
      this.fall[id] = Math.min(this.fall[id], this.time + (ROW * 1.4) / this.cfg.front + j * 0.7);
    }
    this.swept = Math.max(this.swept ?? this.r0, row);
  }

  crackSlab(id) {
    if (this.crack[id] !== Infinity) return;
    this.crack[id] = this.time;
    this.fall[id] = Math.min(this.fall[id], this.time + this.cfg.warn);
  }

  // считает хозяин: cars — [{ s, speed }] ещё едущих. Возвращает плиты, которые начали трещать впереди
  advance(dt, cars) {
    const out = [];
    if (!cars.length) return out;
    const last = Math.min(...cars.map((c) => c.s));
    if ((this.hold -= dt) <= 0) {
      const far = last - this.front;
      this.collapseTo(this.front + this.cfg.front * dt * (far > 95 ? 1.8 : 1)); // если оторвались далеко, обрушение догоняет
    }
    for (const c of cars) {
      const from = Math.floor(c.s / ROW), to = Math.floor((c.s + 26 + Math.max(0, c.speed) * 1.1) / ROW);
      for (let r = from; r <= to; r++) for (let l = 0; l < LANES; l++) {
        const id = this.slab(r, l);
        if (id >= 0 && this.weak[id] && this.crack[id] === Infinity) {
          this.crackSlab(id);
          out.push(id);
        }
      }
    }
    return out;
  }

  // сколько колёс из четырёх стоит на мосту
  wheels(v, hint) {
    const u = v.dims.wb / 2, w = v.dims.W * 0.36;
    let n = 0;
    for (const a of [u, -u]) for (const b of [w, -w]) {
      const loc = this.locate(v.x + v.fx * a + v.fz * b, v.z + v.fz * a - v.fx * b, hint);
      if (!this.gone(this.slab(Math.floor(loc.s / ROW), this.laneOf(loc.lat)))) n++;
    }
    return n;
  }

  // свободна ли полоса на участке: целые плиты и нет твёрдых препятствий
  open(s, lane, len = 12) {
    for (let r = Math.floor((s - 4) / ROW); r <= Math.floor((s + len) / ROW); r++) if (this.bad(this.slab(r, lane))) return false;
    return !this.things.some((t) => t.lane === lane && !t.hit && t.s > s - 6 && t.s < s + len + 4);
  }

  // куда поставить машину после падения
  spot(s, busy = []) {
    for (let q = Math.max(s - 15, this.front + 38); q < this.finish - 6; q += 3) {
      for (const lane of [1, 2, 0, 3]) if (this.open(q, lane) && !busy.some((b) => Math.abs(b.s - q) < 8 && this.laneOf(b.lat) === lane)) return { s: q, lat: this.mid(lane) };
    }
    return { s: this.finish - 8, lat: this.mid(1) };
  }
}


