// Процедурные 3D-модели автомобилей (без внешних ассетов)
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { plateTexture, checkerTexture, shadowBlobTexture } from './textures.js';
import { buildCabin } from './cabin.js';
import { softSun } from './glare.js';

export const BODY_TYPES = {
  hatch: { L: 3.95, W: 1.76, H: 1.5, wb: 2.5, r: 0.31, zb: 0.16, belt: 0.93, hoodF: 0.8, rearH: 0.98, hoodLen: 0.95, wsRun: 0.7, roofLen: 1.45, rwRun: 0.42, pillars: [0.05] },
  sedan: { L: 4.6, W: 1.8, H: 1.45, wb: 2.7, r: 0.32, zb: 0.16, belt: 0.92, hoodF: 0.78, rearH: 0.95, hoodLen: 1.2, wsRun: 0.75, roofLen: 1.25, rwRun: 0.65, pillars: [0.0] },
  wagon: { L: 4.7, W: 1.82, H: 1.5, wb: 2.75, r: 0.32, zb: 0.16, belt: 0.93, hoodF: 0.8, rearH: 1.0, hoodLen: 1.15, wsRun: 0.75, roofLen: 2.0, rwRun: 0.3, pillars: [0.25, -0.85] },
  suv: { L: 4.7, W: 1.92, H: 1.78, wb: 2.8, r: 0.38, zb: 0.24, belt: 1.12, hoodF: 1.0, rearH: 1.18, hoodLen: 1.15, wsRun: 0.6, roofLen: 2.0, rwRun: 0.3, pillars: [0.25, -0.85] },
  ev: { L: 4.7, W: 1.88, H: 1.44, wb: 2.88, r: 0.34, zb: 0.15, belt: 0.88, hoodF: 0.72, rearH: 0.92, hoodLen: 1.05, wsRun: 0.95, roofLen: 1.15, rwRun: 1.1, pillars: [0.15] },
  sport: { L: 4.45, W: 1.94, H: 1.24, wb: 2.62, r: 0.34, zb: 0.12, belt: 0.8, hoodF: 0.62, rearH: 0.86, hoodLen: 1.35, wsRun: 0.85, roofLen: 0.75, rwRun: 0.9, pillars: [] },
  super: { L: 4.55, W: 2.02, H: 1.14, wb: 2.7, r: 0.35, zb: 0.1, belt: 0.74, hoodF: 0.55, rearH: 0.86, hoodLen: 1.45, wsRun: 0.9, roofLen: 0.6, rwRun: 1.0, pillars: [] },
  van: { L: 5.4, W: 2.0, H: 2.45, wb: 3.3, r: 0.36, zb: 0.2, belt: 1.15, hoodF: 1.02, rearH: 1.18, hoodLen: 0.65, wsRun: 0.6, roofLen: 4.08, rwRun: 0.02, pillars: [], frontWindowsOnly: true },
};

// ---------- общие материалы ----------
let shared = null;
function sharedMats() {
  if (shared) return shared;
  shared = {
    glass: softSun(new THREE.MeshPhysicalMaterial({ color: 0x0e151c, metalness: 0.1, roughness: 0.04, transparent: true, opacity: 0.72, envMapIntensity: 1.6, side: THREE.DoubleSide })),
    trim: new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.7, metalness: 0.1 }),
    clearGlass: softSun(new THREE.MeshPhysicalMaterial({ color: 0x1a242c, metalness: 0.1, roughness: 0.04, transparent: true, opacity: 0.26, envMapIntensity: 1.2, side: THREE.DoubleSide, depthWrite: false })),
    chrome: new THREE.MeshStandardMaterial({ color: 0xdfe3e8, roughness: 0.12, metalness: 1 }),
    tire: new THREE.MeshStandardMaterial({ color: 0x18181a, roughness: 0.92 }),
    rim: new THREE.MeshStandardMaterial({ color: 0xb8bec6, roughness: 0.22, metalness: 0.9 }),
    brake: new THREE.MeshStandardMaterial({ color: 0x2a2a2c, roughness: 0.6, metalness: 0.5 }),
    liner: new THREE.MeshStandardMaterial({ color: 0x0b0b0c, roughness: 1, side: THREE.DoubleSide }),
    interior: new THREE.MeshStandardMaterial({ color: 0x1c1d20, roughness: 0.85 }),
    interiorLight: new THREE.MeshStandardMaterial({ color: 0x3a3b40, roughness: 0.8 }),
    plateBlank: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 }),
    blob: new THREE.MeshBasicMaterial({ map: shadowBlobTexture(), transparent: true, depthWrite: false, opacity: 0.85 }),
  };
  return shared;
}

const geoCache = new Map();
const plates = [];
function getPlate(region) {
  const key = String(region);
  const list = plates.filter((p) => p.region === key);
  if (list.length < 6) {
    const tex = plateTexture(key, Math.floor(Math.random() * 1e9));
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.45, metalness: 0.1 });
    plates.push({ region: key, mat });
    return mat;
  }
  return list[Math.floor(Math.random() * list.length)].mat;
}

