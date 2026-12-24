// Архитектура и ландшафт трасс: боксы, мосты, экраны, сетка у трибун, холмы, достопримечательности, воздушные шары
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Build } from './build.js';
import { adTexture } from './stands.js';
import { mulberry32 } from '../core/utils.js';

const UP = new THREE.Vector3(0, 1, 0);

// ---------- рельеф ----------
// Земля ровная у трассы и поднимается холмами в стороне. height(x, z) — точная высота той же сетки
export class Terrain {
  constructor(route, cx, cz, { size = 3600, n = 132, from = 38, to = 210, hill = 14, wave = 170, seed = 4, dark = 0.72, light = 1.12, spot = null } = {}) {
    Object.assign(this, { x0: cx - size / 2, z0: cz - size / 2, step: size / n, n });
    const rnd = mulberry32(seed), ph = Array.from({ length: 8 }, () => rnd() * 6.28), pts = route.pts.filter((_, i) => i % 4 === 0);
    const noise = (x, z, k, o) => Math.sin(x * k + ph[o]) * Math.cos(z * k * 1.13 + ph[o + 1]) + 0.5 * Math.sin(x * k * 2.3 + z * k * 1.7 + ph[o + 2]) + 0.25 * Math.sin(z * k * 4.1 - x * k * 3.3 + ph[o + 3]);
    this.h = new Float32Array((n + 1) ** 2);
    const pos = new Float32Array((n + 1) ** 2 * 3), uv = new Float32Array((n + 1) ** 2 * 2), col = new Float32Array((n + 1) ** 2 * 3), idx = [];
    const tint = spot && new THREE.Color(spot), c = new THREE.Color();
    for (let j = 0, i = 0; j <= n; j++) for (let k = 0; k <= n; k++, i++) {
      const x = this.x0 + k * this.step, z = this.z0 + j * this.step;
      let d = Infinity;
      for (const p of pts) d = Math.min(d, (p.x - x) ** 2 + (p.z - z) ** 2);
      d = Math.sqrt(d);
      const t = Math.min(1, Math.max(0, (d - from - this.step) / (to - from))), rise = t * t * (3 - 2 * t);
      const y = (this.h[i] = rise * hill * Math.max(0.05, 0.75 + noise(x, z, 6.28 / wave / 2, 0)));
      pos.set([x, y - 0.06, z], i * 3);
      uv.set([x / 10, -z / 10], i * 2);
      const v = noise(x, z, 6.28 / 260, 4) * 0.35 + 0.5, b = dark + (light - dark) * Math.min(1, Math.max(0, v));
      c.setRGB(b, b, b);
      if (tint) c.lerp(tint, Math.min(0.6, Math.max(0, noise(x, z, 6.28 / 340, 2) - 0.25)));
      c.toArray(col, i * 3);
      if (j < n && k < n) idx.push(i, i + n + 1, i + 1, i + 1, i + n + 1, i + n + 2);
    }
    const g = (this.geo = new THREE.BufferGeometry());
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
  }

  height(x, z) {
    const n = this.n, fx = (x - this.x0) / this.step, fz = (z - this.z0) / this.step, i = Math.floor(fx), j = Math.floor(fz);
    if (i < 0 || j < 0 || i >= n || j >= n) return 0;
    const u = fx - i, v = fz - j, k = j * (n + 1) + i, a = this.h[k], b = this.h[k + 1], c = this.h[k + n + 1], d = this.h[k + n + 2];
    return u + v < 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
  }
}

