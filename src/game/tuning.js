// Детали тюнинга на любой машине: форму кузова снимаем лучами, поэтому крыло, полосы и номер встают на место у всех
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { glowTexture } from './textures.js';
import { flagAtlas, flagCell, wavingFlag, tickWind } from './flags.js';

const N = 56; // замеров вдоль кузова
const shapes = new Map();
const box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

// Замер кузова: делаем сразу после сборки машины, пока она стоит в начале координат
export function measure(vis, key) {
  for (const w of vis.wheels) {
    vis.root.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(w.spin);
    w.face = Math.sign(w.pivot.position.x) >= 0 ? b.max.x - w.pivot.position.x : w.pivot.position.x - b.min.x;
    w.rad = (b.max.y - b.min.y) / 2;
  }
  if (shapes.has(key)) return (vis.shape = shapes.get(key));
  const { L, W, H } = vis.dims;
  const meshes = [];
  vis.body.traverse((o) => {
    let skip = !o.isMesh;
    for (let p = o; p && !skip; p = p.parent) skip = p === vis.interior || !p.visible;
    if (!skip) meshes.push(o);
  });
  const ray = new THREE.Raycaster(), from = new THREE.Vector3(), dir = new THREE.Vector3();
  const cast = (x, y, z, dx, dy, dz) => {
    ray.set(from.set(x, y, z), dir.set(dx, dy, dz));
    return ray.intersectObjects(meshes, false)[0];
  };
  const line = (x) => Array.from({ length: N + 1 }, (_, i) => {
    const z = -L / 2 + (L * i) / N, h = cast(x, H + 3, z, 0, -1, 0);
    return h ? { z, y: h.point.y, glass: [].concat(h.object.material)[0].transparent } : { z, y: null };
  });
  const side = (y) => {
    const xs = [-0.28, 0, 0.28].map((dz) => cast(W + 2, y, dz - L * 0.04, -1, 0, 0)?.point.x ?? 0);
    return Math.max(...xs);
  };
  const end = (s, x, y) => cast(x, y, s * (L / 2 + 2), 0, 0, -s)?.point.z ?? (s * L) / 2;
  const mid = line(0), solid = mid.filter((p) => p.y !== null);
  // низ бампера и порогов: к нему крепится обвес
  const under = (x, z) => Math.min(0.75, Math.max(0.14, cast(x, -1, z, 0, 1, 0)?.point.y ?? 0.2));
  const shape = {
    mid, left: line(W * 0.17), edge: line(W * 0.3), far: line(W * 0.42),
    door: side(H * 0.4), doorY: H * 0.4,
    front: end(1, W * 0.3, H * 0.42), rear: end(-1, W * 0.3, H * 0.45),
    tail: solid.find((p) => p.z > -L / 2 + 0.22) || { z: -L / 2, y: H * 0.6 },
    nose: solid.filter((p) => !p.glass).at(-1) || { z: L / 2, y: H * 0.5 },
  };
  shape.lowF = under(0, shape.front - 0.12);
  shape.lowR = under(0, shape.rear + 0.12);
  shape.lowS = under(W * 0.42, 0);
  // капот: от носа назад до стекла
  const glass = mid.filter((p) => p.glass).at(-1);
  shape.hoodZ = glass ? (glass.z + L / 2) / 2 : L * 0.3;
  shape.hoodY = mid.reduce((a, b) => (Math.abs(b.z - shape.hoodZ) < Math.abs(a.z - shape.hoodZ) ? b : a)).y || H * 0.5;
  shape.W = W;
  // крыша: почти самая высокая часть кузова; капот — от стекла до носа, пока металл не уходит резко вниз
  const max = Math.max(...solid.map((p) => p.y));
  const roof = solid.filter((p) => !p.glass && p.y > max * 0.9);
  shape.roof = roof.length > 2 ? [roof[0].z, roof.at(-1).z] : null;
  shape.roofY = max;
  shape.roofZ = shape.roof ? (shape.roof[0] + shape.roof[1]) / 2 : 0;
  const start = glass ? glass.z + 0.05 : L * 0.15, hood = [];
  for (const p of solid) if (p.z > start && !p.glass && (!hood.length || Math.abs(p.y - hood.at(-1).y) < 0.09)) hood.push(p);
  shape.hood = hood.length > 4 ? [hood[0].z, hood.at(-1).z] : null;
  // полуширина носа: у болида он уже, чем шаг между замерами
  if (shape.hood) {
    const m = (shape.hood[0] + shape.hood[1]) / 2;
    shape.noseW = Math.min(...[-0.2, 0, 0.2].map((dz) => {
      const y = cast(0, H + 3, m + dz, 0, -1, 0)?.point.y ?? 0;
      let x = 0;
      while (x < W / 2 && Math.abs((cast(x + 0.02, H + 3, m + dz, 0, -1, 0)?.point.y ?? -9) - y) < 0.05) x += 0.02;
      return x;
    }));
  }
  shape.plate = findPlate(cast, vis, W, H, L);
  shapes.set(key, shape);
  return (vis.shape = shape);
}

