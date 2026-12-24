// Физика автомобиля: велосипедная модель с уводом шин, переносом веса, мощностью двигателя и заносом.
// На малой скорости плавно переходит в кинематическую (парковка, развороты).
import { clamp, damp, lerp, smoothstep, closestOnSeg } from '../core/utils.js';

const G = 9.81;
const H = 1 / 240; // шаг интегрирования
const PEAK = 0.13; // угол увода, при котором шина держит лучше всего (рад)
// боковая сила шины в долях от сцепления: растёт до PEAK, потом плавно падает
const tyre = (a) => Math.sin(1.45 * Math.atan((a / PEAK) * 1.9));

export class Vehicle {
  constructor(spec, dims) {
    this.spec = spec;
    this.dims = dims;
    this.x = 0;
    this.z = 0;
    this.heading = 0; // forward = (sin h, cos h), влево — плюс
    this.vx = 0;
    this.vz = 0;
    this.speed = 0; // продольная скорость, м/с
    this.lat = 0; // боковая, вправо — плюс
    this.steer = 0;
    this.yawRate = 0;
    this.rpm = 900;
    this.gear = 1;
    this.braking = false;
    this.reversing = false;
    this.skid = 0;
    this.pitch = 0;
    this.roll = 0;
    this.engineOn = true;
    this.parkingBrake = false;
    this.grip = 1;
    this.boost = 0; // нитро 0…1
    this.draft = 0; // езда в воздушном мешке за соперником 0…1
    this.lastImpact = 0;
    this.impactNormal = null;
    this.acc = 0;
    this.shift = 0;
    // мощность на килограмм — из разгона до сотни, сопротивление воздуха — из максимальной скорости
    this.maxSpeed = spec.maxSpeed / 3.6;
    this.power = 480 / spec.accel100;
    this.launch = this.power / 12.5;
    this.drag = this.power / this.maxSpeed ** 3;
    this.brakeDecel = 7.5 + spec.brake * 3.5;
    this.mu = 0.92 + spec.handling * 0.28;
    this.downforce = (spec.open ? 0.6 : 0.15) / 4900;
    this.wheelBase = dims.wb;
    this.radius = dims.W * 0.5;
    this.inertia = (dims.L * dims.L) / 10;
    const m = Math.max(150, spec.maxSpeed);
    this.gears = [0, 0.14, 0.26, 0.4, 0.56, 0.76, 9].map((k) => k * m);
  }

  get fx() { return Math.sin(this.heading); }
  get fz() { return Math.cos(this.heading); }
  get kmh() { return Math.abs(this.speed) * 3.6; }
  // предел бокового ускорения на текущей скорости
  get maxLat() { return this.grip * this.mu * G * (1 + this.downforce * this.speed * this.speed); }

  place(x, z, heading) {
    this.x = x;
    this.z = z;
    this.heading = heading;
    this.vx = this.vz = 0;
    this.speed = this.lat = this.yawRate = this.acc = this.steer = this.skid = 0;
  }