// ---------- постройки у трассы ----------
// Боксы с террасой и башней управления. list — места вдоль прямой с шагом 12 м, лицом к трассе
export function pits(group, list, night) {
  if (!list.length) return;
  const b = new Build(), W = 12;
  list.forEach((p, k) => {
    b.at(p.x, p.z, p.a);
    b.box(W, 0.12, 5, 0, -0.04, 3.6, '#9ea3a6'); // площадка перед боксами
    b.box(W, 9.6, 0.4, 0, 0, -9.8, '#d9d7cf').box(W, 0.4, 10, 0, 4.2, -5, '#e9e7e0').box(W, 0.35, 11.4, 0, 8.4, -4.4, '#f1efe8');
    b.box(W, 0.9, 0.3, 0, 3.4, 0.1, ['#d5261c', '#1f6fc4', '#ffc400', '#2f8f5b'][k % 4]);
    for (const x of [-W / 2, 0]) {
      b.box(0.5, 4.2, 10, x, 0, -5, '#c9c7bf');
      b.box(5.3, 3.3, 0.1, x + 3, 0, -6.5, '#3b4047').box(1.6, 0.9, 0.7, x + 1.6, 0, -5.9, '#d5261c').box(1.2, 1.5, 0.6, x + 4.4, 0, -5.9, '#8d949b');
      b.box(4.2, 0.08, 0.5, x + 3, 3.9, -2.6, '#fff6dc', true);
    }
    b.box(W - 0.3, 3, 0.12, 0, 4.9, -1.6, '#4b6478', true); // стеклянный этаж
    for (let x = -5; x <= 5; x += 2) b.box(0.12, 3.1, 0.2, x, 4.8, -1.5, '#e9e7e0');
    b.box(W, 0.08, 0.08, 0, 5.6, 0, '#e9e9e6').box(W, 0.7, 0.05, 0, 4.7, 0, '#8fa3b0');
    b.box(W, 0.6, 0.25, 0, 8.6, 1.2, '#d5261c');
  });
  const e = list[Math.floor(list.length / 2)];
  b.at(e.x, e.z, e.a); // башня
  b.box(6, 17, 6, 0, 8, -6, '#e9e7e0').box(8.4, 0.5, 8.4, 0, 21, -6, '#d5261c').box(7.6, 3.4, 7.6, 0, 21.5, -6, '#4b6478', true).box(8.8, 0.6, 8.8, 0, 24.9, -6, '#f1efe8');
  for (let i = 0; i < 4; i++) b.box(6.05, 1.3, 0.2, 0, 10.5 + i * 2.5, -2.95, '#4b6478', true);
  b.cyl(0.12, 0.05, 7, 1.5, 25.5, -6, '#c0c6cc', 6);
  b.mesh(group, { night });
}

// Мосты через трассу с рекламой с обеих сторон
export function bridges(route, spots, half, night) {
  const b = new Build(), w = half + 2.2;
  spots.forEach(({ d, text }) => {
    const p = route.at(d);
    b.at(p.x, p.z, p.heading);
    for (const s of [-1, 1]) {
      b.box(2.2, 6.4, 2.6, s * w, 0, 0, '#dedcd4').box(2.5, 0.5, 2.9, s * w, 0, 0, '#8d949b');
      for (let k = 0; k < 8; k++) b.box(1.9, 0.18, 0.34, s * (w + 1.2 + k * 0.42), 5.5 - k * 0.72, 0, '#8d949b');
    }
    b.box(w * 2 + 2, 0.4, 2.8, 0, 6.2, 0, '#c9c7bf').box(w * 2 + 2, 0.18, 3, 0, 8.9, 0, '#f1efe8');
    for (let x = -w; x <= w + 0.1; x += w / 5) for (const z of [-1.3, 1.3]) b.box(0.12, 2.4, 0.12, x, 6.5, z, '#5d646c');
    const map = adTexture(text, 1024, 110);
    const m = new THREE.Mesh(new THREE.BoxGeometry(w * 2 + 0.6, 1.6, 2.98), new THREE.MeshStandardMaterial({ map, roughness: 0.6, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: night * 0.5 }));
    m.position.set(p.x, 7.3, p.z);
    m.rotation.y = p.heading;
    route.add(m, { cast: true });
  });
  b.mesh(route.group, { night });
}

// Защитная сетка перед трибунами. list — места трибун, len — длина секции
export function fence(group, list, len, off) {
  if (!list.length) return;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  g.strokeStyle = '#c4c9cd';
  g.lineWidth = 3.4;
  for (const [a, b] of [[0, 64], [64, 0]]) { g.beginPath(); g.moveTo(a, 0); g.lineTo(b, 64); g.stroke(); }
  const map = new THREE.CanvasTexture(c);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(len * 2.2, 3 * 2.2);
  map.colorSpace = THREE.SRGBColorSpace;
  const net = new THREE.InstancedMesh(new THREE.PlaneGeometry(len, 3).translate(0, 2.4, 0), new THREE.MeshStandardMaterial({ map, transparent: true, opacity: 0.75, side: THREE.DoubleSide, depthWrite: false, roughness: 0.6 }), list.length);
  const posts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.09, 3.4, 0.09).translate(0, 2.3, 0), new THREE.MeshStandardMaterial({ color: 0x5d646c, roughness: 0.6 }), list.length * 4);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1);
  list.forEach((p, i) => {
    const sin = Math.sin(p.a), cos = Math.cos(p.a), x = p.x + sin * off, z = p.z + cos * off;
    net.setMatrixAt(i, m.compose(new THREE.Vector3(x, 0, z), q.setFromAxisAngle(UP, p.a), one));
    for (let k = 0; k < 4; k++) { const t = (k - 1.5) * (len / 4); posts.setMatrixAt(i * 4 + k, m.compose(new THREE.Vector3(x + cos * t, 0, z - sin * t), q, one)); }
  });
  group.add(net, posts);
}

