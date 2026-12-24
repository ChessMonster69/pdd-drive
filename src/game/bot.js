// Бот-гонщик: едет по маршруту, тормозит перед поворотами, объезжает соперников
import { clamp, damp, wrapAngle } from '../core/utils.js';
import { STEP } from './route.js';

// corner — доля от предела шин в поворотах, pace — доля от мощности машины соперника, nitro — как часто жмёт нитро
export const SKILL = {
  easy: { corner: 0.44, pace: 0.78, wobble: 1.2, nitro: 0 },
  normal: { corner: 0.56, pace: 0.9, wobble: 0.6, nitro: 0.25 },
  hard: { corner: 0.82, pace: 1.03, wobble: 0.2, nitro: 2 },
};

export class BotDriver {
  constructor(runner, skill, index) {
    this.r = runner;
    this.skill = SKILL[skill];
    this.home = [-2.2, 2.2, 0, -3.2, 3.2][index % 5];
    this.room = 4.4; // насколько можно уйти от центра дороги
    this.input = { steer: 0, throttle: 0, brake: 0, handbrake: false, lookback: false, nitro: false };
    this.restart();
  }

  restart() {
    this.lane = this.r.lat || 0;
    this.wait = 0.1 + Math.random() * 0.5; // реакция на старте
    this.stuck = 0;
    this.phase = Math.random() * 10;
  }

  // others: [{x, z, speed}]
  think(dt, others) {
    const { veh: v, level: T } = this.r, inp = this.input, sk = this.skill;
    inp.throttle = inp.brake = 0;
    if ((this.wait -= dt) > 0) return inp;
    this.phase += dt * 0.5;

    // самая медленная точка впереди с учётом тормозного пути
    let vmax = 120, straight = true;
    const grip = v.maxLat * sk.corner, stop = v.brakeDecel * v.grip * 0.62;
    for (let k = 0; k < 90; k++) {
      const c = Math.abs(T.turn[(this.r.hint + k) % T.n]);
      if (c > 0.002) vmax = Math.min(vmax, Math.sqrt(grip / c + 2 * stop * Math.max(0, k - 3) * STEP));
      if (k < 45 && c > 0.006) straight = false;
    }
    inp.nitro = straight && v.speed > 15 && Math.random() < sk.nitro * dt;

    // полоса: своя, а если впереди кто-то медленнее — объезд
    const fx = v.fx, fz = v.fz;
    let lane = this.home + Math.sin(this.phase) * sk.wobble;
    for (const o of others) {
      const dx = o.x - v.x, dz = o.z - v.z;
      const ahead = dx * fx + dz * fz, side = dx * -fz + dz * fx;
      if (ahead < 0 || ahead > 10 + v.speed * 0.7 || Math.abs(side) > 2.8) continue;
      lane = this.r.lat + side + (side > 0 ? -3.4 : 3.4);
      if (Math.abs(lane) > this.room) lane = this.r.lat + side + (side > 0 ? 3.4 : -3.4);
      if (ahead < 7 && Math.abs(side) < 1.8) vmax = Math.min(vmax, Math.max(4, o.speed + 1));
    }
    this.lane = damp(this.lane, clamp(lane, -this.room, this.room), 1.6, dt);

    const q = T.at(this.r.lastS + Math.max(8, v.speed * 0.55), this.lane);
    const err = wrapAngle(Math.atan2(q.x - v.x, q.z - v.z) - v.heading);
    inp.steer = clamp(err * 2.6, -1, 1);
    if (v.speed < vmax) inp.throttle = 1;
    else if (v.speed > vmax + 1) inp.brake = clamp((v.speed - vmax) / 5, 0.2, 1);

    // застрял — вернуть на дорогу
    this.stuck = v.speed < 1.5 || this.r.off > 0 ? this.stuck + dt : 0;
    if (this.stuck > 2.5) {
      this.stuck = 0;
      this.r.reset();
    }
    return inp;
  }
}
