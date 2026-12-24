// Практические задания: генерация маршрута, навигатор, контрольные точки, события
import * as THREE from 'three';
import { offsetPolyline, polyLength, samplePolyline } from './map.js';
import { CarVisual } from './carModel.js';
import { wrapAngle, closestOnSeg, clamp } from '../core/utils.js';
import { sfx, siren } from '../core/audio.js';

// ---------- генерация маршрута ----------
function stepPts(e, dir) {
  return dir === 1 ? e.pts : e.pts.slice().reverse();
}

function evaluate(map, steps) {
  let signals = 0, crossings = 0, turns = 0, len = 0, lanesOk = 0;
  for (let i = 0; i < steps.length; i++) {
    const { e, dir } = steps[i];
    signals += e.stops.filter((ap) => ap.dir === dir).length;
    crossings += e.crossings.length;
    len += e.len;
    if (i > 0) {
      const a = stepPts(steps[i - 1].e, steps[i - 1].dir), b = stepPts(e, dir);
      const h0 = Math.atan2(a[a.length - 1][0] - a[a.length - 2][0], a[a.length - 1][1] - a[a.length - 2][1]);
      const h1 = Math.atan2(b[1][0] - b[0][0], b[1][1] - b[0][1]);
      if (Math.abs(wrapAngle(h1 - h0)) > 0.65) turns++;
    }
  }
  return { signals, crossings, turns, len };
}

export function generateRoute(map, opt = {}, rnd = Math.random) {
  const min = opt.min ?? 400, max = opt.max ?? 1000;
  const starts = map.edges.filter((e) => !e.minor && !e.covered && e.len > 35 && (!opt.minLanes || e.lanes >= opt.minLanes));
  let best = null, bestScore = -Infinity;
  for (let attempt = 0; attempt < 70; attempt++) {
    const e = starts[Math.floor(rnd() * starts.length)];
    if (!e) break;
    const dirs = [1, -1].filter((d) => map.allowed(e, d));
    if (!dirs.length) continue;
    const dir = dirs[Math.floor(rnd() * dirs.length)];
    const fromNode = dir === 1 ? e.b : e.a;
    const { dist, prev } = map.route(fromNode, { maxDist: max * 1.6, minorCost: opt.endService ? 1.2 : 6 });
    const cands = [];
    for (const [n, d] of dist) {
      if (d >= min * 0.8 && d <= max) {
        if (opt.endService) {
          const adj = map.adj.get(n) || [];
          if (!adj.some((a) => a.e.minor)) continue;
        }
        cands.push(n);
      }
    }
    for (let k = 0; k < Math.min(25, cands.length); k++) {
      const target = cands[Math.floor(rnd() * cands.length)];
      const steps = map.pathTo(prev, target);
      if (!steps.length || steps.some((s) => s.e === e)) continue;
      const f = evaluate(map, steps);
      let score = 0, ok = true;
      const need = (have, want, w = 10) => {
        if (!want) return;
        if (have < want) { ok = false; score -= (want - have) * w; } else score += Math.min(have - want, 3);
      };
      need(f.signals, opt.signals, 12);
      need(f.crossings, opt.crossings, 8);
      need(f.turns, opt.turns, 10);
      if (opt.minLanes) {
        const wide = steps.filter((s) => s.e.lanes >= opt.minLanes).reduce((a, s) => a + s.e.len, 0) / Math.max(1, f.len);
        if (wide < 0.6) { ok = false; score -= (0.6 - wide) * 40; } else score += wide * 3;
      }
      if (opt.endService && !steps[steps.length - 1].e.minor) {
        // добавим въезд во двор
        const last = steps[steps.length - 1];
        const endN = last.dir === 1 ? last.e.b : last.e.a;
        const minor = (map.adj.get(endN) || []).find((a) => a.e.minor && map.allowed(a.e, a.dir) && a.e.len > 15);
        if (minor) steps.push({ e: minor.e, dir: minor.dir });
        else { ok = false; score -= 20; }
      }
      // минимум мелких проездов в середине
      score -= steps.filter((s, i) => s.e.minor && i < steps.length - 1).length * 6;
      if (ok) score += 50;
      if (score > bestScore) {
        bestScore = score;
        best = { start: { e, dir }, steps, features: evaluate(map, steps), ok };
      }
    }
    if (best?.ok && attempt > 6) break;
  }
  return best;
}

