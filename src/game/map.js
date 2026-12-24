// Дорожный граф, пространственные индексы и маршрутизация по данным OSM
import { closestOnSeg, clamp, pointInPoly } from '../core/utils.js';

export const ROAD_RANK = {
  motorway: 7, trunk: 6, primary: 5, secondary: 4, tertiary: 3, unclassified: 2, residential: 2, living_street: 1, service: 0,
};

class Grid {
  constructor(cell) {
    this.cell = cell;
    this.map = new Map();
  }
  key(ix, iz) {
    return ix * 73856093 ^ iz * 19349663;
  }
  insertBox(minX, minZ, maxX, maxZ, item) {
    const c = this.cell;
    const x0 = Math.floor(minX / c), x1 = Math.floor(maxX / c), z0 = Math.floor(minZ / c), z1 = Math.floor(maxZ / c);
    for (let ix = x0; ix <= x1; ix++) {
      for (let iz = z0; iz <= z1; iz++) {
        const k = this.key(ix, iz);
        let arr = this.map.get(k);
        if (!arr) this.map.set(k, (arr = []));
        arr.push(item);
      }
    }
  }
  query(x, z, r, out = []) {
    const c = this.cell;
    const x0 = Math.floor((x - r) / c), x1 = Math.floor((x + r) / c), z0 = Math.floor((z - r) / c), z1 = Math.floor((z + r) / c);
    out.length = 0;
    const seen = this._seen || (this._seen = new Set());
    seen.clear();
    for (let ix = x0; ix <= x1; ix++) {
      for (let iz = z0; iz <= z1; iz++) {
        const arr = this.map.get(this.key(ix, iz));
        if (!arr) continue;
        for (const it of arr) {
          if (seen.has(it)) continue;
          seen.add(it);
          out.push(it);
        }
      }
    }
    return out;
  }
}

class MinHeap {
  constructor() {
    this.k = [];
    this.v = [];
  }
  get size() {
    return this.k.length;
  }
  push(key, val) {
    const k = this.k, v = this.v;
    let i = k.length;
    k.push(key);
    v.push(val);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] <= k[i]) break;
      [k[p], k[i]] = [k[i], k[p]];
      [v[p], v[i]] = [v[i], v[p]];
      i = p;
    }
  }
  pop() {
    const k = this.k, v = this.v;
    const top = [k[0], v[0]];
    const lk = k.pop(), lv = v.pop();
    if (k.length) {
      k[0] = lk;
      v[0] = lv;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1;
        let m = i;
        if (l < k.length && k[l] < k[m]) m = l;
        if (r < k.length && k[r] < k[m]) m = r;
        if (m === i) break;
        [k[m], k[i]] = [k[i], k[m]];
        [v[m], v[i]] = [v[i], v[m]];
        i = m;
      }
    }
    return top;
  }
}

export function offsetPolyline(pts, d) {
  const n = pts.length;
  const out = [];
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    let nx = 0, nz = 0;
    const seg = (a, b) => {
      const dx = b[0] - a[0], dz = b[1] - a[1];
      const l = Math.hypot(dx, dz) || 1;
      return [-dz / l, dx / l]; // вправо
    };
    if (i === 0) [nx, nz] = seg(pts[0], pts[1]);
    else if (i === n - 1) [nx, nz] = seg(pts[n - 2], pts[n - 1]);
    else {
      const a = seg(pts[i - 1], p), b = seg(p, pts[i + 1]);
      nx = a[0] + b[0];
      nz = a[1] + b[1];
      const l = Math.hypot(nx, nz) || 1;
      nx /= l;
      nz /= l;
      const cos = nx * a[0] + nz * a[1];
      const k = 1 / Math.max(cos, 0.45);
      nx *= k;
      nz *= k;
    }
    out.push([p[0] + nx * d, p[1] + nz * d]);
  }
  return out;
}

export function polyLength(pts) {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return cum;
}