function mirrorX(geo) {
  const g = geo.clone();
  g.scale(-1, 1, 1);
  if (g.index) {
    const idx = g.index.array;
    for (let i = 0; i < idx.length; i += 3) {
      const t = idx[i + 1];
      idx[i + 1] = idx[i + 2];
      idx[i + 2] = t;
    }
  } else {
    // неиндексированная — переставляем вершины треугольников
    for (const name of Object.keys(g.attributes)) {
      const a = g.attributes[name];
      const s = a.itemSize;
      for (let i = 0; i < a.count; i += 3) {
        for (let k = 0; k < s; k++) {
          const t = a.array[(i + 1) * s + k];
          a.array[(i + 1) * s + k] = a.array[(i + 2) * s + k];
          a.array[(i + 2) * s + k] = t;
        }
      }
    }
  }
  return g;
}

function clipPolyU(poly, a, b) {
  const clip = (pts, inside, inter) => {
    const out = [];
    for (let i = 0; i < pts.length; i++) {
      const cur = pts[i], prev = pts[(i + pts.length - 1) % pts.length];
      const ci = inside(cur), pi = inside(prev);
      if (ci) {
        if (!pi) out.push(inter(prev, cur));
        out.push(cur);
      } else if (pi) out.push(inter(prev, cur));
    }
    return out;
  };
  const at = (u) => (p, q) => {
    const t = (u - p[0]) / (q[0] - p[0]);
    return [u, p[1] + t * (q[1] - p[1])];
  };
  let r = clip(poly, (p) => p[0] >= a, at(a));
  if (r.length) r = clip(r, (p) => p[0] <= b, at(b));
  return r;
}

function extrudeProfile(points, depth, bevel) {
  const shape = new THREE.Shape(points.map(([u, v]) => new THREE.Vector2(u, v)));
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel * 0.8,
    bevelSegments: 4,
    curveSegments: 10,
  });
  geo.rotateY(-Math.PI / 2);
  geo.translate(depth / 2, 0, 0);
  geo.computeVertexNormals();
  return geo;
}

// вырезаем верх кузова между точками профиля a и b, оставляя полосы по краям
function openTop(geo, a, b, x1, x0) {
  const p = geo.attributes.position, pos = [], top = Math.min(a[1], b[1]) + 0.02;
  for (let i = 0; i < p.count; i += 3) {
    const v = [0, 1, 2].map((k) => [p.getX(i + k), p.getY(i + k), p.getZ(i + k)]);
    const zs = v.map((q) => q[2]);
    const cut = v.every((q) => q[1] > top && q[2] > a[0] - 0.12 && q[2] < b[0] + 0.12) && Math.max(...zs) - Math.min(...zs) > (b[0] - a[0]) * 0.7 && Math.max(...v.map((q) => q[0])) - Math.min(...v.map((q) => q[0])) > x1;
    if (!cut) pos.push(...v.flat());
  }
  const off = 0.048, y = (z) => a[1] + ((b[1] - a[1]) * (z - a[0])) / (b[0] - a[0]) + off;
  const z0 = a[0] - 0.03, z1 = b[0] + 0.03;
  const strip = (xa, xb, za, zb) => {
    const q = [[xa, y(za), za], [xa, y(zb), zb], [xb, y(zb), zb], [xb, y(za), za]];
    pos.push(...q[0], ...q[1], ...q[2], ...q[0], ...q[2], ...q[3]);
  };
  strip(-x1, -x0, z0, z1);
  strip(x0, x1, z0, z1);
  strip(-x0, x0, z0, z0 + 0.1);
  strip(-x0, x0, z1 - 0.1, z1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

function quad(a, b, c, d) {
  const g = new THREE.BufferGeometry();
  const pos = new Float32Array([...a, ...b, ...c, ...a, ...c, ...d]);
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1]), 2));
  g.computeVertexNormals();
  return g;
}

function box(w, h, d, x, y, z, rounded = 0) {
  const g = rounded > 0 ? new RoundedBoxGeometry(w, h, d, 2, Math.min(rounded, w / 2.1, h / 2.1, d / 2.1)) : new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  return g;
}