export function routePolyline(map, route, startS) {
  const pts = [];
  const push = (arr) => {
    for (const p of arr) {
      const l = pts[pts.length - 1];
      if (!l || Math.hypot(l[0] - p[0], l[1] - p[1]) > 0.5) pts.push(p);
    }
  };
  const { e, dir } = route.start;
  const base = stepPts(e, dir);
  const cum = polyLength(base);
  const sStart = dir === 1 ? startS : e.len - startS;
  const off = e.ow === 0 ? e.w / 4 : 0;
  const shifted = offsetPolyline(base, off);
  const first = [];
  const p0 = samplePolyline(shifted, cum, sStart);
  first.push([p0.x, p0.z]);
  for (let i = 0; i < base.length; i++) if (cum[i] > sStart + 0.5) first.push(shifted[i]);
  push(first);
  for (const s of route.steps) {
    const b = stepPts(s.e, s.dir);
    push(offsetPolyline(b, s.e.ow === 0 ? s.e.w / 4 : 0));
  }
  return pts;
}

// текстура «шевронов» навигатора
let chevronTex = null;
function chevrons() {
  if (chevronTex) return chevronTex;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 128;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 64, 128);
  g.fillStyle = 'rgba(255,255,255,0.35)';
  g.fillRect(0, 0, 64, 128);
  g.fillStyle = '#fff';
  g.beginPath();
  g.moveTo(8, 70); g.lineTo(32, 40); g.lineTo(56, 70); g.lineTo(56, 88); g.lineTo(32, 58); g.lineTo(8, 88);
  g.closePath();
  g.fill();
  chevronTex = new THREE.CanvasTexture(c);
  chevronTex.wrapS = chevronTex.wrapT = THREE.RepeatWrapping;
  return chevronTex;
}

// ---------- задание ----------
export class Mission {
  constructor(spec, map, scene, session) {
    this.spec = spec;
    this.map = map;
    this.scene = scene;
    this.session = session;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.score = 100;
    this.violations = [];
    this.state = 'running';
    this.time = 0;
    this.prompt = null;
    this.events = {};
    this.checkIdx = 0;
    this.offRoute = 0;
    this.projS = 0;
    this.routeDist = 0;
    this.distToTarget = 0;
  }

  setup() {
    const map = this.map;
    const route = generateRoute(map, this.spec.route || {});
    if (!route) throw new Error('Не удалось построить маршрут');
    this.route = route;
    const { e, dir } = route.start;
    const startS = dir === 1 ? Math.min(e.len * 0.25, 20) : Math.max(e.len * 0.75, e.len - 20);
    this.startS = startS;
    this.buildPath(routePolyline(map, route, startS));
    // точка старта: у правого края
    const p = samplePolyline(e.pts, e.cum, startS);
    const fx = p.dx * dir, fz = p.dz * dir;
    const rx = -fz, rz = fx;
    const lateral = e.ow === 0 ? e.w / 2 - 1.3 : e.w / 2 - 1.3;
    return { x: p.x + rx * lateral, z: p.z + rz * lateral, heading: Math.atan2(fx, fz) };
  }

  buildPath(pts) {
    this.pts = pts;
    this.cum = polyLength(pts);
    this.len = this.cum[this.cum.length - 1];
    // чекпоинты
    this.checks = [];
    for (let s = 170; s < this.len - 60; s += 170) this.checks.push(s);
    this.checks.push(this.len);
    if (this.checkIdx >= this.checks.length) this.checkIdx = this.checks.length - 1;
    // лента навигатора
    if (this.ribbon) {
      this.group.remove(this.ribbon);
      this.ribbon.geometry.dispose();
    }
    const L = offsetPolyline(pts, -0.7), R = offsetPolyline(pts, 0.7);
    const pos = [], uv = [], idx = [];
    for (let i = 0; i < pts.length; i++) {
      pos.push(L[i][0], 0.075, L[i][1], R[i][0], 0.075, R[i][1]);
      const v = this.cum[i] / 2.2;
      uv.push(0, -v, 1, -v);
      if (i) {
        const a = (i - 1) * 2;
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); // нормаль вверх
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    if (!this.ribbonMat) {
      this.ribbonMat = new THREE.MeshBasicMaterial({
        map: chevrons(), color: new THREE.Color(0.3, 2.2, 1.2), transparent: true, opacity: 0.75, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -12,
      });
    }
    this.ribbon = new THREE.Mesh(g, this.ribbonMat);
    this.ribbon.renderOrder = 3;
    this.group.add(this.ribbon);
    // маркер
    if (!this.beacon) {
      const beamGeo = new THREE.CylinderGeometry(3.2, 3.2, 40, 32, 1, true);
      beamGeo.translate(0, 20, 0);
      this.beamMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.2, 1.6, 1.0), transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
      this.beacon = new THREE.Mesh(beamGeo, this.beamMat);
      const ring = new THREE.Mesh(new THREE.RingGeometry(2.6, 3.2, 40), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.4, 2.5, 1.5), transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.09;
      this.beacon.add(ring);
      this.ringMesh = ring;
      this.group.add(this.beacon);
    }
    this.placeBeacon();
    if (this.spec.events?.includes('parking')) this.setupParking();
  }