// Точка и направление на полилинии по пройденному расстоянию
export function samplePolyline(pts, cum, s, out = {}) {
  const n = pts.length;
  s = clamp(s, 0, cum[n - 1]);
  let i = 1;
  // бинарный поиск
  let lo = 1, hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] < s) lo = mid + 1;
    else hi = mid;
  }
  i = lo;
  const a = pts[i - 1], b = pts[i];
  const segLen = cum[i] - cum[i - 1] || 1;
  const t = (s - cum[i - 1]) / segLen;
  out.x = a[0] + (b[0] - a[0]) * t;
  out.z = a[1] + (b[1] - a[1]) * t;
  out.dx = (b[0] - a[0]) / segLen;
  out.dz = (b[1] - a[1]) / segLen;
  out.seg = i - 1;
  return out;
}

export class CityMap {
  constructor(data) {
    this.data = data;
    this.id = data.id;
    this.name = data.name;
    this.bounds = data.bounds;
    this.nodes = data.nodes;
    this.buildEdges();
    this.buildIndexes();
    this.markCovered();
    this.buildCrossings();
  }

  // участки, проходящие под зданиями (арки без тега tunnel): по ним не ездим и не строим маршруты
  markCovered() {
    for (const e of this.edges) {
      let n = 0, inside = 0;
      for (let s = 1.5; s < e.len - 1.5; s += 3) {
        const p = samplePolyline(e.pts, e.cum, s);
        n++;
        if (this.insideBuilding(p.x, p.z)) inside++;
      }
      e.covered = n > 0 && inside / n > 0.2;
    }
  }

  buildEdges() {
    const { roads, nodes } = this.data;
    const count = new Uint16Array(nodes.length);
    for (const r of roads) {
      for (let i = 0; i < r.n.length; i++) {
        count[r.n[i]] += i === 0 || i === r.n.length - 1 ? 2 : 1;
      }
    }
    this.edges = [];
    this.adj = new Map();
    const addAdj = (node, e, dir) => {
      let a = this.adj.get(node);
      if (!a) this.adj.set(node, (a = []));
      a.push({ e, dir });
    };
    roads.forEach((r, ri) => {
      let start = 0;
      for (let i = 1; i < r.n.length; i++) {
        if (i === r.n.length - 1 || count[r.n[i]] >= 2) {
          const ids = r.n.slice(start, i + 1);
          const pts = ids.map((id) => nodes[id]);
          // убираем дубликаты точек
          const clean = [pts[0]];
          const cleanIds = [ids[0]];
          for (let k = 1; k < pts.length; k++) {
            if (Math.hypot(pts[k][0] - clean[clean.length - 1][0], pts[k][1] - clean[clean.length - 1][1]) > 0.05) {
              clean.push(pts[k]);
              cleanIds.push(ids[k]);
            }
          }
          if (clean.length >= 2) {
            const cum = polyLength(clean);
            const lanes = r.lanes;
            const e = {
              id: this.edges.length,
              road: ri,
              ids: cleanIds,
              pts: clean,
              cum,
              len: cum[cum.length - 1],
              a: cleanIds[0],
              b: cleanIds[cleanIds.length - 1],
              ow: r.ow,
              type: r.t,
              rank: ROAD_RANK[r.t] ?? 1,
              name: r.name,
              w: r.w,
              lanes,
              lanesF: r.ow === 1 ? lanes : r.ow === -1 ? 0 : Math.max(1, Math.ceil(lanes / 2)),
              lanesB: r.ow === -1 ? lanes : r.ow === 1 ? 0 : Math.max(1, Math.floor(lanes / 2)),
              ms: r.ms,
              svc: r.svc,
              minor: r.t === 'service',
              stops: [],
              crossings: [],
            };
            this.edges.push(e);
            addAdj(e.a, e, 1);
            addAdj(e.b, e, -1);
          }
          start = i;
        }
      }
    });

    // радиус перекрёстков
    this.junctionR = new Map();
    for (const [node, list] of this.adj) {
      if (list.length >= 3) {
        let wmax = 0, w2 = 0;
        for (const { e } of list) {
          if (e.w > wmax) { w2 = wmax; wmax = e.w; } else if (e.w > w2) w2 = e.w;
        }
        this.junctionR.set(node, clamp(Math.max(wmax, w2) / 2 + 1.5, 4, 16));
      }
    }
  }