function buildGeometry(typeId) {
  if (geoCache.has(typeId)) return geoCache.get(typeId);
  const T = BODY_TYPES[typeId];
  const { L, W, H, wb, r, zb, belt, hoodF, rearH, hoodLen, wsRun, roofLen, rwRun } = T;
  const hl = L / 2;
  const wsBase = hl - hoodLen;
  const roofF = wsBase - wsRun;
  const roofR = roofF - roofLen;
  const rwBase = roofR - rwRun;
  const uF = wb / 2 + 0.04, uR = -wb / 2 + 0.04;
  const ra = r + 0.06;

  // ---- нижняя часть кузова ----
  const lower = [];
  lower.push([-hl + 0.1, zb + 0.03]);
  lower.push([-hl - 0.01, zb + 0.22]);
  lower.push([-hl - 0.02, rearH - 0.16]);
  lower.push([-hl + 0.12, rearH]);
  lower.push([Math.max(rwBase + 0.05, -hl + 0.2), Math.max(belt, rearH - 0.02)]);
  lower.push([wsBase, belt]);
  lower.push([hl - 0.32, hoodF + 0.03]);
  lower.push([hl - 0.06, hoodF - 0.06]);
  lower.push([hl + 0.01, hoodF - 0.24]);
  lower.push([hl - 0.01, zb + 0.2]);
  lower.push([hl - 0.14, zb + 0.02]);
  const arch = (uc) => {
    const a0 = Math.asin(Math.max(-1, Math.min(1, (zb - r) / ra)));
    const n = 14;
    for (let i = 0; i <= n; i++) {
      const a = a0 + ((Math.PI - 2 * a0) * i) / n;
      lower.push([uc + ra * Math.cos(a), r + ra * Math.sin(a)]);
    }
  };
  arch(uF);
  arch(uR);
  const lowerGeo = extrudeProfile(lower, W - 0.12, 0.06);
  // тот же кузов с проёмом под стёклами: видно салон
  const openLowerGeo = openTop(lowerGeo, lower[4], lower[5], (W - 0.12) / 2, (W - 0.2) / 2 - 0.09);

  // ---- кабина ----
  const Wc = W - 0.2;
  const cab = [
    [rwBase, belt - 0.03],
    [wsBase + 0.02, belt - 0.03],
    [roofF, H - 0.02],
    [(roofF + roofR) / 2, H],
    [roofR, H - 0.02],
  ];
  const cabGeo = extrudeProfile(cab, Wc - 0.08, 0.05);
  const sideX = Wc / 2 + 0.005 + 0.012;

  // открытая кабина (крыша на стойках) — для машин, где видно водителя
  const openParts = [extrudeProfile([[roofR + 0.02, H - 0.05], [roofF - 0.02, H - 0.05], [roofF - 0.02, H - 0.02], [(roofF + roofR) / 2, H], [roofR + 0.02, H - 0.02]], Wc - 0.08, 0.04)];
  const post = (u0, v0, u1, v1, w) => {
    const len = Math.hypot(u1 - u0, v1 - v0);
    for (const s of [1, -1]) {
      const g = new RoundedBoxGeometry(0.07, w, len, 2, 0.02);
      g.rotateX(-Math.atan2(v1 - v0, u1 - u0));
      g.translate(s * (Wc / 2 - 0.035), (v0 + v1) / 2, (u0 + u1) / 2);
      openParts.push(g.index ? g.toNonIndexed() : g);
    }
  };
  post(wsBase, belt - 0.02, roofF, H - 0.05, 0.08);
  post(rwBase, belt - 0.02, roofR, H - 0.05, 0.12);
  for (const p of T.pillars) post((roofF + roofR) / 2 + p, belt - 0.02, (roofF + roofR) / 2 + p + 0.001, H - 0.04, 0.1);
  const openCabGeo = mergeGeometries(openParts);

  // ---- стёкла ----
  const glassGeos = [];
  const vb = belt + 0.07, vt = H - 0.08;
  const fU = (v) => wsBase - ((v - belt) / (H - belt)) * wsRun - 0.1;
  const rU = (v) => rwBase + ((v - belt) / (H - belt)) * rwRun + 0.1;
  const win = [[rU(vb), vb], [fU(vb), vb], [fU(vt), vt], [rU(vt), vt]];
  const cuts = [];
  if (T.frontWindowsOnly) {
    cuts.push([wsBase - wsRun - 0.9, fU(vb)]);
  } else {
    const mid = (roofF + roofR) / 2;
    const pil = [...T.pillars.map((p) => mid + p)].sort((a, b) => a - b);
    let start = -99;
    for (const p of pil) {
      cuts.push([start, p - 0.05]);
      start = p + 0.05;
    }
    cuts.push([start, 99]);
  }
  for (const [a, b] of cuts) {
    const poly = clipPolyU(win, a, b);
    if (poly.length < 3) continue;
    const shape = new THREE.Shape(poly.map(([u, v]) => new THREE.Vector2(u, v)));
    const sg = new THREE.ShapeGeometry(shape);
    sg.rotateY(-Math.PI / 2);
    const right = sg.clone();
    right.translate(-sideX, 0, 0);
    const left = mirrorX(right);
    glassGeos.push(right.toNonIndexed(), left.toNonIndexed());
  }
  // лобовое
  {
    const e = [-wsRun, H - belt];
    const len = Math.hypot(e[0], e[1]);
    const n = [e[1] / len, -e[0] / len];
    const off = 0.06;
    const a = [wsBase - 0.02, belt + 0.03];
    const b = [roofF + 0.02, H - 0.05];
    const xw = Wc / 2 - 0.06;
    const p = (u, v, x) => [x, v + n[1] * off, u + n[0] * off];
    glassGeos.push(quad(p(a[0], a[1], xw), p(a[0], a[1], -xw), p(b[0], b[1], -xw), p(b[0], b[1], xw)));
  }
  // заднее
  if (!T.frontWindowsOnly) {
    const a = [rwBase + 0.04, Math.max(belt, rearH - 0.02) + 0.04];
    const b = [roofR - 0.02, H - 0.05];
    const e = [b[0] - a[0], b[1] - a[1]];
    const len = Math.hypot(e[0], e[1]);
    const n = [-e[1] / len, e[0] / len];
    const off = 0.06;
    const xw = Wc / 2 - 0.08;
    const p = (u, v, x) => [x, v + n[1] * off, u + n[0] * off];
    glassGeos.push(quad(p(a[0], a[1], -xw), p(a[0], a[1], xw), p(b[0], b[1], xw), p(b[0], b[1], -xw)));
  }
  const glassGeo = mergeGeometries(glassGeos.map((g) => (g.index ? g.toNonIndexed() : g)));

  // ---- отделка: бамперы, решётка, пороги, зеркала ----
  const trim = [];
  trim.push(box(W - 0.1, 0.16, 0.16, 0, zb + 0.1, hl - 0.02, 0.05));
  trim.push(box(W - 0.1, 0.16, 0.16, 0, zb + 0.1, -hl + 0.04, 0.05));
  trim.push(box(W * 0.42, 0.12, 0.06, 0, hoodF - 0.33, hl + 0.005, 0.03));
  const skirtLen = uF - uR - 2 * ra - 0.05;
  trim.push(box(0.06, 0.1, skirtLen, W / 2 - 0.04, zb + 0.06, (uF + uR) / 2, 0.02));
  trim.push(box(0.06, 0.1, skirtLen, -W / 2 + 0.04, zb + 0.06, (uF + uR) / 2, 0.02));
  const trimGeo = mergeGeometries(trim.map((g) => g.toNonIndexed()));

  const mirrorGeo = mergeGeometries([
    box(0.2, 0.11, 0.09, Wc / 2 + 0.13, belt + 0.1, wsBase - 0.15, 0.03),
    box(0.2, 0.11, 0.09, -Wc / 2 - 0.13, belt + 0.1, wsBase - 0.15, 0.03),
  ].map((g) => g.toNonIndexed()));

  const chromeGeo = mergeGeometries([
    box(0.12, 0.025, 0.02, W / 2 - 0.035, belt - 0.12, (wsBase + roofF) / 2 - 0.5, 0.01),
    box(0.12, 0.025, 0.02, -W / 2 + 0.035, belt - 0.12, (wsBase + roofF) / 2 - 0.5, 0.01),
    (() => { const c = new THREE.CylinderGeometry(0.035, 0.035, 0.12, 10); c.rotateX(Math.PI / 2); c.translate(0.45, zb + 0.06, -hl + 0.02); return c; })(),
  ].map((g) => g.toNonIndexed()));

  // ---- фары ----
  const lx = W / 2 - 0.3;
  const lv = hoodF - 0.17;
  const headGeo = mergeGeometries([
    box(0.36, 0.1, 0.08, lx, lv, hl + 0.03, 0.03),
    box(0.36, 0.1, 0.08, -lx, lv, hl + 0.03, 0.03),
  ].map((g) => g.toNonIndexed()));
  const tv = Math.min(rearH - 0.14, belt + 0.02);
  const tailGeo = mergeGeometries([
    box(0.42, 0.12, 0.07, lx + 0.02, tv, -hl - 0.045, 0.03),
    box(0.42, 0.12, 0.07, -lx - 0.02, tv, -hl - 0.045, 0.03),
  ].map((g) => g.toNonIndexed()));
  const turnLGeo = mergeGeometries([
    box(0.1, 0.06, 0.06, lx + 0.25, lv - 0.02, hl + 0.02, 0.02),
    box(0.1, 0.06, 0.06, lx + 0.2, tv - 0.11, -hl - 0.04, 0.02),
    box(0.03, 0.03, 0.1, Wc / 2 + 0.2, belt + 0.07, wsBase - 0.15, 0.01),
  ].map((g) => g.toNonIndexed()));
  const turnRGeo = mirrorX(turnLGeo);

  // ---- колёса ----
  const tw = typeId === 'super' || typeId === 'sport' ? 0.27 : typeId === 'suv' || typeId === 'van' ? 0.25 : 0.21;
  const prof = [];
  const ri = r * 0.64;
  prof.push(new THREE.Vector2(ri, -tw / 2));
  prof.push(new THREE.Vector2(r - 0.04, -tw / 2));
  prof.push(new THREE.Vector2(r - 0.01, -tw / 2 + 0.03));
  prof.push(new THREE.Vector2(r, 0));
  prof.push(new THREE.Vector2(r - 0.01, tw / 2 - 0.03));
  prof.push(new THREE.Vector2(r - 0.04, tw / 2));
  prof.push(new THREE.Vector2(ri, tw / 2));
  const tireGeo = new THREE.LatheGeometry(prof, 28);
  tireGeo.rotateZ(Math.PI / 2);
  const rimParts = [];
  const ring = new THREE.TorusGeometry(ri - 0.015, 0.028, 8, 28);
  ring.rotateY(Math.PI / 2);
  ring.translate(tw / 2 - 0.035, 0, 0);
  rimParts.push(ring);
  const hub = new THREE.CylinderGeometry(0.07, 0.08, 0.06, 12);
  hub.rotateZ(Math.PI / 2);
  hub.translate(tw / 2 - 0.04, 0, 0);
  rimParts.push(hub);
  for (let i = 0; i < 5; i++) {
    const s = new THREE.BoxGeometry(0.04, ri - 0.06, 0.055);
    s.translate(0, (ri - 0.06) / 2 + 0.04, 0);
    s.rotateX((i / 5) * Math.PI * 2);
    s.translate(tw / 2 - 0.045, 0, 0);
    rimParts.push(s);
  }
  const rimGeo = mergeGeometries(rimParts.map((g) => (g.index ? g.toNonIndexed() : g)));
  const discGeo = new THREE.CylinderGeometry(ri - 0.03, ri - 0.03, 0.02, 20);
  discGeo.rotateZ(Math.PI / 2);
  discGeo.translate(-0.02, 0, 0);

  const linerGeo = new THREE.CylinderGeometry(ra - 0.01, ra - 0.01, W - 0.2, 20, 1, true, -0.35, Math.PI + 0.7);
  linerGeo.rotateZ(Math.PI / 2);

  const res = {
    T, lowerGeo, openLowerGeo, cabGeo, openCabGeo, glassGeo, trimGeo, mirrorGeo, chromeGeo, headGeo, tailGeo, turnLGeo, turnRGeo,
    tireGeo, rimGeo, discGeo, linerGeo,
    wheelPos: [
      [W / 2 - tw / 2 - 0.04, r, uF, true],
      [-(W / 2 - tw / 2 - 0.04), r, uF, true],
      [W / 2 - tw / 2 - 0.04, r, uR, false],
      [-(W / 2 - tw / 2 - 0.04), r, uR, false],
    ],
    tw, ra, uF, uR, wsBase, roofF, roofR, rwBase, Wc, hl,
  };
  geoCache.set(typeId, res);
  return res;
}