// Большие экраны с названием трассы. list: места лицом к трассе
export function screens(group, list, text, night) {
  if (!list.length) return;
  const b = new Build();
  for (const p of list) b.at(p.x, p.z, p.a).box(0.5, 6, 0.5, -3.4, 0, 0, '#3b4047').box(0.5, 6, 0.5, 3.4, 0, 0, '#3b4047').box(10.8, 6.2, 0.6, 0, 5, 0, '#23262a');
  b.mesh(group);
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 562;
  const g = c.getContext('2d');
  g.fillStyle = '#1f6fc4';
  g.fillRect(0, 0, 1024, 562);
  g.fillStyle = '#d5261c';
  g.fillRect(0, 400, 1024, 162);
  g.fillStyle = '#ffffff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '850 290px "Sofia Sans Extra Condensed Variable", sans-serif';
  g.fillText(text, 512, 215, 940);
  g.font = '800 120px "Sofia Sans Extra Condensed Variable", sans-serif';
  g.fillText('ПДД ДРАЙВ · ГРАН-ПРИ', 512, 488, 940);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  const inst = new THREE.InstancedMesh(new THREE.PlaneGeometry(10.2, 5.6), new THREE.MeshStandardMaterial({ map, roughness: 0.4, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.35 + night * 0.4 }), list.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion();
  list.forEach((p, i) => inst.setMatrixAt(i, m.compose(new THREE.Vector3(p.x + Math.sin(p.a) * 0.32, 8.1, p.z + Math.cos(p.a) * 0.32), q.setFromAxisAngle(UP, p.a), new THREE.Vector3(1, 1, 1))));
  group.add(inst);
}

// ---------- достопримечательности ----------
const house = (b, w, h, d, wall, roof, beam = null) => {
  b.box(w, h, d, 0, 0, 0, wall).roof(w + 1.2, h * 0.75, d + 1.6, 0, h, 0, roof);
  for (let x = -w / 2 + 1.4; x < w / 2 - 0.6; x += 2.3) for (const z of [-1, 1]) b.box(1.1, 1.2, 0.1, x, h * 0.42, (z * d) / 2, '#6c8496', true);
  if (beam) b.box(w + 0.2, 0.3, d + 1.4, 0, h * 0.86, 0, beam);
};
const LANDMARKS = {
  mill(b, spin) { // ветряная мельница
    b.put(new THREE.CylinderGeometry(3.4, 5.4, 13, 8).translate(0, 6.5, 0), '#7a4d33').cyl(6.4, 6.4, 0.5, 0, 5, 0, '#e9e7e0', 8).put(new THREE.SphereGeometry(3.6, 10, 6, 0, 6.3, 0, 1.6).translate(0, 13, 0), '#3b3f3a');
    b.box(1.6, 2.6, 0.3, 0, 0, 5.1, '#2f5a34');
    for (const y of [4, 8]) b.box(1.2, 1.4, 0.3, 0, y + 2, 4.3 - y * 0.13, '#6c8496', true);
    const s = new Build();
    for (let i = 0; i < 4; i++) {
      const g = [new THREE.BoxGeometry(0.3, 11, 0.25).translate(0, 5.5, 0), new THREE.BoxGeometry(1.9, 9, 0.08).translate(0.95, 6.3, 0)];
      g.forEach((q, k) => s.put(q.rotateZ((i * Math.PI) / 2), k ? '#efece2' : '#5b4632'));
    }
    spin(s, 0, 13.4, 4.4, 0.55);
  },
  lighthouse(b) {
    for (let i = 0; i < 6; i++) b.cyl(3.3 - i * 0.28, 3.02 - i * 0.28, 4, 0, i * 4, 0, i % 2 ? '#d5261c' : '#f1efe8', 20);
    b.cyl(2.7, 2.7, 0.4, 0, 24, 0, '#3b4047').put(new THREE.CylinderGeometry(1.3, 1.3, 2.6, 12).translate(0, 25.7, 0), '#ffe6a8', true).put(new THREE.ConeGeometry(2, 1.8, 14).translate(0, 27.9, 0), '#d5261c');
    b.box(8, 4, 6, 7, 0, 0, '#f1efe8').roof(8.8, 2.6, 7, 7, 4, 0, '#a5402f');
  },
  church(b) { // деревня с колокольней
    b.box(9, 9, 18, 0, 0, 0, '#dcc9a3').roof(18, 5, 10, 0, 0, 0, '#a5583c');
    b.box(5.4, 24, 5.4, 0, 0, 12, '#d3bd93').box(6, 0.5, 6, 0, 24, 12, '#efe3c6').put(new THREE.ConeGeometry(4, 7, 4).rotateY(Math.PI / 4).translate(0, 28, 12), '#a5583c');
    for (const y of [9, 18]) b.box(1.4, 3, 5.5, 0, y, 12, '#4b4438');
  },
  village(b) {
    const m = b.m.clone();
    [[0, 0, 0.2], [15, 6, -0.4], [-14, 9, 0.7], [6, -15, 1.3], [-12, -12, -0.2], [23, -9, 0.9]].forEach(([x, z, a], i) => {
      b.m = m.clone().multiply(new THREE.Matrix4().makeRotationY(a).setPosition(x, 0, z));
      house(b, 9 + (i % 3) * 2, 5.5 + (i % 2) * 2.4, 8, ['#e3cfa6', '#d9a878', '#e9dfca'][i % 3], '#a5583c');
    });
  },
  chalets(b) {
    const m = b.m.clone();
    [[0, 0, 0.1], [17, 7, -0.5], [-16, 8, 0.6], [8, -16, 0.9]].forEach(([x, z, a], i) => {
      b.m = m.clone().multiply(new THREE.Matrix4().makeRotationY(a).setPosition(x, 0, z));
      b.box(11.6, 1.4, 9.4, 0, -0.6, 0, '#8d8579');
      house(b, 11, 6 + (i % 2), 8.6, '#7a4d33', '#eef3f8', '#5b3826');
      b.box(1.1, 3.4, 1.1, 3, 8.5, 1.4, '#8d8579').box(11, 0.9, 0.2, 0, 3, 5.4, '#5b3826').box(11, 0.2, 1.4, 0, 2.9, 4.9, '#5b3826');
    });
  },
  tower(b) { // башня Сахира: круглые ярусы с навесами
    b.cyl(9, 9, 5, 0, 0, 0, '#ddc59c', 28);
    for (let i = 0; i < 8; i++) {
      const y = 5 + i * 4.2, r = 7 - i * 0.12;
      b.put(new THREE.CylinderGeometry(r, r, 3.2, 28).translate(0, y + 1.6, 0), '#536b7c', true).cyl(r + 1, r + 1.5, 1, 0, y + 3.2, 0, '#e9d6b2', 28);
    }
    b.put(new THREE.ConeGeometry(9.5, 5, 28).translate(0, 41.5, 0), '#f1e6cd').cyl(0.2, 0.1, 9, 0, 43, 0, '#c0c6cc', 6);
  },
  fort(b) { // глинобитная крепость
    b.box(34, 8, 24, 0, 0, 0, '#c79a63').box(28, 0.3, 18, 0, 8, 0, '#a87f4d');
    for (const x of [-17, 17]) for (const z of [-12, 12]) { b.cyl(4.2, 3.6, 12, x, 0, z, '#d0a56d', 14); for (let k = 0; k < 7; k++) b.box(0.9, 1.1, 0.9, x + Math.cos(k * 0.9) * 3.2, 12, z + Math.sin(k * 0.9) * 3.2, '#d0a56d'); }
    for (let x = -14; x <= 14; x += 2) for (const z of [-11.7, 11.7]) b.box(1, 1.2, 0.6, x, 8, z, '#d0a56d');
    b.box(5, 6, 0.5, 0, 0, 12, '#5b4226');
  },
  wheel(b, spin) { // колесо обозрения
    for (const z of [-2.6, 2.6]) for (const s of [-1, 1]) b.put(new THREE.CylinderGeometry(0.35, 0.5, 29, 8).rotateZ(s * 0.35).translate(s * 5, 13.6, z), '#e9e9e6');
    b.box(16, 1.2, 9, 0, 0, 0, '#8d949b');
    const w = new Build();
    for (const z of [-1.6, 1.6]) w.put(new THREE.TorusGeometry(24, 0.28, 6, 48).translate(0, 0, z), '#f1efe8').put(new THREE.TorusGeometry(17, 0.14, 5, 40).translate(0, 0, z), '#c0c6cc');
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      for (const z of [-1.6, 1.6]) w.put(new THREE.BoxGeometry(24, 0.12, 0.12).translate(12, 0, z).rotateZ(a), '#c0c6cc');
      w.put(new THREE.SphereGeometry(1.5, 10, 8).scale(1, 1.1, 1).translate(Math.cos(a) * 24, Math.sin(a) * 24, 0), ['#d5261c', '#ffc400', '#1f6fc4', '#2f8f5b'][i % 4]);
      w.put(new THREE.SphereGeometry(0.34, 6, 5).translate(Math.cos(a + 0.2) * 24, Math.sin(a + 0.2) * 24, 2), '#fff3d8', true);
    }
    w.put(new THREE.CylinderGeometry(1.4, 1.4, 5.4, 16).rotateX(Math.PI / 2), '#d5261c');
    spin(w, 0, 27, 0, 0.09);
  },
};

