// Гоночная трасса: контур из OpenStreetMap или свой → асфальт, поребрики, ограждения, трибуны; природа по теме карты
import * as THREE from 'three';
import { Route, resample, STEP } from './route.js';
import { scatter } from './kit.js';
import { surface } from './surfaces.js';
import { Crowd, masts, horizon, STAND } from './stands.js';
import { Terrain, pits, bridges, fence, screens, landmark, balloons } from './scenery.js';
import { flagField, flagMix } from './flags.js';
import { mulberry32, lerp } from '../core/utils.js';

const HALF = 6.5; // полуширина асфальта, м
const WALL = HALF + 6; // расстояние до ограждения

// trees: [модель, высота, доля]; near — мелочь у трассы; n — сколько деревьев; hills — горизонт
const SNOWY = { leafsDark: '#a9bccb', leafsGreen: '#c3d2de', dirt: '#8b93a0', grass: '#e8eef4', woodBarkDark: '#5a4a40' };
const THEMES = {
  dunes: {
    road: 'asphalt', grip: 1.15, off: 0.6, n: 420,
    trees: [['tree_oak', 7, 2], ['tree_detailed', 6, 2], ['tree_pineRoundC', 8, 1]], near: [['plant_bushLarge', 1.5], ['plant_bushDetailed', 1.7]],
    land: { hill: 11, wave: 90, from: 30, to: 130, spot: '#ffe2a6' }, marks: [['lighthouse', 330, 1, 150], ['mill', 1250, -1, 110], ['mill', 2700, 1, 120], ['village', 2050, 1, 150]], gravel: 'sand',
    hills: { h: 85, base: '#8f9a5e', top: '#d9c795', rough: 0.4 },
  },
  forest: {
    road: 'asphalt_old', grip: 1.15, off: 0.6, n: 900,
    trees: [['tree_oak', 10, 3], ['tree_detailed', 11, 3], ['tree_oak_fall', 9, 1], ['tree_pineTallC_detailed', 14, 2]], near: [['plant_bushLarge', 1.4]],
    land: { hill: 20, wave: 240, dark: 0.66 }, marks: [['church', 420, 1, 150], ['village', 520, 1, 175], ['village', 2300, -1, 150], ['church', 3700, 1, 160]], gravel: 'sand',
    hills: { h: 210, base: '#3f5a3c', top: '#7d8a80', cap: '#dfe6ee', rough: 0.9 },
  },
  desert: {
    road: 'asphalt', grip: 1.12, off: 0.5, n: 230,
    trees: [['tree_palmDetailedTall', 8.5, 3], ['tree_palmDetailedShort', 5.5, 2], ['cactus_tall', 3.2, 1]], near: [['rock_largeA', 1.6], ['rock_largeE', 1.3], ['cactus_short', 1.3]],
    tint: { dirt: '#b98d5c', grass: '#c9a26a', _defaultMat: '#c9a26a' }, groves: 7,
    land: { hill: 17, wave: 260, from: 45 }, marks: [['tower', 60, 1, 78], ['fort', 1500, 1, 130], ['fort', 3300, -1, 140]], gravel: 'sand',
    hills: { h: 120, base: '#c99c62', top: '#e3c08a', rough: 0.2 },
  },
  snow: {
    road: 'asphalt_old', grip: 0.94, off: 0.5, n: 720,
    trees: [['tree_pineTallC_detailed', 13, 3], ['tree_pineTallA_detailed', 10, 3], ['tree_pineRoundF', 9, 2]], near: [['rock_largeC', 1.9], ['rock_tallC', 3.4]],
    land: { hill: 34, wave: 230, to: 240, dark: 0.86, light: 1.05 }, marks: [['chalets', 380, 1, 95], ['chalets', 1300, -1, 90], ['chalets', 2100, 1, 100], ['church', 1250, -1, 135]],
    tint: SNOWY, hills: { h: 460, base: '#66758a', top: '#8796aa', cap: '#f4f8fc', rough: 1.15 },
  },
};

export class Track extends Route {
  // map — запись из data/maps.js; night 0…1, fog — цвет дымки
  static async load(map, scene, { shadows = true, night = 0, fog = 0xc4d4e4, density = 0.6 } = {}) {
    let pts = map.pts;
    if (!pts) {
      const res = await fetch(`./tracks/${map.id}.json`);
      if (!res.ok) throw new Error('нет файла трассы');
      pts = (await res.json()).pts;
    }
    const t = new Track(scene, shadows);
    Object.assign(t, { name: map.name, theme: THEMES[map.theme], night, fog, density });
    t.setPath(startOnStraight(smooth(resample(pts))));
    await t.build(map);
    await t.scenery();
    return t;
  }

  // сцепление: вне асфальта хуже
  surface(loc) {
    const T = this.theme;
    return Math.abs(loc.lat) > HALF + 1.1 ? { grip: T.off, drag: 0.7 } : { grip: T.grip, drag: 0 };
  }

