// Построение 3D-мира из реальных данных OSM: дороги, тротуары, разметка, здания, парки, деревья, фонари, знаки
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  asphaltTexture, pavingTexture, groundTexture, roofTexture,
  facadeTextures, FACADE_TILE, waterNormal, signTexture,
} from './textures.js';
import { offsetPolyline, samplePolyline } from './map.js';
import { surface } from './surfaces.js';
import { skyline } from './scenery.js';
import { disposeGroup } from './kit.js';
import { curbs, dress, signMap, plant, benches, pools } from './cityLife.js';
import { hash2, mulberry32, pointInPoly } from '../core/utils.js';

const Y = { ground: 0, area: 0.012, sidewalk: 0.02, path: 0.024, service: 0.034, road: 0.04, junction: 0.042, mark: 0.056 };

class Buf {
  constructor(withColor = false) {
    this.pos = [];
    this.uv = [];
    this.nrm = [];
    this.col = withColor ? [] : null;
    this.idx = [];
  }
  v(x, y, z, u, w, nx = 0, ny = 1, nz = 0, c = null) {
    this.pos.push(x, y, z);
    this.uv.push(u, w);
    this.nrm.push(nx, ny, nz);
    if (this.col) this.col.push(c ? c.r : 1, c ? c.g : 1, c ? c.b : 1);
    return this.pos.length / 3 - 1;
  }
  tri(a, b, c) {
    this.idx.push(a, b, c);
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    if (this.col) g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    const count = this.pos.length / 3;
    g.setIndex(count > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    g.computeBoundingSphere();
    return g;
  }
  get empty() {
    return this.idx.length === 0;
  }
}

// Лента вдоль полилинии (плоская, мировые UV)
function ribbon(buf, pts, width, y, uvScale, offset = 0) {
  if (pts.length < 2) return;
  const L = offsetPolyline(pts, offset - width / 2);
  const R = offsetPolyline(pts, offset + width / 2);
  let prevL = -1, prevR = -1;
  for (let i = 0; i < pts.length; i++) {
    const l = buf.v(L[i][0], y, L[i][1], L[i][0] / uvScale, L[i][1] / uvScale);
    const r = buf.v(R[i][0], y, R[i][1], R[i][0] / uvScale, R[i][1] / uvScale);
    if (prevL >= 0) {
      // обход против часовой стрелки при взгляде сверху — нормаль вверх
      buf.tri(prevL, prevR, l);
      buf.tri(prevR, r, l);
    }
    prevL = l;
    prevR = r;
  }
}

function disc(buf, x, z, r, y, uvScale, seg = 18) {
  const c = buf.v(x, y, z, x / uvScale, z / uvScale);
  let first = -1, prev = -1;
  for (let i = 0; i < seg; i++) {
    const a = (i / seg) * Math.PI * 2;
    const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
    const v = buf.v(px, y, pz, px / uvScale, pz / uvScale);
    if (prev >= 0) buf.tri(c, v, prev);
    else first = v;
    prev = v;
  }
  buf.tri(c, first, prev);
}

// Разбиение большой индексированной геометрии на квадраты сетки — для отсечения по камере и дальности
const CHUNK = 160;
const ROAD = 1.5; // яркость асфальта
let remapBuf = new Int32Array(0);
function splitByGrid(geo, cell = CHUNK) {
  const idx = geo.index.array;
  const pos = geo.attributes.position.array;
  const groups = new Map();
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t], b = idx[t + 1], c = idx[t + 2];
    const cx = (pos[a * 3] + pos[b * 3] + pos[c * 3]) / 3;
    const cz = (pos[a * 3 + 2] + pos[b * 3 + 2] + pos[c * 3 + 2]) / 3;
    const k = (Math.floor(cx / cell) + 5000) * 10000 + (Math.floor(cz / cell) + 5000);
    let g = groups.get(k);
    if (!g) groups.set(k, (g = []));
    g.push(a, b, c);
  }
  if (groups.size <= 1) {
    geo.computeBoundingSphere();
    return [geo];
  }
  const vcount = geo.attributes.position.count;
  if (remapBuf.length < vcount) remapBuf = new Int32Array(vcount);
  remapBuf.fill(-1, 0, vcount);
  const names = Object.keys(geo.attributes);
  const out = [];
  for (const tris of groups.values()) {
    const used = [];
    const nidx = new Uint32Array(tris.length);
    for (let i = 0; i < tris.length; i++) {
      const o = tris[i];
      let v = remapBuf[o];
      if (v < 0) {
        v = used.length;
        remapBuf[o] = v;
        used.push(o);
      }
      nidx[i] = v;
    }
    const n = used.length;
    const g = new THREE.BufferGeometry();
    for (const name of names) {
      const src = geo.attributes[name];
      const size = src.itemSize;
      const arr = new Float32Array(n * size);
      for (let v = 0; v < n; v++) {
        const o = used[v] * size;
        for (let k = 0; k < size; k++) arr[v * size + k] = src.array[o + k];
      }
      g.setAttribute(name, new THREE.BufferAttribute(arr, size));
    }
    g.setIndex(new THREE.BufferAttribute(n > 65535 ? nidx : new Uint16Array(nidx), 1));
    g.computeBoundingSphere();
    out.push(g);
    for (const o of used) remapBuf[o] = -1;
  }
  geo.dispose();
  return out;
}