export function makePaint(color) {
  return softSun(new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(color),
    metalness: 0.55,
    roughness: 0.32,
    clearcoat: 1,
    clearcoatRoughness: 0.06,
    envMapIntensity: 1.25,
  }));
}

function lightMat(color, emissive) {
  return new THREE.MeshStandardMaterial({ color, emissive, emissiveIntensity: 0.2, roughness: 0.2, metalness: 0.1 });
}

// ---------- машина ----------
export class CarVisual {
  constructor(typeId, { color = '#c0392b', region = 77, interior = false, taxi = false, ambulance = false, shadows = true, seeThrough = false } = {}) {
    const S = sharedMats();
    const G = buildGeometry(typeId);
    this.G = G;
    this.T = G.T;
    this.dims = { L: G.T.L, W: G.T.W, H: G.T.H, wb: G.T.wb, r: G.T.r };
    this.root = new THREE.Group();
    this.body = new THREE.Group();
    this.root.add(this.body);

    this.paint = makePaint(ambulance ? '#f4f4f2' : taxi ? '#f5c400' : color);
    this.head = lightMat(0xf4f4f0, 0xfff3d6);
    this.tail = lightMat(0x5a0a0a, 0xff1a10);
    this.turnL = lightMat(0x664000, 0xff9a10);
    this.turnR = this.turnL.clone();

    const add = (geo, mat, parent = this.body, cast = true) => {
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = cast && shadows;
      m.receiveShadow = false;
      parent.add(m);
      return m;
    };
    this.lowerMesh = add(seeThrough ? G.openLowerGeo : G.lowerGeo, this.paint);
    this.cabMesh = add(seeThrough ? G.openCabGeo : G.cabGeo, this.paint);
    this.glassMesh = add(G.glassGeo, seeThrough ? S.clearGlass : S.glass, this.body, false);
    add(G.trimGeo, S.trim);
    add(G.mirrorGeo, this.paint);
    add(G.chromeGeo, S.chrome, this.body, false);
    add(G.headGeo, this.head, this.body, false);
    add(G.tailGeo, this.tail, this.body, false);
    add(G.turnLGeo, this.turnL, this.body, false);
    add(G.turnRGeo, this.turnR, this.body, false);
    for (const u of [G.uF, G.uR]) {
      const l = add(G.linerGeo, S.liner, this.body, false);
      l.position.set(0, G.T.r, u);
    }

    // номера
    const plateMat = getPlate(region);
    const plateGeo = new THREE.PlaneGeometry(0.52, 0.113);
    const pf = new THREE.Mesh(plateGeo, plateMat);
    pf.position.set(0, G.T.zb + 0.26, G.hl + 0.075);
    this.body.add(pf);
    const pb = new THREE.Mesh(plateGeo, plateMat);
    pb.position.set(0, Math.min(G.T.rearH - 0.35, G.T.zb + 0.42), -G.hl - 0.075);
    pb.rotation.y = Math.PI;
    this.body.add(pb);

    if (taxi) {
      const sign = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.16, 0.22), [
        new THREE.MeshStandardMaterial({ map: checkerTexture() }),
        new THREE.MeshStandardMaterial({ map: checkerTexture() }),
        this.paint, this.paint,
        new THREE.MeshStandardMaterial({ map: checkerTexture() }),
        new THREE.MeshStandardMaterial({ map: checkerTexture() }),
      ]);
      sign.position.set(0, G.T.H + 0.08, (G.roofF + G.roofR) / 2);
      sign.rotation.y = Math.PI / 2;
      this.body.add(sign);
    }
    this.beacons = null;
    if (ambulance) {
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(G.T.W + 0.01, 0.22, G.T.L * 0.8), new THREE.MeshStandardMaterial({ color: 0xd8202a, roughness: 0.4 }));
      stripe.position.set(0, G.T.belt - 0.25, -0.2);
      this.body.add(stripe);
      const bm1 = new THREE.MeshStandardMaterial({ color: 0x0a1a66, emissive: 0x2a5bff, emissiveIntensity: 0 });
      const bm2 = bm1.clone();
      const b1 = new THREE.Mesh(new RoundedBoxGeometry(0.55, 0.14, 0.26, 2, 0.05), bm1);
      const b2 = new THREE.Mesh(new RoundedBoxGeometry(0.55, 0.14, 0.26, 2, 0.05), bm2);
      b1.position.set(0.4, G.T.H + 0.07, G.roofF - 0.25);
      b2.position.set(-0.4, G.T.H + 0.07, G.roofF - 0.25);
      this.body.add(b1, b2);
      this.beacons = [bm1, bm2];
    }

    // колёса
    this.wheels = [];
    for (const [x, y, z, front] of G.wheelPos) {
      const pivot = new THREE.Group();
      pivot.position.set(x, y, z);
      const spin = new THREE.Group();
      pivot.add(spin);
      const flip = x < 0;
      const tire = add(G.tireGeo, S.tire, spin);
      const rim = add(G.rimGeo, S.rim, spin, false);
      const disc = add(G.discGeo, S.brake, pivot, false);
      if (flip) {
        rim.scale.x = -1;
        disc.scale.x = -1;
        tire.scale.x = -1;
      }
      this.root.add(pivot);
      this.wheels.push({ pivot, spin, front });
    }

    // мягкая тень
    const blob = new THREE.Mesh(new THREE.PlaneGeometry(G.T.W * 1.35, G.T.L * 1.2), S.blob);
    blob.rotation.x = -Math.PI / 2;
    blob.position.y = 0.035;
    blob.renderOrder = 1;
    this.root.add(blob);

    // салон (для вида от первого лица)
    this.interior = null;
    this.eye = new THREE.Vector3(0.37, Math.min(G.T.belt + 0.36, G.T.H - 0.13), G.wsBase - 1.0);
    this.seat = { x: 0.37, top: G.T.H - 0.07, z: G.wsBase - 1.02, s: 1.45, head: G.T.H - G.T.belt - 0.02 };
    this.driver = null; // персонаж, см. driver.js
    if (interior) this.buildInterior();

    this.wheelSpin = 0;
    this.steerVis = 0;
  }

  buildInterior() {
    const S = sharedMats();
    const G = this.G, T = this.T;
    const g = new THREE.Group(), own = (this.fpvOnly = new THREE.Group()); // own — то, что нужно только при взгляде из салона
    g.add(own);
    const m = (geo, mat = S.interior) => {
      const mesh = new THREE.Mesh(geo, mat);
      own.add(mesh);
      return mesh;
    };
    const dashZ = G.wsBase - 0.3;
    m(box(G.Wc - 0.06, 0.2, 0.55, 0, T.belt + 0.01, dashZ, 0.06));
    m(box(0.5, 0.1, 0.25, 0.37, T.belt + 0.13, dashZ - 0.15, 0.04));
    m(box(0.22, 0.32, 0.5, 0, T.belt - 0.18, dashZ - 0.45, 0.04), S.interiorLight);
    // стойки A
    const slantLen = Math.hypot(T.wsRun, T.H - T.belt);
    const ang = Math.atan2(T.H - T.belt, T.wsRun);
    for (const s of [1, -1]) {
      const p = m(new RoundedBoxGeometry(0.09, 0.07, slantLen, 2, 0.02));
      p.position.set(s * (G.Wc / 2 - 0.05), (T.belt + T.H) / 2, G.wsBase - T.wsRun / 2);
      p.rotation.x = ang;
      // двери
      m(box(0.08, 0.32, G.wsBase - G.rwBase, s * (G.Wc / 2 - 0.02), T.belt - 0.14, (G.wsBase + G.rwBase) / 2, 0.03), S.interiorLight);
      // стойка B
      if (T.pillars.length) m(box(0.08, T.H - T.belt, 0.14, s * (G.Wc / 2 - 0.04), (T.H + T.belt) / 2, G.roofF - 1.05, 0.03));
    }
    // потолок
    m(box(G.Wc, 0.04, G.roofF - G.roofR + 0.2, 0, T.H - 0.04, (G.roofF + G.roofR) / 2), S.interiorLight);
    m(box(G.Wc - 0.06, 0.08, 0.14, 0, T.H - 0.06, G.roofF - 0.02, 0.03));
    // зеркало
    m(box(0.24, 0.07, 0.03, 0, T.H - 0.16, G.roofF - 0.12, 0.02), S.chrome);
    // руль
    const wheel = new THREE.Group();
    wheel.position.set(0.37, T.belt + 0.1, G.wsBase - 0.68);
    wheel.rotation.x = 0.45;
    const rimW = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.022, 10, 32), S.interior);
    const spoke = new THREE.Mesh(box(0.3, 0.035, 0.02, 0, -0.02, 0), S.interiorLight);
    const spoke2 = new THREE.Mesh(box(0.04, 0.15, 0.02, 0, -0.09, 0), S.interiorLight);
    const hubW = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.04, 16).rotateX(Math.PI / 2), S.interiorLight);
    const steer = new THREE.Group();
    steer.add(rimW, spoke, spoke2, hubW);
    wheel.add(steer);
    g.add(wheel);
    this.steeringWheel = steer;
    // приборы (светятся)
    const gaugeMat = new THREE.MeshStandardMaterial({ color: 0x061018, emissive: 0x2aa8ff, emissiveIntensity: 0.6 });
    const gauge = new THREE.Mesh(box(0.34, 0.08, 0.01, 0.37, T.belt + 0.14, dashZ - 0.28), gaugeMat);
    gauge.rotation.x = -0.4;
    own.add(gauge);
    this.cabin = buildCabin({ seat: this.seat, half: G.Wc / 2 - 0.1, floor: T.zb + 0.1, sill: T.belt + 0.02, front: G.wsBase - 0.06, rear: Math.max(G.rwBase + 0.14, -G.hl + 0.35), bench: this.seat.z - Math.max(G.rwBase, -G.hl + 0.3) > 1.15 ? this.seat.z - 0.82 : 0 });
    g.add(this.cabin.mesh);
    this.wheelAt = [wheel, wheel.position.clone(), this.cabin.wheel];
    this.interior = g;
    this.body.add(g);
    this.setInteriorView(false);
  }

  setInteriorView(on) {
    if (this.interior) {
      this.fpvOnly.visible = on;
      this.cabin.mesh.visible = !on;
      const [wheel, inside, outside] = this.wheelAt;
      wheel.position.copy(on ? inside : outside);
    }
    this.driver?.setFpv(on);
    this.cabMesh.visible = !on;
    this.glassMesh.visible = !on;
  }

  setColor(c) {
    this.paint.color.set(c);
  }

  // state: { speed (м/с), steer (рад), brake, lights: 0|1|2, turnL, turnR, blink, reverse, pitch, roll, beacon }
  update(dt, st) {
    this.wheelSpin += (st.speed / this.dims.r) * dt;
    this.steerVis = st.steer;
    for (const w of this.wheels) {
      w.spin.rotation.x = this.wheelSpin;
      if (w.front) w.pivot.rotation.y = st.steer;
    }
    if (this.steeringWheel) this.steeringWheel.rotation.z = -st.steer * 4.5;
    this.driver?.update(dt, st.steer);
    this.body.rotation.x = st.pitch || 0;
    this.body.rotation.z = st.roll || 0;
    this.head.emissiveIntensity = st.lights === 2 ? 9 : st.lights === 1 ? 5 : 0.9;
    this.tail.emissiveIntensity = st.brake ? 6 : st.lights ? 1.6 : 0.25;
    const bl = st.blink;
    this.turnL.emissiveIntensity = st.turnL && bl ? 7 : 0;
    this.turnR.emissiveIntensity = st.turnR && bl ? 7 : 0;
    if (this.beacons) {
      const t = performance.now() / 1000;
      const ph = Math.floor(t * 6) % 4;
      this.beacons[0].emissiveIntensity = st.beacon && (ph === 0 || ph === 2) ? 10 : 0;
      this.beacons[1].emissiveIntensity = st.beacon && (ph === 1 || ph === 3) ? 10 : 0;
    }
  }

  dispose() {
    this.driver?.dispose();
    this.interior?.traverse((o) => o.isMesh && o.geometry.dispose());
    this.paint.dispose();
    this.head.dispose();
    this.tail.dispose();
    this.turnL.dispose();
    this.turnR.dispose();
  }
}

