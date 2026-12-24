// Новый город для гонок: сетка улиц, дома, парки, набережная и плавная кольцевая трасса сквозь кварталы
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Route, resample, tiled } from './route.js';
import { scatter } from './kit.js';
import { surface } from './surfaces.js';
import { Crowd, masts, pools, STAND } from './stands.js';
import { facadeTextures, FACADE_TILE, pavingTexture } from './textures.js';
import { bridges, fence, screens, landmark, balloons, skyline, dressHouses } from './scenery.js';
import { flagField, flagMix } from './flags.js';
import { Build } from './build.js';
import { mulberry32 } from '../core/utils.js';

const B = 80; // квартал с дорогой, м
const N = 7; // кварталов по стороне
const EDGE = N * B;
const STREET = 5.5; // полуширина улицы
const HALF = 7; // полуширина гоночной трассы
const WALL = HALF + 1.7;
// опорные точки трассы, м: длинная прямая, скоростные дуги, «эски», шпилька у набережной
export const CIRCUIT = [
  [110, 80], [180, 76], [260, 76], [340, 80], [410, 92], [462, 124], [482, 176], [462, 228], [418, 262], [396, 304],
  [414, 350], [456, 384], [486, 430], [474, 486], [424, 516], [366, 504], [334, 460], [318, 408], [282, 372], [232, 372],
  [196, 408], [172, 456], [126, 482], [78, 460], [62, 408], [84, 358], [128, 322], [150, 276], [132, 230], [88, 204], [58, 164], [66, 112],
];
const TINTS = ['#e2c9a2', '#c9835c', '#e9dfca', '#b0573d', '#8fa6b8', '#dba98c', '#b9b98f', '#7f98b3', '#d9b25f'];

export class RaceCity extends Route {
  static async load(scene, { shadows = true, free = false, night = 0, density = 0.6, fog = 0xc4d4e4 } = {}) {
    const c = new RaceCity(scene, shadows);
    Object.assign(c, { name: 'Новый город', night, density, free, fog });
    c.setPath(resample(CIRCUIT));
    c.bounds = { minX: -14, maxX: EDGE + 14, minZ: -14, maxZ: EDGE + 14 };
    c.blocks = new Map();
    c.mats = Object.fromEntries(await Promise.all([['road', 'asphalt_old'], ['circuit', 'asphalt'], ['lawn', 'grass']].map(async ([k, n]) => [k, await surface(n, { bump: 0.7, roughness: 0.82, repeat: k === 'lawn' ? 6 : 1 })])));
    c.buildGround();
    c.buildBlocks();
    c.buildStreets();
    c.buildCircuit(free);
    await c.scenery(free);
    return c;
  }

  surface() {
    return { grip: 1.1, drag: 0 };
  }

  // стены домов своего квартала (для столкновений)
  wallsNear(x, z) {
    return this.blocks.get(`${Math.floor(x / B)},${Math.floor(z / B)}`) || [];
  }