function groupByCell(items, cell = CHUNK) {
  const m = new Map();
  for (const it of items) {
    const k = Math.floor(it.x / cell) + ',' + Math.floor(it.z / cell);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(it);
  }
  return [...m.values()];
}

function subPolyline(pts, cum, s0, s1) {
  const out = [];
  const a = samplePolyline(pts, cum, s0);
  out.push([a.x, a.z]);
  for (let i = 0; i < pts.length; i++) {
    if (cum[i] > s0 + 0.01 && cum[i] < s1 - 0.01) out.push(pts[i]);
  }
  const b = samplePolyline(pts, cum, s1);
  out.push([b.x, b.z]);
  return out;
}

function stripAlong(buf, e, s0, s1, d, wd, y) {
  if (s1 - s0 < 0.05) return;
  const sub = subPolyline(e.pts, e.cum, s0, s1);
  ribbon(buf, sub, wd, y, 1, d);
}

function triangulate(flat, holes) {
  const contour = [];
  for (let i = 0; i < flat.length; i += 2) contour.push(new THREE.Vector2(flat[i], flat[i + 1]));
  const hs = (holes || []).map((h) => {
    const r = [];
    for (let i = 0; i < h.length; i += 2) r.push(new THREE.Vector2(h[i], h[i + 1]));
    return r;
  });
  let faces;
  try {
    faces = THREE.ShapeUtils.triangulateShape(contour, hs);
  } catch {
    faces = [];
  }
  const all = contour.concat(...hs);
  return { all, faces };
}

function flatPoly(buf, flat, holes, y, uvScale, color = null) {
  const { all, faces } = triangulate(flat, holes);
  const base = buf.pos.length / 3;
  for (const p of all) buf.v(p.x, y, p.y, p.x / uvScale, p.y / uvScale, 0, 1, 0, color);
  for (const f of faces) {
    // нормаль вверх: проверяем ориентацию
    const a = all[f[0]], b = all[f[1]], c = all[f[2]];
    const cross = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    if (cross > 0) buf.tri(base + f[0], base + f[2], base + f[1]);
    else buf.tri(base + f[0], base + f[1], base + f[2]);
  }
}

const PALETTE = {
  moscow: ['#e9d9b8', '#f0e2c0', '#e7c98f', '#d9b98a', '#efd7c7', '#e2b5a0', '#f1ece2', '#d8d3c9', '#c9b79c', '#e3cf9f', '#cfa88c', '#bfc4c8'],
  default: ['#ecebe6', '#e2ddd2', '#d9d6cf', '#e8dcc5', '#cfd6dc', '#e4d2b4', '#f2efe8', '#c9cdd2', '#dcc9a8'],
};