  degree(node) {
    return this.adj.get(node)?.length ?? 0;
  }

  // можно ли ехать по ребру в направлении dir (+1 от a к b)
  allowed(e, dir) {
    if (e.covered) return false;
    return dir === 1 ? e.ow !== -1 : e.ow !== 1;
  }

  buildIndexes() {
    this.segGrid = new Grid(24);
    for (const e of this.edges) {
      for (let i = 0; i < e.pts.length - 1; i++) {
        const a = e.pts[i], b = e.pts[i + 1];
        const pad = e.w / 2 + 4;
        this.segGrid.insertBox(Math.min(a[0], b[0]) - pad, Math.min(a[1], b[1]) - pad, Math.max(a[0], b[0]) + pad, Math.max(a[1], b[1]) + pad, { e, i });
      }
    }
    this.wallGrid = new Grid(16);
    this.bldGrid = new Grid(32);
    this.data.buildings.forEach((b, bi) => {
      const rings = [b.p, ...(b.holes || [])];
      let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
      for (const ring of rings) {
        const n = ring.length / 2;
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n;
          const ax = ring[i * 2], az = ring[i * 2 + 1], bx = ring[j * 2], bz = ring[j * 2 + 1];
          this.wallGrid.insertBox(Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz), { ax, az, bx, bz, b: bi });
          minX = Math.min(minX, ax); maxX = Math.max(maxX, ax); minZ = Math.min(minZ, az); maxZ = Math.max(maxZ, az);
        }
      }
      this.bldGrid.insertBox(minX, minZ, maxX, maxZ, bi);
    });
    this._q = [];
  }

  insideBuilding(x, z) {
    const list = this.bldGrid.query(x, z, 0.1, this._q2 || (this._q2 = []));
    for (const bi of list) {
      const b = this.data.buildings[bi];
      if (pointInPoly(x, z, b.p)) {
        if (b.holes && b.holes.some((h) => pointInPoly(x, z, h))) continue;
        return true;
      }
    }
    return false;
  }

  // Точка вне всех проезжих частей. pad — запас от края; big — не учитывать дворовые проезды
  offRoad(x, z, pad = 0.4, big = false) {
    for (const { e, i } of this.segGrid.query(x, z, 1, this._qo || (this._qo = []))) {
      if (big && e.minor) continue;
      const a = e.pts[i], b = e.pts[i + 1];
      if (closestOnSeg(x, z, a[0], a[1], b[0], b[1]).d < e.w / 2 + pad) return false;
    }
    return true;
  }

  wallsNear(x, z, r) {
    return this.wallGrid.query(x, z, r, this._qw || (this._qw = []));
  }

  // Привязка точки к дороге. heading — вектор направления (fx, fz) или null
  locate(x, z, fx = 0, fz = 0, maxDist = 14, prefer = null) {
    const list = this.segGrid.query(x, z, 2, this._q);
    let best = null, bestScore = Infinity;
    for (const { e, i } of list) {
      const a = e.pts[i], b = e.pts[i + 1];
      const c = closestOnSeg(x, z, a[0], a[1], b[0], b[1]);
      if (c.d > e.w / 2 + 4 || c.d > maxDist) continue;
      const sl = e.cum[i + 1] - e.cum[i] || 1;
      const dx = (b[0] - a[0]) / sl, dz = (b[1] - a[1]) / sl;
      const dot = fx * dx + fz * dz;
      let score = Math.max(0, c.d - e.w / 2) * 2 + c.d * 0.3;
      if (fx || fz) score += (1 - Math.abs(dot)) * 6;
      if (prefer && e === prefer) score -= 2.5;
      if (e.minor) score += 1.5;
      if (score < bestScore) {
        bestScore = score;
        const lat = (x - c.x) * -dz + (z - c.z) * dx;
        best = {
          e, seg: i, t: c.t,
          s: e.cum[i] + c.t * sl,
          lat, dist: c.d,
          dx, dz,
          dir: dot >= 0 ? 1 : -1,
          align: Math.abs(dot),
        };
      }
    }
    return best;
  }

  nodePos(id) {
    return this.nodes[id];
  }

  // ---- пешеходные переходы ----
  buildCrossings() {
    this.crosswalks = [];
    const onEdge = new Map();
    for (const e of this.edges) {
      e.ids.forEach((id, k) => {
        if (!onEdge.has(id)) onEdge.set(id, []);
        onEdge.get(id).push({ e, k });
      });
    }
    const sigSet = new Set(this.data.signals);
    const seen = [];
    for (const id of this.data.crossings) {
      const list = onEdge.get(id);
      if (!list) continue;
      const cand = list.find((c) => !c.e.minor) || null;
      if (!cand) continue;
      const { e, k } = cand;
      const p = e.pts[k];
      if (seen.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 8)) continue;
      // слишком близко к центру перекрёстка — сдвигаем
      let s = e.cum[k];
      const ra = this.junctionR.get(e.a) || 0, rb = this.junctionR.get(e.b) || 0;
      if (s < ra + 2.5) s = Math.min(e.len / 2, ra + 2.5);
      if (e.len - s < rb + 2.5) s = Math.max(e.len / 2, e.len - rb - 2.5);
      const sp = samplePolyline(e.pts, e.cum, s);
      seen.push([sp.x, sp.z]);
      const cw = {
        id: this.crosswalks.length,
        node: id,
        e, s,
        x: sp.x, z: sp.z, dx: sp.dx, dz: sp.dz,
        w: e.w,
        signal: sigSet.has(id),
        ctrl: null,
        peds: [],
      };
      this.crosswalks.push(cw);
      e.crossings.push(cw);
    }
    for (const e of this.edges) e.crossings.sort((a, b) => a.s - b.s);
  }

  // ---- маршрутизация (Дейкстра) ----
  route(fromNode, opts = {}) {
    const dist = new Map();
    const prev = new Map();
    const heap = new MinHeap();
    heap.push(0, fromNode);
    dist.set(fromNode, 0);
    const maxD = opts.maxDist ?? Infinity;
    while (heap.size) {
      const [d, n] = heap.pop();
      if (d > (dist.get(n) ?? Infinity)) continue;
      if (d > maxD) continue;
      for (const { e, dir } of this.adj.get(n) || []) {
        if (!this.allowed(e, dir)) continue;
        if (opts.noMinor && e.minor) continue;
        const to = dir === 1 ? e.b : e.a;
        let cost = e.len * (e.minor ? (opts.minorCost ?? 4) : 1);
        const nd = d + cost;
        if (nd < (dist.get(to) ?? Infinity)) {
          dist.set(to, nd);
          prev.set(to, { n, e, dir });
          heap.push(nd, to);
        }
      }
    }
    return { dist, prev };
  }

  pathTo(prev, target) {
    const steps = [];
    let cur = target;
    let guard = 0;
    while (prev.has(cur) && guard++ < 10000) {
      const p = prev.get(cur);
      steps.push({ e: p.e, dir: p.dir });
      cur = p.n;
    }
    return steps.reverse();
  }

  // Точки пути (полилиния по осевым линиям рёбер с правым смещением)
  pathPolyline(steps, offset = 0) {
    const pts = [];
    for (const { e, dir } of steps) {
      const base = dir === 1 ? e.pts : e.pts.slice().reverse();
      const off = offset && e.ow === 0 ? offsetPolyline(base, offset) : base;
      for (let i = pts.length ? 1 : 0; i < off.length; i++) pts.push(off[i]);
    }
    return pts;
  }
}
