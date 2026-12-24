// Фотоповерхности (Poly Haven, CC0): асфальт, трава, песок, снег. Лежат в public/tex
import * as THREE from 'three';

const loader = new THREE.TextureLoader();
const cache = new Map();

const get = (file, srgb) => {
  if (!cache.has(file)) {
    const p = loader.loadAsync(`./tex/${file}.jpg`).then((t) => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = 8;
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      return t;
    });
    p.catch(() => cache.delete(file));
    cache.set(file, p);
  }
  return cache.get(file);
};

// Материал с фотоповерхностью. repeat — сколько раз текстура повторится на единицу uv
export async function surface(name, { repeat = 1, bump = 1, ...params } = {}) {
  const [map, normalMap] = (await Promise.all([get(name, true), get(name + '_n', false)])).map((t) => {
    const c = t.clone();
    c.repeat.setScalar(repeat);
    c.needsUpdate = true;
    return c;
  });
  return new THREE.MeshStandardMaterial({ map, normalMap, normalScale: new THREE.Vector2(bump, bump), roughness: 0.9, ...params });
}
