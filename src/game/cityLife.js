// Детали учебного города: бордюры, карнизы, магазины с вывесками, скамейки, деревья, свет фонарей
import * as THREE from 'three';
import { samplePolyline } from './map.js';
import { hash2, pointInPoly } from '../core/utils.js';
import { glowTexture } from './textures.js';
import { Build } from './build.js';
import { scatter } from './kit.js';

// плоский четырёхугольник: a — левый нижний угол для зрителя, дальше против часовой стрелки
function quad(buf, a, b, c, d, n, col = null, uv = [0, 0, 1, 1]) {
  const [u0, v0, u1, v1] = uv;
  const i = buf.v(...a, u0, v0, ...n, col);
  buf.v(...b, u1, v0, ...n, col);
  buf.v(...c, u1, v1, ...n, col);
  buf.v(...d, u0, v1, ...n, col);
  buf.tri(i, i + 1, i + 2);
  buf.tri(i, i + 2, i + 3);
}

export function curbs(world, buf) {
  const map = world.map, TOP = 0.13;
  for (const e of map.edges) {
    if (!world.sidewalkWidth(e)) continue;
    const ra = map.junctionR.get(e.a) || 0, rb = map.junctionR.get(e.b) || 0, n = Math.max(1, Math.round(e.len / 3));
    for (const side of [-1, 1]) {
      let prev = null;
      for (let i = 0; i <= n; i++) {
        const s = (i / n) * e.len, p = samplePolyline(e.pts, e.cum, s), o = side * (e.w / 2 + 0.02), nx = -p.dz * side, nz = p.dx * side;
        const x = p.x - p.dz * o, z = p.z + p.dx * o;
        const ok = s >= ra && s <= e.len - rb && !e.crossings.some((c) => Math.abs(c.s - s) < 3) && map.offRoad(x + nx * 0.1, z + nz * 0.1, -0.15);
        const cur = ok ? { x, z, X: x + nx * 0.2, Z: z + nz * 0.2, nx, nz } : null;
        if (cur && prev) {
          const [a, b] = side > 0 ? [cur, prev] : [prev, cur]; // чтобы лицо смотрело на дорогу
          quad(buf, [a.x, 0, a.z], [b.x, 0, b.z], [b.x, TOP, b.z], [a.x, TOP, a.z], [-cur.nx, 0, -cur.nz]);
          quad(buf, [a.x, TOP, a.z], [b.x, TOP, b.z], [b.X, TOP, b.Z], [a.X, TOP, a.Z], [0, 1, 0]);
          quad(buf, [b.X, 0, b.Z], [a.X, 0, a.Z], [a.X, TOP, a.Z], [b.X, TOP, b.Z], [cur.nx, 0, cur.nz]);
        }
        prev = cur;
      }
    }
  }
}

const SHOPS = [['ПРОДУКТЫ', '#2f7d4a'], ['АПТЕКА', '#1f8a5b'], ['КОФЕЙНЯ', '#6b4327'], ['ЦВЕТЫ', '#b8437a'], ['БУЛОЧНАЯ', '#c4711f'], ['ПИЦЦА', '#c3352b'], ['КНИГИ', '#28518f'], ['БАНК', '#1b6e63'],
  ['ОПТИКА', '#3a6fb0'], ['ПЕЛЬМЕННАЯ', '#a13a2a'], ['ОДЕЖДА', '#2d2f36'], ['ИГРУШКИ', '#e0a21a'], ['САЛОН', '#7a4a9c'], ['РЕМОНТ', '#4a5560'], ['СПОРТ', '#d0502a'], ['ЧАЙ И МЁД', '#8a6a1e']];
let signs = null;
function signMap() {
  if (signs) return signs;
  const c = document.createElement('canvas'), g = c.getContext('2d');
  c.width = 1024;
  c.height = 1024;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '800 96px "Sofia Sans Extra Condensed Variable", sans-serif';
  SHOPS.forEach(([t, color], i) => {
    const x = (i % 2) * 512, y = Math.floor(i / 2) * 128;
    g.fillStyle = color;
    g.fillRect(x, y, 512, 128);
    g.fillStyle = '#fffaf0';
    g.fillText(t, x + 256, y + 70, 480);
  });
  signs = new THREE.CanvasTexture(c);
  signs.colorSpace = THREE.SRGBColorSpace;
  signs.anisotropy = 8;
  signs.userData.shared = true;
  return signs;
}
export { signMap };