  buildGround() {
    const size = EDGE + 700;
    const paving = new THREE.Mesh(new THREE.PlaneGeometry(size, EDGE + 370).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: tiled(pavingTexture(), size / 5, (EDGE + 370) / 5), color: 0xc4beb2, roughness: 0.95 }));
    paving.position.set(EDGE / 2, -0.05, EDGE + 20 - (EDGE + 370) / 2);
    this.add(paving);
    // набережная и вода
    const water = new THREE.Mesh(new THREE.PlaneGeometry(2600, 1400).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x2f6f8f, roughness: 0.18, metalness: 0.25 }));
    water.position.set(EDGE / 2, -1.6, EDGE + 720);
    this.add(water);
    const quay = new THREE.Mesh(new THREE.BoxGeometry(size, 0.9, 0.5), new THREE.MeshStandardMaterial({ color: 0xcfc8ba, roughness: 0.8 }));
    quay.position.set(EDGE / 2, 0.4, EDGE + 20);
    this.add(quay, { cast: true });
  }

  buildBlocks() {
    const rnd = mulberry32(42);
    const facades = facadeTextures();
    const walls = facades.map(() => []), roofs = [], lawns = [];
    this.trees = [];
    this.houses = [];
    const inner = STREET + 4; // отступ домов от оси улицы
    // дом не должен задевать трассу
    // у стартовой прямой оставляем место трибунам
    const wide = (i) => !this.free && i > 8 && i < 66;
    const fits = (x, z, w, d) => this.pts.every((p, i) => {
      const dx = Math.max(x - p.x, 0, p.x - x - w), dz = Math.max(z - p.z, 0, p.z - z - d);
      return dx * dx + dz * dz > (WALL + (wide(i) ? 12 : 3)) ** 2;
    });
    const lawn = (x, z, w, d) => {
      lawns.push(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2).translate(x + w / 2, -0.012, z + d / 2));
      for (let k = 0; k < (w * d) / 150; k++) {
        const tx = x + 2 + rnd() * (w - 4), tz = z + 2 + rnd() * (d - 4);
        if (this.clear(tx, tz, WALL + 2.5)) this.trees.push({ x: tx, z: tz, a: rnd() * 6.3, s: 6 + rnd() * 4 });
      }
    };
    for (let i = -1; i <= N; i++) {
      for (let j = -1; j < N; j++) {
        const outer = i < 0 || j < 0 || i === N;
        const x0 = i * B, z0 = j * B, segs = [];
        this.blocks.set(`${i},${j}`, segs);
        if (!outer && rnd() < 0.12) {
          lawn(x0 + inner, z0 + inner, B - inner * 2, B - inner * 2);
          continue;
        }
        const lot = (B - inner * 2 - 5) / 2;
        for (const [li, lj] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
          let w = lot * (0.85 + rnd() * 0.15), d = lot * (0.85 + rnd() * 0.15);
          const lx = li ? x0 + B - inner - lot : x0 + inner, lz = lj ? z0 + B - inner - lot : z0 + inner;
          let ax = 0, az = 0, ok = false;
          for (let k = 0; k < 3 && !ok; k++) { // не помещается — пробуем дом поменьше
            ax = li ? x0 + B - inner - w : lx;
            az = lj ? z0 + B - inner - d : lz;
            ok = fits(ax, az, w, d);
            if (!ok) {
              w *= 0.72;
              d *= 0.72;
            }
          }
          if (!ok) {
            lawn(lx, lz, lot, lot);
            continue;
          }
          const center = 1 - Math.hypot(i - N / 2 + 0.5, j - N / 2 + 0.5) / N;
          const h = Math.round((9 + rnd() * 13 + (rnd() < 0.3 ? center * 48 : 0)) / 3.2) * 3.2;
          const style = h > 34 ? 2 : [0, 1, 3][Math.floor(rnd() * 3)];
          const col = new THREE.Color(style === 2 ? '#dbe6ee' : TINTS[Math.floor(rnd() * TINTS.length)]);
          walls[style].push(wallBox(ax, az, w, d, h, col));
          roofs.push(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2).translate(ax + w / 2, h, az + d / 2));
          this.houses.push({ x: ax, z: az, w, d, h });
          const bx = ax + w, bz = az + d;
          segs.push({ ax, az, bx, bz: az }, { ax: bx, az, bx, bz }, { ax: bx, az: bz, bx: ax, bz }, { ax, az: bz, bx: ax, bz: az });
        }
      }
    }
    facades.forEach((f, i) => {
      if (walls[i].length) this.add(new THREE.Mesh(mergeGeometries(walls[i]), new THREE.MeshStandardMaterial({ map: f.map, emissiveMap: f.emissive, emissive: 0xffffff, emissiveIntensity: this.night > 0.3 ? this.night * 0.9 : 0, vertexColors: true, roughness: i === 2 ? 0.25 : 0.85, metalness: i === 2 ? 0.3 : 0 })), { cast: true });
    });
    this.add(new THREE.Mesh(mergeGeometries(roofs), new THREE.MeshStandardMaterial({ color: 0x8f887d, roughness: 0.9 })));
    this.add(new THREE.Mesh(mergeGeometries(lawns), this.mats.lawn));
  }

  // улицы сетки: асфальт кусками без наложений, разметка, фонари
  buildStreets() {
    const road = [], marks = [];
    const W = STREET * 2, len = B - W;
    const plane = (list, x, z, w, d, y) => {
      const g = new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2).translate(x, y, z);
      const p = g.attributes.position, uv = g.attributes.uv;
      for (let k = 0; k < p.count; k++) uv.setXY(k, p.getX(k) / 6, p.getZ(k) / 6);
      list.push(g);
    };
    this.lamps = [];
    for (let i = 0; i <= N; i++) {
      for (let j = 0; j <= N; j++) {
        const x = i * B, z = j * B;
        plane(road, x, z, W, W, 0);
        for (const [on, ax] of [[i < N, 1], [j < N, 0]]) {
          if (!on) continue;
          const cx = x + ax * (B / 2), cz = z + (1 - ax) * (B / 2);
          plane(road, cx, cz, ax ? len : W, ax ? W : len, 0);
          for (let s = -len / 2 + 9; s <= len / 2 - 9; s += 7) plane(marks, cx + ax * s, cz + (1 - ax) * s, ax ? 3 : 0.16, ax ? 0.16 : 3, 0.01);
          for (const e of [-1, 1]) for (let k = -4; k <= 4; k++) { // «зебры»
            const s = e * (len / 2 - 3);
            plane(marks, cx + (ax ? s : k * 1.1), cz + (ax ? k * 1.1 : s), ax ? 3 : 0.5, ax ? 0.5 : 3, 0.01);
          }
          this.lamps.push({ x: cx + (1 - ax) * (STREET + 1), z: cz + ax * (STREET + 1), s: 10, a: ax ? 0 : Math.PI / 2 });
        }
      }
    }
    this.add(new THREE.Mesh(mergeGeometries(road), this.mats.road));
    this.add(new THREE.Mesh(mergeGeometries(marks), new THREE.MeshStandardMaterial({ color: 0xdedbd0, roughness: 0.7 })));
  }

  buildCircuit(free) {
    this.ribbon(-HALF, HALF, 0.018, this.mats.circuit);
    this.groove(0.022);
    const paint = new THREE.MeshStandardMaterial({ color: 0xe6e4dc, roughness: 0.6 });
    this.ribbon(-HALF + 0.15, -HALF + 0.37, 0.028, paint);
    this.ribbon(HALF - 0.37, HALF - 0.15, 0.028, paint);
    this.curbs(HALF);
    if (free) return;
    this.barriers(WALL);
    this.adBoards(this.night);
    this.gate(HALF);
  }

  async scenery(free) {
    const cast = this.shadows;
    const pad = free ? HALF + 1 : WALL + 1.2;
    const lamps = this.lamps.filter((l) => this.clear(l.x, l.z, pad));
    const busy = [];
    dressHouses(this.group, this.houses, this.night);
    skyline(this.group, EDGE / 2, EDGE / 2, 640, this.fog, this.night);
    landmark(this.group, 'wheel', EDGE * 0.62, EDGE + 58, 0, { s: 1.15, night: Math.max(0.3, this.night) });
    this.pier();
    if (this.night < 0.5) balloons(this.group, EDGE / 2, EDGE / 2, 520, 5);
    if (!free) {
      const crowd = (this.crowd = new Crowd(this.group, { density: this.density, shadows: cast, night: this.night }));
      const deep = STAND.rows * STAND.depth;
      const big = this.beside(34, 190, 20.6, 1, WALL + 2, { deep }).concat(this.beside(34, 190, 20.6, -1, WALL + 2, { deep }));
      crowd.stands(big, true);
      // открытые трибуны там, где у трассы нет домов
      const small = [];
      for (let d = 260; d < this.length - 60; d += 70) {
        for (const side of [-1, 1]) {
          const p = this.beside(d, d + 1, 9, side, WALL + 2, { deep: 5, pad: WALL - 0.5 })[0];
          if (p && [0, 3, 6].every((k) => [-6, 0, 6].every((x) => this.open(p.x - Math.sin(p.a) * k + Math.cos(p.a) * x, p.z - Math.cos(p.a) * k - Math.sin(p.a) * x)))) small.push(p);
        }
      }
      crowd.stands(small, false);
      busy.push(...big, ...small);
      fence(this.group, big, 20.6, 1.7);
      const flat = (d) => [-6, -3, 0, 3, 6].every((k) => Math.abs(this.turn[(Math.round(d / 3) + k + this.n) % this.n]) < 1 / 200);
      const straight = (from) => { for (let d = from; d < from + 300; d += 9) if (flat(d)) return d; return null; };
      bridges(this, [[0.3, ['МОТОР-ПЛЮС', '#f4f3ee', '#d5261c']], [0.68, ['ПДД ДРАЙВ', '#1f6fc4', '#ffffff']]].map(([k, text]) => ({ d: straight(k * this.length), text })).filter((b) => b.d !== null), WALL + 0.4, this.night);
      // флаги стран: по 4–5 подряд с каждой стороны, дальше перерыв
      const spots = [];
      for (const side of [-1, 1]) for (let d = side > 0 ? 6 : 206, k = 0; d < this.length - 60; d += 330, k++) spots.push(...this.beside(d, d + (4 + (k % 2)) * 9 - 1, 9, side, WALL + 1.5, { pad: WALL + 0.8 }));
      const hang = spots.filter((p) => this.open(p.x, p.z) && this.open(p.x - Math.sin(p.a) * 2.6, p.z - Math.cos(p.a) * 2.6) && busy.every((b) => Math.hypot(b.x - p.x, b.z - p.z) > 12));
      const codes = flagMix(hang.length);
      flagField(this.group, hang.map((p, i) => ({ x: p.x, z: p.z, code: codes[i], h: 7 + (i % 3) * 0.6, w: 2.5, a: p.a + Math.PI / 2 + Math.sin(i * 5) * 0.25 })), { shadows: cast });
      masts(this.group, this.beside(24, 200, 41, 1, WALL + 0.9).concat(this.beside(24, 200, 41, -1, WALL + 0.9)).map((p) => ({ ...p, px: p.x + Math.sin(p.a) * 8, pz: p.z + Math.cos(p.a) * 8 })), { night: this.night, shadows: cast });
    }
    const away = (p) => busy.every((b) => (b.x - p.x) ** 2 + (b.z - p.z) ** 2 > 14 * 14);
    const trees = this.trees.filter(away), posts = lamps.filter(away);
    if (this.night > 0.3) pools(this.group, posts.map((l) => ({ x: l.x, z: l.z, r: 12 })), 0xffcf8e, 0.42 * this.night);
    this.group.add(...(await Promise.all([
      scatter('city/light-curved', posts, { cast, center: false }),
      ...['tree_oak', 'tree_detailed', 'tree_fat'].map((m, k) => scatter('nature/' + m, trees.filter((_, i) => i % 3 === k), { cast, fit: true, tile: 280 })),
      scatter('race/flagCheckers', free ? [] : this.beside(-40, 41, 20, -1, WALL + 0.9, { s: 5 }), { cast }),
    ])));
  }

  // причал под колесом обозрения и мост через залив
  pier() {
    const b = new Build(), x = EDGE * 0.62, z = EDGE + 58;
    b.at(x, z).box(64, 1.4, 34, 0, -1.6, 0, '#b9a78c').box(16, 1.2, 40, 0, -1.6, -28, '#b9a78c');
    for (let i = -3; i <= 3; i++) for (const s of [-1, 1]) b.cyl(0.5, 0.5, 5, i * 9, -6, s * 15, '#6b5a46', 8);
    for (let i = 0; i < 5; i++) b.at(x - 24 + i * 12, z + 11, 0).box(5, 3, 4, 0, -0.2, 0, ['#d5261c', '#1f6fc4', '#ffc400', '#2f8f5b', '#ff7a1a'][i]).roof(6, 1.4, 5, 0, 2.8, 0, '#f1efe8').box(3.6, 1.2, 0.1, 0, 1, -2.02, '#fff0c8', true);
    b.at(-150, EDGE + 330, 0.25);
    for (const s of [-1, 1]) {
      for (const k of [-6, 6]) b.box(3, 74, 3, s * 130, -4, k, '#c4482f');
      for (const y of [18, 44, 66]) b.box(2.4, 3, 12, s * 130, y, 0, '#c4482f');
    }
    b.box(620, 1.6, 15, 0, 13, 0, '#8d949b');
    for (let i = -30; i <= 30; i++) {
      const q = i * 10, y = Math.abs(q) < 130 ? 17 + (q / 130) ** 2 * 50 : Math.max(16, 67 - (Math.abs(q) - 130) * 0.3);
      const n = Math.abs(q + 10) < 130 ? 17 + ((q + 10) / 130) ** 2 * 50 : Math.max(16, 67 - (Math.abs(q + 10) - 130) * 0.3);
      for (const k of [-6, 6]) {
        b.box(0.3, y - 13, 0.3, q, 14, k, '#c4482f');
        b.put(new THREE.BoxGeometry(Math.hypot(10, n - y), 0.6, 0.6).rotateZ(Math.atan2(n - y, 10)).translate(q + 5, (y + n) / 2 + 1, k), '#c4482f');
      }
    }
    b.mesh(this.group, { night: Math.max(0.3, this.night), cast: false });
  }

  // нет ли в точке дома
  open(x, z) {
    const w = this.wallsNear(x, z);
    for (let i = 0; i < w.length; i += 4) if (x > w[i].ax - 0.6 && x < w[i].bx + 0.6 && z > w[i].az - 0.6 && z < w[i + 1].bz + 0.6) return false;
    return true;
  }

  // улицы для мини-карты
  streets() {
    const out = [];
    for (let i = 0; i <= N; i++) out.push([{ x: i * B, z: 0 }, { x: i * B, z: EDGE }], [{ x: 0, z: i * B }, { x: EDGE, z: i * B }]);
    return out;
  }
}

function wallBox(x, z, w, d, h, color) {
  const g = new THREE.BoxGeometry(w, h, d).toNonIndexed();
  const nor = g.attributes.normal, uv = g.attributes.uv;
  const keep = [];
  for (let i = 0; i < nor.count; i++) {
    if (Math.abs(nor.getY(i)) > 0.5) continue; // крыша и дно не нужны
    keep.push(i);
    uv.setXY(i, (uv.getX(i) * (Math.abs(nor.getX(i)) > 0.5 ? d : w)) / FACADE_TILE.w, (uv.getY(i) * h) / FACADE_TILE.h);
  }
  g.setIndex(keep);
  const col = new Float32Array(nor.count * 3);
  for (let i = 0; i < nor.count; i++) color.toArray(col, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g.translate(x + w / 2, h / 2, z + d / 2);
}