// Ставит достопримечательность; крутящиеся части поворачиваются сами
export function landmark(group, name, x, z, a, { y = 0, s = 1, night = 0 } = {}) {
  const b = new Build().at(x, z, a, y, s);
  LANDMARKS[name](b, (part, px, py, pz, speed) => {
    const g = new THREE.Group();
    g.position.set(px, py, pz).applyMatrix4(b.m);
    g.rotation.y = a;
    g.scale.setScalar(s);
    const inner = new THREE.Group();
    g.add(inner);
    part.mesh(inner, { night });
    inner.children[0].onBeforeRender = () => (inner.rotation.z = (performance.now() / 1000) * speed);
    group.add(g);
  });
  b.mesh(group, { night });
}

// Воздушные шары в небе
export function balloons(group, cx, cz, r, n = 6) {
  const b = new Build(), pal = [['#d5261c', '#f4f3ee'], ['#1f6fc4', '#ffc400'], ['#ff7a1a', '#7a3fc4'], ['#2f8f5b', '#f4f3ee'], ['#ffc400', '#d5261c'], ['#ff4fc0', '#1f6fc4']];
  const rnd = mulberry32(8);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * 6.28 + rnd(), d = r * (0.35 + rnd() * 0.6);
    b.at(cx + Math.cos(a) * d, cz + Math.sin(a) * d, rnd() * 6, 75 + rnd() * 80, 1.1 + rnd() * 0.6);
    for (let k = 0; k < 8; k++) b.put(new THREE.SphereGeometry(9, 3, 12, (k / 8) * Math.PI * 2, Math.PI / 4, 0, 2.3).scale(1, 1.12, 1), pal[i % pal.length][k % 2]);
    b.put(new THREE.CylinderGeometry(6.7, 1.6, 5.4, 16, 1, true).translate(0, -9.2, 0), pal[i % pal.length][0]).box(2, 1.5, 2, 0, -15, 0, '#7a4d33');
    for (const s of [-1, 1]) for (const q of [-1, 1]) b.box(0.06, 2.4, 0.06, s * 0.9, -13.6, q * 0.9, '#3b2f26');
  }
  b.mesh(group, { cast: false });
}