// Карниз с парапетом, цоколь, магазины на первом этаже и оборудование на крыше одного дома
export function dress(world, b, h, col, { trim, glass, sign }) {
  const ring = b.p, m = ring.length / 2, map = world.map, light = col.clone().lerp(new THREE.Color('#ffffff'), 0.45), dark = new THREE.Color('#8b867e'), low = b.mh > 1;
  let area = 0;
  for (let i = 0; i < m; i++) { const j = (i + 1) % m; area += ring[i * 2] * ring[j * 2 + 1] - ring[j * 2] * ring[i * 2 + 1]; }
  const sgn = area > 0 ? 1 : -1, up = [0, 1, 0];
  area = Math.abs(area / 2);
  for (let i = 0; i < m; i++) {
    const j = (i + 1) % m, len = Math.hypot(ring[j * 2] - ring[i * 2], ring[j * 2 + 1] - ring[i * 2 + 1]);
    if (len < 0.8) continue;
    const ex = (ring[j * 2] - ring[i * 2]) / len, ez = (ring[j * 2 + 1] - ring[i * 2 + 1]) / len, nx = ez * sgn, nz = -ex * sgn, N = [nx, 0, nz];
    const rx = nz, rz = -nx, mx = (ring[i * 2] + ring[j * 2]) / 2, mz = (ring[i * 2 + 1] + ring[j * 2 + 1]) / 2; // r — вправо для зрителя с улицы
    const at = (t, y, o) => [mx + rx * t + nx * o, y, mz + rz * t + nz * o];
    const band = (y0, y1, o, c, back = 0) => {
      const w = len / 2 + o;
      quad(trim, at(-w, y0, o), at(w, y0, o), at(w, y1, o), at(-w, y1, o), N, c);
      quad(trim, at(-w, y1, o), at(w, y1, o), at(w, y1, -back), at(-w, y1, -back), up, c);
      if (back) quad(trim, at(w - o, y1 - 0.7, -back), at(o - w, y1 - 0.7, -back), at(o - w, y1, -back), at(w - o, y1, -back), [-nx, 0, -nz], c);
    };
    band(h - 0.45, h + 0.6, 0.22, light, 0.2);
    if (low) continue;
    band(0, 0.7, 0.07, dark);
    if (h > 11) band(4.05, 4.35, 0.14, light);
    if (len < 7 || h < 7) continue;
    // смотрит ли стена на улицу
    let street = false;
    for (const o of [5, 9, 13]) {
      const p = at(0, 0, o), l = map.locate(p[0], p[2], 0, 0, 12);
      if (l && !l.e.minor && l.e.rank >= 2) street = true;
    }
    if (!street) continue;
    for (let t = -len / 2 + 0.7, k = 0; t + 6.2 < len / 2; t += 6.8, k++) {
      const r = hash2(mx + k * 3.7, mz - k * 1.9);
      if (r > 0.72) continue;
      const id = Math.floor((r / 0.72) * SHOPS.length), c = new THREE.Color(SHOPS[id][1]), u = (id % 2) / 2, v = 1 - (Math.floor(id / 2) + 1) / 8;
      const pane = (a, w, y0, y1) => quad(glass, at(t + a, y0, 0.12), at(t + a + w, y0, 0.12), at(t + a + w, y1, 0.12), at(t + a, y1, 0.12), N);
      quad(trim, at(t, 0, 0.09), at(t + 6.2, 0, 0.09), at(t + 6.2, 3.1, 0.09), at(t, 3.1, 0.09), N, c.clone().multiplyScalar(0.55));
      pane(0.2, 2.1, 0.55, 2.9);
      pane(2.55, 1.1, 0.1, 2.9);
      pane(3.9, 2.1, 0.55, 2.9);
      quad(sign, at(t, 3.1, 0.24), at(t + 6.2, 3.1, 0.24), at(t + 6.2, 4, 0.24), at(t, 4, 0.24), N, null, [u, v, u + 0.5, v + 0.125]);
      quad(trim, at(t, 4, 0.24), at(t + 6.2, 4, 0.24), at(t + 6.2, 4, 0), at(t, 4, 0), up, c);
      if (id % 3 === 0) { // маркиза
        const s = Math.SQRT1_2;
        for (let q = 0; q < 6; q++) quad(trim, at(t + q * 1.033, 2.55, 1.2), at(t + (q + 1) * 1.033, 2.55, 1.2), at(t + (q + 1) * 1.033, 3.1, 0.24), at(t + q * 1.033, 3.1, 0.24), [nx * s, s, nz * s], q % 2 ? c : new THREE.Color('#f4f1e8'));
      }
    }
  }
  if (area < 150) return;
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < m; i++) { x0 = Math.min(x0, ring[i * 2]); x1 = Math.max(x1, ring[i * 2]); z0 = Math.min(z0, ring[i * 2 + 1]); z1 = Math.max(z1, ring[i * 2 + 1]); }
  const n = Math.min(6, 2 + Math.floor(area / 400)), grey = new THREE.Color();
  for (let k = 0; k < n; k++) {
    const x = x0 + hash2(x0 + k, z1) * (x1 - x0), z = z0 + hash2(z0 - k, x1) * (z1 - z0), s = 0.8 + hash2(x, z) * 1.1, H = h + 0.9 + hash2(z, x) * 1.6;
    const inside = (px, pz) => pointInPoly(px, pz, ring) && !(b.holes || []).some((q) => pointInPoly(px, pz, q));
    if (![[-s, -s], [s, -s], [s, s], [-s, s]].every(([a, c]) => inside(x + a * 1.4, z + c * 1.4))) continue;
    grey.set(k % 3 ? '#a4a8aa' : '#8f6f58');
    for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const p = (t, y) => [x + nx * s + nz * t * s, y, z + nz * s - nx * t * s];
      quad(trim, p(-1, h), p(1, h), p(1, H), p(-1, H), [nx, 0, nz], grey);
    }
    quad(trim, [x - s, H, z + s], [x + s, H, z + s], [x + s, H, z - s], [x - s, H, z - s], up, grey);
  }
}

