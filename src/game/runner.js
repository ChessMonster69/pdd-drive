// Участник, которого считает этот компьютер: физика, круги, время. Используется и для игрока, и для ботов.
import { Vehicle } from './vehicle.js';

export const NITRO = { time: 2.2, wait: 8 }; // сколько секунд работает и сколько копится

export class Runner {
  constructor(spec, dims, level) {
    this.level = level;
    this.veh = new Vehicle(spec, dims);
  }

  place(s, lat) {
    const p = this.level.at(s, lat);
    this.veh.place(p.x, p.z, p.heading);
    this.veh.steer = 0;
    const loc = this.level.locate(p.x, p.z);
    this.hint = loc.i;
    this.lastS = loc.s;
    this.lat = loc.lat;
    this.progress = s;
    this.lap = 1;
    this.time = this.lapStart = this.off = 0;
    this.best = this.last = this.finish = null;
    this.nitro = 0; // сколько ещё работает
    this.charge = 0.4; // запас 0…1, включается при полном
    this.veh.boost = this.veh.draft = 0;
  }

  reset() {
    const p = this.level.at(this.lastS);
    this.veh.place(p.x, p.z, p.heading);
  }

  // воздушный мешок: едем вплотную за кем-то. others — [{x, z, heading, speed}]
  slipstream(dt, others) {
    const v = this.veh;
    let want = 0;
    if (v.speed > 22 && !this.finish) for (const o of others) {
      const dx = o.x - v.x, dz = o.z - v.z, ahead = dx * v.fx + dz * v.fz, side = Math.abs(dx * -v.fz + dz * v.fx);
      if (ahead > 3 && ahead < 26 && side < 1.7 && o.speed > 15) want = Math.max(want, 1 - ahead / 40);
    }
    v.draft += (want - v.draft) * Math.min(1, dt * 2.5);
  }

  // возвращает силу удара о стену
  drive(dt, input) {
    const v = this.veh, T = this.level;
    const surf = T.surface(T.locate(v.x, v.z, this.hint));
    v.grip = surf.grip;
    if (input.nitro && this.charge >= 1 && !this.finish) {
      this.nitro = NITRO.time;
      this.charge = 0;
    }
    if (this.nitro > 0) this.nitro -= dt;
    else this.charge = Math.min(1, this.charge + (dt / NITRO.wait) * (1 + this.veh.skid * 1.5 + this.veh.draft)); // занос и езда вплотную ускоряют накопление
    v.boost = this.nitro > 0 ? 1 : 0;
    v.update(dt, input, T.wallsNear && !T.wall ? T : null);
    if (surf.drag) {
      const k = Math.exp(-surf.drag * (Math.abs(v.speed) > 18 ? 1 : 0.2) * dt);
      v.vx *= k;
      v.vz *= k;
    }
    return T.contain(v, this.hint);
  }

  // положение на маршруте; возвращает 'lap' | 'finish' | null
  track(dt, laps, running) {
    const v = this.veh, T = this.level;
    if (running && !this.finish) this.time += dt;
    let loc = T.locate(v.x, v.z, this.hint);
    if (loc.d > 16) {
      this.off += dt; // свернули: круг не засчитывается, пока не вернёмся
      if (laps) return null;
      loc = T.locate(v.x, v.z); // покатушки — просто ищем ближайшее место
    } else this.off = 0;
    this.hint = loc.i;
    this.lat = loc.lat;
    let ds = loc.s - this.lastS;
    if (ds > T.length / 2) ds -= T.length;
    if (ds < -T.length / 2) ds += T.length;
    this.lastS = loc.s;
    this.progress += ds;
    if (!laps || !running || this.finish || this.progress < this.lap * T.length) return null;
    this.last = this.time - this.lapStart;
    this.lapStart = this.time;
    this.best = this.best === null ? this.last : Math.min(this.best, this.last);
    if (this.lap >= laps) {
      this.finish = { time: this.time, best: this.best };
      return 'finish';
    }
    this.lap++;
    return 'lap';
  }
}