// Силуэты далёких кварталов в дымке. skip(x, z) — где не ставить
export function skyline(group, cx, cz, r, fog, night, { n = 130, skip = null } = {}) {
  const rnd = mulberry32(21), parts = [], haze = new THREE.Color(fog), c = new THREE.Color();
  const lit = document.createElement('canvas');
  lit.width = lit.height = 128;
  const g = lit.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const on = rnd() < 0.3;
    g.fillStyle = night > 0.4 ? (on ? '#fff' : '#3a3d48') : '#c9d2da';
    g.fillRect(x * 8 + 2, y * 8 + 2, 4, 5);
  }
  if (night > 0.4) { g.globalCompositeOperation = 'multiply'; g.fillStyle = '#ffdca4'; g.fillRect(0, 0, 128, 128); }
  const map = new THREE.CanvasTexture(lit);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + rnd() * 0.05, d = r + rnd() * 320, x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
    if (skip?.(x, z)) continue;
    const w = 26 + rnd() * 34, h = (rnd() < 0.22 ? 70 + rnd() * 90 : 18 + rnd() * 34), geo = new THREE.BoxGeometry(w, h, w);
    const uv = geo.attributes.uv, nor = geo.attributes.normal, col = new Float32Array(uv.count * 3);
    for (let k = 0; k < uv.count; k++) {
      uv.setXY(k, Math.abs(nor.getY(k)) > 0.5 ? 0 : (uv.getX(k) * w) / 40, Math.abs(nor.getY(k)) > 0.5 ? 0 : (uv.getY(k) * h) / 40);
      c.set(['#8fa0b2', '#b7a99a', '#a5b0ba'][i % 3]).multiplyScalar(night > 0.4 ? 0.35 : 0.8 + 0.25 * nor.getX(k)).lerp(haze, 0.55);
      c.toArray(col, k * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    parts.push(geo.rotateY(-a).translate(x, h / 2 - 2, z));
  }
  group.add(new THREE.Mesh(mergeGeometries(parts), new THREE.MeshBasicMaterial({ map, vertexColors: true, fog: false })));
}