  update(dt, inp, map) {
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    let vf = this.vx * fx + this.vz * fz;
    let vl = this.vx * fz - this.vz * fx; // влево
    let r = this.yawRate;
    const v0 = vf;
    const throttle = this.engineOn ? inp.throttle : 0, brake = inp.brake, hand = inp.handbrake;
    const L = this.wheelBase, l = L / 2;

    // руль: чем быстрее едем, тем меньше угол — ровно столько, сколько шины способны отработать
    const speed = Math.hypot(vf, vl), top = this.maxLat;
    const limit = clamp(Math.atan((L * top) / Math.max(4, speed * speed)) + PEAK * 0.85, 0.05, 0.6);
    let target = inp.steer * limit;
    // подруливание в сторону заноса, как делает водитель
    const beta = vf > 6 ? Math.atan2(vl, vf) : 0;
    if (Math.abs(beta) > 0.05) target += clamp(beta - Math.sign(beta) * 0.05, -0.45, 0.45) * 0.75;
    this.steer = damp(this.steer, clamp(target, -0.62, 0.62), 11, dt);

    this.braking = this.reversing = false;
    this.shift = Math.max(0, this.shift - dt);
    let slide = 0;
    const n = Math.max(1, Math.ceil(dt / H)), h = dt / n;
    for (let i = 0; i < n; i++) {
      const a = Math.abs(vf);
      // газ, тормоз, задний ход
      let ax = 0;
      if (throttle > 0.02) {
        if (vf < -0.3) {
          ax += this.brakeDecel * throttle * this.grip;
          this.braking = true;
        } else {
          const pull = Math.min(this.launch, this.power / Math.max(a, 1)) * throttle * (this.shift > 0 ? 0.35 : 1);
          ax += Math.min(pull, top * 0.95) * (this.parkingBrake ? 0.15 : 1);
        }
      } else ax -= Math.sign(vf) * Math.min(a / h, 0.35 + 0.018 * a); // торможение двигателем
      ax += this.boost * 7;
      if (brake > 0.02) {
        if (vf > 0.3) {
          ax -= Math.min(this.brakeDecel * brake * this.grip * (1 + this.downforce * a * a), top);
          this.braking = true;
        } else if (this.engineOn) {
          if (vf > -5.5) ax -= 3.2 * brake;
          this.reversing = true;
        }
      }
      if (hand) {
        ax -= Math.sign(vf) * Math.min(a / h, 4.2 * this.grip);
        this.braking = true;
      }
      ax -= Math.sign(vf) * Math.min(a / h, 0.12 + this.drag * a * a * (1 - 0.4 * this.draft));
      ax += this.draft * 0.8;

      // перенос веса и сцепление осей: газ и тормоз отнимают часть бокового сцепления
      const shiftG = clamp((ax * 0.2) / G, -0.22, 0.22);
      const used = clamp(Math.abs(ax) / (top + 0.01), 0, 1);
      const side = Math.sqrt(Math.max(0.2, 1 - used * used * 0.8));
      const front = top * (0.5 - shiftG) * side;
      const rear = top * (0.5 + shiftG) * side * (hand ? 0.42 : this.spec.tail || 1.05);
      const va = Math.max(a, 1.5), dir = vf < 0 ? -1 : 1;
      const af = this.steer * dir - Math.atan2(vl + r * l, va);
      const ar = -Math.atan2(vl - r * l, va);
      const Ff = front * tyre(af), Fr = rear * tyre(ar);
      slide = Math.max(Math.abs(ar), Math.abs(af) * 0.8);
      const cos = Math.cos(this.steer);
      const nvf = vf + (ax - Ff * Math.sin(this.steer) * dir + r * vl) * h;
      vl += (Ff * cos + Fr - r * vf) * h;
      r += ((l * (Ff * cos - Fr)) / this.inertia) * h;
      // стабилизация: мягко возвращает вращение к тому, что задаёт руль
      const want = clamp((vf * Math.tan(this.steer)) / L, -top / va, top / va);
      r += (want - r) * (hand ? 0.6 : 3.2) * h;
      vf = Math.sign(nvf) !== Math.sign(vf) && vf !== 0 && throttle < 0.05 && !this.reversing ? 0 : nvf;

      // малая скорость — без скольжения
      const k = vf < 0 ? smoothstep(6, 9, -vf) : smoothstep(2.5, 6, vf);
      if (k < 1) {
        const kin = (vf * Math.tan(this.steer)) / L;
        r = lerp(kin, r, k);
        vl = lerp(0, vl, k);
      }
      this.heading += r * h;
    }
    if (this.parkingBrake && Math.abs(vf) < 2) vf = damp(vf, 0, 8, dt);
    if (Math.abs(vf) < 0.05 && throttle < 0.05 && brake < 0.05) vf = 0;
    this.yawRate = r;
    const fast = smoothstep(4, 8, Math.abs(vf));
    this.skid = clamp((slide - PEAK * 1.15) / 0.18, 0, 1) * fast;
    if (this.braking && brake > 0.9 && speed > 14) this.skid = Math.max(this.skid, 0.35);

    const nfx = Math.sin(this.heading), nfz = Math.cos(this.heading);
    this.vx = nfx * vf + nfz * vl;
    this.vz = nfz * vf - nfx * vl;

    // перемещение подшагами + столкновения
    const steps = Math.max(1, Math.ceil((Math.hypot(this.vx, this.vz) * dt) / 0.4));
    this.lastImpact = 0;
    for (let i = 0; i < steps; i++) {
      this.x += (this.vx * dt) / steps;
      this.z += (this.vz * dt) / steps;
      if (map) this.collideWalls(map);
    }
    this.clampBounds(map);
    this.speed = this.vx * nfx + this.vz * nfz;
    this.lat = this.vz * nfx - this.vx * nfz;

    // крен и клевки кузова
    this.acc = damp(this.acc, (vf - v0) / Math.max(dt, 1e-3), 10, dt);
    this.pitch = damp(this.pitch, clamp(-this.acc * 0.0045, -0.06, 0.06), 7, dt);
    this.roll = damp(this.roll, clamp(this.yawRate * this.speed * 0.0045, -0.075, 0.075), 6, dt);

    // автомат: на переключении тяга на миг пропадает
    const kmh = Math.abs(this.speed) * 3.6, gs = this.gears;
    let g = typeof this.gear === 'number' ? this.gear : 1;
    if (g < 6 && kmh > gs[g]) {
      g++;
      this.shift = 0.14;
    } else if (g > 1 && kmh < gs[g - 1] * 0.86) g--;
    this.gear = this.reversing && this.speed < 0.5 ? 'R' : g;
    const lo = gs[g - 1] * 0.7, hi = g === 6 ? this.spec.maxSpeed : gs[g];
    const frac = clamp((kmh - lo) / Math.max(1, hi - lo), 0, 1);
    const wantRpm = this.engineOn ? 900 + frac * 5600 + throttle * 500 + this.boost * 400 + this.skid * throttle * 600 : 0;
    this.rpm = damp(this.rpm, wantRpm, 11, dt);
  }

