// Экипаж из ботов: один только рулит, другой только жмёт педали — как и у людей, каждый решает сам за себя
import { clamp, wrapAngle, damp } from '../core/utils.js';
import { ROW, LANES, LANE, STEP } from './bridgePlan.js';

// see — на сколько метров вперёд смотрит, hand — точность руля, corner — доля сцепления в поворотах, top — скорость, м/с
const SKILL = {
  easy: { see: 34, hand: 1.9, corner: 0.34, top: 12, react: 0.5 },
  normal: { see: 44, hand: 2.3, corner: 0.42, top: 14.5, react: 0.35 },
  hard: { see: 54, hand: 2.6, corner: 0.5, top: 17, react: 0.22 },
};

// сколько метров полоса свободна впереди
function clear(plan, s, lane, see) {
  let far = see;
  for (let r = Math.floor(s / ROW); r <= Math.floor((s + see) / ROW); r++) if (plan.bad(plan.slab(r, lane))) { far = Math.max(0, r * ROW - s); break; }
  for (const t of plan.things) if (!t.hit && t.lane === lane && t.s > s - 1 && t.s - s < far) far = t.s - s;
  return far;
}

export class WheelBot {
  constructor(ride, level) {
    this.r = ride;
    this.k = SKILL[level];
    this.restart();
  }

  restart() {
    this.lane = null;
    this.steer = 0;
    this.wait = 0;
  }

  // others — [{ s, lat, speed }] соперники
  think(dt, others = []) {
    const { r, k } = this, P = r.plan, v = r.veh, here = P.laneOf(r.lat);
    if (this.lane === null) this.lane = here;
    if ((this.wait -= dt) <= 0) { // решение о полосе меняется не каждый кадр — как у человека
      this.wait = k.react * (0.7 + Math.random() * 0.6);
      let best = -Infinity, lane = this.lane;
      for (let l = 0; l < LANES; l++) {
        let far = clear(P, r.s + 1, l, k.see);
        // чтобы попасть в полосу, нужно проехать и через соседние
        for (let m = Math.min(l, here) + 1; m < Math.max(l, here); m++) far = Math.min(far, clear(P, r.s + 1, m, k.see) + 6);
        for (const o of others) if (P.laneOf(o.lat) === l && o.s > r.s && o.s - r.s < 16) far = Math.min(far, o.s - r.s + 4);
        const score = far - Math.abs(l - here) * 5 - Math.abs(l - 1.5) * 1.5 + (l === this.lane ? 4 : 0);
        if (score > best) { best = score; lane = l; }
      }
      this.lane = lane;
    }
    const q = P.at(r.s + Math.max(8, v.speed * 0.75), P.mid(this.lane));
    const want = clamp(wrapAngle(Math.atan2(q.x - v.x, q.z - v.z) - v.heading) * k.hand * (v.speed < -0.3 ? -1 : 1), -1, 1);
    this.steer = damp(this.steer, want, 9, dt);
    return this.steer;
  }
}

export class PedalBot {
  constructor(ride, level) {
    this.r = ride;
    this.k = SKILL[level];
    this.feet = { gas: 0, stop: 0, back: 0 };
    this.restart();
  }

  restart() {
    this.stuck = this.retreat = 0;
    this.wait = 0.2 + Math.random() * 0.4;
    this.want = 0;
  }

  think(dt) {
    const { r, k, feet } = this, P = r.plan, v = r.veh;
    if ((this.wait -= dt) <= 0) {
      this.wait = k.react * (0.6 + Math.random() * 0.5);
      let vmax = k.top;
      const grip = v.maxLat * k.corner, i0 = Math.floor(r.s / STEP);
      for (let j = 0; j < 14; j++) {
        const c = Math.abs(P.turn[Math.min(P.n - 1, i0 + j)]);
        if (c > 0.003) vmax = Math.min(vmax, Math.sqrt(grip / c + 6 * Math.max(0, j - 2) * STEP));
      }
      // дорога в своей полосе заканчивается — притормозить, чтобы рулевой успел перестроиться
      const off = Math.abs(r.lat - P.mid(P.laneOf(r.lat))) / LANE, far = clear(P, r.s + 2, P.laneOf(r.lat), k.see);
      if (far < k.see - 2) vmax = Math.min(vmax, Math.max(5, Math.sqrt(16 + far * (4.4 - off))));
      if (P.front > r.s - 28) vmax = Math.max(vmax, 9); // мост рушится прямо за нами
      if (r.s > P.finish) vmax = 0;
      this.want = vmax;
    }
    const e = this.want - v.speed;
    // упёрлись — сдаём назад
    this.stuck = this.want > 2 && Math.abs(v.speed) < 0.7 && this.retreat <= 0 ? this.stuck + dt : 0;
    if (this.stuck > 1.1) this.retreat = 1.5;
    this.retreat -= dt;
    const t = this.retreat > 0 ? [0, 0, 1] : this.want === 0 ? [0, 1, 0] : [e > 0.3 ? clamp(0.35 + e * 0.3, 0, 1) : 0, e < -1 ? clamp(-e * 0.3, 0.25, 1) : 0, 0];
    feet.gas = damp(feet.gas, t[0], 7, dt);
    feet.stop = damp(feet.stop, t[1], 9, dt);
    feet.back = damp(feet.back, t[2], 9, dt);
    return feet;
  }
}