// Место для номера: самый большой ровный участок борта, не закрытый колёсами. Наклон борта учитываем
function findPlate(cast, vis, W, H, L) {
  const NY = 18, NZ = 44, y0 = H * 0.12, dy = (H * 0.8) / NY, z0 = -L * 0.42, dz = (L * 0.84) / NZ, grid = [];
  const wheels = vis.wheels.filter((w) => w.pivot.position.x > 0).map((w) => ({ y: w.pivot.position.y, z: w.pivot.position.z, r: w.rad + 0.03, x: w.pivot.position.x + w.face }));
  for (let j = 0; j <= NZ; j++) for (let i = 0; i <= NY; i++) {
    const y = y0 + i * dy, z = z0 + j * dz, h = cast(W + 2, y, z, -1, 0, 0);
    const hidden = !h || h.point.x < W * 0.08 || [].concat(h.object.material)[0].transparent || wheels.some((w) => h.point.x < w.x && Math.hypot(w.y - y, w.z - z) < w.r);
    grid.push(hidden ? null : { x: h.point.x, y, z });
  }
  let best = null, top = -Infinity;
  for (const d of [0.76, 0.66, 0.56, 0.48, 0.4, 0.34, 0.28, 0.23]) {
    if (d > H * 0.44 + 0.02) continue;
    const ni = Math.max(2, Math.round(d / dy)), nj = Math.max(2, Math.round(d / dz));
    for (let j = 0; j + nj <= NZ; j++) for (let i = 0; i + ni <= NY; i++) {
      const at = (a, b) => grid[(j + b) * (NY + 1) + i + a], c = [at(0, 0), at(ni, 0), at(0, nj), at(ni, nj)];
      if (c.some((q) => !q)) continue;
      const x = (c[0].x + c[1].x + c[2].x + c[3].x) / 4, my = (c[0].y + c[1].y) / 2, mz = (c[0].z + c[2].z) / 2;
      const ky = (c[1].x + c[3].x - c[0].x - c[2].x) / 2 / (ni * dy), kz = (c[2].x + c[3].x - c[0].x - c[1].x) / 2 / (nj * dz);
      if (Math.abs(ky) > 0.7 || Math.abs(kz) > 0.45) continue;
      let lift = 0, flat = true;
      for (let b = 0; b <= nj && flat; b++) for (let a = 0; a <= ni; a++) {
        const q = at(a, b), off = q ? q.x - (x + ky * (q.y - my) + kz * (q.z - mz)) : 1;
        if (Math.abs(off) > 0.035) { flat = false; break; }
        lift = Math.max(lift, off);
      }
      const score = d * 1.6 - Math.abs(mz) * 0.12 - Math.abs(ky) * 0.25 - Math.abs(kz) * 0.3 - Math.abs(my - H * 0.4) * 0.2;
      if (!flat || score <= top) continue;
      // выступ впереди (зеркало) закрыл бы номер при взгляде спереди: отодвигаемся от него
      let hid = 0;
      for (let b = nj + 1; b <= nj + 5 && j + b <= NZ; b++) for (let a = 0; a <= ni; a++) if ((at(a, b)?.x ?? 0) > x + 0.08) hid = Math.max(hid, (nj + 6 - b) / 5);
      if (score - hid * 0.2 > top) {
        top = score - hid * 0.2;
        best = { d, x: x + lift, y: my, z: mz, ky, kz };
      }
    }
  }
  return best;
}