  async build(map) {
    const xs = this.pts.map((p) => p.x), zs = this.pts.map((p) => p.z);
    this.cx = (Math.min(...xs) + Math.max(...xs)) / 2;
    this.cz = (Math.min(...zs) + Math.max(...zs)) / 2;
    const [soil, road] = await Promise.all([surface(map.ground, { repeat: 1, bump: 0.45, roughness: 1 }), surface(this.theme.road, { bump: 0.7, roughness: 0.82 })]);
    this.land = new Terrain(this, this.cx, this.cz, { size: Math.max(3000, this.reach() * 2 + 1300), ...this.theme.land });
    soil.vertexColors = true;
    this.add(new THREE.Mesh(this.land.geo, soil));
    this.ribbon(-HALF, HALF, 0, road);
    this.groove(0.012);
    const white = new THREE.MeshStandardMaterial({ color: 0xe8e8e4, roughness: 0.6 });
    this.ribbon(-HALF + 0.15, -HALF + 0.4, 0.015, white);
    this.ribbon(HALF - 0.4, HALF - 0.15, 0.015, white);
    this.curbs(HALF);
    if (this.theme.gravel && map.ground !== this.theme.gravel) { // ловушки с гравием снаружи поворотов
      const trap = await surface(this.theme.gravel, { bump: 0.8, roughness: 1 });
      const wide = this.turn.map((_, i) => { let m = 0; for (let k = -9; k <= 5; k++) { const t = this.turn[(i + k + this.n) % this.n]; if (Math.abs(t) > Math.abs(m)) m = t; } return m; });
      this.ribbon(HALF + 1.1, WALL, -0.02, trap, { use: (i) => wide[i] > 0.008 });
      this.ribbon(-WALL, -HALF - 1.1, -0.02, trap, { use: (i) => wide[i] < -0.008 });
    }
    this.barriers(WALL);
    this.adBoards(this.night);
    this.gate(HALF);
    horizon(this.group, this.cx, this.cz, this.theme.hills, this.fog, Math.max(1500, this.reach() + 500));
  }

  reach() {
    return Math.max(...this.pts.map((p) => Math.hypot(p.x - this.cx, p.z - this.cz)));
  }

  // флаги стран: россыпью, по 4–5 с каждой стороны, каждый раз другие
  flags(busy) {
    const spots = [];
    for (const side of [-1, 1]) for (let d = side > 0 ? 188 : 300, k = 0; d < this.length - 160; d += 520, k++) {
      const n = 4 + ((k + (side > 0 ? 1 : 0)) % 2);
      spots.push(...this.beside(d, d + n * 13 - 1, 13, side, WALL + 3.4 + (k % 2) * 1.6));
    }
    const open = spots.filter((p) => busy.every((b) => Math.hypot(b.x - p.x, b.z - p.z) > 13.5));
    const codes = flagMix(open.length);
    flagField(this.group, open.map((p, i) => ({ x: p.x, z: p.z, code: codes[i], h: 7.4 + (i % 3) * 0.7, w: 3, a: p.a + Math.PI / 2 + Math.sin(i * 5) * 0.25 })), { shadows: this.shadows });
  }