// Первые этажи, карнизы и оборудование на крыше. houses: [{ x, z, w, d, h }] — угол и размеры
export function dressHouses(group, houses, night) {
  const b = new Build(), rnd = mulberry32(15), shop = ['#a63a2e', '#2f5f8f', '#2f6b4a', '#7a5a2c', '#5c3f6b', '#c48a1e'];
  for (const { x, z, w, d, h } of houses) {
    b.at(x + w / 2, z + d / 2);
    const o = 0.35, trim = h > 34 ? '#c3ccd3' : '#e9e2d2';
    for (const s of [-1, 1]) {
      b.box(w + o * 2, 0.9, o, 0, h - 0.35, s * (d / 2 + o / 2), trim).box(o, 0.9, d, s * (w / 2 + o / 2), h - 0.35, 0, trim);
      b.box(w + 0.3, 0.35, 0.3, 0, 3.7, s * (d / 2 + 0.1), trim).box(0.3, 0.35, d, s * (w / 2 + 0.1), 3.7, 0, trim);
    }
    const c = shop[Math.floor(rnd() * shop.length)];
    for (const s of [-1, 1]) {
      const n = Math.max(1, Math.floor(w / 5.2)), m = Math.max(1, Math.floor(d / 5.2));
      for (let i = 0; i < n; i++) b.box(3.6, 2.5, 0.12, (i - (n - 1) / 2) * 5.2, 0.5, s * (d / 2 + 0.05), '#5a7286', true).box(4.1, 0.14, 1.3, (i - (n - 1) / 2) * 5.2, 3.1, s * (d / 2 + 0.6), c);
      for (let i = 0; i < m; i++) b.box(0.12, 2.5, 3.6, s * (w / 2 + 0.05), 0.5, (i - (m - 1) / 2) * 5.2, '#5a7286', true).box(1.3, 0.14, 4.1, s * (w / 2 + 0.6), 3.1, (i - (m - 1) / 2) * 5.2, c);
    }
    for (let i = 0; i < 3; i++) b.box(1.4 + rnd() * 1.6, 1 + rnd() * 1.2, 1.4 + rnd() * 1.6, (rnd() - 0.5) * (w - 5), h, (rnd() - 0.5) * (d - 5), i ? '#9aa0a4' : '#7d8488');
    if (h > 34) b.box(w * 0.5, 4, d * 0.5, 0, h, 0, '#a9b6bf').cyl(0.2, 0.08, 9, 0, h + 4, 0, '#c0c6cc', 6);
    else if (rnd() < 0.3) b.cyl(1.5, 1.5, 2.4, w * 0.22, h + 0.8, d * 0.2, '#8a5a3c', 12).put(new THREE.ConeGeometry(1.8, 1.1, 12).translate(w * 0.22, h + 3.7, d * 0.2), '#5b4632');
  }
  b.mesh(group, { night, rough: 0.85 });
}