// ---------- автобус ----------
let busGeo = null;
export class BusVisual {
  constructor({ color = '#f2f2f2', stripe = '#1f9d55', shadows = true, region = 77 } = {}) {
    const S = sharedMats();
    const L = 11.5, W = 2.5, H = 3.0, r = 0.5;
    this.dims = { L, W, H, wb: 6, r };
    if (!busGeo) {
      busGeo = {
        body: new RoundedBoxGeometry(W, H - 0.35, L, 3, 0.18).translate(0, 0.35 + (H - 0.35) / 2, 0),
        glass: new THREE.BoxGeometry(W + 0.02, 1.1, L - 1.6).translate(0, 2.05, -0.5),
        front: new THREE.BoxGeometry(W - 0.15, 1.6, 0.05).translate(0, 1.85, L / 2 + 0.01),
        stripe: new THREE.BoxGeometry(W + 0.025, 0.3, L - 0.3).translate(0, 1.15, 0),
        tire: new THREE.CylinderGeometry(r, r, 0.3, 24).rotateZ(Math.PI / 2),
        rim: new THREE.CylinderGeometry(r * 0.6, r * 0.6, 0.32, 16).rotateZ(Math.PI / 2),
        head: new THREE.BoxGeometry(0.4, 0.15, 0.05),
        disp: new THREE.BoxGeometry(1.6, 0.25, 0.04).translate(0, 2.75, L / 2 + 0.02),
      };
    }
    const G = busGeo;
    this.root = new THREE.Group();
    this.body = new THREE.Group();
    this.root.add(this.body);
    this.paint = makePaint(color);
    this.paint.metalness = 0.2;
    const mk = (geo, mat, cast = true) => {
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = cast && shadows;
      this.body.add(m);
      return m;
    };
    mk(G.body, this.paint);
    mk(G.glass, S.glass, false);
    mk(G.front, S.glass, false);
    mk(G.stripe, new THREE.MeshStandardMaterial({ color: stripe, roughness: 0.4 }), false);
    mk(G.disp, new THREE.MeshStandardMaterial({ color: 0x110800, emissive: 0xff8a00, emissiveIntensity: 2 }), false);
    this.head = lightMat(0xf4f4f0, 0xfff3d6);
    this.tail = lightMat(0x5a0a0a, 0xff1a10);
    for (const s of [1, -1]) {
      const h = new THREE.Mesh(G.head, this.head);
      h.position.set(s * 0.9, 0.75, L / 2 + 0.02);
      this.body.add(h);
      const t = new THREE.Mesh(G.head, this.tail);
      t.position.set(s * 0.95, 0.9, -L / 2 - 0.02);
      this.body.add(t);
    }
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.52, 0.113), getPlate(region));
    plate.position.set(0, 0.55, L / 2 + 0.02);
    this.body.add(plate);
    this.wheels = [];
    for (const [x, z] of [[W / 2 - 0.2, 3.6], [-W / 2 + 0.2, 3.6], [W / 2 - 0.2, -2.6], [-W / 2 + 0.2, -2.6]]) {
      const spin = new THREE.Group();
      spin.position.set(x, r, z);
      const t = new THREE.Mesh(G.tire, S.tire);
      t.castShadow = shadows;
      spin.add(t, new THREE.Mesh(G.rim, S.rim));
      this.root.add(spin);
      this.wheels.push({ spin, pivot: spin, front: z > 0 });
    }
    const blob = new THREE.Mesh(new THREE.PlaneGeometry(W * 1.3, L * 1.1), S.blob);
    blob.rotation.x = -Math.PI / 2;
    blob.position.y = 0.035;
    this.root.add(blob);
    this.spinA = 0;
  }
  update(dt, st) {
    this.spinA += (st.speed / this.dims.r) * dt;
    for (const w of this.wheels) {
      w.spin.rotation.x = this.spinA;
      if (w.front) w.spin.rotation.y = st.steer;
    }
    this.head.emissiveIntensity = st.lights ? 5 : 0.8;
    this.tail.emissiveIntensity = st.brake ? 6 : st.lights ? 1.6 : 0.25;
  }
  setInteriorView() {}
  dispose() {
    this.paint.dispose();
  }
}