  async scenery() {
    const rnd = mulberry32(11), T = this.theme, cast = this.shadows, L = this.length;
    const deep = STAND.rows * STAND.depth;

    // трибуны: вдоль стартовой прямой и у поворотов
    const crowd = (this.crowd = new Crowd(this.group, { density: this.density, shadows: cast, night: this.night }));
    const front = WALL + 2.6;
    const big = this.beside(-120, 150, 20.6, 1, front, { deep }).concat(this.beside(66, 170, 20.6, -1, front, { deep }));
    const small = [];
    for (let i = 0, last = -400; i < this.n; i++) { // снаружи крутых поворотов — открытые трибуны
      const d = i * STEP, t = this.turn[i];
      if (Math.abs(t) < 1 / 90 || d - last < 150 || d < 200 || d > L - 180) continue;
      last = d;
      small.push(...this.beside(d - 20, d + 22, 14.5, Math.sign(t), WALL + 2.2, { deep: 4 }));
    }
    crowd.stands(big, true);
    crowd.stands(small, false);
    const busy = big.concat(small);
    fence(this.group, big, 20.6, 2.2);
    fence(this.group, small, 14.5, 1.8);
    pits(this.group, this.beside(-100, 44, 12, -1, WALL + 7.5, { deep: 10 }), this.night);

    // мосты и экраны — на прямых участках
    const flat = (d) => [-9, -6, -3, 0, 3, 6, 9].every((k) => Math.abs(this.turn[(Math.round(d / STEP) + k + this.n) % this.n]) < 1 / 260);
    const straight = (from, to) => { for (let d = from; d < to; d += 12) if (flat(d)) return d; return null; };
    const names = [['ПДД ДРАЙВ', '#1f6fc4', '#ffffff'], ['КВАС ТУРБО', '#2f7d4a', '#ffffff'], ['ШИНЫ «ВЖУХ»', '#ffc400', '#1d2023']];
    bridges(this, [0.22, 0.5, 0.78].map((k, i) => ({ d: straight(k * L, k * L + 420), text: names[i] })).filter((b) => b.d !== null), WALL, this.night);
    const wide2 = (p) => busy.every((b) => Math.hypot(b.x - p.x, b.z - p.z) > 19);
    screens(this.group, [180, 0.35 * L, 0.63 * L].flatMap((d) => this.beside(d, d + 1, 5, d === 180 ? 1 : -1, WALL + 7, { deep: 3 })).filter(wide2), this.name.toUpperCase(), this.night);
    this.flags(busy);
    const spots = [];
    for (const [name, d, side, off] of T.marks || []) {
      const p = this.beside(d % L, (d % L) + 1, 5, side, off, { pad: Math.min(70, off - 10) })[0];
      if (!p) continue;
      spots.push(p);
      landmark(this.group, name, p.x, p.z, p.a, { y: this.land.height(p.x, p.z) - 0.4, night: this.night });
    }
    if (this.night < 0.5) balloons(this.group, this.cx, this.cz, this.reach() + 150);

    const lit = this.beside(30, L - 30, 74, 1, WALL + 1.6).map((p, i) => (i % 2 ? this.beside(p.d, p.d + 1, 5, -1, WALL + 1.6)[0] || p : p));
    masts(this.group, lit.filter((p) => busy.every((b) => Math.hypot(b.x - p.x, b.z - p.z) > 11)).map((p) => ({ ...p, px: p.x + Math.sin(p.a) * 11, pz: p.z + Math.cos(p.a) * 11 })), { night: this.night, shadows: cast });

    // деревья — полосой вдоль трассы; в пустыне рощицами
    const free = (x, z, pad) => this.clear(x, z, pad) && spots.every((b) => (b.x - x) ** 2 + (b.z - z) ** 2 > 34 * 34) && busy.every((b) => (b.x - x) ** 2 + (b.z - z) ** 2 > 21 * 21);
    const bag = T.trees.flatMap(([, , w], k) => Array(w).fill(k)), lists = T.trees.map(() => []);
    const groves = T.groves ? Array.from({ length: 26 }, () => [rnd() * L, rnd() < 0.5 ? -1 : 1, 26 + rnd() * 70]) : null;
    for (let i = 0; i < T.n * 3 && lists.reduce((s, l) => s + l.length, 0) < T.n; i++) {
      let p;
      if (groves) {
        const [s, side, off] = groves[i % groves.length];
        p = this.at(s, side * off);
        p.x += (rnd() + rnd() - 1) * 26;
        p.z += (rnd() + rnd() - 1) * 26;
      } else p = this.at(rnd() * L, (rnd() < 0.5 ? -1 : 1) * (WALL + 9 + rnd() * rnd() * 190));
      if (!free(p.x, p.z, WALL + 6)) continue;
      const k = bag[Math.floor(rnd() * bag.length)];
      lists[k].push({ x: p.x, z: p.z, y: this.land.height(p.x, p.z) - 0.15, a: rnd() * 6.3, s: T.trees[k][1] * lerp(0.75, 1.3, rnd()) });
    }
    const small2 = T.near.map(() => []);
    for (let i = 0; i < 260; i++) {
      const k = i % T.near.length, p = this.at(rnd() * L, (rnd() < 0.5 ? -1 : 1) * (WALL + 2.5 + rnd() * 26));
      if (free(p.x, p.z, WALL + 2)) small2[k].push({ x: p.x, z: p.z, a: rnd() * 6.3, s: T.near[k][1] * lerp(0.6, 1.4, rnd()) });
    }
    const opt = { cast, tint: T.tint, fit: true, tile: 420 };
    this.group.add(...(await Promise.all([
      ...T.trees.map(([m], k) => scatter('nature/' + m, lists[k], opt)),
      ...T.near.map(([m], k) => scatter('nature/' + m, small2[k], { ...opt, cast: false, tile: 700 })),
      scatter('race/tentLong', this.beside(260, L - 200, 610, -1, WALL + 12, { s: 9 }).filter((p) => free(p.x, p.z, WALL)), { cast }),
      scatter('race/flagCheckers', this.beside(-120, 160, 24, 1, WALL + 1.3, { s: 6 }), { cast }),
    ])));
  }
}

// сглаживаем изломы контура из карты и снова раскладываем точки равномерно
function smooth(pts) {
  const n = pts.length;
  for (let k = 0; k < 8; k++) pts = pts.map((p, i) => {
    const a = pts[(i - 1 + n) % n], b = pts[(i + 1) % n];
    return { x: (a.x + 2 * p.x + b.x) / 4, z: (a.z + 2 * p.z + b.z) / 4 };
  });
  return resample(pts.filter((_, i) => i % 2 === 0).map((p) => [p.x, p.z]));
}

// начало круга — на самой длинной прямой
function startOnStraight(pts) {
  const n = pts.length, span = Math.round(240 / STEP);
  let best = 0, score = -1;
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + span) % n];
    const d = Math.hypot(b.x - a.x, b.z - a.z);
    if (d > score) { score = d; best = i; }
  }
  const k = (best + Math.round(span * 0.6)) % n;
  return pts.slice(k).concat(pts.slice(0, k));
}
