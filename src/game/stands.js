// Трибуны, живые зрители, мачты освещения, рекламные щиты
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { glowTexture } from './textures.js';
import { mulberry32 } from '../core/utils.js';

const SHIRTS = ['#d5261c', '#f4f3ee', '#1f6fc4', '#ffc400', '#2f8f5b', '#23262a', '#ff7a1a', '#7fb7e8', '#8b3fa8', '#e9d8b4', '#d5261c', '#f4f3ee'];
export const STAND = { w: 20, rows: 9, depth: 0.85, rise: 0.48, base: 1.3 };
export const BLEACHER = { w: 12, rows: 4, depth: 0.85, rise: 0.5, base: 0.9 };

const box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const paint = (g, hex) => {
  const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(a, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
};

// трибуна в своих осях: лицом к +z, передний край в z = 0
function standGeometry(T, roof) {
  const parts = [];
  for (let i = 0; i < T.rows; i++) {
    const h = T.base + i * T.rise, z = -(i + 0.5) * T.depth;
    parts.push(paint(box(T.w, h, T.depth, 0, h / 2, z), i % 2 ? '#a7a8a6' : '#b7b8b5'));
    // кресла полосами
    for (let k = 0; k < 4; k++) parts.push(paint(box(T.w / 4 - 0.5, 0.42, 0.1, (k - 1.5) * (T.w / 4), h + 0.21, z - T.depth * 0.38), (k + (i > T.rows / 2 ? 1 : 0)) % 2 ? '#1f6fc4' : '#d5261c'));
  }
  const D = T.rows * T.depth, top = T.base + T.rows * T.rise;
  parts.push(paint(box(T.w, 0.7, 0.12, 0, T.base + 0.2, 0.06), '#f4f3ee'));
  if (roof) {
    parts.push(paint(box(T.w, top + 3.2, 0.3, 0, (top + 3.2) / 2, -D - 0.15), '#5d646c'));
    const slab = box(T.w, 0.28, D + 2.6, 0, 0, 0).rotateX(-0.09).translate(0, top + 3.5, -D / 2 + 0.7);
    parts.push(paint(slab, '#f1efe8'));
    parts.push(paint(box(T.w, 0.7, 0.2, 0, top + 3.95, 1.95), '#d5261c'));
    for (const x of [-T.w / 2 + 0.5, T.w / 2 - 0.5]) parts.push(paint(box(0.28, top + 3.4, 0.28, x, (top + 3.4) / 2, -D * 0.45), '#3b4047'));
  } else parts.push(paint(box(T.w, 1.1, 0.08, 0, top + 0.4, -D), '#5d646c'));
  return mergeGeometries(parts.map((g) => g.toNonIndexed()));
}

// человек: туловище красится цветом футболки, голова и руки — кожа. fan.y: 1 — руки
function fanGeometry() {
  const part = (g, skin, arm) => {
    const n = g.attributes.position.count;
    g.setAttribute('fan', new THREE.BufferAttribute(new Float32Array(Array.from({ length: n }, () => [skin, arm]).flat()), 2));
    return g.toNonIndexed();
  };
  return mergeGeometries([
    part(box(0.42, 0.62, 0.26, 0, 0.62, 0), 0, 0),
    part(box(0.36, 0.36, 0.24, 0, 0.17, 0), 0.35, 0),
    part(box(0.25, 0.28, 0.25, 0, 1.1, 0), 1, 0),
    part(box(0.1, 0.5, 0.1, 0.27, 1.12, 0), 0.8, 1),
    part(box(0.1, 0.5, 0.1, -0.27, 1.12, 0), 0.8, 1),
  ]);
}

export class Crowd {
  // group — куда добавлять, density 0…1 — заполненность мест
  constructor(group, { density = 0.6, shadows = true, night = 0, seed = 5 } = {}) {
    this.group = group;
    this.density = density;
    this.shadows = shadows;
    this.rnd = mulberry32(seed);
    this.uniforms = { uT: { value: 0 }, uCheer: { value: 0.25 } };
    this.spots = []; // центры трибун — для громкости толпы и вспышек камер
    const u = this.uniforms;
    this.mat = new THREE.MeshStandardMaterial({ roughness: 0.9, emissive: 0xffffff, emissiveIntensity: 0 });
    this.mat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, u);
      s.vertexShader = 'attribute vec2 fan; uniform float uT, uCheer;\n' + s.vertexShader
        .replace('#include <color_vertex>', '#include <color_vertex>\n vColor.rgb = mix(vColor.rgb, mix(vec3(0.62, 0.40, 0.27), vec3(0.30, 0.17, 0.10), step(0.8, fract(instanceMatrix[3].x * 3.7))), fan.x);')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          float ph = instanceMatrix[3].x * 1.7 + instanceMatrix[3].z * 2.3;
          float wave = pow(max(0.0, sin(uT * 1.1 + (instanceMatrix[3].x + instanceMatrix[3].z) * 0.045)), 24.0);
          float up = clamp(max(wave, uCheer * max(0.0, sin(uT * (5.0 + fract(ph) * 3.0) + ph))), 0.0, 1.0);
          transformed.y += up * 0.3 - fan.y * (1.0 - smoothstep(0.05, 0.3, up)) * 0.55;`);
    };
    this.fan = fanGeometry();
    this.standMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, emissive: 0xffffff, emissiveIntensity: night * 0.02 });
  }

  // list: [{x, z, a}] — передний край, a — поворот лицом к трассе
  stands(list, big = true) {
    if (!list.length) return;
    const T = big ? STAND : BLEACHER;
    const inst = new THREE.InstancedMesh(standGeometry(T, big), this.standMat, list.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
    list.forEach((s, i) => inst.setMatrixAt(i, m.compose(new THREE.Vector3(s.x, 0, s.z), q.setFromAxisAngle(up, s.a), one)));
    inst.castShadow = inst.receiveShadow = this.shadows;
    this.group.add(inst);
    // зрители: по три трибуны в одной сетке, чтобы лишние не рисовались
    for (let from = 0; from < list.length; from += 3) {
      const seats = [];
      for (const s of list.slice(from, from + 3)) {
        const sin = Math.sin(s.a), cos = Math.cos(s.a), deep = -T.rows * T.depth * 0.5;
        this.spots.push({ x: s.x + sin * deep, y: T.base + T.rows * T.rise * 0.5, z: s.z + cos * deep, big });
        for (let r = 0; r < T.rows; r++) for (let x = -T.w / 2 + 0.4; x < T.w / 2 - 0.2; x += 0.62) {
          if (this.rnd() > this.density) continue;
          const lx = x + (this.rnd() - 0.5) * 0.16, lz = -(r + 0.42) * T.depth;
          seats.push([s.x + cos * lx + sin * lz, T.base + r * T.rise, s.z - sin * lx + cos * lz, s.a + (this.rnd() - 0.5) * 0.7]);
        }
      }
      if (!seats.length) continue;
      const fans = new THREE.InstancedMesh(this.fan, this.mat, seats.length);
      const c = new THREE.Color();
      seats.forEach(([x, y, z, a], i) => {
        const k = 0.88 + this.rnd() * 0.22;
        fans.setMatrixAt(i, m.compose(new THREE.Vector3(x, y, z), q.setFromAxisAngle(up, a), new THREE.Vector3(k, k, k)));
        fans.setColorAt(i, c.set(SHIRTS[Math.floor(this.rnd() * SHIRTS.length)]));
      });
      this.group.add(fans);
    }
  }

  update(dt, cheer = 0.25) {
    this.uniforms.uT.value += dt;
    this.uniforms.uCheer.value += (cheer - this.uniforms.uCheer.value) * Math.min(1, dt * 3);
  }

  // насколько близко трибуны: 0…1
  near(x, z) {
    let d = 1e9;
    for (const s of this.spots) d = Math.min(d, Math.hypot(s.x - x, s.z - z) + (s.big ? 0 : 14));
    return Math.max(0, 1 - d / 85);
  }
}

// Прожекторные мачты; ночью светят: ореол, пятно на земле. list: [{x, z, a, px, pz}] (px, pz — куда светит)
export function masts(group, list, { night = 0, shadows = true, h = 13 } = {}) {
  if (!list.length) return;
  const geo = mergeGeometries([
    paint(new THREE.CylinderGeometry(0.13, 0.24, h, 8).translate(0, h / 2, 0).toNonIndexed(), '#8d949b'),
    paint(box(3, 1.5, 0.25, 0, h + 0.4, 0.1).toNonIndexed(), '#3b4047'),
  ]);
  const lamps = [];
  for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) lamps.push(new THREE.CircleGeometry(0.29, 12).translate((i - 1.5) * 0.7, h + 0.05 + j * 0.7, 0.24));
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
  const put = (inst) => {
    list.forEach((p, i) => inst.setMatrixAt(i, m.compose(new THREE.Vector3(p.x, 0, p.z), q.setFromAxisAngle(up, p.a), one)));
    group.add(inst);
    return inst;
  };
  put(new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }), list.length)).castShadow = shadows;
  put(new THREE.InstancedMesh(mergeGeometries(lamps), new THREE.MeshStandardMaterial({ color: 0xfff6e0, emissive: 0xfff0cf, emissiveIntensity: night >= 0.3 ? 5 : 0.5 }), list.length));
  if (night < 0.3) return;
  pools(group, list.map((p) => ({ x: p.px, z: p.pz, r: 17 })), 0xffe9c4, 0.34 * night);
  const pos = new Float32Array(list.flatMap((p) => [p.x + Math.sin(p.a) * 0.6, h + 0.4, p.z + Math.cos(p.a) * 0.6]));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  group.add(new THREE.Points(g, new THREE.PointsMaterial({ map: glowTexture(), size: 11, color: 0xfff0d0, transparent: true, opacity: 0.75 * night, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })));
}

// пятна света на земле
export function pools(group, list, color, opacity) {
  if (!list.length) return;
  const inst = new THREE.InstancedMesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: glowTexture(), color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 }), list.length);
  const m = new THREE.Matrix4();
  list.forEach((p, i) => inst.setMatrixAt(i, m.makeScale(p.r, 1, p.r).setPosition(p.x, 0.045, p.z)));
  inst.renderOrder = 1;
  group.add(inst);
}

const ADS = [['ПДД ДРАЙВ', '#1f6fc4', '#ffffff'], ['ШИНЫ «ВЖУХ»', '#ffc400', '#1d2023'], ['ПЕЛЬМЕННАЯ №1', '#d5261c', '#ffffff'], ['КВАС ТУРБО', '#2f7d4a', '#ffffff'], ['МОТОР-ПЛЮС', '#f4f3ee', '#d5261c']];
export function adTexture([text, bg, fg], w = 1024, h = 96) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  g.fillStyle = fg;
  g.font = `800 ${h * 0.82}px "Sofia Sans Extra Condensed Variable", sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const step = Math.max(g.measureText(text).width + h, w / Math.max(1, Math.floor(w / (g.measureText(text).width + h))));
  for (let x = step / 2; x < w; x += step) g.fillText(text, x, h * 0.54);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// рекламные щиты на ограждении. list: [{x, z, a}], a — лицом к трассе
export function ads(group, list, { night = 0, len = 11.6 } = {}) {
  ADS.forEach((ad, k) => {
    const mine = list.filter((_, i) => i % ADS.length === k);
    if (!mine.length) return;
    const map = adTexture(ad);
    const inst = new THREE.InstancedMesh(new THREE.PlaneGeometry(len, 1.05), new THREE.MeshStandardMaterial({ map, roughness: 0.6, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: night * 0.55, side: THREE.DoubleSide }), mine.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    mine.forEach((p, i) => inst.setMatrixAt(i, m.compose(new THREE.Vector3(p.x, 0.94, p.z), q.setFromAxisAngle(up, p.a), new THREE.Vector3(1, 1, 1))));
    group.add(inst);
  });
}

// горы или дюны на горизонте. hills: { h, base, top, line } — высота, цвета, доля снега сверху
export function horizon(group, cx, cz, { h = 200, base = '#5b6b4a', top = '#7c8a66', cap = null, rough = 1, seed = 3 }, fog, r = 1500) {
  const N = 120, rnd = mulberry32(seed), ph = Array.from({ length: 6 }, () => rnd() * 6.28);
  const height = (i, k) => {
    const a = (i / N) * Math.PI * 2;
    let v = 0;
    [3, 5, 9, 17, 29, 47].forEach((f, j) => (v += Math.sin(a * f + ph[j] + k) / (1 + j * (1.5 - rough))));
    return h * (0.42 + 0.2 * v);
  };
  const pos = [], col = [], c = new THREE.Color(), haze = new THREE.Color(fog);
  const ring = [[0, 0], [130, 0.55], [260, 1]].map(([d, k]) => Array.from({ length: N + 1 }, (_, i) => {
    const a = ((i % N) / N) * Math.PI * 2, rr = r + d + (k === 0.55 ? Math.sin(i * 7.3) * 45 : 0);
    return [cx + Math.cos(a) * rr, k ? Math.max(4, height(i % N, k === 1 ? 0 : 1) * k) : -4, cz + Math.sin(a) * rr];
  }));
  const tri = (a, b, d) => {
    pos.push(...a, ...b, ...d);
    const y = (a[1] + b[1] + d[1]) / 3 / h;
    c.set(base).lerp(new THREE.Color(top), Math.min(1, y * 1.8));
    if (cap && y > 0.3) c.lerp(new THREE.Color(cap), Math.min(1, (y - 0.3) * 6));
    const u = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).cross(new THREE.Vector3(d[0] - a[0], d[1] - a[1], d[2] - a[2])).normalize();
    c.multiplyScalar(0.72 + 0.35 * Math.abs(u.x * 0.6 + u.y * 0.7)).lerp(haze, 0.5 - Math.min(0.2, y * 0.25));
    for (let i = 0; i < 3; i++) col.push(c.r, c.g, c.b);
  };
  for (let j = 0; j < 2; j++) for (let i = 0; i < N; i++) {
    const a = ring[j][i], b = ring[j][i + 1], d = ring[j + 1][i], e = ring[j + 1][i + 1];
    tri(a, b, d);
    tri(b, e, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  group.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide })));
}
