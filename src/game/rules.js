// Контроль соблюдения ПДД в реальном времени
import { SIGNAL_STATES as PH } from './signals.js';
import { wrapAngle } from '../core/utils.js';

export const VIOLATIONS = {
  speed: { t: 'Превышение скорости', c: 'п. 10.1–10.2', p: 10 },
  redLight: { t: 'Проезд на запрещающий сигнал светофора', c: 'п. 6.2, 6.13', p: 25 },
  wrongWay: { t: 'Движение во встречном направлении по дороге с односторонним движением', c: 'знак 5.5', p: 30 },
  doubleSolid: { t: 'Пересечение двойной сплошной линии', c: 'п. 9.1(1), разметка 1.3', p: 25 },
  solidLine: { t: 'Пересечение сплошной линии разметки', c: 'п. 9.1(1), разметка 1.1', p: 15 },
  oncoming: { t: 'Движение по полосе встречного движения', c: 'п. 9.1', p: 15 },
  sidewalk: { t: 'Движение по тротуару', c: 'п. 9.9', p: 15 },
  pedYield: { t: 'Не уступили дорогу пешеходу на переходе', c: 'п. 14.1', p: 25 },
  pedHit: { t: 'Наезд на пешехода', c: 'п. 10.1, 14.1', p: 100, critical: true },
  crash: { t: 'ДТП: наезд на препятствие', c: 'п. 10.1', p: 20 },
  crashCar: { t: 'ДТП: столкновение с транспортным средством', c: 'п. 9.10, 10.1', p: 30 },
  noSignal: { t: 'Не подан сигнал поворота', c: 'п. 8.1', p: 8 },
  noStartSignal: { t: 'Не подан сигнал при начале движения', c: 'п. 8.1', p: 8 },
  seatbelt: { t: 'Движение без ремня безопасности', c: 'п. 2.1.2', p: 10 },
  noLights: { t: 'Движение без фар в тёмное время суток', c: 'п. 19.1', p: 15 },
  highBeam: { t: 'Ослепление встречных водителей дальним светом', c: 'п. 19.2', p: 10 },
  priority: { t: 'Не уступили дорогу ТС на главной дороге', c: 'п. 13.9, знак 2.4', p: 25 },
  rightHand: { t: 'Не уступили дорогу ТС, приближающемуся справа', c: 'п. 13.11', p: 20 },
  stopCrosswalk: { t: 'Остановка на переходе или ближе 5 м перед ним', c: 'п. 12.4', p: 10 },
  emergency: { t: 'Не уступили дорогу спецтранспорту', c: 'п. 3.2', p: 25 },
  noHazard: { t: 'Не включена аварийная сигнализация при вынужденной остановке', c: 'п. 7.1', p: 15 },
  noTriangle: { t: 'Не выставлен знак аварийной остановки', c: 'п. 7.2', p: 10 },
};

export class Rules {
  constructor(map, lights, opts = {}) {
    this.map = map;
    this.lights = lights;
    this.opts = opts;
    this.cool = {};
    this.timers = {};
    this.loc = null;
    this.prevT = null;
    this.prevEdge = null;
    this.prevDir = 0;
    this.limit = 60;
    this.street = '';
    this.inJ = null;
    this.lastSignalL = -99;
    this.lastSignalR = -99;
    this.startedMoving = false;
    this.listeners = [];
    this.warnSpeed = false;
    this.onRoad = true;
    this.sigNodes = new Set();
    for (const e of map.edges) for (const ap of e.stops) this.sigNodes.add(ap.dir === 1 ? e.b : e.a);
  }

  on(fn) {
    this.listeners.push(fn);
  }

  emit(code, cooldown = 6, extra = {}) {
    const now = this.now;
    if (this.cool[code] && now < this.cool[code]) return;
    this.cool[code] = now + cooldown;
    const v = { code, ...VIOLATIONS[code], time: now, ...extra };
    for (const fn of this.listeners) fn(v);
  }

  timer(name, cond, dt) {
    this.timers[name] = cond ? (this.timers[name] || 0) + dt : 0;
    return this.timers[name];
  }

