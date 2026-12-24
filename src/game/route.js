// Общая часть гоночных уровней: замкнутый маршрут из равномерных точек, ограждения со стрелками, стартовая арка
import * as THREE from 'three';
import { disposeGroup } from './kit.js';
import { checkerTexture } from './textures.js';
import { wrapAngle } from '../core/utils.js';
import { ads, adTexture } from './stands.js';

export const STEP = 3;

export class Route {
  constructor(scene, shadows) {
    this.scene = scene;
    this.shadows = shadows;
    this.group = new THREE.Group();
    this.wall = 0; // расстояние от центра до ограждения; 0 — ограждений нет
    scene.add(this.group);
  }

  setPath(pts) {
    this.pts = pts;
    this.n = pts.length;
    this.length = this.n * STEP;
    const n = this.n;
    for (let i = 0; i < n; i++) {
      const a = pts[(i - 1 + n) % n], b = pts[(i + 1) % n], p = pts[i];
      const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      p.dx = (b.x - a.x) / l;
      p.dz = (b.z - a.z) / l;
    }
    // кривизна со знаком (1/м): плюс — поворот налево
    this.turn = pts.map((p, i) => {
      const a = pts[(i - 3 + n) % n], b = pts[(i + 3) % n];
      return wrapAngle(Math.atan2(b.dx, b.dz) - Math.atan2(a.dx, a.dz)) / (6 * STEP);
    });
  }

  // точка на расстоянии s от старта, смещённая вправо на lat
  at(s, lat = 0) {
    const f = (((s / STEP) % this.n) + this.n) % this.n, i = Math.floor(f), t = f - i;
    const p = this.pts[i % this.n], q = this.pts[(i + 1) % this.n];
    const dx = p.dx + (q.dx - p.dx) * t, dz = p.dz + (q.dz - p.dz) * t;
    return { x: p.x + (q.x - p.x) * t - dz * lat, z: p.z + (q.z - p.z) * t + dx * lat, heading: Math.atan2(dx, dz) };
  }

  // ближайшая точка рядом с прошлой (hint), чтобы нельзя было «перепрыгнуть» на соседний участок
  locate(x, z, hint = null) {
    let best = 0, bd = Infinity;
    const from = hint === null ? 0 : hint - 25, to = hint === null ? this.n - 1 : hint + 25;
    for (let k = from; k <= to; k++) {
      const i = ((k % this.n) + this.n) % this.n;
      const p = this.pts[i];
      const d = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    const p = this.pts[best];
    const along = (x - p.x) * p.dx + (z - p.z) * p.dz;
    const lat = (x - p.x) * -p.dz + (z - p.z) * p.dx; // вправо — плюс
    return { i: best, s: best * STEP + along, lat, p, d: Math.sqrt(bd) };
  }

  // удар об ограждение: проверяем нос и корму; возвращает силу удара
  contain(v, hint) {
    if (!this.wall) return v.lastImpact;
    const half = v.dims.W / 2, end = v.dims.L / 2 - half;
    let hit = v.lastImpact;
    for (const o of [end, -end]) {
      const loc = this.locate(v.x + v.fx * o, v.z + v.fz * o, hint);
      const over = Math.abs(loc.lat) - (this.wall - 0.2 - half);
      if (over <= 0) continue;
      const side = Math.sign(loc.lat);
      const nx = loc.p.dz * side, nz = -loc.p.dx * side; // внутрь
      v.x += nx * over;
      v.z += nz * over;
      hit = Math.max(hit, v.hit(nx, nz, o));
    }
    return hit;
  }

  // нет ли рядом с точкой трассы
  clear(x, z, pad) {
    for (const p of this.pts) if ((p.x - x) ** 2 + (p.z - z) ** 2 < pad * pad) return false;
    return true;
  }

  add(mesh, { cast = false, receive = true } = {}) {
    mesh.castShadow = cast && this.shadows;
    mesh.receiveShadow = receive && this.shadows;
    this.group.add(mesh);
    return mesh;
  }

  // лента вдоль маршрута между смещениями a и b; у каждого отрезка свои вершины, чтобы цвета не смешивались
  ribbon(a, b, y, material, { color = null, use = null, tile = 6, fit = false } = {}) {
    const pos = [], uv = [], col = [], nor = [], idx = [];
    for (let i = 0; i < this.n; i++) {
      if (use && !use(i)) continue;
      const k = pos.length / 3;
      for (const j of [i, i + 1]) {
        const p = this.pts[j % this.n];
        for (const lat of [a, b]) {
          pos.push(p.x - p.dz * lat, y, p.z + p.dx * lat);
          uv.push(fit ? (lat - a) / (b - a) : lat / tile, (j * STEP) / tile);
          nor.push(0, 1, 0);
          if (color) col.push(...color(i));
        }
      }
      idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    if (color) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    return this.add(new THREE.Mesh(g, material));
  }

  // накатанная тёмная полоса посередине асфальта
  groove(y) {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 4;
    const g = c.getContext('2d'), l = g.createLinearGradient(0, 0, 128, 0);
    [[0, 0], [0.22, 0.42], [0.38, 0.12], [0.62, 0.12], [0.78, 0.42], [1, 0]].forEach(([k, a]) => l.addColorStop(k, `rgba(18,18,20,${a})`));
    g.fillStyle = l;
    g.fillRect(0, 0, 128, 4);
    this.ribbon(-3, 3, y, new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }), { fit: true });
  }

