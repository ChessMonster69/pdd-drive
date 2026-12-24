// Светофорные объекты: стоп-линии, фазы, 3D-светофоры
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { samplePolyline } from './map.js';
import { mulberry32 } from '../core/utils.js';

const PH = { GREEN: 'green', BLINK: 'greenBlink', YELLOW: 'yellow', RED: 'red', RY: 'redYellow' };
export const SIGNAL_STATES = PH;

const T_GREEN = 16, T_BLINK = 3, T_YELLOW = 3, T_ALLRED = 1.5, T_RY = 1.5;

export class TrafficLights {
  constructor(map) {
    this.map = map;
    this.ctrls = [];
    this.approaches = [];
    this.build();
  }

  build() {
    const map = this.map;
    const byNode = new Map();
    for (const e of map.edges) {
      e.ids.forEach((id, k) => {
        if (!byNode.has(id)) byNode.set(id, []);
        byNode.get(id).push({ e, k });
      });
    }
    const raw = [];
    const addAp = (e, dir, s) => {
      if (e.minor || !map.allowed(e, dir)) return;
      s = Math.max(1, Math.min(e.len - 1, s));
      if (raw.some((r) => r.e === e && r.dir === dir && Math.abs(r.s - s) < 25)) return;
      raw.push({ e, dir, s });
    };
    for (const node of map.data.signals) {
      const deg = map.degree(node);
      if (deg >= 3) {
        const R = map.junctionR.get(node) || 6;
        for (const { e, dir } of map.adj.get(node)) {
          // dir=1: ребро начинается в узле → подъезд к узлу идёт в направлении -1
          if (dir === 1) addAp(e, -1, Math.min(e.len * 0.5, R + 1.5));
          else addAp(e, 1, Math.max(e.len * 0.5, e.len - R - 1.5));
        }
        continue;
      }
      const list = byNode.get(node) || [];
      for (const { e, k } of list) {
        if (e.minor) continue;
        const s0 = e.cum[k];
        const jb = map.degree(e.b) >= 3 ? e.len - s0 : Infinity;
        const ja = map.degree(e.a) >= 3 ? s0 : Infinity;
        if (jb < 45 || ja < 45) {
          if (jb <= ja) {
            const R = map.junctionR.get(e.b) || 6;
            addAp(e, 1, Math.min(s0, e.len - R - 1.5));
          } else {
            const R = map.junctionR.get(e.a) || 6;
            addAp(e, -1, Math.max(s0, R + 1.5));
          }
        } else {
          addAp(e, 1, s0 - 3.5);
          addAp(e, -1, s0 + 3.5);
        }
      }
    }

    // позиции и направления
    for (const ap of raw) {
      const sp = samplePolyline(ap.e.pts, ap.e.cum, ap.s);
      ap.x = sp.x;
      ap.z = sp.z;
      ap.fx = sp.dx * ap.dir;
      ap.fz = sp.dz * ap.dir;
    }
    // кластеризация в светофорные объекты
    const parent = raw.map((_, i) => i);
    const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    for (let i = 0; i < raw.length; i++) {
      for (let j = i + 1; j < raw.length; j++) {
        if (Math.hypot(raw[i].x - raw[j].x, raw[i].z - raw[j].z) < 42) parent[find(i)] = find(j);
      }
    }
    const groups = new Map();
    raw.forEach((ap, i) => {
      const r = find(i);
      if (!groups.has(r)) groups.set(r, []);
      groups.get(r).push(ap);
    });
    const rnd = mulberry32(42);
    for (const list of groups.values()) {
      const ctrl = { id: this.ctrls.length, aps: list, offset: rnd() * 40, ped: false, x: 0, z: 0 };
      const ref = Math.atan2(list[0].fz, list[0].fx);
      let hasB = false;
      for (const ap of list) {
        let d = Math.abs(Math.atan2(ap.fz, ap.fx) - ref) % Math.PI;
        if (d > Math.PI / 2) d = Math.PI - d;
        ap.group = d < Math.PI / 4 ? 0 : 1;
        if (ap.group) hasB = true;
        ap.ctrl = ctrl;
        ctrl.x += ap.x / list.length;
        ctrl.z += ap.z / list.length;
        ap.e.stops.push(ap);
        this.approaches.push(ap);
      }
      ctrl.ped = !hasB; // только пешеходная фаза
      this.ctrls.push(ctrl);
    }
    for (const e of map.edges) e.stops.sort((a, b) => a.s - b.s);

    // связываем пешеходные переходы со светофорами
    for (const cw of map.crosswalks) {
      let best = null, bd = 30;
      for (const ap of cw.e.stops) {
        const d = Math.abs(ap.s - cw.s);
        if (d < bd) { bd = d; best = ap; }
      }
      if (best) {
        cw.ctrl = best.ctrl;
        cw.group = best.group;
        cw.signal = true;
      }
    }
    this.time = 0;
  }

  // Фаза для группы направлений
  state(ctrl, group) {
    const greenB = ctrl.ped ? 11 : T_GREEN;
    const cyc = [
      [0, T_GREEN], [0, T_BLINK], [0, T_YELLOW], [-1, T_ALLRED], [1, T_RY],
      [1, greenB], [1, T_BLINK], [1, T_YELLOW], [-1, T_ALLRED], [0, T_RY],
    ];
    const total = cyc.reduce((a, c) => a + c[1], 0);
    let t = (this.time + ctrl.offset) % total;
    for (let i = 0; i < cyc.length; i++) {
      const [g, d] = cyc[i];
      if (t < d) {
        const kind = i % 5; // 0 green 1 blink 2 yellow 3 allred 4 ry
        if (g !== group) return PH.RED;
        return [PH.GREEN, PH.BLINK, PH.YELLOW, PH.RED, PH.RY][kind];
      }
      t -= d;
    }
    return PH.RED;
  }