  update(dt, ctx) {
    const { veh, ctl, traffic, peds, time } = ctx;
    this.now = time;
    const fx = Math.sin(veh.heading), fz = Math.cos(veh.heading);
    const spd = veh.speed;
    const moving = Math.abs(spd) > 1.2;
    if (ctl.turnL || ctl.hazard) this.lastSignalL = time;
    if (ctl.turnR || ctl.hazard) this.lastSignalR = time;

    const loc = this.map.locate(veh.x, veh.z, fx, fz, 16, this.prevEdge);
    this.loc = loc;
    const onRoad = !!loc && loc.dist < loc.e.w / 2 + 0.9;
    this.onRoad = onRoad;
    if (loc && onRoad) {
      this.limit = loc.e.ms;
      this.street = loc.e.name || this.street;
    } else if (!loc) {
      this.limit = 20; // дворы
    }

    // ремень
    if (this.opts.seatbelt !== false && !ctl.seatbelt && spd > 2) this.emit('seatbelt', 25);

    // начало движения
    if (!this.startedMoving && Math.abs(spd) > 1) {
      this.startedMoving = true;
      if (this.opts.startSignal && time - this.lastSignalL > 3) this.emit('noStartSignal', 30);
    }

    // скорость
    const kmh = veh.kmh;
    const tol = this.opts.strictSpeed ? 5 : 10;
    this.warnSpeed = kmh > this.limit + 1;
    if (this.timer('speed', kmh > this.limit + tol, dt) > 1.6) this.emit('speed', 8, { detail: `${Math.round(kmh)} км/ч при ограничении ${this.limit}` });

    // фары ночью
    if (this.opts.night && this.timer('lights', ctl.lights === 0 && spd > 2, dt) > 3) this.emit('noLights', 15);

    // дальний свет при встречных
    if (ctl.lights === 2 && traffic) {
      let oncoming = false;
      for (const c of traffic.cars) {
        const dx = c.x - veh.x, dz = c.z - veh.z;
        const d = Math.hypot(dx, dz);
        if (d > 150 || d < 3) continue;
        const ahead = (dx * fx + dz * fz) / d;
        const cfx = Math.sin(c.heading), cfz = Math.cos(c.heading);
        if (ahead > 0.85 && cfx * fx + cfz * fz < -0.7) { oncoming = true; break; }
      }
      if (this.timer('hb', oncoming, dt) > 1.5) this.emit('highBeam', 10);
    } else this.timer('hb', false, dt);

    if (!loc) {
      this.prevEdge = null;
      this.prevT = null;
      this.updateJunction(null, veh, ctl, traffic, time);
      return;
    }
    const e = loc.e;
    // направление движения относительно ребра
    const velDir = veh.vx * loc.dx + veh.vz * loc.dz;
    const dir = Math.abs(velDir) > 0.3 ? Math.sign(velDir) : loc.dir;
    const t = dir === 1 ? loc.s : e.len - loc.s; // координата по ходу движения
    const reversing = spd < -0.3;

    if (onRoad && !reversing && moving) {
      // одностороннее
      const wrong = e.ow !== 0 && dir !== e.ow;
      if (this.timer('wrong', wrong && !e.minor, dt) > 1.0) this.emit('wrongWay', 8);

      // встречная полоса
      const latT = loc.lat * dir;
      const nearJ = this.nearJunction(e, loc.s, 3);
      if (e.ow === 0 && !e.minor && e.lanes >= 2 && !nearJ) {
        const onOnc = latT < -0.7;
        const nearJsolid = this.nearJunction(e, loc.s, 12 + 1);
        if (onOnc && this.prevLatT !== undefined && this.prevLatT >= -0.7 && this.prevEdge === e) {
          if (e.lanes >= 4) this.emit('doubleSolid', 6);
          else if (nearJsolid) this.emit('solidLine', 6);
        }
        if (this.timer('onc', onOnc, dt) > (e.lanes >= 4 ? 1.5 : 6)) this.emit('oncoming', 10);
      } else this.timer('onc', false, dt);
      this.prevLatT = latT;
    } else this.timer('wrong', false, dt);

    // тротуар
    if (loc && !e.minor) {
      const sw = e.rank >= 4 ? 3.2 : e.rank >= 2 ? 2.4 : 1.6;
      const onWalk = loc.dist > e.w / 2 + 1.0 && loc.dist < e.w / 2 + sw + 0.3 && Math.abs(spd) > 1.5;
      if (this.timer('walk', onWalk, dt) > 1.5) this.emit('sidewalk', 10);
    }

    // пересечение стоп-линий и переходов
    if (this.prevEdge === e && this.prevDir === dir && this.prevT !== null && !reversing) {
      const t0 = this.prevT, t1 = t;
      if (t1 > t0) {
        for (const ap of e.stops) {
          if (ap.dir !== dir) continue;
          const ts = dir === 1 ? ap.s : e.len - ap.s;
          if (t0 < ts && t1 >= ts) {
            const st = this.lights.apState(ap);
            if (st === PH.RED || st === PH.RY) this.emit('redLight', 4);
          }
        }
        for (const cw of e.crossings) {
          const ts = dir === 1 ? cw.s : e.len - cw.s;
          if (t0 < ts - 2 && t1 >= ts - 2) {
            // мешаем только тому, кто ещё не прошёл мимо нас; ушедшему на другую сторону — уже нет
            const busy = cw.peds.some((p) => p.onRoad && (loc.lat - p.across) * Math.sign(p.target - p.across) > -1.8);
            if (busy) this.emit('pedYield', 5);
          }
        }
      }
    }

    // остановка на переходе
    if (Math.abs(spd) > 2) this.moved = true; // на старте машину могли поставить рядом с переходом — это не нарушение
    if (this.moved && Math.abs(spd) < 0.4 && onRoad) {
      let near = false;
      for (const cw of e.crossings) {
        if (cw.signal) continue;
        const ts = dir === 1 ? cw.s : e.len - cw.s;
        if (t > ts - 7 && t < ts + 3) near = true;
      }
      const blocked = traffic?.cars.some((c) => Math.hypot(c.x - veh.x, c.z - veh.z) < 9);
      if (this.timer('stopcw', near && !blocked, dt) > 4) this.emit('stopCrosswalk', 20);
    } else this.timer('stopcw', false, dt);

    this.prevEdge = e;
    this.prevDir = dir;
    this.prevT = t;
    this.updateJunction(loc, veh, ctl, traffic, time);
  }

