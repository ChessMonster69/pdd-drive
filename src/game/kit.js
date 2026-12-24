// Загрузка моделей Kenney (GLB) и расстановка множества копий
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// у Kenney листва бирюзовая, камни рыжие — возвращаем природные цвета
const NATURE = { leafsGreen: '#4f7a2c', leafsDark: '#2f5a34', grass: '#5f8437', leafsFall: '#c97a2c', dirt: '#8d857a', woodBark: '#6d5140', woodBarkDark: '#54402f', woodBirch: '#cfc6b4', _defaultMat: '#9a9288' };
const loader = new GLTFLoader();
const cache = new Map();

// path: 'cars/sedan', 'chars/character-male-a'…  Результат общий — его нельзя менять и освобождать.
export function loadKit(path) {
  if (!cache.has(path)) {
    const p = loader.loadAsync(`./kenney/${path}.glb`).then((g) => {
      g.scene.updateMatrixWorld(true);
      g.scene.traverse((o) => {
        if (!o.isMesh) return;
        for (const m of [].concat(o.material)) {
          m.metalness = 0;
          m.roughness = 0.75;
          if (path.startsWith('nature/') && NATURE[m.name]) m.color.set(NATURE[m.name]);
        }
      });
      return g;
    });
    p.catch(() => cache.delete(path));
    cache.set(path, p);
  }
  return cache.get(path);
}

const tints = new Map();
function tinted(mat, color) {
  const own = Array.isArray(color) ? color : color[mat.name]; // цвет для всей модели или по именам материалов
  if (!own) return mat;
  const key = mat.uuid + own;
  if (!tints.has(key)) {
    const m = mat.clone();
    if (Array.isArray(own)) m.color.setRGB(...own);
    else m.color.set(own);
    tints.set(key, m);
  }
  return tints.get(key);
}
export const LEAF = [0.42, 0.56, 0.17]; // бирюзовые деревья Kenney → обычная зелень

// Много копий одной модели. list: [{x, y, z, a (поворот), s | [sx,sy,sz]}]; модель центрируется по x/z и ставится на землю
export async function scatter(path, list, { cast = false, receive = false, center = true, tint = null, tile = 0, fit = false } = {}) {
  if (tile && list.length) { // делим на квадраты, чтобы невидимые не рисовались
    const cells = new Map();
    for (const t of list) {
      const key = Math.floor(t.x / tile) + ',' + Math.floor(t.z / tile);
      (cells.get(key) || cells.set(key, []).get(key)).push(t);
    }
    const all = new THREE.Group();
    all.add(...(await Promise.all([...cells.values()].map((l) => scatter(path, l, { cast, receive, center, tint, fit })))));
    return all;
  }
  const group = new THREE.Group();
  if (!list.length) return group;
  const { scene } = await loadKit(path);
  const pre = new THREE.Matrix4();
  if (center) {
    const b = new THREE.Box3().setFromObject(scene);
    pre.makeTranslation(-(b.min.x + b.max.x) / 2, -b.min.y, -(b.min.z + b.max.z) / 2);
    if (fit) pre.premultiply(new THREE.Matrix4().makeScale(1 / (b.max.y - b.min.y), 1 / (b.max.y - b.min.y), 1 / (b.max.y - b.min.y))); // s — высота в метрах
  }
  const mats = list.map((t) => {
    const s = Array.isArray(t.s) ? new THREE.Vector3(...t.s) : new THREE.Vector3().setScalar(t.s ?? 1);
    return new THREE.Matrix4().compose(new THREE.Vector3(t.x, t.y || 0, t.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), t.a || 0), s).multiply(pre);
  });
  const m = new THREE.Matrix4();
  scene.traverse((o) => {
    if (!o.isMesh) return;
    const inst = new THREE.InstancedMesh(o.geometry, tint ? tinted(o.material, tint) : o.material, list.length);
    mats.forEach((q, i) => inst.setMatrixAt(i, m.multiplyMatrices(q, o.matrixWorld)));
    inst.castShadow = cast;
    inst.receiveShadow = receive;
    inst.userData.shared = true;
    inst.computeBoundingSphere();
    group.add(inst);
  });
  return group;
}

// освобождение группы: общие модели Kenney не трогаем
export function disposeGroup(group) {
  group.traverse((o) => {
    if (!o.isMesh && !o.isPoints) return;
    if (o.isInstancedMesh) o.dispose();
    if (o.userData.shared) return;
    o.geometry.dispose();
    if (!o.material.map?.userData.shared) o.material.map?.dispose();
    o.material.normalMap?.dispose();
    o.material.dispose();
  });
}