  placeBeacon() {
    const s = this.checks[this.checkIdx];
    const p = samplePolyline(this.pts, this.cum, s);
    this.beacon.position.set(p.x, 0, p.z);
    const last = this.checkIdx === this.checks.length - 1;
    const c = last ? new THREE.Color(2.4, 1.6, 0.2) : new THREE.Color(0.2, 1.6, 1.0);
    this.beamMat.color.copy(c);
    this.ringMesh.material.color.copy(c).multiplyScalar(1.4);
    this.beacon.visible = !(last && this.parking);
    this.target = { x: p.x, z: p.z, last };
  }

  setupParking() {
    if (this.parking) {
      this.group.remove(this.parking.mesh);
    }
    const last = this.route.steps[this.route.steps.length - 1];
    const e = last.e, dir = last.dir;
    const s = dir === 1 ? Math.max(6, e.len - (this.map.junctionR.get(e.b) || 0) - 14) : Math.min(e.len - 6, (this.map.junctionR.get(e.a) || 0) + 14);
    const p = samplePolyline(e.pts, e.cum, s);
    const fx = p.dx * dir, fz = p.dz * dir;
    const rx = -fz, rz = fx;
    const off = e.w / 2 - 1.25;
    const cx = p.x + rx * off, cz = p.z + rz * off;
    const g = new THREE.Group();
    const lineMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 2.2, 2.2), transparent: true, opacity: 0.95, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -12 });
    const L = 6, W = 2.5;
    const bars = [[0, L / 2, W + 0.15, 0.15], [0, -L / 2, W + 0.15, 0.15], [W / 2, 0, 0.15, L], [-W / 2, 0, 0.15, L]];
    for (const [x, z, w, d] of bars) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), lineMat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(x, 0.08, z);
      g.add(m);
    }
    const fill = new THREE.Mesh(new THREE.PlaneGeometry(W, L), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.2, 1.2, 2.2), transparent: true, opacity: 0.22, depthWrite: false }));
    fill.rotation.x = -Math.PI / 2;
    fill.position.y = 0.078;
    g.add(fill);
    this.parkFill = fill.material;
    g.position.set(cx, 0, cz);
    g.rotation.y = Math.atan2(fx, fz);
    this.group.add(g);
    this.parking = { mesh: g, x: cx, z: cz, heading: Math.atan2(fx, fz), L, W, hold: 0 };
    // последний чекпоинт = парковка
    const proj = this.project(cx, cz);
    this.checks[this.checks.length - 1] = proj.s;
  }

  project(x, z) {
    let best = { d: Infinity, s: 0 };
    for (let i = 0; i < this.pts.length - 1; i++) {
      const a = this.pts[i], b = this.pts[i + 1];
      const c = closestOnSeg(x, z, a[0], a[1], b[0], b[1]);
      if (c.d < best.d) best = { d: c.d, s: this.cum[i] + c.t * (this.cum[i + 1] - this.cum[i]), i };
    }
    return best;
  }

  addViolation(v) {
    if (this.state !== 'running') return;
    this.violations.push(v);
    this.score = Math.max(0, this.score - v.p);
    if (v.critical) this.fail(v.t);
  }

  fail(reason) {
    if (this.state !== 'running') return;
    this.state = 'failed';
    this.failReason = reason;
    siren(false);
  }

  finish() {
    if (this.state !== 'running') return;
    this.state = 'done';
    siren(false);
  }

  get progress() {
    return clamp(this.projS / this.len, 0, 1);
  }

  reroute(veh) {
    const map = this.map;
    const loc = map.locate(veh.x, veh.z, Math.sin(veh.heading), Math.cos(veh.heading), 30);
    if (!loc) return;
    const dir = map.allowed(loc.e, loc.dir) ? loc.dir : -loc.dir;
    const fromNode = dir === 1 ? loc.e.b : loc.e.a;
    const last = this.route.steps[this.route.steps.length - 1];
    const target = last.dir === 1 ? last.e.b : last.e.a;
    const { prev } = map.route(fromNode, { minorCost: 3 });
    const steps = map.pathTo(prev, target);
    if (!steps.length && fromNode !== target) return;
    this.route = { start: { e: loc.e, dir }, steps, features: this.route.features };
    const keepParking = !!this.parking;
    this.checkIdx = 0;
    this.buildPath(routePolyline(map, this.route, loc.s));
    if (keepParking) this.setupParking();
    this.session.hud.flash('Маршрут перестроен', 'info');
  }

  update(dt, veh, ctl, time) {
    if (this.state !== 'running') return;
    this.time += dt;
    this.ribbonMat.map.offset.y -= dt * 0.9;
    this.beacon.rotation.y += dt;
    const pr = this.project(veh.x, veh.z);
    this.projS = pr.s;
    this.routeDist = pr.d;
    // отклонение от маршрута
    if (pr.d > 35) {
      this.offRoute += dt;
      if (this.offRoute > 5) {
        this.offRoute = 0;
        this.reroute(veh);
      }
    } else this.offRoute = 0;
    // чекпоинты
    const t = this.target;
    const d = Math.hypot(t.x - veh.x, t.z - veh.z);
    this.distToTarget = Math.max(0, this.checks[this.checkIdx] - pr.s);
    if (!t.last && (d < 9 || pr.s > this.checks[this.checkIdx] + 5)) {
      this.checkIdx++;
      sfx.checkpoint();
      this.placeBeacon();
    } else if (t.last) {
      if (this.parking) this.updateParking(dt, veh, ctl);
      else if (d < 8) this.finish();
    }
    this.updateEvents(dt, veh, ctl, time);
  }

  updateParking(dt, veh, ctl) {
    const P = this.parking;
    const dx = veh.x - P.x, dz = veh.z - P.z;
    const fx = Math.sin(P.heading), fz = Math.cos(P.heading);
    const along = dx * fx + dz * fz, lat = dx * -fz + dz * fx;
    const ang = Math.abs(wrapAngle(veh.heading - P.heading));
    const inside = Math.abs(along) < P.L / 2 - veh.dims.L / 2 + 0.6 && Math.abs(lat) < P.W / 2 - veh.dims.W / 2 + 0.45 && (ang < 0.3 || ang > Math.PI - 0.3);
    this.parkFill.color.setRGB(inside ? 0.3 : 0.2, inside ? 2.0 : 1.2, inside ? 0.6 : 2.2);
    const near = Math.hypot(dx, dz) < 20;
    if (near) this.prompt = inside ? (Math.abs(veh.speed) < 0.3 ? (ctl.parkingBrake ? 'Отлично!' : 'Затяните стояночный тормоз (P)') : 'Остановитесь') : 'Заедьте в рамку парковки';
    if (inside && Math.abs(veh.speed) < 0.3 && ctl.parkingBrake) {
      P.hold += dt;
      if (P.hold > 1) {
        this.parkBonus = ang < 0.12 ? 10 : 5;
        this.prompt = null;
        this.finish();
      }
    } else P.hold = 0;
  }

  // ---------- события ----------
  updateEvents(dt, veh, ctl, time) {
    const ev = this.spec.events || [];
    const prog = this.progress;
    if (ev.includes('breakdown')) this.evBreakdown(dt, veh, ctl, prog);
    if (ev.includes('emergency')) this.evEmergency(dt, veh, ctl, prog, time);
    if (ev.includes('slowCar') && !this.events.slow && prog > 0.05) {
      this.events.slow = true;
      this.session.spawnSlowCars(this);
    }
    if (!ev.includes('breakdown') && !this.parking) this.prompt = null;
  }

  evBreakdown(dt, veh, ctl, prog) {
    const E = (this.events.bd ||= { stage: 0, t: 0 });
    if (E.stage === 0 && prog > 0.4 && veh.kmh > 15) {
      E.stage = 1;
      veh.engineOn = false;
      this.session.hud.flash('Двигатель заглох!', 'warn', 3);
      sfx.fail();
    } else if (E.stage === 1) {
      this.prompt = 'Двигатель заглох — плавно остановитесь у края и включите аварийку (X)';
      if (Math.abs(veh.speed) < 0.4) { E.stage = 2; E.t = 0; }
    } else if (E.stage === 2) {
      E.t += dt;
      this.prompt = ctl.hazard ? 'Выставьте знак аварийной остановки (T)' : 'Включите аварийную сигнализацию (X)';
      if (!ctl.hazard && E.t > 7 && !E.noHz) {
        E.noHz = true;
        this.session.rules.emit('noHazard', 999);
      }
      if (ctl.triangle) {
        E.stage = 3; E.t = 0;
        this.session.placeTriangle();
        this.session.hud.flash('Знак выставлен в 15 м позади', 'ok');
      } else if (E.t > 20 && !E.noTr) {
        E.noTr = true;
        this.session.rules.emit('noTriangle', 999);
      }
    } else if (E.stage === 3) {
      E.t += dt;
      this.prompt = `Ремонт… ${Math.max(0, Math.ceil(6 - E.t))} с`;
      if (E.t > 6) {
        E.stage = 4;
        veh.engineOn = true;
        this.session.removeTriangle();
        this.session.hud.flash('Двигатель заведён. Выключите аварийку и продолжайте', 'ok', 3);
      }
    } else if (E.stage === 4) {
      this.prompt = ctl.hazard ? 'Выключите аварийную сигнализацию (X)' : null;
      if (!ctl.hazard) E.stage = 5;
    } else this.prompt = null;
  }

  evEmergency(dt, veh, ctl, prog, time) {
    const E = (this.events.em ||= { stage: 0, block: 0 });
    if (E.stage === 0 && prog > 0.2) {
      E.stage = 1;
      E.s = Math.max(0, this.projS - 90);
      E.speed = 18;
      E.vis = new CarVisual('van', { ambulance: true, region: this.session.region });
      this.scene.add(E.vis.root);
      this.session.hud.flash('Сзади приближается скорая помощь!', 'warn', 3);
    }
    if (E.stage === 1) {
      const gap = this.projS - E.s;
      E.speed = gap > 25 ? 20 : Math.max(veh.kmh / 3.6 + 1.5, 8);
      E.s += E.speed * dt;
      const p = samplePolyline(this.pts, this.cum, Math.min(E.s, this.len));
      // объезжает ближе к центру, когда рядом с игроком
      const side = gap < 20 && gap > -15 ? -2.6 : 0;
      const x = p.x + -p.dz * side, z = p.z + p.dx * side;
      E.vis.root.position.set(x, 0, z);
      E.vis.root.rotation.y = Math.atan2(p.dx, p.dz);
      E.vis.update(dt, { speed: E.speed, steer: 0, brake: false, lights: 1, beacon: true, blink: false });
      this.session.traffic && (this.session.traffic.extraObstacles = [{ x, z, len: 5.4, speed: E.speed }]);
      const dist = Math.hypot(x - veh.x, z - veh.z);
      siren(true, clamp(0.25 - dist / 600, 0.02, 0.22));
      this.prompt = gap > 0 && gap < 45 ? 'Уступите дорогу скорой: снизьте скорость и прижмитесь вправо' : null;
      if (gap > 0 && gap < 22) {
        const loc = this.session.rules.loc;
        const right = loc ? loc.lat * loc.dir > loc.e.w / 2 - 2.6 || loc.e.ow !== 0 : true;
        const yielding = veh.kmh < 20 || right;
        E.block = yielding ? Math.max(0, E.block - dt) : E.block + dt;
        if (E.block > 4) {
          this.session.rules.emit('emergency', 15);
          E.block = 0;
        }
        if (yielding) E.yielded = true;
      }
      if (E.s > this.projS + 120 || E.s > this.len) {
        E.stage = 2;
        this.scene.remove(E.vis.root);
        E.vis.dispose();
        siren(false);
        this.prompt = null;
        if (this.session.traffic) this.session.traffic.extraObstacles = null;
        if (E.yielded) this.session.hud.flash('Вы пропустили скорую. Молодец!', 'ok');
      }
    }
  }

  result() {
    const timeLimit = this.len / 6 + 60;
    const timeBonus = this.state === 'done' && this.time < timeLimit ? 5 : 0;
    const finalScore = this.state === 'done' ? Math.min(100, this.score + timeBonus + (this.parkBonus || 0)) : 0;
    return {
      passed: this.state === 'done' && finalScore >= 60,
      state: this.state,
      score: finalScore,
      violations: this.violations,
      time: this.time,
      len: this.len,
      failReason: this.failReason,
    };
  }

  dispose() {
    this.scene.remove(this.group);
    const E = this.events.em;
    if (E?.vis && E.stage === 1) {
      this.scene.remove(E.vis.root);
      E.vis.dispose();
    }
    siren(false);
    this.group.traverse((o) => o.geometry?.dispose());
  }
}
