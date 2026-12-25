// Салон, который виден снаружи через окна: сиденья, руль в руках водителя, панель, педали, пол и обивка дверей
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const C = new THREE.Color();
const SEAT = '#4a4f58', SEAT2 = '#6b717b', TRIM = '#2b2e34', FLOOR = '#1d1f23', DOOR = '#3a3e45', METAL = '#aeb4bb';
let mat = null;
export const cabinMat = () => (mat ||= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide }));

// раскрашенная коробка; r — скругление, tilt — наклон вокруг поперечной оси, (0, py, pz) — вокруг какой точки
export function part(list, w, h, d, x, y, z, color, { r = 0, tilt = 0, glow = 0 } = {}) {
  let g = r ? new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.1, h / 2.1, d / 2.1)) : new THREE.BoxGeometry(w, h, d);
  if (g.index) g = g.toNonIndexed();
  if (tilt) g.rotateX(tilt);
  g.translate(x, y, z);
  g.deleteAttribute('uv');
  C.set(color).multiplyScalar(1 + glow);
  const n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) C.toArray(a, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  list.push(g);
}

// кресло под персонажа: (x, y, z) — точка отсчёта фигуры, s — её размер
export function seat(list, x, y, z, s) {
  part(list, 0.34 * s, 0.1 * s, 0.36 * s, x, y - 0.1 * s, z + 0.03 * s, SEAT, { r: 0.04 * s });
  part(list, 0.34 * s, 0.4 * s, 0.09 * s, x, y + 0.1 * s, z - 0.2 * s, SEAT, { r: 0.04 * s, tilt: -0.12 });
  part(list, 0.2 * s, 0.32 * s, 0.03 * s, x, y + 0.1 * s, z - 0.155 * s, SEAT2, { r: 0.012 * s, tilt: -0.12 });
  part(list, 0.19 * s, 0.13 * s, 0.07 * s, x, y + 0.4 * s, z - 0.25 * s, SEAT, { r: 0.03 * s, tilt: -0.12 });
}

/* o: { seat: vis.seat, half — полуширина салона, floor — высота пола, sill — нижний край окон,
        front, rear — границы салона по z, single — одно место, bench — задний диван }
   Возвращает { mesh, wheel: место руля в руках водителя, origin: точки отсчёта фигур, s } */
export function buildCabin(o) {
  const s = Math.min(o.seat.s, o.seat.head / 0.45), y = o.seat.top - 0.64 * s, z = o.seat.z - 0.04 * s, list = [];
  const { half, floor, sill, front, rear } = o, W = half * 2, mid = (front + rear) / 2, len = front - rear;
  const xs = o.single ? [o.seat.x] : [o.seat.x, -o.seat.x];
  for (const x of xs) {
    seat(list, x, y, z, s);
    part(list, 0.26 * s, Math.max(0.04, y - 0.15 * s - floor), 0.26 * s, x, (floor + y - 0.15 * s) / 2, z, TRIM);
  }
  // пол, двери, задняя стенка: чуть уже кузова, чтобы нигде не выглядывали наружу
  if (!o.single) {
    const low = Math.max(floor, sill - 0.36);
    part(list, W * 0.84, 0.03, len, 0, floor, mid, FLOOR);
    for (const k of [-1, 1]) {
      part(list, 0.03, sill - low, len, k * half, (sill + low) / 2, mid, DOOR);
      part(list, 0.05, 0.05, 0.42 * s, k * (half - 0.035), sill - 0.1, z + 0.1 * s, SEAT2);
    }
    part(list, W, sill - low, 0.03, 0, (sill + low) / 2, rear, DOOR);
  }
  // панель приборов: от колен до лобового стекла
  const wheel = new THREE.Vector3(o.seat.x, Math.max(y + 0.165 * s, sill + 0.03), z + 0.275 * s), near = Math.min(front - 0.12, wheel.z + 0.13 * s), top = sill + 0.015;
  part(list, W - 0.02, 0.2 * s, front - near, 0, top - 0.1 * s, (front + near) / 2, TRIM, { r: 0.03 });
  part(list, 0.24 * s, 0.05 * s, 0.1 * s, o.seat.x, top + 0.005 * s, near + 0.06 * s, TRIM, { r: 0.02 });
  part(list, 0.19 * s, 0.03 * s, 0.01, o.seat.x, top + 0.005 * s, near + 0.005 * s, '#6fd0ff', { glow: 0.5 });
  if (!o.single && o.seat.x > 0.2) {
    part(list, 0.13 * s, 0.16 * s, near - z + 0.12 * s, 0, y - 0.06 * s, (near + z - 0.12 * s) / 2, TRIM, { r: 0.02 });
    part(list, 0.17 * s, 0.09 * s, 0.012, 0, top - 0.09 * s, near - 0.004, '#3b6f93', { glow: 0.4 });
    part(list, 0.02 * s, 0.09 * s, 0.02 * s, 0, y + 0.06 * s, z + 0.16 * s, METAL);
    part(list, 0.045 * s, 0.04 * s, 0.045 * s, 0, y + 0.115 * s, z + 0.16 * s, '#d8dade', { r: 0.02 });
  }
  for (const x of xs) for (const k of [-1, 0, 1]) part(list, 0.045 * s, 0.075 * s, 0.015 * s, x + k * 0.075 * s, floor + 0.09 * s, Math.min(front - 0.08, z + 0.42 * s), METAL, { tilt: -0.5 });
  if (o.bench) {
    const bz = o.bench;
    part(list, W - 0.1, 0.12 * s, 0.36 * s, 0, y - 0.1 * s, bz + 0.03 * s, SEAT, { r: 0.04 });
    part(list, W - 0.1, 0.42 * s, 0.1 * s, 0, y + 0.08 * s, bz - 0.2 * s, SEAT, { r: 0.04, tilt: -0.16 });
  }
  const mesh = new THREE.Mesh(mergeGeometries(list), cabinMat());
  mesh.receiveShadow = false;
  return { mesh, wheel, s, y, z };
}
