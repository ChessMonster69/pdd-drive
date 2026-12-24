// Прохожие — те же персонажи, что и в гонках. Шаги заранее «заморожены» в готовые фигуры,
// поэтому вся толпа рисуется одним вызовом
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createFigure, freeFigure } from './driver.js';

const WHO = ['male-f', 'female-f', 'male-d', 'female-b', 'male-a', 'female-d', 'female-e', 'male-b', 'female-c', 'male-e', 'worker', 'male-g'];
export const STEPS = 8; // кадров в одном цикле ходьбы, следующий за ними кадр — стоит
const CELL = 256, COLS = 4;
let pack = null;

function freeze(root) {
  root.updateMatrixWorld(true);
  const parts = [], v = new THREE.Vector3(), w = new THREE.Vector3(), nm = new THREE.Matrix3();
  root.traverse((o) => {
    if (!o.isMesh) return;
    const src = o.geometry, p = src.attributes.position, n = src.attributes.normal, pos = new Float32Array(p.count * 3), nor = new Float32Array(p.count * 3);
    nm.getNormalMatrix(o.matrixWorld);
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      w.fromBufferAttribute(n, i).multiplyScalar(0.01).add(v);
      if (o.isSkinnedMesh) {
        o.applyBoneTransform(i, v);
        o.applyBoneTransform(i, w);
      }
      w.sub(v).applyMatrix3(nm).normalize().toArray(nor, i * 3);
      v.applyMatrix4(o.matrixWorld).toArray(pos, i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(src.attributes.uv.array), 2));
    g.setIndex(Array.from(src.index.array));
    parts.push(g);
  });
  return mergeGeometries(parts);
}

async function build() {
  const canvas = document.createElement('canvas');
  canvas.width = COLS * CELL;
  canvas.height = Math.ceil(WHO.length / COLS) * CELL;
  const g2 = canvas.getContext('2d'), shapes = [];
  for (let c = 0; c < WHO.length; c++) {
    const f = await createFigure(WHO[c], 'walk', false);
    let map = null;
    f.root.traverse((o) => (map ||= o.material?.map));
    const cx = c % COLS, cy = Math.floor(c / COLS);
    g2.drawImage(map.image, cx * CELL, cy * CELL, CELL, CELL);
    const dur = f.mixer._actions[0]?.getClip().duration || 1, own = [];
    for (let k = 0; k <= STEPS; k++) {
      if (k === STEPS) {
        f.play('idle');
        f.mixer.update(1);
      } else f.mixer.setTime((k / STEPS) * dur);
      const g = freeze(f.root), uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (cx + uv.getX(i)) / COLS, ((cy + uv.getY(i)) * CELL) / canvas.height);
      own.push(g);
    }
    own[0].computeBoundingBox();
    const s = 1.62 / own[0].boundingBox.max.y;
    own.forEach((g) => g.scale(s, s, s));
    shapes.push(own);
    freeFigure(f.root);
  }
  const map = new THREE.CanvasTexture(canvas);
  map.flipY = false;
  map.colorSpace = THREE.SRGBColorSpace;
  return { shapes, map };
}
export const loadCrowd = () => (pack ||= build().catch((e) => { pack = null; throw e; }));

export class Crowd {
  constructor({ shapes, map }, scene, max, shadows) {
    let nv = 0, ni = 0;
    for (const g of shapes.flat()) { nv += g.attributes.position.count; ni += g.index.count; }
    this.mesh = new THREE.BatchedMesh(max, nv, ni, new THREE.MeshStandardMaterial({ map, roughness: 0.8 }));
    this.ids = shapes.map((l) => l.map((g) => this.mesh.addGeometry(g)));
    this.kinds = shapes.length;
    this.max = max;
    for (let i = 0; i < max; i++) this.mesh.setVisibleAt(this.mesh.addInstance(this.ids[0][0]), false);
    this.mesh.sortObjects = false;
    this.mesh.castShadow = shadows;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
    this.scene = scene;
  }

  // i — место в толпе, who — кто, step — кадр (STEPS — стоит)
  set(i, who, step, matrix) {
    this.mesh.setGeometryIdAt(i, this.ids[who][step]);
    this.mesh.setMatrixAt(i, matrix);
    this.mesh.setVisibleAt(i, true);
  }

  rest(from) {
    for (let i = from; i < this.max; i++) this.mesh.setVisibleAt(i, false);
  }

  dispose() {
    this.scene.remove(this.mesh);
    this.mesh.material.dispose();
    this.mesh.dispose();
  }
}