// полоса вдоль кузова поверх металла (по стёклам не идёт)
function stripe(pts, x, w) {
  const pos = [], idx = [];
  let prev = false;
  for (const p of pts) {
    const ok = p.y !== null && !p.glass;
    if (ok) {
      const k = pos.length / 3;
      pos.push(x - w / 2, p.y + 0.014, p.z, x + w / 2, p.y + 0.014, p.z);
      if (prev && Math.abs(pos[pos.length - 5] - pos[pos.length - 11]) < 0.3) idx.push(k - 2, k, k - 1, k - 1, k, k + 1);
    }
    prev = ok;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// высота кузова в точке: между замеренными линиями — по прямой
const COLUMNS = [[0, 'mid'], [0.17, 'left'], [0.3, 'edge'], [0.42, 'far']];
function heightAt(S, x, z) {
  const k = Math.min(0.42, Math.abs(x) / S.W);
  let i = 1;
  while (i < 3 && COLUMNS[i][0] < k) i++;
  const at = ([, name]) => {
    const line = S[name], f = Math.min(N - 0.001, Math.max(0, ((z - line[0].z) / (line[N].z - line[0].z)) * N)), a = line[Math.floor(f)], b = line[Math.floor(f) + 1];
    return a.y === null || b.y === null || a.glass || b.glass ? null : a.y + (b.y - a.y) * (f % 1);
  };
  if (k === 0) return at(COLUMNS[0]);
  const a = at(COLUMNS[i - 1]), b = at(COLUMNS[i]), t = (k - COLUMNS[i - 1][0]) / (COLUMNS[i][0] - COLUMNS[i - 1][0]);
  return a === null || b === null ? null : a + (b - a) * t;
}

// Наклейка, облегающая кузов. u — поперёк (слева направо для того, кто смотрит на неё), v — от носа к корме или наоборот
function decal(S, half, z0, z1, { flip = false, lift = 0.02, cell = null, flat = false } = {}) {
  const nx = 10, nz = 14, pos = [], uv = [], idx = [], ok = [];
  for (let j = 0; j <= nz; j++) {
    for (let i = 0; i <= nx; i++) {
      const x = -half + (2 * half * i) / nx, z = z0 + ((z1 - z0) * j) / nz, y = heightAt(S, flat ? 0 : x, z);
      const u = flip ? 1 - i / nx : i / nx, v = flip ? j / nz : 1 - j / nz;
      ok.push(y !== null);
      pos.push(x, (y ?? 0) + lift, z);
      uv.push(cell ? cell.u + u * cell.w : u, cell ? cell.v + v * cell.h : v);
    }
  }
  const w = nx + 1;
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const q = [j * w + i, j * w + i + 1, (j + 1) * w + i, (j + 1) * w + i + 1], ys = q.map((k) => pos[k * 3 + 1]);
    if (q.every((k) => ok[k]) && Math.max(...ys) - Math.min(...ys) < 0.2) idx.push(q[0], q[2], q[1], q[1], q[2], q[3]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

const canvas = (w, h, draw) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
};
const poly = (g, pts) => {
  g.beginPath();
  pts.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](x, y));
  g.closePath();
};
const starPts = (x, y, r, k = 0.42, n = 5) => Array.from({ length: n * 2 }, (_, i) => { const a = (i / n) * Math.PI - Math.PI / 2, q = i % 2 ? r * k : r; return [x + Math.cos(a) * q, y + Math.sin(a) * q]; });

// рисунок на капоте и крыше: низ холста — ближе к носу машины
const ART = [
  null,
  (g) => { for (let i = 0; i < 64; i++) if ((i + (i >> 3)) % 2) g.fillRect((i % 8) * 32, (i >> 3) * 32, 32, 32); },
  (g, c) => {
    const tongue = (x, w, h) => { g.beginPath(); g.moveTo(x - w, 256); g.bezierCurveTo(x - w, 256 - h * 0.5, x + w * 0.5, 256 - h * 0.45, x - w * 0.1, 256 - h); g.bezierCurveTo(x + w * 1.3, 256 - h * 0.62, x + w, 256 - h * 0.3, x + w, 256); g.fill(); };
    const set = (k) => [[22, 26, 170], [66, 30, 225], [112, 28, 180], [150, 30, 240], [196, 30, 200], [236, 26, 160]].forEach(([x, w, h]) => tongue(x, w * k, h * k));
    set(1);
    g.fillStyle = '#ffd23e';
    set(0.62);
    g.fillStyle = c;
    set(0.3);
  },
  (g) => { for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) { g.fillStyle = (x + y) % 4 < 2 ? '#25272b' : '#111214'; g.fillRect(x * 8, y * 8, 8, 8); } },
  (g) => { poly(g, [[150, 0], [60, 140], [118, 140], [80, 256], [206, 104], [140, 104], [196, 0]]); g.fill(); },
  (g) => [[128, 128, 74], [44, 50, 34], [212, 50, 34], [44, 210, 34], [212, 210, 34], [128, 22, 18], [128, 236, 18]].forEach((q) => { poly(g, starPts(...q)); g.fill(); }),
  (g, c) => {
    const tone = ['#4c5a35', '#2b3021', '#7c7a52', c];
    g.fillStyle = tone[0];
    g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 46; i++) {
      const x = (i * 97) % 256, y = (i * 61) % 256, r = 18 + ((i * 31) % 22);
      g.fillStyle = tone[1 + (i % 3)];
      poly(g, Array.from({ length: 9 }, (_, k) => { const a = (k / 9) * 6.28, q = r * (0.65 + 0.5 * Math.abs(Math.sin(i * 3 + k * 2.3))); return [x + Math.cos(a) * q * 1.4, y + Math.sin(a) * q]; }));
      g.fill();
    }
  },
  (g, c) => { g.lineWidth = 5; g.strokeStyle = c; for (let r = 0; r < 9; r++) for (let q = 0; q < 8; q++) { poly(g, Array.from({ length: 6 }, (_, k) => [q * 38 + (r % 2) * 19 + Math.sin((k / 6) * 6.283) * 20, r * 33 + Math.cos((k / 6) * 6.283) * 20])); g.stroke(); } },
];