  // места у трассы: каждые step метров на расстоянии off от центра, лицом к асфальту
  beside(from, to, step, side, off, { pad = off - 2, deep = 0, ...rest } = {}) {
    const out = [];
    for (let d = from; d < to; d += step) {
      const p = this.at(d, side * off), b = this.at(d, side * (off + deep));
      if (this.clear(p.x, p.z, pad) && this.clear(b.x, b.z, pad)) out.push({ x: p.x, z: p.z, a: p.heading + (side > 0 ? Math.PI / 2 : -Math.PI / 2), d, ...rest });
    }
    return out;
  }

  // рекламные щиты на прямых
  adBoards(night) {
    const list = [];
    for (const side of [-1, 1]) for (let d = 12; d < this.length - 12; d += 12) {
      const i = Math.round(d / STEP), out = [-3, -2, -1, 0, 1, 2, 3].some((k) => Math.abs(this.turn[(i + k + this.n) % this.n]) > 1 / 420);
      if (out || Math.floor(d / 12 + (side + 1) * 2) % 8 > 4) continue;
      const p = this.at(d, side * (this.wall - 0.36));
      if (this.clear(p.x, p.z, this.wall - 1)) list.push({ x: p.x, z: p.z, a: p.heading + (side > 0 ? Math.PI / 2 : -Math.PI / 2) });
    }
    ads(this.group, list, { night });
  }