  // Состояние подхода для водителя
  apState(ap) {
    return this.state(ap.ctrl, ap.group);
  }

  // Можно ли пешеходам переходить по переходу (дорога перекрыта)
  // need — столько секунд дорога ещё должна оставаться перекрытой
  pedGreen(cw, need = 0) {
    if (!cw.ctrl) return true;
    const now = this.state(cw.ctrl, cw.group) === PH.RED;
    if (!now || !need) return now;
    this.time += need;
    const later = this.state(cw.ctrl, cw.group) === PH.RED;
    this.time -= need;
    return later;
  }

  update(dt) {
    this.time += dt;
  }
}

// ---------- 3D ----------
export class TrafficLightsView {
  constructor(lights, scene, { shadows }) {
    this.lights = lights;
    const map = lights.map;
    const metal = new THREE.MeshStandardMaterial({ color: 0x2b2f33, roughness: 0.55, metalness: 0.6 });
    const geos = [];
    const heads = [];
    for (const ap of lights.approaches) {
      const rx = -ap.fz, rz = ap.fx; // вправо по ходу
      const half = ap.e.w / 2;
      const px = ap.x + rx * (half + 0.9), pz = ap.z + rz * (half + 0.9);
      const pole = new THREE.CylinderGeometry(0.07, 0.09, 3.6, 8);
      pole.translate(px, 1.8, pz);
      geos.push(pole);
      const yaw = Math.atan2(-ap.fx, -ap.fz); // смотрит навстречу водителю
      heads.push({ x: px, y: 3.0, z: pz, yaw, ap });
      if (ap.e.w >= 9.5) {
        // консоль над проезжей частью
        const armLen = Math.min(half + 0.9, 6);
        const arm = new THREE.CylinderGeometry(0.06, 0.06, armLen, 6);
        arm.rotateZ(Math.PI / 2);
        arm.rotateY(Math.atan2(-rz, rx) );
        arm.translate(px - rx * armLen / 2, 5.4, pz - rz * armLen / 2);
        geos.push(arm);
        const tall = new THREE.CylinderGeometry(0.08, 0.1, 1.9, 8);
        tall.translate(px, 4.55, pz);
        geos.push(tall);
        heads.push({ x: px - rx * armLen, y: 5.0, z: pz - rz * armLen, yaw, ap });
      }
    }
    // корпуса
    const housing = new THREE.BoxGeometry(0.34, 1.0, 0.26);
    const visor = new THREE.BoxGeometry(0.28, 0.03, 0.16);
    const backplate = new THREE.BoxGeometry(0.56, 1.2, 0.03);
    const dummy = new THREE.Object3D();
    for (const h of heads) {
      dummy.position.set(h.x, h.y, h.z);
      dummy.rotation.set(0, h.yaw, 0);
      dummy.updateMatrix();
      geos.push(housing.clone().applyMatrix4(dummy.matrix));
      const bp = backplate.clone().translate(0, 0, -0.15);
      geos.push(bp.applyMatrix4(dummy.matrix));
      for (let i = 0; i < 3; i++) {
        const v = visor.clone().translate(0, 0.42 - i * 0.31, 0.19);
        geos.push(v.applyMatrix4(dummy.matrix));
      }
    }
    const nonIdx = geos.map((g) => (g.index ? g.toNonIndexed() : g));
    this.static = new THREE.Mesh(mergeGeometries(nonIdx), metal);
    this.static.castShadow = shadows;
    scene.add(this.static);

    // линзы
    const lensGeo = new THREE.CircleGeometry(0.1, 16);
    const lensMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.lens = new THREE.InstancedMesh(lensGeo, lensMat, heads.length * 3);
    this.lens.frustumCulled = false;
    this.heads = heads;
    let i = 0;
    for (const h of heads) {
      for (let k = 0; k < 3; k++) {
        dummy.position.set(h.x, h.y + 0.31 - k * 0.31, h.z);
        dummy.rotation.set(0, h.yaw, 0);
        dummy.translateZ(0.135);
        dummy.updateMatrix();
        this.lens.setMatrixAt(i, dummy.matrix);
        this.lens.setColorAt(i, new THREE.Color(0, 0, 0));
        i++;
      }
    }
    scene.add(this.lens);
    this.cOff = [new THREE.Color(0.12, 0.015, 0.01), new THREE.Color(0.12, 0.08, 0.0), new THREE.Color(0.01, 0.08, 0.04)];
    this.cOn = [new THREE.Color(7, 0.35, 0.2), new THREE.Color(7, 3.6, 0.2), new THREE.Color(0.3, 6, 2.6)];
    this.last = [];
  }

  update(time) {
    const blinkOn = Math.floor(time * 2) % 2 === 0;
    let i = 0, changed = false;
    for (let h = 0; h < this.heads.length; h++) {
      const st = this.lights.apState(this.heads[h].ap);
      const on = [
        st === PH.RED || st === PH.RY,
        st === PH.YELLOW || st === PH.RY,
        st === PH.GREEN || (st === PH.BLINK && blinkOn),
      ];
      const code = (on[0] ? 1 : 0) | (on[1] ? 2 : 0) | (on[2] ? 4 : 0);
      if (this.last[h] !== code) {
        this.last[h] = code;
        changed = true;
        for (let k = 0; k < 3; k++) this.lens.setColorAt(i + k, on[k] ? this.cOn[k] : this.cOff[k]);
      }
      i += 3;
    }
    if (changed) this.lens.instanceColor.needsUpdate = true;
  }

  dispose(scene) {
    scene.remove(this.static, this.lens);
    this.static.geometry.dispose();
    this.lens.dispose();
  }
}