// диск колеса, ось — x, лицом наружу (+x)
function rimGeometry(kind, r) {
  const parts = [new THREE.TorusGeometry(r, r * 0.09, 6, 24).rotateY(Math.PI / 2), new THREE.CylinderGeometry(r * 0.2, r * 0.2, 0.05, 12).rotateZ(Math.PI / 2)];
  const spokes = (n, w, tilt = 0, d = 0.035) => { for (let i = 0; i < n; i++) parts.push(box(d, r, r * w, 0, 0, 0).rotateY(tilt).translate(0, r * 0.5, 0).rotateX((i / n) * Math.PI * 2)); };
  if (kind === 1) spokes(5, 0.26);
  if (kind === 2) spokes(12, 0.08);
  if (kind === 3) parts.push(new THREE.CylinderGeometry(r * 0.96, r * 0.96, 0.02, 28).rotateZ(Math.PI / 2), new THREE.TorusGeometry(r * 0.55, r * 0.05, 5, 22).rotateY(Math.PI / 2).translate(0.012, 0, 0));
  if (kind === 4) spokes(3, 0.42);
  if (kind === 5) spokes(18, 0.16, 0.7, 0.012);
  if (kind === 6) for (const k of [-1, 1]) for (let i = 0; i < 9; i++) parts.push(box(0.028, r * 1.02, r * 0.06, 0, 0, 0).rotateX(k * 0.42).translate(0, r * 0.5, 0).rotateX((i / 9) * Math.PI * 2));
  if (kind === 7) parts.push(new THREE.ExtrudeGeometry(new THREE.Shape(starPts(0, 0, r * 0.97, 0.45).map(([x, y]) => new THREE.Vector2(x, -y))), { depth: 0.035, bevelEnabled: false }).rotateY(Math.PI / 2));
  return merged(parts);
}