function parseColor(str) {
  if (!str) return null;
  try {
    const c = new THREE.Color();
    const s = str.split(/[;,]/)[0].trim().toLowerCase().replace(/[\s_-]+/g, '');
    if (!/^#([\da-f]{3}|[\da-f]{6})$/.test(s) && !(s in THREE.Color.NAMES)) return null;
    return c.setStyle(s);
  } catch {
    return null;
  }
}

export class World {
  // фотоповерхности нужно загрузить до постройки
  static async load() {
    const [road, yard, grass] = await Promise.all([surface('asphalt', { repeat: 2, bump: 0.7 }), surface('asphalt_old', { repeat: 2, bump: 0.7 }), surface('grass', { repeat: 2, bump: 0.8 })]);
    return { road, yard, grass };
  }

  // деревья и всё, что грузится отдельными моделями
  async decorate() {
    await plant(this, this.trees, this.bushes);
  }

  // далёкие кварталы за краем карты — под цвет дымки
  horizon(fog, night) {
    if (this.far) {
      this.group.remove(this.far);
      disposeGroup(this.far);
    }
    const b = this.map.bounds;
    this.far = new THREE.Group();
    skyline(this.far, (b.minX + b.maxX) / 2, (b.minZ + b.maxZ) / 2, Math.max(b.maxX - b.minX, b.maxZ - b.minZ) * 0.72, fog, night, { n: 150 });
    this.group.add(this.far);
  }

  constructor(map, scene, { quality = 'high', signs = [], tex } = {}) {
    this.tex = tex;
    this.map = map;
    this.scene = scene;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.quality = quality;
    this.shadows = quality !== 'low';
    this.signs = new Map(signs.map((s) => [s.num, s]));
    this.materials = [];
    this.chunks = [];
    this.cullT = 0;
    this.buildGround();
    this.buildAreas();
    this.buildRoads();
    this.buildMarkings();
    this.buildBuildings();
    this.buildTrees();
    this.buildLamps();
    this.buildSigns();
    benches(this, groupByCell);
    pools(this, groupByCell);
  }

  mat(m) {
    this.materials.push(m);
    return m;
  }

  add(geo, material, { cast = false, receive = true, order = 0, chunk = true } = {}) {
    const parts = chunk && geo.index ? splitByGrid(geo) : [geo];
    let m;
    for (const g of parts) {
      m = new THREE.Mesh(g, material);
      m.castShadow = cast && this.shadows;
      m.receiveShadow = receive && this.shadows;
      m.renderOrder = order;
      m.matrixAutoUpdate = false;
      m.updateMatrix();
      this.group.add(m);
      if (chunk) this.registerChunk(m, g.boundingSphere);
    }
    return m;
  }

  // инстансы: свой InstancedMesh на каждый квадрат сетки
  addInstanced(inst, { cast = false, receive = false } = {}) {
    inst.computeBoundingSphere();
    inst.castShadow = cast && this.shadows;
    inst.receiveShadow = receive && this.shadows;
    inst.matrixAutoUpdate = false;
    this.group.add(inst);
    this.registerChunk(inst, inst.boundingSphere);
    return inst;
  }

  registerChunk(obj, bs) {
    if (!bs) return;
    this.chunks.push({ obj, x: bs.center.x, z: bs.center.z, r: bs.radius });
  }

  // скрываем квадраты дальше границы тумана
  cull(cam, far) {
    for (const c of this.chunks) c.obj.visible = Math.hypot(c.x - cam.x, c.z - cam.z) - c.r < far;
  }

  buildGround() {
    const b = this.map.bounds;
    const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
    const size = Math.max(b.maxX - b.minX, b.maxZ - b.minZ) + 3000;
    const g = new THREE.PlaneGeometry(size, size, 1, 1);
    g.rotateX(-Math.PI / 2);
    g.translate(cx, Y.ground, cz);
    const uv = g.attributes.uv;
    const p = g.attributes.position;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) / 36, p.getZ(i) / 36);
    const tex = groundTexture();
    this.add(g, this.mat(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95, color: 0xe6e2d6 })), { chunk: false });
  }

  buildAreas() {
    const kinds = {
      water: { buf: new Buf(), y: Y.area + 0.004 },
      green: { buf: new Buf(), y: Y.area },
      pitch: { buf: new Buf(), y: Y.area + 0.002 },
      parking: { buf: new Buf(), y: Y.area + 0.001 },
    };
    this.greenAreas = [];
    for (const a of this.map.data.areas) {
      let k = a.k;
      if (['park', 'grass', 'forest', 'playground'].includes(k)) k = 'green';
      if (!kinds[k]) k = 'green';
      if (k === 'green') this.greenAreas.push(a);
      flatPoly(kinds[k].buf, a.p, a.holes, kinds[k].y, k === 'parking' ? 8 : 12);
    }
    if (!kinds.green.buf.empty) {
      this.add(kinds.green.buf.geometry(), this.mat(Object.assign(this.tex.grass, { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 })));
    }
    if (!kinds.pitch.buf.empty) {
      this.add(kinds.pitch.buf.geometry(), this.mat(new THREE.MeshStandardMaterial({ color: 0x3f8a4a, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 })));
    }
    if (!kinds.parking.buf.empty) {
      const t = asphaltTexture();
      this.add(kinds.parking.buf.geometry(), this.mat(new THREE.MeshStandardMaterial({ map: t, color: 0xcfcfcf, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 })));
    }
    if (!kinds.water.buf.empty) {
      const n = waterNormal();
      this.waterMat = this.mat(new THREE.MeshStandardMaterial({
        color: 0x1f3c48, roughness: 0.06, metalness: 0.1, normalMap: n, normalScale: new THREE.Vector2(0.35, 0.35),
        polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -3, envMapIntensity: 1.4,
      }));
      this.add(kinds.water.buf.geometry(), this.waterMat);
    }
  }

  sidewalkWidth(e) {
    if (e.minor) return 0;
    if (e.rank >= 4) return 3.2;
    if (e.rank >= 2) return 2.4;
    return 1.6;
  }

  buildRoads() {
    const map = this.map;
    const road = new Buf(), svc = new Buf(), walk = new Buf();
    const UV = 9;
    for (const e of map.edges) {
      if (e.minor) {
        ribbon(svc, e.pts, e.w, Y.service, UV);
        continue;
      }
      ribbon(road, e.pts, e.w, Y.road, UV);
      const sw = this.sidewalkWidth(e);
      if (sw) ribbon(walk, e.pts, e.w + sw * 2, Y.sidewalk, 4);
    }
    // перекрёстки и стыки
    for (const [node, list] of map.adj) {
      const p = map.nodes[node];
      const main = list.filter((l) => !l.e.minor);
      if (list.length >= 3) {
        const R = map.junctionR.get(node);
        if (main.length >= 2) {
          disc(road, p[0], p[1], R * 0.92, Y.junction, UV, 24);
          const sw = Math.max(...main.map((l) => this.sidewalkWidth(l.e)));
          disc(walk, p[0], p[1], R + sw, Y.sidewalk, 4, 24);
        } else if (main.length === 1) {
          disc(road, p[0], p[1], main[0].e.w / 2, Y.road, UV, 16);
        } else {
          disc(svc, p[0], p[1], Math.max(...list.map((l) => l.e.w)) / 2, Y.service, UV, 12);
        }
      } else if (list.length === 2) {
        if (main.length) disc(road, p[0], p[1], Math.max(...main.map((l) => l.e.w)) / 2, Y.road, UV, 16);
        else disc(svc, p[0], p[1], list[0].e.w / 2, Y.service, UV, 10);
        const sw = Math.max(0, ...main.map((l) => this.sidewalkWidth(l.e)));
        if (sw) disc(walk, p[0], p[1], Math.max(...main.map((l) => l.e.w)) / 2 + sw, Y.sidewalk, 4, 16);
      }
    }
    for (const path of map.data.paths) {
      const pts = [];
      for (let i = 0; i < path.p.length; i += 2) pts.push([path.p[i], path.p[i + 1]]);
      ribbon(walk, pts, 5, Y.path, 4);
    }
    const paint = (m, o) => this.mat(Object.assign(m, o));
    this.roadMat = paint(this.tex.road, { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    this.add(road.geometry(), this.roadMat);
    if (!svc.empty) {
      this.svcMat = paint(this.tex.yard, { color: new THREE.Color(1.35, 1.35, 1.35), polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -3 });
      this.add(svc.geometry(), this.svcMat);
    }
    this.walkMat = this.mat(new THREE.MeshStandardMaterial({ map: pavingTexture(), roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }));
    this.add(walk.geometry(), this.walkMat);
    const curb = new Buf();
    curbs(this, curb);
    this.add(curb.geometry(), this.mat(new THREE.MeshStandardMaterial({ color: 0xb9b7b0, roughness: 0.85 })));
  }

  buildMarkings() {
    const map = this.map;
    const white = new Buf();
    const yellow = new Buf();
    const y = Y.mark;
    for (const e of map.edges) {
      if (e.minor || e.len < 4) continue;
      const ra = map.junctionR.get(e.a) || 0, rb = map.junctionR.get(e.b) || 0;
      const s0 = ra ? ra + 0.6 : 0, s1 = e.len - (rb ? rb + 0.6 : 0);
      if (s1 - s0 < 2) continue;
      const w = e.w;
      // разрывы под переходами
      const gaps = e.crossings.map((c) => [c.s - 2.6, c.s + 2.6]);
      const pieces = [];
      let cur = s0;
      for (const [g0, g1] of gaps) {
        if (g1 < cur || g0 > s1) continue;
        if (g0 > cur) pieces.push([cur, g0]);
        cur = Math.max(cur, g1);
      }
      if (cur < s1) pieces.push([cur, s1]);

      const solid = (a, b, d, wd = 0.12) => stripAlong(white, e, a, b, d, wd, y);
      const dashed = (a, b, d, dash = 3, gap = 6, wd = 0.12) => {
        for (let s = a; s < b; s += dash + gap) stripAlong(white, e, s, Math.min(s + dash, b), d, wd, y);
      };
      for (const [a, b] of pieces) {
        if (e.ow === 0) {
          if (e.lanes >= 4) {
            solid(a, b, -0.12);
            solid(a, b, 0.12);
          } else if (e.lanes >= 2) {
            // у перекрёстков — сплошная
            const near0 = ra ? Math.min(b, a + 12) : a;
            const near1 = rb ? Math.max(near0, b - 12) : b;
            if (near0 > a) solid(a, near0, 0);
            dashed(near0, near1, 0);
            if (near1 < b) solid(near1, b, 0);
          }
          // разделители полос
          for (const [n, sign] of [[e.lanesF, 1], [e.lanesB, -1]]) {
            if (n <= 1) continue;
            const lw = w / 2 / n;
            for (let k = 1; k < n; k++) dashed(a, b, sign * (k * lw), 3, 6, 0.1);
          }
        } else if (e.lanes > 1) {
          const lw = w / e.lanes;
          for (let k = 1; k < e.lanes; k++) dashed(a, b, -w / 2 + k * lw, 3, 6, 0.1);
        }
        if (e.rank >= 3 && e.lanes >= 2) {
          solid(a, b, w / 2 - 0.3, 0.14);
          solid(a, b, -w / 2 + 0.3, 0.14);
        }
      }
      // стоп-линии
      for (const ap of e.stops) {
        let lo, hi;
        if (e.ow !== 0) { lo = -w / 2 + 0.3; hi = w / 2 - 0.3; }
        else if (ap.dir === 1) { lo = 0.25; hi = w / 2 - 0.3; }
        else { lo = -w / 2 + 0.3; hi = -0.25; }
        const s = ap.s;
        stripAlong(white, e, s - 0.2, s + 0.2, (lo + hi) / 2, hi - lo, y + 0.001);
      }
      // зебры
      for (const cw of e.crossings) {
        for (let o = -w / 2 + 0.6; o <= w / 2 - 0.5; o += 1.0) {
          stripAlong(white, e, cw.s - 2, cw.s + 2, o, 0.5, y + 0.002);
        }
      }
      // жёлтая разметка 1.4 у остановок не рисуем — нет данных
    }
    const mk = (buf, color) => {
      if (buf.empty) return;
      const m = this.mat(new THREE.MeshStandardMaterial({
        color, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8,
      }));
      this.add(buf.geometry(), m, { order: 2 });
    };
    mk(white, 0xf2f2ee);
    mk(yellow, 0xf2c200);
  }

  buildBuildings() {
    const map = this.map;
    const facades = facadeTextures();
    const walls = facades.map(() => new Buf(true));
    const roofs = new Buf(true), trim = new Buf(true), glass = new Buf(), sign = new Buf();
    const palette = PALETTE[map.id] || PALETTE.default;
    const isMoscow = map.id === 'moscow';
    const tmp = new THREE.Color();
    this.buildingHeights = [];
    for (const b of map.data.buildings) {
      const n = b.p.length / 2;
      let cx = 0, cz = 0;
      for (let i = 0; i < n; i++) { cx += b.p[i * 2]; cz += b.p[i * 2 + 1]; }
      cx /= n; cz /= n;
      const r = hash2(cx, cz);
      const r2 = hash2(cz + 7.1, cx - 3.3);
      let area = 0;
      for (let i = 0, j = n - 1; i < n; j = i++) area += (b.p[j * 2] + b.p[i * 2]) * (b.p[j * 2 + 1] - b.p[i * 2 + 1]);
      area = Math.abs(area / 2);
      const small = area < 60 || ['garage', 'garages', 'shed', 'kiosk', 'service', 'hut', 'toilets'].includes(b.k);
      let h = b.h;
      if (!h) {
        if (small) h = 3 + r * 1.5;
        else if (isMoscow) h = 14 + r * 14;
        else h = 9 + r * 12 + (area > 800 ? 10 : 0);
      }
      const mh = Math.min(b.mh || 0, h - 1);
      this.buildingHeights.push(h);
      let style;
      if (small) style = 1;
      else if (h > 40 || b.k === 'office' || b.k === 'commercial' || b.k === 'retail') style = r2 < 0.6 ? 2 : 0;
      else if (isMoscow) style = r2 < 0.55 ? 0 : r2 < 0.8 ? 3 : 1;
      else style = r2 < 0.55 ? 1 : r2 < 0.8 ? 0 : 3;
      const col = parseColor(b.c) || tmp.set(palette[Math.floor(r * palette.length)]).clone();
      if (style === 2) col.lerp(new THREE.Color(0xd8e4ec), 0.6);
      const buf = walls[style];
      const rings = [b.p, ...(b.holes || [])];
      for (let ri = 0; ri < rings.length; ri++) {
        const ring = rings[ri];
        const m = ring.length / 2;
        let area2 = 0;
        for (let i = 0; i < m; i++) {
          const j = (i + 1) % m;
          area2 += ring[i * 2] * ring[j * 2 + 1] - ring[j * 2] * ring[i * 2 + 1];
        }
        // внешняя нормаль: area2>0 → (ez,-ex)
        const sgn = (area2 > 0 ? 1 : -1) * (ri === 0 ? 1 : -1);
        let per = 0;
        for (let i = 0; i < m; i++) {
          const j = (i + 1) % m;
          const ax = ring[i * 2], az = ring[i * 2 + 1], bx = ring[j * 2], bz = ring[j * 2 + 1];
          const len = Math.hypot(bx - ax, bz - az);
          if (len < 0.01) continue;
          const ex = (bx - ax) / len, ez = (bz - az) / len;
          let nx = ez * sgn, nz = -ex * sgn;
          // для внутренних колец (дворы) нормаль внутрь двора = наружу от здания — та же формула работает,
          // т.к. кольца дворов идут в обратную сторону
          const u0 = per / FACADE_TILE.w, u1 = (per + len) / FACADE_TILE.w;
          const v0 = mh / FACADE_TILE.h, v1 = h / FACADE_TILE.h;
          // лёгкое затемнение у земли
          const dark = col.clone().multiplyScalar(0.82);
          const i0 = buf.v(ax, mh, az, u0, v0, nx, 0, nz, dark);
          const i1 = buf.v(bx, mh, bz, u1, v0, nx, 0, nz, dark);
          const i2 = buf.v(bx, h, bz, u1, v1, nx, 0, nz, col);
          const i3 = buf.v(ax, h, az, u0, v1, nx, 0, nz, col);
          // треугольник (a,b,c) смотрит в (-ez, ex)
          const faceX = -ez, faceZ = ex;
          if (faceX * nx + faceZ * nz > 0) {
            buf.tri(i0, i1, i2);
            buf.tri(i0, i2, i3);
          } else {
            buf.tri(i0, i2, i1);
            buf.tri(i0, i3, i2);
          }
          per += len;
        }
      }
      const roofCol = new THREE.Color().setHSL(0, 0, 0.45 + r * 0.25);
      if (isMoscow && r2 > 0.7) roofCol.set(0x6d7a6e);
      flatPoly(roofs, b.p, b.holes, h, 10, roofCol);
      if (!small) dress(this, b, h, col, { trim, glass, sign });
    }
    this.facadeMats = [];
    facades.forEach((f, i) => {
      if (walls[i].empty) return;
      const m = this.mat(new THREE.MeshStandardMaterial({
        map: f.map, vertexColors: true, roughness: i === 2 ? 0.25 : 0.85, metalness: i === 2 ? 0.35 : 0.02,
        emissiveMap: f.emissive, emissive: 0xffffff, emissiveIntensity: 0,
      }));
      this.facadeMats.push(m);
      this.add(walls[i].geometry(), m, { cast: true, receive: true });
    });
    this.add(trim.geometry(), this.mat(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 })), { cast: false });
    if (!glass.empty) {
      this.glassMat = this.mat(new THREE.MeshStandardMaterial({ color: 0x35505f, roughness: 0.08, metalness: 0.4, emissive: 0xffd9a0, emissiveIntensity: 0 }));
      this.signMat = this.mat(new THREE.MeshStandardMaterial({ map: signMap(), roughness: 0.6, emissive: 0xffffff, emissiveMap: signMap(), emissiveIntensity: 0.1 }));
      this.add(glass.geometry(), this.glassMat, { receive: false });
      this.add(sign.geometry(), this.signMat, { receive: false });
    }
    this.add(roofs.geometry(), this.mat(new THREE.MeshStandardMaterial({ map: roofTexture(), vertexColors: true, roughness: 0.9 })), { cast: false, receive: true });
  }

  onRoad(x, z, pad = 0.8) {
    const loc = this.map.locate(x, z, 0, 0, 30);
    return loc && loc.dist < loc.e.w / 2 + pad;
  }

  buildTrees() {
    const map = this.map;
    const rnd = mulberry32(123);
    const pos = [];
    this.trees = [];
    this.bushes = [];
    let park = false;
    const maxTrees = this.quality === 'low' ? 700 : this.quality === 'medium' ? 1700 : 3200;
    const tryAdd = (x, z, s) => {
      if (pos.length / 3 >= maxTrees) return;
      if (this.onRoad(x, z, 1.2)) return;
      if (map.insideBuilding(x, z)) return;
      pos.push(x, z, s);
      this.trees.push({ x, z, s, park });
      if (park && rnd() < 0.25 && !this.onRoad(x + 2.4, z + 1.6, 1.2) && !map.insideBuilding(x + 2.4, z + 1.6)) this.bushes.push({ x: x + 2.4, z: z + 1.6 });
    };
    const tr = map.data.trees;
    for (let i = 0; i < tr.length; i += 2) tryAdd(tr[i], tr[i + 1], 0.8 + rnd() * 0.6);
    // парки
    park = true;
    for (const a of this.greenAreas) {
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (let i = 0; i < a.p.length; i += 2) {
        minX = Math.min(minX, a.p[i]); maxX = Math.max(maxX, a.p[i]);
        minZ = Math.min(minZ, a.p[i + 1]); maxZ = Math.max(maxZ, a.p[i + 1]);
      }
      const step = a.k === 'forest' ? 6 : 10;
      for (let x = minX; x < maxX; x += step) {
        for (let z = minZ; z < maxZ; z += step) {
          const jx = x + (rnd() - 0.5) * step * 0.8, jz = z + (rnd() - 0.5) * step * 0.8;
          if (rnd() < 0.35) continue;
          if (!pointInPoly(jx, jz, a.p)) continue;
          if (a.holes && a.holes.some((h) => pointInPoly(jx, jz, h))) continue;
          tryAdd(jx, jz, 0.8 + rnd() * 0.7);
        }
      }
    }
    // вдоль улиц
    park = false;
    for (const e of map.edges) {
      if (e.minor || e.rank < 2 || e.len < 20) continue;
      const sw = this.sidewalkWidth(e);
      const off = e.w / 2 + sw - 0.7;
      for (let s = 8; s < e.len - 8; s += 12) {
        if (e.crossings.some((c) => Math.abs(c.s - s) < 6)) continue;
        const p = samplePolyline(e.pts, e.cum, s);
        for (const side of [1, -1]) {
          if (rnd() < 0.45) continue;
          const x = p.x + -p.dz * off * side, z = p.z + p.dx * off * side;
          tryAdd(x, z, 0.75 + rnd() * 0.4);
        }
      }
    }
  }

  buildLamps() {
    const map = this.map;
    const list = [];
    for (const e of map.edges) {
      if (e.minor || e.rank < 2 || e.len < 25) continue;
      const off = e.w / 2 + 0.55;
      const step = e.rank >= 4 ? 28 : 36;
      let side = 1;
      for (let s = step / 2; s < e.len - 6; s += step / (e.rank >= 4 ? 2 : 1)) {
        if (e.crossings.some((c) => Math.abs(c.s - s) < 4)) continue;
        const p = samplePolyline(e.pts, e.cum, s);
        const sides = e.rank >= 4 ? [side] : [side];
        for (const sd of sides) {
          const x = p.x + -p.dz * off * sd, z = p.z + p.dx * off * sd;
          if (map.insideBuilding(x, z) || this.onRoad(x, z, 0.3)) continue; // не ставим на соседнюю проезжую часть
          list.push({ x, z, yaw: Math.atan2(p.dz * sd, -p.dx * sd), side: sd });
        }
        side = -side;
        if (list.length > 1600) break;
      }
    }
    this.lampPositions = list;
    if (!list.length) return;
    const pole = new THREE.CylinderGeometry(0.07, 0.11, 8, 6);
    pole.translate(0, 4, 0);
    const arm = new THREE.CylinderGeometry(0.045, 0.045, 1.8, 5);
    arm.rotateZ(Math.PI / 2 - 0.15);
    arm.translate(0, 7.95, 0);
    arm.rotateY(-Math.PI / 2);
    arm.translate(0, 0, 0.85);
    const poleGeo = mergeGeometries([pole.toNonIndexed(), arm.toNonIndexed()]);
    const headGeo = new THREE.BoxGeometry(0.32, 0.12, 0.62);
    headGeo.translate(0, 8.05, 1.7);
    const poleMat = this.mat(new THREE.MeshStandardMaterial({ color: 0x3a3f44, roughness: 0.6, metalness: 0.5 }));
    this.lampMat = this.mat(new THREE.MeshStandardMaterial({ color: 0xdad6c8, emissive: 0xffd7a0, emissiveIntensity: 0, roughness: 0.4 }));
    const d = new THREE.Object3D();
    for (const group of groupByCell(list)) {
      const poles = new THREE.InstancedMesh(poleGeo, poleMat, group.length);
      const heads = new THREE.InstancedMesh(headGeo, this.lampMat, group.length);
      group.forEach((l, i) => {
        d.position.set(l.x, 0, l.z);
        // фонарь смотрит на дорогу
        d.rotation.set(0, l.yaw, 0);
        d.updateMatrix();
        poles.setMatrixAt(i, d.matrix);
        heads.setMatrixAt(i, d.matrix);
      });
      this.addInstanced(poles, { cast: true });
      this.addInstanced(heads);
    }
  }

  buildSigns() {
    const map = this.map;
    const placed = []; // {num, x, z, yaw}
    const put = (num, x, z, fx, fz, h = 2.6) => {
      if (!this.signs.get(num)?.img) return;
      if (placed.some((p) => p.num === num && Math.hypot(p.x - x, p.z - z) < 6)) return;
      if (map.insideBuilding(x, z) || this.onRoad(x, z, 0.2)) return;
      placed.push({ num, x, z, yaw: Math.atan2(-fx, -fz), h });
    };
    // пешеходные переходы 5.19.1 / 5.19.2
    for (const cw of map.crosswalks) {
      const e = cw.e;
      for (const dir of [1, -1]) {
        if (!map.allowed(e, dir) && e.ow !== 0) continue;
        const fx = cw.dx * dir, fz = cw.dz * dir;
        const rx = -fz, rz = fx;
        const o = e.w / 2 + 0.7;
        put('5.19.1', cw.x + rx * o - fx * 2.3, cw.z + rz * o - fz * 2.3, fx, fz);
        put('5.19.2', cw.x - rx * o + fx * 2.3, cw.z - rz * o + fz * 2.3, fx, fz);
      }
    }
    // приоритет на нерегулируемых перекрёстках
    const sigNodes = new Set();
    for (const ap of map.edges.flatMap((e) => e.stops)) {
      sigNodes.add(ap.dir === 1 ? ap.e.b : ap.e.a);
    }
    for (const [node, list] of map.adj) {
      if (list.length < 3 || sigNodes.has(node)) continue;
      const main = list.filter((l) => !l.e.minor);
      if (main.length < 3) continue;
      const maxRank = Math.max(...main.map((l) => l.e.rank));
      const R = map.junctionR.get(node) || 6;
      for (const { e, dir } of main) {
        // подъезд к узлу: dir=1 → едем в -1
        const apDir = -dir;
        if (!map.allowed(e, apDir)) continue;
        const s = apDir === 1 ? e.len - R - 2 : R + 2;
        if (s < 3 || s > e.len - 3) continue;
        const p = samplePolyline(e.pts, e.cum, s);
        const fx = p.dx * apDir, fz = p.dz * apDir;
        const rx = -fz, rz = fx;
        const o = e.w / 2 + 0.7;
        const others = main.filter((l) => l.e !== e).map((l) => l.e.rank);
        const num = e.rank < maxRank ? '2.4' : e.rank > Math.max(...others) || (e.rank === maxRank && others.filter((r) => r === maxRank).length === 1) ? '2.1' : null;
        if (num) put(num, p.x + rx * o, p.z + rz * o, fx, fz);
        e.priority = e.priority || {};
        e.priority[apDir] = num;
      }
    }
    // одностороннее движение: 5.5 на въезде, 3.1 на «встречном» конце
    for (const e of map.edges) {
      if (e.minor || e.ow === 0 || e.len < 25) continue;
      const fwd = e.ow;
      const startS = fwd === 1 ? 5 : e.len - 5;
      const endS = fwd === 1 ? e.len - 4 : 4;
      if (map.degree(fwd === 1 ? e.a : e.b) >= 3) {
        const p = samplePolyline(e.pts, e.cum, startS);
        const fx = p.dx * fwd, fz = p.dz * fwd;
        put('5.5', p.x + -fz * (e.w / 2 + 0.7), p.z + fx * (e.w / 2 + 0.7), fx, fz);
      }
      if (map.degree(fwd === 1 ? e.b : e.a) >= 3) {
        const p = samplePolyline(e.pts, e.cum, endS);
        const fx = -p.dx * fwd, fz = -p.dz * fwd; // для въезжающих навстречу
        put('3.1', p.x + -fz * (e.w / 2 + 0.7), p.z + fx * (e.w / 2 + 0.7), fx, fz);
      }
    }
    // жилые зоны
    for (const e of map.edges) {
      if (e.type !== 'living_street' || e.len < 15) continue;
      const p = samplePolyline(e.pts, e.cum, 4);
      put('5.21', p.x + -p.dz * (e.w / 2 + 0.6), p.z + p.dx * (e.w / 2 + 0.6), p.dx, p.dz);
    }
    this.placedSigns = placed;
    if (!placed.length) return;
    // столбы
    const poleGeo = new THREE.CylinderGeometry(0.04, 0.04, 2.6, 6);
    poleGeo.translate(0, 1.3, 0);
    const poleMat = this.mat(new THREE.MeshStandardMaterial({ color: 0x8e959c, roughness: 0.4, metalness: 0.7 }));
    const backGeo = new THREE.CircleGeometry(0.36, 20);
    backGeo.rotateY(Math.PI);
    const backMat = this.mat(new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.5, metalness: 0.4 }));
    const d = new THREE.Object3D();
    for (const group of groupByCell(placed)) {
      const poles = new THREE.InstancedMesh(poleGeo, poleMat, group.length);
      const backs = new THREE.InstancedMesh(backGeo, backMat, group.length);
      group.forEach((p, i) => {
        d.position.set(p.x, 0, p.z);
        d.rotation.set(0, p.yaw, 0);
        d.updateMatrix();
        poles.setMatrixAt(i, d.matrix);
        d.position.y = p.h + 0.05;
        d.translateZ(-0.03);
        d.updateMatrix();
        backs.setMatrixAt(i, d.matrix);
      });
      this.addInstanced(poles, { cast: true });
      this.addInstanced(backs);
    }
    const byNum = new Map();
    for (const p of placed) {
      if (!byNum.has(p.num)) byNum.set(p.num, []);
      byNum.get(p.num).push(p);
    }
    const plane = new THREE.PlaneGeometry(0.8, 0.8);
    for (const [num, all] of byNum) {
      const tex = signTexture('./pdd/signs/' + this.signs.get(num).img);
      const m = this.mat(new THREE.MeshStandardMaterial({ map: tex, transparent: true, alphaTest: 0.4, roughness: 0.5, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.08 }));
      for (const list of groupByCell(all)) {
        const inst = new THREE.InstancedMesh(plane, m, list.length);
        list.forEach((p, i) => {
          d.position.set(p.x, p.h + 0.05, p.z);
          d.rotation.set(0, p.yaw, 0);
          d.updateMatrix();
          inst.setMatrixAt(i, d.matrix);
        });
        this.addInstanced(inst);
      }
    }
  }

  // night: 0..1
  update(dt, night, rain, cam = null, far = 1e9) {
    if (cam && (this.cullT -= dt) <= 0) {
      this.cullT = 0.2;
      this.cull(cam, far + 20);
    }
    if (this.waterMat?.normalMap) {
      this.waterMat.normalMap.offset.x += dt * 0.01;
      this.waterMat.normalMap.offset.y += dt * 0.006;
    }
    for (const m of this.facadeMats || []) m.emissiveIntensity = night * 1.1;
    if (this.lampMat) this.lampMat.emissiveIntensity = night * 6;
    if (this.poolMat) this.poolMat.opacity = night * 0.42;
    if (this.glassMat) this.glassMat.emissiveIntensity = night > 0.2 ? 0.25 + night * 0.65 : 0;
    if (this.signMat) this.signMat.emissiveIntensity = 0.08 + night * 0.7;
    // мокрый асфальт
    const wet = rain ? 1 : 0;
    if (this.roadMat) {
      this.roadMat.roughness = 0.9 - wet * 0.6;
      this.roadMat.color.setScalar(ROAD * (1 - wet * 0.35));
    }
  }

  dispose() {
    this.scene.remove(this.group);
    this.group.traverse((o) => {
      if (o.isInstancedMesh) o.dispose();
      if (o.geometry && !o.userData.shared) o.geometry.dispose();
    });
    if (this.far) disposeGroup(this.far);
    for (const m of this.materials) m.dispose();
  }
}
