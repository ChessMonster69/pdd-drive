// Вид разрушающегося моста: плиты падают прямо в видеокарте (по времени из BridgePlan), вода, опоры, ванты, берега и препятствия
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BridgePlan, HALF, LANE, LANES, ROW, LEAD_IN, THINGS } from './bridgePlan.js';
import { Build } from './build.js';
import { surface } from './surfaces.js';
import { scatter, loadKit, disposeGroup } from './kit.js';
import { horizon, adTexture } from './stands.js';
import { waterNormal, checkerTexture } from './textures.js';
import { flagField, flagMix } from './flags.js';
import { mulberry32 } from '../core/utils.js';

const WATER = -26;
const NEVER = 1e6;
const HAZE = { dawn: '#5b7f8f', day: '#2f7fa3', sunset: '#6f6f8f', night: '#12202f' };

// Сетка из кусков, каждый из которых привязан к плите и падает вместе с ней
class Pieces {
  constructor(plan, clock) {
    Object.assign(this, { plan, clock, pos: [], nor: [], col: [], uv: [], cen: [], id: [], ranges: new Map() });
  }

  quad(a, b, c, d, color, slab, center, uv = null) {
    const u = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), n = u.cross(new THREE.Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2])).normalize(), i = this.pos.length / 3;
    for (const k of [0, 1, 2, 0, 2, 3]) {
      const p = [a, b, c, d][k];
      this.pos.push(...p);
      this.nor.push(n.x, n.y, n.z);
      this.col.push(...color);
      this.uv.push(...(uv ? uv[k] : [p[0] / 7, p[2] / 7]));
      this.cen.push(...center);
      this.id.push(slab);
    }
    if (slab >= 0) (this.ranges.get(slab) || this.ranges.set(slab, []).get(slab)).push(i);
  }

  // брус между точками p и q сечением w×h
  bar(p, q, w, h, color, slab, center) {
    const dx = q[0] - p[0], dz = q[2] - p[2], l = Math.hypot(dx, dz) || 1, nx = (-dz / l) * w / 2, nz = (dx / l) * w / 2;
    const c = (o, sx, y) => [o[0] + nx * sx, o[1] + y * h, o[2] + nz * sx];
    const [a, b, d, e, f, g, i, j] = [c(p, -1, 0), c(p, 1, 0), c(p, 1, 1), c(p, -1, 1), c(q, -1, 0), c(q, 1, 0), c(q, 1, 1), c(q, -1, 1)];
    this.quad(e, d, i, j, color, slab, center);
    this.quad(b, g, i, d, color, slab, center);
    this.quad(a, e, j, f, color, slab, center);
  }

  mesh(mat) {
    const g = (this.geo = new THREE.BufferGeometry()), n = this.id.length;
    const set = (name, arr, k) => g.setAttribute(name, new THREE.Float32BufferAttribute(arr, k));
    set('position', this.pos, 3);
    set('normal', this.nor, 3);
    set('color', this.col, 3);
    set('uv', this.uv, 2);
    set('cen', this.cen, 3);
    set('rnd', this.id.map((i) => (Math.sin(i * 91.7) * 43758.5) % 1), 1);
    this.drop = new THREE.BufferAttribute(new Float32Array(n * 2).fill(NEVER), 2).setUsage(THREE.DynamicDrawUsage); // когда падает, когда трещит
    g.setAttribute('drop', this.drop);
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.T = this.clock;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
        attribute vec3 cen; attribute vec2 drop; attribute float rnd; uniform float T; varying float vCrack;
        vec3 spin(vec3 p, vec3 a, float w) { return p * cos(w) + cross(a, p) * sin(w) + a * dot(a, p) * (1.0 - cos(w)); }`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
        float t = T - drop.x; vCrack = 0.0;
        if (t > 0.0) {
          vec3 ax = normalize(vec3(rnd, 0.15, fract(rnd * 7.3) - 0.5));
          transformed = cen + spin(transformed - cen, ax, t * (0.35 + abs(rnd) * 0.7));
          transformed.y -= min(5.5 * t * t, 90.0);
          vCrack = 1.0;
        } else if (T > drop.y) {
          float k = clamp((T - drop.y) * 0.8, 0.0, 1.0);
          transformed.y += sin(T * 38.0 + rnd * 40.0) * 0.035 * k - 0.12 * k + dot(transformed.xz - cen.xz, vec2(rnd, fract(rnd * 5.1) - 0.5)) * 0.05 * k;
          vCrack = k;
        }`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vCrack;')
        .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.25, 0.62, 0.42) + vec3(0.10, 0.015, 0.0), vCrack * 0.75);`);
    };
    const m = new THREE.Mesh(g, mat);
    m.frustumCulled = false;
    m.receiveShadow = true;
    return m;
  }

  // обновить времена у изменившихся плит
  sync(list) {
    if (!list.length) return;
    const { fall, crack } = this.plan, a = this.drop;
    for (const id of list) for (const i of this.ranges.get(id) || []) {
      for (let k = 0; k < 6; k++) a.setXY(i + k, Math.min(NEVER, fall[id]), Math.min(NEVER, crack[id]));
      if (list.length < 200) a.addUpdateRange(i * 2, 12);
    }
    a.needsUpdate = true;
  }
}

const rgb = (c, k = 1) => new THREE.Color(c).multiplyScalar(k).toArray();

export class Bridge extends BridgePlan {
  static async load(scene, level, { shadows = true, night = 0, fog = 0xc4d4e4, time = 'day' } = {}) {
    const b = new Bridge(level);
    Object.assign(b, { scene, shadows, night, fogColor: fog, name: `Мост · ${b.cfg.name.toLowerCase()} уровень`, group: new THREE.Group(), clock: { value: 0 }, known: new Float32Array(b.fall.length).fill(Infinity), knownC: new Float32Array(b.fall.length).fill(Infinity) });
    scene.add(b.group);
    await b.build(time);
    return b;
  }

  add(m, cast = false, receive = true) {
    m.castShadow = cast && this.shadows;
    m.receiveShadow = receive && this.shadows;
    this.group.add(m);
    return m;
  }

  async build(time) {
    const road = await surface('asphalt', { bump: 0.7, roughness: 0.85 });
    road.vertexColors = true;
    road.side = THREE.DoubleSide;
    const deck = (this.deck = new Pieces(this, this.clock)), trim = (this.trim = new Pieces(this, this.clock)), rnd = mulberry32(3);
    const xyz = (s, lat, y) => { const p = this.at(s, lat); return [p.x, y, p.z]; };
    // общие неровные углы соседних плит: после обвала остаётся рваный край
    const nodes = new Map();
    const node = (r, l) => {
      const key = r * 10 + l;
      if (!nodes.has(key)) nodes.set(key, [r * ROW + (rnd() - 0.5) * 1.5, -HALF + l * LANE + (l && l < LANES ? (rnd() - 0.5) * 0.9 : 0)]);
      return nodes.get(key);
    };
    const top = rgb('#ffffff', 0.95), under = rgb('#8d8a84', 0.8), edge = rgb('#b9b5ab', 0.9);
    const paint = rgb('#f1efe8'), steel = rgb('#c3cad1'), red = rgb('#c8281c'), beam = rgb('#7f8a94');
    for (let r = this.r0; r < this.r1; r++) {
      for (let l = 0; l < LANES; l++) {
        const id = this.slab(r, l), c = xyz(r * ROW + ROW / 2, this.mid(l), -0.4);
        const q = [node(r, l), node(r, l + 1), node(r + 1, l + 1), node(r + 1, l)];
        const [a, b, d, e] = q.map(([s, lat]) => xyz(s, lat, 0)), [a2, b2, d2, e2] = q.map(([s, lat]) => xyz(s, lat, -0.7));
        deck.quad(b, a, e, d, top, id, c);
        deck.quad(a2, b2, d2, e2, under, id, c);
        deck.quad(a, b, b2, a2, edge, id, c);
        deck.quad(d, e, e2, d2, edge, id, c);
        deck.quad(e, a, a2, e2, edge, id, c);
        deck.quad(b, d, d2, b2, edge, id, c);
        // разметка
        const line = (s0, s1, lat, w, y = 0.012) => trim.quad(xyz(s0, lat + w, y), xyz(s0, lat - w, y), xyz(s1, lat - w, y), xyz(s1, lat + w, y), paint, id, c);
        if (l) line(r * ROW + 1.2, r * ROW + 4.4, -HALF + l * LANE + 0.0, 0.07);
        const out = l === 0 ? -1 : l === LANES - 1 ? 1 : 0;
        if (out) {
          line(r * ROW, (r + 1) * ROW, out * (HALF - 0.4), 0.08);
          const s0 = r * ROW, s1 = s0 + ROW, w = out * (HALF + 0.22);
          trim.bar(xyz(s0, w, 0), xyz(s1, w, 0), 0.42, 0.26, r % 2 ? paint : red, id, c);
          trim.bar(xyz(s0, w, 0.62), xyz(s1, w, 0.62), 0.07, 0.09, steel, id, c);
          trim.bar(xyz(s0, w, 0.98), xyz(s1, w, 0.98), 0.12, 0.1, steel, id, c);
          for (const k of [0.25, 0.75]) trim.bar(xyz(s0 + ROW * k - 0.05, w, 0.2), xyz(s0 + ROW * k + 0.05, w, 0.2), 0.1, 0.85, steel, id, c);
          const g = out * (HALF - 1.4);
          trim.bar(xyz(s0, g, -2), xyz(s1, g, -2), 0.5, 1.35, beam, id, c);
        }
      }
    }
    this.add(deck.mesh(road));
    this.add(trim.mesh(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, side: THREE.DoubleSide })));
    this.shore(road, xyz);
    this.supports();
    this.sea(time);
    await this.nature();
    await this.props();
    this.sync(true);
  }

  // дорога на берегах, старт и финиш
  shore(road, xyz) {
    const flat = new Pieces(this, this.clock), line = new Pieces(this, this.clock), top = rgb('#ffffff', 0.95), paint = rgb('#f1efe8'), o = [0, 0, 0], end = this.length + 60;
    for (const [from, to] of [[-90, LEAD_IN], [this.r1 * ROW, end]]) for (let s = from; s < to; s += ROW) {
      flat.quad(xyz(s, HALF, 0), xyz(s, -HALF, 0), xyz(s + ROW, -HALF, 0), xyz(s + ROW, HALF, 0), top, -1, o);
      for (let l = 1; l < LANES; l++) { const q = -HALF + l * LANE; line.quad(xyz(s + 1.2, q + 0.07, 0.012), xyz(s + 1.2, q - 0.07, 0.012), xyz(s + 4.4, q - 0.07, 0.012), xyz(s + 4.4, q + 0.07, 0.012), paint, -1, o); }
      for (const k of [-1, 1]) {
        line.bar(xyz(s, k * (HALF + 0.3), 0), xyz(s + ROW, k * (HALF + 0.3), 0), 0.5, 0.85, rgb(Math.round(s / ROW) % 2 ? '#e9e6dc' : '#c8281c'), -1, o);
      }
    }
    const m = road.clone();
    this.add(flat.mesh(m));
    this.add(line.mesh(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, side: THREE.DoubleSide })));
    // арки
    const b = new Build(), check = new THREE.MeshStandardMaterial({ map: checkerTexture(), roughness: 0.6 });
    for (const [s, text] of [[18, 'СТАРТ'], [this.finish, 'ФИНИШ']]) {
      const p = this.at(s), w = HALF + 1.1;
      b.at(p.x, p.z, p.heading);
      for (const x of [-w, w]) b.box(0.5, 7.6, 0.5, x, 0, 0, '#33373d').box(1.1, 0.5, 1.1, x, 0, 0, '#d5261c');
      const map = adTexture([text, s < 100 ? '#1f6fc4' : '#d5261c', '#ffffff'], 1024, 120);
      const board = this.add(new THREE.Mesh(new THREE.BoxGeometry(w * 2 + 0.5, 1.9, 0.5), new THREE.MeshStandardMaterial({ map, roughness: 0.6, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.3 })), true);
      board.position.set(p.x, 6.8, p.z);
      board.rotation.y = p.heading;
      const strip = this.add(new THREE.Mesh(new THREE.PlaneGeometry(HALF * 2, 1.8).rotateX(-Math.PI / 2), check));
      strip.position.set(p.x, 0.025, p.z);
      strip.rotation.y = p.heading;
    }
    b.mesh(this.group, { cast: this.shadows });
  }

  // опоры стоят и после обвала; ванты — только с дальней от камеры стороны
  supports() {
    const b = new Build(), cable = [], lamps = [];
    for (let s = this.r0 * ROW + 24, k = 0; s < this.r1 * ROW - 10; s += 48, k++) {
      const p = this.at(s);
      b.at(p.x, p.z, p.heading);
      for (const x of [-4.6, 4.6]) b.cyl(1.1, 0.85, -WATER - 1.9, x, WATER - 1, 0, '#a8a59c', 10);
      b.box(13, 1.1, 1.8, 0, -3.1, 0, '#bcb8ae');
      const l = this.at(s + 24, -(HALF + 0.75));
      b.at(l.x, l.z, l.heading).box(0.16, 6.2, 0.16, 0, -0.2, 0, '#8c959e').box(1.9, 0.12, 0.3, -0.85, 6, 0, '#8c959e').box(0.9, 0.08, 0.24, -1.3, 5.92, 0, '#fff3cf', true);
      lamps.push(l);
      if (k % 3 !== 1) continue;
      // пилон
      const q = this.at(s, -(HALF + 2.6));
      b.at(q.x, q.z, q.heading).box(2, 38 - WATER, 2.4, 0, WATER, 0, '#e9e6dc').box(2.3, 1.4, 2.7, 0, 38, 0, '#d5261c').box(5, 1.2, 2, -1.6, -2.4, 0, '#bcb8ae');
      for (const d of [-54, -42, -30, -18, 18, 30, 42, 54]) {
        const e = this.at(s + d, -(HALF + 0.4)), h = 22 + Math.abs(d) * 0.27, A = new THREE.Vector3(q.x, h, q.z), B = new THREE.Vector3(e.x, 0.3, e.z), dir = B.clone().sub(A);
        if (s + d < this.r0 * ROW - 20 || s + d > this.r1 * ROW + 20) continue;
        cable.push(new THREE.CylinderGeometry(0.07, 0.07, dir.length(), 5).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize())).translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2));
      }
    }
    b.mesh(this.group, { night: this.night, cast: this.shadows });
    if (cable.length) this.add(new THREE.Mesh(mergeGeometries(cable), new THREE.MeshStandardMaterial({ color: 0xd5dade, roughness: 0.5 })), false, false);
    this.lamps = lamps;
  }

  sea(time) {
    const xs = this.pts.map((p) => p.x), zs = this.pts.map((p) => p.z), cx = (Math.min(...xs) + Math.max(...xs)) / 2, cz = (Math.min(...zs) + Math.max(...zs)) / 2;
    this.reach = Math.max(...this.pts.map((p) => Math.hypot(p.x - cx, p.z - cz)));
    const n = waterNormal().clone();
    n.wrapS = n.wrapT = THREE.RepeatWrapping;
    n.repeat.setScalar(110);
    n.needsUpdate = true;
    this.waves = n;
    const water = new THREE.Mesh(new THREE.PlaneGeometry(5200, 5200).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: HAZE[time] || HAZE.day, normalMap: n, normalScale: new THREE.Vector2(0.5, 0.5), roughness: 0.32, metalness: 0.1 }));
    water.position.set(cx, WATER, cz);
    this.add(water, false, false);
    horizon(this.group, cx, cz, { h: 190, base: '#4e6b52', top: '#8b9488', cap: '#e9eef2', rough: 1 }, this.fogColor, this.reach + 700);
  }

  // берега — скалистые холмы с травой и деревьями
  async nature() {
    const soil = await surface('grass', { repeat: 1, bump: 0.4, roughness: 1 }), trees = [], rocks = [], rnd = mulberry32(9);
    for (const [s, k] of [[-28, 1], [this.r1 * ROW + 78, -1]]) {
      const p = this.at(s), N = 40, pos = [], uv = [], idx = [], sin = Math.sin(p.heading), cos = Math.cos(p.heading);
      // кромка острова: у моста — обрыв
      const rim = (a, q) => { const r = (76 + Math.sin(a * 3 + s) * 7 + Math.sin(a * 7) * 3) * q; let u = Math.sin(a) * r, v = Math.cos(a) * r * k; const lim = 70; if (v * k > lim * q) v = lim * k * q; return [p.x + cos * u + sin * v, p.z - sin * u + cos * v]; };
      const rings = [[0, -0.06], [0.55, -0.06], [0.98, -0.07], [1.02, -2.5], [1.08, -12], [1.2, WATER - 2]];
      rings.forEach(([q, y], j) => { for (let i = 0; i <= N; i++) { const [x, z] = rim((i / N) * Math.PI * 2, q); pos.push(x, y, z); uv.push(x / 9 + (j > 2 ? y / 9 : 0), z / 9 + (j > 2 ? y / 9 : 0)); } });
      for (let j = 0; j < rings.length - 1; j++) for (let i = 0; i < N; i++) { const a = j * (N + 1) + i, b = a + N + 1; idx.push(...(k > 0 ? [a, b, a + 1, a + 1, b, b + 1] : [a, a + 1, b, a + 1, b + 1, b])); }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      const col = [];
      for (let i = 0; i < pos.length / 3; i++) col.push(...(pos[i * 3 + 1] < -0.5 ? [0.62, 0.5, 0.42] : [0.8, 0.8, 0.8]));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      soil.vertexColors = true;
      soil.side = THREE.DoubleSide;
      this.add(new THREE.Mesh(g, soil));
      for (let i = 0; i < 46; i++) {
        const [x, z] = rim(rnd() * 6.283, 0.2 + rnd() * 0.72), loc = this.locate(x, z), ahead = (x - p.x) * sin + (z - p.z) * cos;
        const side = s < 0 ? (x - p.x) * -cos + (z - p.z) * sin : loc.lat; // за началом дороги ось продолжается прямо
        if (Math.abs(side) < HALF + 5 || (side > 0 && side < 34) || Math.abs(ahead) > 72) continue; // справа — место для камеры
        (i % 5 === 4 ? rocks : trees).push({ x, z, a: rnd() * 6.3, s: i % 5 === 4 ? 1.5 + rnd() * 2 : 7 + rnd() * 5 });
      }
    }
    const opt = { cast: this.shadows, fit: true }, half = Math.ceil(trees.length / 2);
    this.group.add(await scatter('nature/tree_oak', trees.slice(0, half), opt), await scatter('nature/tree_pineRoundC', trees.slice(half), opt), await scatter('nature/rock_largeA', rocks, opt));
    // флаги на берегах
    const spots = [[-10, -1], [2, -1], [14, -1], [26, -1], [this.finish - 14, -1], [this.finish + 14, -1], [this.finish + 28, -1], [this.finish + 42, -1]].map(([s, k]) => ({ ...this.at(s, k * (HALF + 3.4)) }));
    const codes = flagMix(spots.length);
    flagField(this.group, spots.map((p, i) => ({ x: p.x, z: p.z, code: codes[i], h: 7, w: 3, a: p.heading + 0.3 })), { shadows: this.shadows });
  }

  // ---------- препятствия ----------
  async props() {
    const list = {};
    const b = new Build(), geo = () => { const g = mergeGeometries(b.solid); b.solid = []; return g; };
    // бетонный блок с красно-белыми полосами
    b.at(0, 0).box(2.9, 0.28, 0.9, 0, 0, 0, '#a9a79f').box(2.9, 0.62, 0.46, 0, 0.28, 0, '#c9c6bc');
    for (let i = 0; i < 5; i++) b.box(0.3, 0.44, 0.48, -1.2 + i * 0.6, 0.37, 0, i % 2 ? '#f1efe8' : '#d5261c');
    list.block = [geo(), 1];
    // один конус; на препятствие их три
    b.box(0.5, 0.06, 0.5, 0, 0, 0, '#e2521b').cyl(0.2, 0.13, 0.32, 0, 0.06, 0, '#ff6a1f', 12).cyl(0.13, 0.095, 0.17, 0, 0.38, 0, '#f4f3ee', 12).cyl(0.095, 0.035, 0.27, 0, 0.55, 0, '#ff6a1f', 12);
    list.cones = [geo(), 3];
    b.box(0.95, 0.85, 0.95, 0, 0, 0, '#b98a4e').box(1, 0.1, 1, 0, 0, 0, '#8f6636').box(1, 0.1, 1, 0, 0.76, 0, '#8f6636').box(0.1, 0.9, 1, -0.46, 0, 0, '#8f6636').box(0.1, 0.9, 1, 0.46, 0, 0, '#8f6636');
    list.crates = [geo(), 3];
    const max = 70, std = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
    this.inst = {};
    for (const [k, [g, n]] of Object.entries(list)) {
      const m = new THREE.InstancedMesh(g, std, max * n);
      m.frustumCulled = false;
      this.inst[k] = { mesh: this.add(m, true), n };
    }
    // брошенная машина
    const { scene } = await loadKit('cars/sedan');
    const parts = [];
    let mat = null;
    scene.updateMatrixWorld(true);
    scene.traverse((o) => { if (o.isMesh) { parts.push(o.geometry.clone().applyMatrix4(o.matrixWorld)); mat = o.material; } });
    const wreck = new THREE.InstancedMesh(mergeGeometries(parts).scale(1.5, 1.5, 1.5), mat.clone(), max);
    wreck.material.userData.keep = true;
    wreck.material.map.userData.shared = true;
    wreck.frustumCulled = false;
    this.inst.wreck = { mesh: this.add(wreck, true), n: 1 };
    this.m = new THREE.Matrix4();
    this.q = new THREE.Quaternion();
    this.e = new THREE.Euler();
    this.one = new THREE.Vector3(1, 1, 1);
    this.v = new THREE.Vector3();
  }

  // расставить препятствия нового заезда
  dressThings() {
    const n = {};
    for (const t of this.things) {
      const I = this.inst[t.kind];
      t.first = (n[t.kind] = n[t.kind] || 0) * I.n;
      n[t.kind]++;
      t.bits = Array.from({ length: I.n }, (_, i) => {
        const u = I.n === 1 ? 0 : (i - 1) * (t.kind === 'cones' ? 1.05 : 1.12), up = t.kind === 'crates' && i === 1 && t.look > 0.4 ? 0 : 0;
        return { x: t.x + Math.cos(t.a) * u, y: up, z: t.z - Math.sin(t.a) * u, rx: 0, ry: t.a + (t.kind === 'crates' ? Math.sin(i * 9 + t.look * 20) * 0.4 : 0), rz: 0, v: null };
      });
      this.setBits(t);
    }
    for (const [k, I] of Object.entries(this.inst)) {
      I.mesh.count = (n[k] || 0) * I.n;
      I.mesh.instanceMatrix.needsUpdate = true;
    }
    this.moving = new Set();
  }

  setBits(t) {
    const I = this.inst[t.kind];
    t.bits.forEach((b, i) => I.mesh.setMatrixAt(t.first + i, this.m.compose(this.v.set(b.x, b.y, b.z), this.q.setFromEuler(this.e.set(b.rx, b.ry, b.rz, 'YXZ')), this.one)));
    I.mesh.instanceMatrix.needsUpdate = true;
  }

  // машина сбила конусы или ящики: разлетаются
  scatterThing(t, pos) {
    const sp = Math.max(3, Math.abs(pos.speed)), fx = Math.sin(pos.heading), fz = Math.cos(pos.heading);
    for (const b of t.bits) b.v = { x: fx * sp * 0.9 + (Math.random() - 0.5) * 5, y: 2.4 + Math.random() * 3, z: fz * sp * 0.9 + (Math.random() - 0.5) * 5, a: (Math.random() - 0.5) * 14, c: (Math.random() - 0.5) * 14 };
    this.moving.add(t);
  }

  // all — новый заезд: перерисовать всё
  sync(all = false) {
    const ids = [];
    for (let i = 0; i < this.fall.length; i++) if (all || this.fall[i] !== this.known[i] || this.crack[i] !== this.knownC[i]) {
      if (this.fall[i] !== Infinity && this.known[i] === Infinity && this.fall[i] > 0) ids.fresh = (ids.fresh || 0) + 1;
      this.known[i] = this.fall[i];
      this.knownC[i] = this.crack[i];
      ids.push(i);
    }
    this.deck.sync(ids);
    this.trim.sync(ids);
    if (all) {
      this.dressThings();
      this.dropped = new Set();
      this.fall.forEach((f, i) => f < 0 && this.dropped.add(i));
    }
  }

  // кадр: возвращает центры плит, которые только что сорвались
  tick(dt) {
    this.time += dt;
    this.clock.value = this.time;
    this.waves.offset.x = (this.time * 0.006) % 1;
    this.waves.offset.y = (this.time * 0.009) % 1;
    this.sync();
    const fell = [];
    for (let i = 0; i < this.fall.length; i++) if (this.fall[i] <= this.time && !this.dropped.has(i)) {
      this.dropped.add(i);
      const p = this.at((this.r0 + Math.floor(i / LANES)) * ROW + ROW / 2, this.mid(i % LANES));
      fell.push(p);
    }
    for (const t of this.things) {
      const f = t.slab >= 0 ? this.time - this.fall[t.slab] : -1;
      if (f > 0 && f < 5) {
        for (const b of t.bits) if (!b.v) { b.y = -5.5 * f * f; b.rx = f * (t.look - 0.5); b.rz = f * 0.4; }
        this.setBits(t);
      }
    }
    for (const t of this.moving) {
      let alive = false;
      for (const b of t.bits) {
        if (!b.v) continue;
        const v = b.v;
        v.y -= 9.8 * dt;
        b.x += v.x * dt;
        b.y += v.y * dt;
        b.z += v.z * dt;
        b.rx += v.a * dt;
        b.rz += v.c * dt;
        const over = Math.abs(this.locate(b.x, b.z).lat) < HALF;
        if (b.y < 0.15 && b.y > -1 && over && v.y < 0) { b.y = 0.15; v.y *= -0.35; v.x *= 0.6; v.z *= 0.6; v.a *= 0.5; v.c *= 0.5; }
        if (b.y < -60 || (Math.abs(v.y) < 0.3 && Math.hypot(v.x, v.z) < 0.3 && b.y > 0)) b.v = null;
        else alive = true;
      }
      this.setBits(t);
      if (!alive) this.moving.delete(t);
    }
    return fell;
  }

  begin(seed) {
    this.reset(seed);
    this.sync(true);
  }

  dispose() {
    this.scene.remove(this.group);
    disposeGroup(this.group);
  }
}
export { THINGS };