// ---------- деревья ----------
const TREES = { street: ['tree_default_fall', 'tree_detailed', 'tree_oak', 'tree_fat'], park: ['tree_oak', 'tree_detailed', 'tree_fat', 'tree_pineRoundC', 'tree_pineTallA_detailed', 'tree_oak_fall'] };
export async function plant(world, list, bushes) {
  const lists = new Map(), r = (t, k) => hash2(t.x * 1.7 + k, t.z - k * 3.1);
  const put = (name, t) => (lists.get(name) || lists.set(name, []).get(name)).push(t);
  for (const t of list) {
    const set = TREES[t.park ? 'park' : 'street'], v = r(t, 1);
    const name = !t.park && v < 0.12 ? set[0] : set[t.park ? Math.floor(v * set.length) : 1 + Math.floor(r(t, 2) * 3)];
    put(name, { x: t.x, z: t.z, a: v * 6.28, s: (name.includes('pine') ? 8.5 : 6.4) * t.s });
  }
  for (const t of bushes) put('plant_bushLarge', { x: t.x, z: t.z, a: r(t, 1) * 6.28, s: 0.9 + r(t, 2) * 0.5 });
  for (const [name, l] of lists) {
    const g = await scatter(`nature/${name}`, l, { cast: world.shadows && name !== 'plant_bushLarge', receive: false, fit: true, tile: 160 });
    const inst = [];
    g.traverse((o) => o.isInstancedMesh && inst.push(o));
    for (const o of inst) {
      world.group.add(o);
      world.registerChunk(o, o.boundingSphere);
    }
  }
}

// ---------- скамейки и урны ----------
export function benches(world, groupByCell) {
  const map = world.map, list = [];
  for (const e of map.edges) {
    if (e.minor || e.rank < 2 || e.len < 40) continue;
    for (let s = 18; s < e.len - 14; s += 34) {
      const side = hash2(e.id, s) < 0.5 ? 1 : -1, o = side * (e.w / 2 + world.sidewalkWidth(e) + 0.45), p = samplePolyline(e.pts, e.cum, s);
      const x = p.x - p.dz * o, z = p.z + p.dx * o;
      if (!map.offRoad(x, z, 1.2) || map.insideBuilding(x, z) || map.insideBuilding(x - p.dz * side, z + p.dx * side)) continue;
      list.push({ x, z, a: Math.atan2(p.dz * side, -p.dx * side) });
    }
  }
  if (!list.length) return;
  const b = new Build();
  for (const z of [-0.18, 0, 0.18]) b.box(1.7, 0.06, 0.14, 0, 0.42, z, '#9a6a3c');
  for (const y of [0.62, 0.8]) b.box(1.7, 0.13, 0.05, 0, y, -0.27, '#9a6a3c');
  for (const x of [-0.7, 0.7]) b.box(0.07, 0.42, 0.46, x, 0, 0, '#2f3438').box(0.07, 0.95, 0.06, x, 0, -0.31, '#2f3438');
  b.cyl(0.2, 0.25, 0.75, 1.5, 0, -0.05, '#3f5a48', 10);
  const tmp = new THREE.Group();
  b.mesh(tmp);
  const { geometry, material } = tmp.children[0], d = new THREE.Object3D();
  world.mat(material);
  for (const group of groupByCell(list)) {
    const inst = new THREE.InstancedMesh(geometry, material, group.length);
    group.forEach((p, i) => {
      d.position.set(p.x, 0, p.z);
      d.rotation.y = p.a;
      d.updateMatrix();
      inst.setMatrixAt(i, d.matrix);
    });
    world.addInstanced(inst, { cast: true });
  }
}

// ---------- круги света под фонарями ----------
export function pools(world, groupByCell) {
  if (!world.lampPositions.length) return;
  const geo = new THREE.PlaneGeometry(17, 17).rotateX(-Math.PI / 2), d = new THREE.Object3D();
  world.poolMat = world.mat(new THREE.MeshBasicMaterial({ map: glowTexture(), color: 0xffc98a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -12 }));
  world.pools = [];
  for (const group of groupByCell(world.lampPositions)) {
    const inst = new THREE.InstancedMesh(geo, world.poolMat, group.length);
    group.forEach((l, i) => {
      d.position.set(l.x + Math.sin(l.yaw) * 2.6, 0.075, l.z + Math.cos(l.yaw) * 2.6);
      d.updateMatrix();
      inst.setMatrixAt(i, d.matrix);
    });
    world.addInstanced(inst).renderOrder = 3;
    world.pools.push(inst);
  }
}
