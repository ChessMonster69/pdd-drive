// Машина на двоих: один рулит, второй жмёт педали. Считает хозяин лобби. Ход спокойный, а не гоночный.
import { Vehicle } from './vehicle.js';
import { clamp } from '../core/utils.js';

export const FALL = 1.9; // сколько секунд машина падает, прежде чем её вернут на мост

// из гоночных характеристик — неспешные: около 100 км/ч предел, плавный разгон, мягкие тормоза
export const calmSpec = (s) => ({ ...s, maxSpeed: 88 + clamp(s.maxSpeed - 145, 0, 175) * 0.1, accel100: 9.5 + clamp(s.accel100, 3, 13) * 0.25, handling: 0.55 + s.handling * 0.3, brake: 0.25 + s.brake * 0.3, tail: 1.16, open: false });

export class Ride {
  constructor(spec, dims, plan) {
    this.plan = plan;
    this.veh = new Vehicle(calmSpec(spec), dims);
    this.input = { steer: 0, throttle: 0, brake: 0, handbrake: false };
  }

  place(s, lat) {
    const p = this.plan.at(s, lat), loc = this.plan.locate(p.x, p.z);
    this.veh.place(p.x, p.z, p.heading);
    this.hint = loc.i;
    this.s = s;
    this.lat = lat;
    this.sink = 0; // время с начала падения
  }

  start(s, lat) {
    this.place(s, lat);
    this.falls = 0;
    this.time = 0;
    this.result = null;
  }

  // wheel: −1…1 (влево плюс); feet: { gas, stop, back } 0…1. Возвращает { hit, event: 'fall' | 'back' | 'finish' | null }
  step(dt, wheel, feet, running, busy) {
    const v = this.veh, P = this.plan, i = this.input;
    if (running && !this.result) this.time += dt;
    if (this.sink) {
      this.sink += dt;
      v.x += v.vx * dt * 0.6;
      v.z += v.vz * dt * 0.6;
      if (this.sink < FALL) return { hit: 0, event: null };
      const to = P.spot(this.s, busy);
      this.place(to.s, to.lat);
      return { hit: 0, event: 'back' };
    }
    // задний ход включается только почти на месте; на ходу он лишь слегка притормаживает
    i.steer = running ? wheel : 0;
    i.throttle = running ? feet.gas : 0;
    const ahead = v.speed > 0.4;
    i.brake = running ? (ahead ? Math.max(feet.stop, feet.back * 0.35) : feet.stop > 0.1 ? 0 : feet.back * 0.8) : 0;
    i.handbrake = !running || (!ahead && feet.stop > 0.1);
    v.grip = 0.92;
    v.update(dt, i, P);
    let hit = Math.max(v.lastImpact, P.contain(v, this.hint));
    for (const t of P.knock(v, v.dims)) {
      v.vx *= t.soft;
      v.vz *= t.soft;
      hit = Math.max(hit, 3.5);
      (this.knocked ||= []).push(t);
    }
    const loc = P.locate(v.x, v.z, this.hint);
    this.hint = loc.i;
    this.s = loc.s;
    this.lat = loc.lat;
    if (!running) return { hit, event: null };
    const on = P.wheels(v, this.hint);
    if (on < 2) {
      this.sink = 0.001;
      this.falls++;
      return { hit, event: 'fall' };
    }
    if (on < 4) { // колесо повисло над провалом
      const k = Math.exp(-0.9 * dt);
      v.vx *= k;
      v.vz *= k;
    }
    if (!this.result && this.s >= P.finish) {
      this.result = { time: this.time, falls: this.falls };
      return { hit, event: 'finish' };
    }
    return { hit, event: null };
  }
}