const dark = (c) => { const k = new THREE.Color(c); return k.r * 0.3 + k.g * 0.6 + k.b * 0.1 < 0.25; };
function numberTexture(n, shape, color) {
  return canvas(128, 128, (g) => {
    const back = dark(color) ? '#f4f3ee' : '#17191c';
    g.fillStyle = back;
    g.strokeStyle = shape === 2 ? back : color;
    g.lineWidth = 5;
    if (shape === 0) { g.beginPath(); g.arc(64, 64, 61, 0, 7); }
    if (shape === 1) { g.beginPath(); g.rect(8, 14, 112, 100); }
    if (shape === 3) poly(g, [[64, 2], [126, 64], [64, 126], [2, 64]]);
    if (shape !== 2) { g.fill(); g.stroke(); }
    g.fillStyle = color;
    g.font = `850 ${shape === 2 ? 124 : shape === 3 ? 78 : 98}px "Sofia Sans Extra Condensed Variable", sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    if (shape === 2) { g.lineWidth = 12; g.lineJoin = 'round'; g.strokeText(n, 64, 70); }
    g.fillText(n, 64, 70);
  });
}

const FINISH = [
  { roughness: 0.32, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.06, iridescence: 0 },
  { roughness: 0.8, metalness: 0, clearcoat: 0, iridescence: 0 },
  { roughness: 0.34, metalness: 0.65, clearcoat: 1, clearcoatRoughness: 0.08, iridescence: 0 },
  { roughness: 0.07, metalness: 1, clearcoat: 0, iridescence: 0 },
  { roughness: 0.25, metalness: 0.45, clearcoat: 1, clearcoatRoughness: 0.05, iridescence: 1, iridescenceIOR: 1.9 },
  { roughness: 0.52, metalness: 0.4, clearcoat: 0.25, clearcoatRoughness: 0.4, iridescence: 0 },
];

export function removeTune(vis) {
  vis.tuneParts?.forEach((o) => {
    o.removeFromParent();
    o.geometry.dispose();
    const map = o.material.map;
    if (map && map !== glowTexture() && !map.userData.shared) map.dispose();
    o.material.dispose();
  });
  vis.tuneParts = [];
  vis.ticks = [];
}

const merged = (list) => mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g)));
// раскрашенная деталь: цвет хранится в вершинах, поэтому вся фигурка — один меш
const tinted = (color, ...list) => {
  const g = merged(list), c = new THREE.Color(color), a = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < a.length; i += 3) a.set([c.r, c.g, c.b], i);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
};
const ball = (r, x, y, z, sx = 1, sy = 1, sz = 1) => new THREE.SphereGeometry(r, 14, 10).scale(sx, sy, sz).translate(x, y, z);

// штуки на крышу; начало координат — середина крыши
function roofItem(kind, w, len) {
  if (kind === 1) {
    const bars = [-1, 1].flatMap((s) => [box(w * 0.86, 0.035, 0.05, 0, 0.09, s * len * 0.3), box(0.035, 0.035, len * 0.8, s * w * 0.4, 0.1, 0), box(0.04, 0.1, 0.04, s * w * 0.36, 0.04, len * 0.3), box(0.04, 0.1, 0.04, s * w * 0.36, 0.04, -len * 0.3)]);
    return merged([tinted('#17191c', ...bars), tinted('#8a4b2a', box(w * 0.36, 0.2, len * 0.42, -w * 0.18, 0.21, 0)), tinted('#1f6fc4', box(w * 0.3, 0.26, len * 0.34, w * 0.19, 0.24, -len * 0.06)), tinted('#d4af37', box(w * 0.37, 0.03, 0.05, -w * 0.18, 0.22, 0), box(w * 0.31, 0.03, 0.05, w * 0.19, 0.25, -len * 0.06))]);
  }
  if (kind === 3) return merged([tinted('#ffd21a', ball(0.24, 0, 0.2, -0.04, 1, 0.78, 1.3), ball(0.16, 0, 0.5, 0.16), new THREE.ConeGeometry(0.1, 0.2, 10).rotateX(-1.1).translate(0, 0.32, -0.36)), tinted('#ff7a1a', ball(0.07, 0, 0.47, 0.33, 1.3, 0.45, 1.3)), tinted('#111214', ball(0.03, 0.08, 0.55, 0.28), ball(0.03, -0.08, 0.55, 0.28))]);
  if (kind === 4) {
    const horn = [], tip = [];
    for (const s of [-1, 1]) for (let i = 0; i < 7; i++) {
      const a = i * 0.24, x = s * (w * 0.2 + Math.sin(a) * 0.42 + 0.05 * i), y = 0.08 + (1 - Math.cos(a)) * 0.62 + i * 0.012, r = 0.105 - i * 0.0135;
      (i > 4 ? tip : horn).push(new THREE.CylinderGeometry(Math.max(0.008, r - 0.0135), r, 0.15, 10).rotateZ(-s * (1.35 - a * 0.95)).translate(x, y, len * 0.18));
    }
    return merged([tinted('#e9dcc0', ...horn), tinted('#5b4632', ...tip), tinted('#6b4a2b', box(w * 0.44, 0.09, 0.13, 0, 0.045, len * 0.18))]);
  }
  if (kind === 5) {
    const spikes = [], gems = [];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      spikes.push(new THREE.ConeGeometry(0.09, 0.26, 4).translate(Math.sin(a) * 0.3, 0.31, Math.cos(a) * 0.3));
      gems.push(ball(0.04, Math.sin(a) * 0.315, 0.11, Math.cos(a) * 0.315));
    }
    return merged([tinted('#e0b02a', new THREE.CylinderGeometry(0.33, 0.29, 0.2, 24, 1, true).translate(0, 0.1, 0), new THREE.CylinderGeometry(0.28, 0.25, 0.18, 24, 1, true).translate(0, 0.1, 0), new THREE.TorusGeometry(0.3, 0.03, 8, 24).rotateX(Math.PI / 2).translate(0, 0.02, 0), ...spikes), tinted('#d5261c', ...gems)]);
  }
  if (kind === 6) return merged([tinted('#d5261c', new THREE.SphereGeometry(0.3, 18, 8, 0, 6.3, 0, 1.57).scale(1, 0.7, 1)), tinted('#ffc400', new THREE.TorusGeometry(0.3, 0.03, 6, 24).rotateX(Math.PI / 2).translate(0, 0.02, 0)), tinted('#c0c6cc', new THREE.CylinderGeometry(0.02, 0.02, 0.22, 8).translate(0, 0.3, 0))]);
  const fin = new THREE.Shape();
  fin.moveTo(0.42, 0);
  fin.bezierCurveTo(0.2, 0.22, 0.02, 0.5, -0.22, 0.62);
  fin.bezierCurveTo(-0.16, 0.34, -0.2, 0.14, -0.34, 0);
  return tinted('#5d6b78', new THREE.ExtrudeGeometry(fin, { depth: 0.05, bevelEnabled: true, bevelSize: 0.025, bevelThickness: 0.025, bevelSegments: 2 }).translate(0, 0, -0.025).rotateY(-Math.PI / 2));
}

export function applyTune(vis, t, { open = false, shadows = true, flag = null } = {}) {
  removeTune(vis);
  vis.tune = t;
  const S = vis.shape, { L, W, H } = vis.dims;
  const add = (geo, mat, parent = vis.body, cast = true) => {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = cast && shadows;
    parent.add(m);
    vis.tuneParts.push(m);
    return m;
  };
  const std = (color, more) => new THREE.MeshStandardMaterial({ color, roughness: 0.4, metalness: 0.2, ...more });
  const chrome = () => std('#d3d8dd', { metalness: 1, roughness: 0.2 });

  Object.assign(vis.paint, FINISH[t.finish]);
  vis.paint.needsUpdate = true;
  if (vis.base) Object.assign(vis.base, t.finish ? { roughness: Math.max(0.15, FINISH[t.finish].roughness), metalness: FINISH[t.finish].metalness * 0.6 } : { roughness: 0.55, metalness: 0 });
  vis.body.position.y = [0, -0.07, -0.1, 0.12][t.low];
  for (const w of vis.wheels) w.pivot.rotation.z = t.low === 2 ? 0.16 * (Math.sign(w.pivot.position.x) || 1) : 0;

  if (t.stripe) {
    const list = {
      1: () => [stripe(S.left, W * 0.13, W * 0.13), stripe(S.left, -W * 0.13, W * 0.13)],
      2: () => [stripe(S.mid, 0, W * 0.34)],
      3: () => [stripe(S.edge, W * 0.3, W * 0.1), stripe(S.edge, W * 0.19, W * 0.04)],
      4: () => [stripe(S.mid, 0, W * 0.05), stripe(S.left, W * 0.1, W * 0.05), stripe(S.left, -W * 0.1, W * 0.05)],
      5: () => [stripe(S.left, W * 0.18, W * 0.2), stripe(S.mid, W * 0.035, W * 0.035)],
    }[t.stripe]();
    const good = list.filter((g) => g.index.count);
    if (good.length) add(merged(good), std(t.sc, { side: THREE.DoubleSide, roughness: 0.35, polygonOffset: true, polygonOffsetFactor: -2 }), vis.body, false);
  }
  const zones = [S.hood, open ? null : S.roof].filter((z) => z && z[1] - z[0] > 0.3);
  if (t.art) {
    const map = canvas(256, 256, (g) => { g.fillStyle = t.ac; ART[t.art](g, t.ac); });
    const good = zones.map(([a, b]) => decal(S, W * 0.42, a, b, { lift: 0.016 })).filter((g) => g.index.count);
    if (good.length) add(merged(good), std('#ffffff', { map, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.55, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2 }), vis.body, false);
  }
  if (t.wing && !open) {
    const y = S.tail.y, z = S.tail.z, w = W * 0.92, g = [];
    if (t.wing === 1) g.push(box(w * 0.9, 0.05, 0.3, 0, 0, 0).rotateX(0.35).translate(0, y + 0.07, z));
    else if (t.wing === 4) {
      g.push(box(w * 1.06, 0.045, 0.4, 0, 0, 0).rotateX(0.14).translate(0, y + 0.62, z - 0.2));
      for (const s of [-1, 1]) g.push(box(0.03, 0.26, 0.5, s * w * 0.53, y + 0.6, z - 0.2), box(0.045, 0.72, 0.12, 0, 0, 0).rotateX(0.32).translate(s * w * 0.24, y + 0.36, z), box(0.045, 0.05, 0.3, s * w * 0.24, y + 0.7, z - 0.18));
    } else if (t.wing === 5) {
      const fin = new THREE.Shape([[0.75, 0], [0.1, 0.42], [-0.12, 0.42], [-0.16, 0]].map(([x, q]) => new THREE.Vector2(x, q)));
      g.push(new THREE.ExtrudeGeometry(fin, { depth: 0.045, bevelEnabled: false }).translate(0, 0, -0.022).rotateY(-Math.PI / 2).translate(0, y - 0.03, z), box(w * 0.7, 0.04, 0.24, 0, y + 0.05, z));
    } else {
      const h = t.wing === 2 ? 0.38 : 0.34;
      g.push(box(w, 0.045, 0.36, 0, 0, 0).rotateX(0.16).translate(0, y + h, z - 0.06));
      if (t.wing === 3) g.push(box(w, 0.04, 0.28, 0, 0, 0).rotateX(0.24).translate(0, y + h + 0.24, z - 0.12));
      const top = t.wing === 3 ? h + 0.3 : h + 0.1;
      for (const s of [-1, 1]) g.push(box(0.035, top - h + 0.16, 0.46, s * w * 0.5, y + (h + top) / 2, z - 0.08), box(0.05, h, 0.14, s * w * 0.28, y + h / 2, z + 0.02));
    }
    add(merged(g), std(t.wc));
  }
  if (t.kit) {
    const g = [];
    if (t.kit !== 2) {
      g.push(box(W * 0.94, 0.06, 0.42, 0, S.lowF, S.front - 0.04), box(W * 0.86, 0.1, 0.3, 0, S.lowR, S.rear + 0.1));
      for (const s of [-1, 1]) g.push(box(0.1, 0.13, vis.dims.wb * 0.62, s * W * 0.46, S.lowS, 0), box(0.04, 0.2, 0.3, s * W * 0.46, S.lowF + 0.08, S.front - 0.08));
      for (let i = -2; i <= 2; i++) g.push(box(0.035, 0.16, 0.34, i * W * 0.14, S.lowR - 0.04, S.rear + 0.07));
    }
    if (t.kit > 1) for (const w of vis.wheels) {
      const p = w.pivot.position, s = Math.sign(p.x) || 1;
      g.push(new THREE.TorusGeometry(w.rad * 1.14, 0.06, 6, 18, Math.PI).rotateY(Math.PI / 2).scale(2.1, 1, 1).translate(s * (Math.abs(p.x) + w.face - 0.05), p.y, p.z));
    }
    if (t.kit === 3) for (const s of [-1, 1]) for (const k of [0, 1]) g.push(box(0.3, 0.025, 0.22, 0, 0, 0).rotateX(-0.3).translate(s * W * 0.46, S.lowF + 0.2 + k * 0.14, S.front - 0.16 - k * 0.05));
    add(merged(g), std(t.wc, { roughness: 0.55 }));
  }
  if (t.hood && !open) {
    const y = S.hoodY, z = S.hoodZ;
    if (t.hood === 1) {
      add(merged([box(W * 0.34, 0.12, 0.5, 0, y + 0.05, z), box(W * 0.3, 0.05, 0.62, 0, y + 0.11, z - 0.03)]), std(t.wc));
      add(box(W * 0.29, 0.075, 0.02, 0, y + 0.06, z + 0.255), std('#050506'), vis.body, false);
    } else if (t.hood === 2) {
      const g = [box(0.42, 0.2, 0.5, 0, y + 0.08, z), box(0.5, 0.12, 0.34, 0, y + 0.25, z)];
      for (const s of [-1, 1]) g.push(new THREE.CylinderGeometry(0.1, 0.12, 0.16, 12).translate(s * 0.13, y + 0.37, z), new THREE.CylinderGeometry(0.035, 0.035, 0.5, 8).rotateZ(1.2).translate(s * 0.42, y + 0.06, z));
      add(merged(g), chrome());
    } else {
      const g = [];
      for (const s of [-1, 1]) for (let i = 0; i < 5; i++) {
        const q = z - 0.24 + i * 0.12, h = heightAt(S, s * W * 0.2, q);
        if (h !== null) g.push(box(W * 0.2, 0.03, 0.075, 0, 0, 0).rotateX(-0.45).translate(s * W * 0.2, h + 0.025, q));
      }
      if (g.length) add(merged(g), std(t.wc), vis.body, false);
    }
  }
  if (t.pipe) {
    const g = [], tube = (x, y, z, r = 0.06, len = 0.32) => g.push(new THREE.CylinderGeometry(r, r, len, 14, 1, true).rotateX(Math.PI / 2).translate(x, y, z), new THREE.TorusGeometry(r, 0.014, 6, 16).translate(x, y, z - len / 2));
    const y = S.lowR + 0.11, z = S.rear - 0.03;
    if (t.pipe === 1) for (const s of [-1, 1]) tube(s * W * 0.3, y, z, 0.075);
    if (t.pipe === 2) for (const s of [-1, 1]) for (const k of [0, 1]) tube(s * (W * 0.24 + k * 0.15), y, z);
    if (t.pipe === 3) for (const s of [-1, 1]) {
      const len = vis.dims.wb * 0.55, x = s * W * 0.5;
      g.push(new THREE.CylinderGeometry(0.055, 0.055, len, 12).rotateX(Math.PI / 2).translate(x, S.lowS + 0.09, 0), new THREE.CylinderGeometry(0.07, 0.07, len * 0.5, 12).rotateX(Math.PI / 2).translate(x, S.lowS + 0.09, 0), new THREE.CylinderGeometry(0.06, 0.055, 0.22, 12).rotateX(Math.PI / 2).rotateY(s * -0.7).translate(x + s * 0.05, S.lowS + 0.09, -len / 2 - 0.05));
    }
    if (t.pipe === 4) for (const s of [-1, 1]) {
      const x = s * W * 0.36, q = S.tail.z + 0.35, b = heightAt(S, x, q) ?? S.tail.y, h = Math.max(0.5, H + 0.25 - b);
      g.push(new THREE.CylinderGeometry(0.055, 0.055, h, 12).translate(x, b + h / 2, q), new THREE.CylinderGeometry(0.085, 0.085, h * 0.45, 12).translate(x, b + h * 0.45, q), new THREE.CylinderGeometry(0.058, 0.058, 0.2, 12, 1, true).rotateX(-0.8).translate(x, b + h + 0.05, q - 0.06));
    }
    add(merged(g), std('#d3d8dd', { metalness: 1, roughness: 0.2, side: THREE.DoubleSide }));
  }
  if (t.top && !open) {
    const len = S.roof ? S.roof[1] - S.roof[0] : 1;
    const put = (m) => m.position.set(0, S.roofY - 0.01, S.roofZ);
    if (t.top === 2) {
      put(add(merged([box(W * 0.78, 0.12, 0.12, 0, 0.12, len * 0.3), box(0.05, 0.1, 0.05, W * 0.3, 0.04, len * 0.3), box(0.05, 0.1, 0.05, -W * 0.3, 0.04, len * 0.3)]), std('#17191c')));
      const lamp = new THREE.Color(t.hc || '#fff3d8').multiplyScalar(2.4);
      put(add(merged([-2, -1, 0, 1, 2].map((i) => new THREE.CylinderGeometry(0.05, 0.05, 0.02, 14).rotateX(Math.PI / 2).translate(i * W * 0.15, 0.12, len * 0.3 + 0.07))), new THREE.MeshBasicMaterial({ color: lamp }), vis.body, false));
    } else put(add(roofItem(t.top, W, Math.max(0.8, Math.min(1.8, len))), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, side: THREE.DoubleSide })));
    if (t.top === 6) {
      const p = add(merged([box(0.95, 0.02, 0.11, 0, 0, 0), box(0.11, 0.02, 0.95, 0, 0, 0), ball(0.05, 0, 0.02, 0)]), std('#1f6fc4'));
      put(p);
      p.position.y += 0.41;
      vis.ticks.push((time, dt, speed) => (p.rotation.y += dt * (1.5 + Math.abs(speed) * 0.9)));
    }
  }
  if (flag && t.flag) {
    const pick = (t.flag === 1 ? [zones[0], zones[1]] : [zones[zones.length - 1], zones[0]]).find(Boolean);
    if (t.flag < 3 && pick) {
      const hood = pick === S.hood, half = Math.min(W * 0.3, ((pick[1] - pick[0]) * 0.94) / 1.5), mid = (pick[0] + pick[1]) / 2, d = half * 0.75;
      const g = decal(S, half, mid - d, mid + d, { flip: !hood, lift: 0.024, cell: flagCell(flag) });
      add(g, std('#ffffff', { map: flagAtlas(), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.4, metalness: 0, polygonOffset: true, polygonOffsetFactor: -4 }), vis.body, false);
    } else if (t.flag > 2) {
      const big = t.flag === 4, spots = big ? [[W * 0.36, S.tail.z + 0.12]] : [[W * 0.4, S.hoodZ + 0.1], [-W * 0.4, S.hoodZ + 0.1]];
      for (const [x, z] of spots) {
        const h = big ? 1.55 : 0.5, y = (big ? S.tail.y : heightAt(S, x, z) ?? S.hoodY) - 0.03, { geo, mat } = wavingFlag(flag);
        add(merged([new THREE.CylinderGeometry(big ? 0.016 : 0.009, big ? 0.022 : 0.012, h, 7).translate(x, y + h / 2, z), ball(big ? 0.035 : 0.02, x, y + h, z)]), chrome(), vis.body, false);
        const f = add(geo, mat, vis.body, false);
        f.position.set(x, y + h - 0.02, z);
        f.rotation.y = Math.PI / 2; // полотнище летит назад
        f.scale.setScalar(big ? 0.95 : 0.36);
      }
      vis.ticks.push(tickWind);
    }
  }
  if (t.rims || t.tc) for (const w of vis.wheels) {
    const s = Math.sign(w.pivot.position.x) || 1, k = 1 / (w.spin.scale.x || 1);
    if (t.tc) {
      const ring = add(new THREE.TorusGeometry(w.rad * 0.83, w.rad * 0.035, 5, 32).rotateY(Math.PI / 2), std(t.tc, { roughness: 0.7, metalness: 0 }), w.spin, false);
      ring.scale.setScalar(k);
      ring.position.x = s * w.face * k;
    }
    if (!t.rims) continue;
    const back = add(new THREE.CylinderGeometry(w.rad * 0.7, w.rad * 0.7, 0.02, 24).rotateZ(Math.PI / 2), std('#0c0d0f', { roughness: 0.8 }), w.spin, false);
    back.scale.setScalar(k);
    back.position.x = s * w.face * k;
    const rim = add(rimGeometry(t.rims, w.rad * 0.64), std(t.rc, { metalness: 0.6, roughness: 0.25 }), w.spin, false);
    rim.scale.setScalar(k);
    rim.position.x = s * (w.face + 0.02) * k;
    if (s < 0) rim.rotation.y = Math.PI;
  }
  if (t.num) for (const s of [-1, 1]) {
    const q = S.plate || { d: 0.24, x: S.door, y: S.doorY, z: -L * 0.04, ky: 0, kz: 0 };
    const m = add(new THREE.PlaneGeometry(q.d * 0.96, q.d * 0.96), new THREE.MeshStandardMaterial({ map: numberTexture(t.num, t.nf, t.nc), roughness: 0.5, alphaTest: 0.4, polygonOffset: true, polygonOffsetFactor: -2 }), vis.body, false);
    const out = new THREE.Vector3(s, -q.ky, -q.kz).normalize(), up = new THREE.Vector3(0, 1, 0).addScaledVector(out, -out.y).normalize();
    m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(up, out), up, out));
    m.position.set(s * q.x, q.y, q.z).addScaledVector(out, 0.012);
  }
  // у болида борт узкий, поэтому номер есть и на носу
  if (t.num && open && S.hood) {
    const [a, b] = S.hood, mid = (a + b) / 2, half = Math.min(W * 0.13, (b - a) * 0.3, S.noseW * 0.88);
    const g = decal(S, half, mid - half, mid + half, { lift: 0.026, flat: true });
    if (g.index.count) add(g, std('#ffffff', { map: numberTexture(t.num, t.nf, t.nc), alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.5, metalness: 0, polygonOffset: true, polygonOffsetFactor: -4 }), vis.body, false);
  }
  if (t.neon) {
    const c = new THREE.Color(t.neon);
    const glow = add(new THREE.PlaneGeometry(W * 2.2, L * 1.4).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: glowTexture(), color: c.clone(), transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false }), vis.root, false);
    glow.position.y = 0.05;
    glow.renderOrder = 2;
    const bar = add(merged([-1, 1].map((s) => box(0.04, 0.035, vis.dims.wb * 0.66, s * W * 0.46, 0.15, 0))), new THREE.MeshBasicMaterial({ color: c.clone().multiplyScalar(2.2) }), vis.root, false);
    if (t.nm) vis.ticks.push((time) => {
      const k = t.nm === 1 ? 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(time * 4)) : 1;
      if (t.nm === 2) c.setHSL((time * 0.12) % 1, 1, 0.55);
      glow.material.color.copy(c).multiplyScalar(k);
      bar.material.color.copy(c).multiplyScalar(2.2 * k);
    });
  }
}