  // красно-белые поребрики в поворотах
  curbs(half) {
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 });
    const opt = { color: (i) => (i % 2 ? [0.82, 0.82, 0.78] : [0.55, 0.02, 0.015]), use: (i) => Math.abs(this.turn[i]) > 0.007 };
    this.ribbon(-half - 1.1, -half, 0.024, mat, opt);
    this.ribbon(half, half + 1.1, 0.024, mat, opt);
  }

  // Бетонные блоки по краям, а снаружи поворотов — сплошная стенка со стрелками (дорожный знак 1.34)
  barriers(dist) {
    this.wall = dist;
    const blocks = [], arrows = { left: [], right: [] };
    const near = (i, r) => { // самый крутой поворот поблизости: стрелки начинаются заранее
      let m = 0;
      for (let k = -r; k <= r; k++) {
        const t = this.turn[(i + k + this.n) % this.n];
        if (Math.abs(t) > Math.abs(m)) m = t;
      }
      return m;
    };
    for (let i = 0; i < this.n; i++) {
      const t = near(i, 4);
      for (const side of [-1, 1]) {
        const p = this.at(i * STEP, dist * side);
        if (!this.clear(p.x, p.z, dist - 1)) continue;
        // длина блока на внешней стороне поворота больше
        const len = STEP * Math.max(0.35, 1 + this.turn[i] * dist * side) + 0.12;
        const outside = Math.abs(t) > 1 / 130 && Math.sign(t) === side;
        blocks.push({ ...p, len, tone: outside ? 2 : i % 2 });
        if (outside) arrows[t > 0 ? 'left' : 'right'].push({ x: p.x, z: p.z, a: p.heading - (Math.PI / 2) * -side, len, nx: Math.cos(p.heading) * side, nz: -Math.sin(p.heading) * side });
      }
    }
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), c = new THREE.Color();
    const base = new THREE.InstancedMesh(jerseyGeometry(), new THREE.MeshStandardMaterial({ roughness: 0.85 }), blocks.length);
    blocks.forEach((b, i) => {
      base.setMatrixAt(i, m.compose(new THREE.Vector3(b.x, 0, b.z), q.setFromAxisAngle(up, b.heading), new THREE.Vector3(1, 1, b.len)));
      base.setColorAt(i, c.set([0xb9b7ae, 0xa9a79f, 0x8d8b85][b.tone]));
    });
    this.add(base, { cast: true });
    for (const dir of ['left', 'right']) {
      const list = arrows[dir];
      if (!list.length) continue;
      const inst = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1.15), new THREE.MeshStandardMaterial({ map: chevronTexture(dir), roughness: 0.5, side: THREE.DoubleSide }), list.length);
      list.forEach((b, i) => {
        // плоскость смотрит на трассу
        inst.setMatrixAt(i, m.compose(new THREE.Vector3(b.x + b.nx * 0.34, 0.98, b.z + b.nz * 0.34), q.setFromAxisAngle(up, Math.atan2(b.nx, b.nz)), new THREE.Vector3(b.len, 1, 1)));
      });
      this.add(inst, { cast: true });
    }
  }

  // стартовая линия, сетка и арка
  gate(half) {
    const s = this.at(0);
    const g = new THREE.Group();
    g.position.set(s.x, 0, s.z);
    g.rotation.y = s.heading;
    const check = new THREE.MeshStandardMaterial({ map: tiled(checkerTexture(), 6, 1), roughness: 0.6 });
    const line = new THREE.Mesh(new THREE.PlaneGeometry(half * 2, 2).rotateX(-Math.PI / 2), check);
    line.position.y = 0.03;
    g.add(line);
    const steel = new THREE.MeshStandardMaterial({ color: 0x33373d, roughness: 0.5, metalness: 0.4 });
    const add = (geo, mat, x, y, z = 0) => {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x, y, z);
      mesh.castShadow = this.shadows;
      g.add(mesh);
    };
    const w = this.wall || half + 1.5;
    for (const x of [-w, w]) add(new THREE.BoxGeometry(0.45, 7.2, 0.45), steel, x, 3.6);
    add(new THREE.BoxGeometry(w * 2 + 0.45, 0.6, 0.5), check, 0, 5.9);
    const map = adTexture(['СТАРТ  ФИНИШ', '#d5261c', '#ffffff'], 1024, 110);
    add(new THREE.BoxGeometry(w * 2 + 0.45, 1.9, 0.55), new THREE.MeshStandardMaterial({ map, roughness: 0.6, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.35 }), 0, 7.15);
    // места на стартовой решётке
    const paint = new THREE.MeshStandardMaterial({ color: 0xe6e4dc, roughness: 0.6 });
    for (let i = 0; i < 6; i++) {
      const z = -9 - Math.floor(i / 2) * 9 + 2.7, x = i % 2 ? -2.6 : 2.6;
      const bar = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.18).rotateX(-Math.PI / 2), paint);
      bar.position.set(x, 0.03, z);
      g.add(bar);
    }
    this.group.add(g);
    return g;
  }

  outline() {
    return this.pts.filter((_, i) => i % 2 === 0);
  }

  dispose() {
    this.scene.remove(this.group);
    disposeGroup(this.group);
  }
}

// сечение бетонного блока, вытянутое на 1 м вдоль z
function jerseyGeometry() {
  const s = new THREE.Shape([[-0.32, 0], [0.32, 0], [0.32, 0.12], [0.14, 0.4], [0.1, 0.88], [-0.1, 0.88], [-0.14, 0.4], [-0.32, 0.12]].map(([x, y]) => new THREE.Vector2(x, y)));
  return new THREE.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false }).translate(0, 0, -0.5);
}

// белые стрелки на красном щите
function chevronTexture(dir) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 96;
  const g = c.getContext('2d');
  g.fillStyle = '#c8201a';
  g.fillRect(0, 0, 256, 96);
  if (dir === 'left') {
    g.translate(256, 0);
    g.scale(-1, 1);
  }
  g.fillStyle = '#f4f2ea';
  for (const x of [22, 150]) {
    g.beginPath();
    [[0, 10], [38, 10], [84, 48], [38, 86], [0, 86], [46, 48]].forEach(([px, py], i) => g[i ? 'lineTo' : 'moveTo'](x + px, py));
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// равномерные точки по замкнутому контуру с лёгким сглаживанием
export function resample(raw) {
  const curve = new THREE.CatmullRomCurve3(raw.map(([x, z]) => new THREE.Vector3(x, 0, z)), true, 'centripetal');
  curve.arcLengthDivisions = raw.length * 24;
  const n = Math.round(curve.getLength() / STEP);
  return curve.getSpacedPoints(n).slice(0, n).map((v) => ({ x: v.x, z: v.z }));
}

export function tiled(tex, u, v) {
  const t = tex.clone();
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(u, v);
  t.needsUpdate = true;
  return t;
}