  // Удар в точке на расстоянии o от центра вдоль кузова. (nx, nz) — нормаль от препятствия, (ox, oz) — его скорость.
  hit(nx, nz, o, ox = 0, oz = 0, share = 1) {
    const fx = this.fx, fz = this.fz;
    const px = this.vx + this.yawRate * o * fz - ox, pz = this.vz - this.yawRate * o * fx - oz;
    const vn = px * nx + pz * nz;
    if (vn >= 0) return 0;
    const arm = o * (nx * fz - nz * fx);
    const j = (-vn * 1.2 * share) / (1 + (arm * arm) / this.inertia);
    this.vx += nx * j;
    this.vz += nz * j;
    this.yawRate = clamp(this.yawRate + ((arm * j) / this.inertia) * 0.55, -2.5, 2.5);
    // трение о препятствие
    const tx = -nz, tz = nx, vt = px * tx + pz * tz;
    const f = -Math.sign(vt) * Math.min(Math.abs(vt), 0.22 * j);
    this.vx += tx * f;
    this.vz += tz * f;
    this.impactNormal = [nx, nz];
    return -vn;
  }

  // Машина ≈ 3 окружности вдоль продольной оси
  collideWalls(map) {
    const r = this.dims.W * 0.5, e = this.dims.L * 0.5 - r;
    const fx = this.fx, fz = this.fz;
    const walls = map.wallsNear(this.x, this.z, this.dims.L);
    for (const o of [e, 0, -e]) {
      for (const w of walls) {
        const cx = this.x + fx * o, cz = this.z + fz * o;
        const c = closestOnSeg(cx, cz, w.ax, w.az, w.bx, w.bz);
        if (c.d >= r || c.d < 1e-4) continue;
        const nx = (cx - c.x) / c.d, nz = (cz - c.z) / c.d;
        this.x += nx * (r - c.d);
        this.z += nz * (r - c.d);
        this.lastImpact = Math.max(this.lastImpact, this.hit(nx, nz, o));
      }
    }
  }

  clampBounds(map) {
    if (!map) return;
    const b = map.bounds, m = 6;
    const edge = (over, nx, nz) => {
      if (over <= 0) return;
      this.x += nx * over;
      this.z += nz * over;
      this.lastImpact = Math.max(this.lastImpact, this.hit(nx, nz, 0));
    };
    edge(b.minX + m - this.x, 1, 0);
    edge(this.x - b.maxX + m, -1, 0);
    edge(b.minZ + m - this.z, 0, 1);
    edge(this.z - b.maxZ + m, 0, -1);
  }

  // столкновение с другим ТС (круги), возвращает силу удара
  collideCar(ox, oz, ofx, ofz, oL, oW, ovx = 0, ovz = 0) {
    const r1 = this.dims.W * 0.52, r2 = oW * 0.52;
    const e1 = this.dims.L * 0.5 - r1, e2 = oL * 0.5 - r2;
    const fx = this.fx, fz = this.fz;
    let hit = 0;
    for (const p of [e1, 0, -e1]) {
      for (const q of [e2, 0, -e2]) {
        const dx = this.x + fx * p - ox - ofx * q, dz = this.z + fz * p - oz - ofz * q;
        const d = Math.hypot(dx, dz);
        if (d >= r1 + r2 || d < 1e-4) continue;
        const nx = dx / d, nz = dz / d, push = (r1 + r2 - d) * 0.6;
        this.x += nx * push;
        this.z += nz * push;
        hit = Math.max(hit, this.hit(nx, nz, p, ovx, ovz, 0.6));
      }
    }
    return hit;
  }
}