  nearJunction(e, s, extra) {
    const ra = this.map.junctionR.get(e.a), rb = this.map.junctionR.get(e.b);
    return (ra && s < ra + extra) || (rb && e.len - s < rb + extra);
  }

  // проезд перекрёстков: поворотники и приоритет
  updateJunction(loc, veh, ctl, traffic, time) {
    let node = null;
    if (loc) {
      for (const n of [loc.e.a, loc.e.b]) {
        const R = this.map.junctionR.get(n);
        if (!R) continue;
        const p = this.map.nodes[n];
        if (Math.hypot(p[0] - veh.x, p[1] - veh.z) < R + 1) node = n;
      }
    } else if (this.inJ) node = this.inJ.node;
    if (node !== null && !this.inJ) {
      this.inJ = {
        node, heading: veh.heading, time,
        fromEdge: this.prevEdge, fromDir: this.prevDir,
      };
      this.checkPriority(node, veh, traffic);
    } else if (this.inJ && node !== this.inJ.node) {
      const j = this.inJ;
      this.inJ = node !== null ? { node, heading: veh.heading, time, fromEdge: this.prevEdge, fromDir: this.prevDir } : null;
      const turn = wrapAngle(veh.heading - j.heading);
      if (Math.abs(veh.speed) > 1 && this.map.degree(j.node) >= 3 && j.fromEdge && !j.fromEdge.minor) {
        if (turn > 0.65 && this.lastSignalL < j.time - 5) this.emit('noSignal', 4, { detail: 'Поворот налево без левого указателя' });
        if (turn < -0.65 && this.lastSignalR < j.time - 5) this.emit('noSignal', 4, { detail: 'Поворот направо без правого указателя' });
        if (turn > 0.65 && this.lastSignalL >= j.time - 5) this.goodTurns = (this.goodTurns || 0) + 1;
        if (turn < -0.65 && this.lastSignalR >= j.time - 5) this.goodTurns = (this.goodTurns || 0) + 1;
      }
    }
  }

  checkPriority(node, veh, traffic) {
    if (!traffic || this.sigNodes.has(node)) return;
    const from = this.prevEdge;
    if (!from || from.minor) return;
    const apDir = this.prevDir;
    const sign = from.priority?.[apDir];
    const list = traffic.approachingNode(node, 3.2);
    if (!list.length) return;
    const fx = Math.sin(veh.heading), fz = Math.cos(veh.heading);
    const p = this.map.nodes[node];
    for (const a of list) {
      if (a.e === from) continue;
      if (sign === '2.4' && a.rank > from.rank) {
        this.emit('priority', 6);
        return;
      }
      if (this.opts.checkPriority && !sign && a.rank === from.rank && !a.inside) {
        // справа?
        const dx = a.car.x - p[0], dz = a.car.z - p[1];
        const rightSide = dx * -fz + dz * fx;
        const ahead = dx * fx + dz * fz;
        if (rightSide > 3 && Math.abs(ahead) < rightSide * 1.2) {
          this.emit('rightHand', 6);
          return;
        }
      }
    }
  }
}
