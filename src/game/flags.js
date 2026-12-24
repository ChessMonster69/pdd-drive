// Флаги в 3D: развевающиеся полотнища у трассы и на машинах, наклейки. Один лист-атлас на все страны
import * as THREE from 'three';
import { COLS, ROWS, flagIndex, NATIONS } from '../data/flags.js';

const time = { value: 0 };
const PAD = 0.012; // отступ внутрь клетки, чтобы соседние флаги не просвечивали по краям
let atlas = null;

export function flagAtlas() {
  if (atlas) return atlas;
  atlas = new THREE.TextureLoader().load('./flags.webp');
  atlas.colorSpace = THREE.SRGBColorSpace;
  atlas.anisotropy = 8;
  atlas.userData.shared = true; // общий для всех — вместе с деталями машины не освобождаем
  return atlas;
}

// клетка атласа: левый нижний угол и размер в координатах uv
export function flagCell(code) {
  const i = Math.max(0, flagIndex(code)), w = 1 / COLS, h = 1 / ROWS;
  return { u: ((i % COLS) + PAD) * w, v: 1 - (Math.floor(i / COLS) + 1 - PAD) * h, w: w * (1 - 2 * PAD), h: h * (1 - 2 * PAD) };
}

// время ветра общее; двигаем его один раз за кадр
export const tickWind = () => (time.value = (performance.now() / 1000) % 1000);

function cloth(field) {
  const mat = new THREE.MeshStandardMaterial({ map: flagAtlas(), roughness: 0.85, side: THREE.DoubleSide, alphaTest: 0.5 });
  mat.onBeforeCompile = (s) => {
    s.uniforms.wind = time;
    const phase = field ? 'instanceMatrix[3].x * 0.7 + instanceMatrix[3].z' : '0.0';
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\nuniform float wind;${field ? '\nattribute vec2 cell;' : ''}`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\nfloat wk = position.x, wp = wk * 7.0 - wind * 6.0 + ${phase};\nobjectNormal = normalize(vec3(-cos(wp) * 0.75 * wk, 0.0, 1.0));`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed.z += (sin(wp) * 0.1 + sin(wp * 0.5 + position.y * 3.0) * 0.05) * wk;\ntransformed.y -= wk * wk * 0.06;');
    if (field) s.vertexShader = s.vertexShader.replace('#include <uv_vertex>', `#include <uv_vertex>\nvMapUv = cell + uv * vec2(${((1 - 2 * PAD) / COLS).toFixed(6)}, ${((1 - 2 * PAD) / ROWS).toFixed(6)});`);
  };
  mat.customProgramCacheKey = () => 'cloth' + field;
  return mat;
}

// полотнище 1 × 0.75 м: древко в x = 0, верхний край в y = 0
const sheet = () => new THREE.PlaneGeometry(1, 0.75, 12, 4).translate(0.5, -0.375, 0);

export function setCell(geo, code) {
  const c = flagCell(code), uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, c.u + uv.getX(i) * c.w, c.v + uv.getY(i) * c.h);
  return geo;
}

// один развевающийся флаг (для машины и пьедестала)
export const wavingFlag = (code) => ({ geo: setCell(sheet(), code), mat: cloth(false) });

// Много флагов на мачтах. list: [{ x, z, a — куда смотрит полотнище, code, h — высота мачты, w — ширина }]
export function flagField(group, list, { shadows = false } = {}) {
  if (!list.length) return;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  const geo = sheet(), cell = new Float32Array(list.length * 2);
  const flags = new THREE.InstancedMesh(geo, cloth(true), list.length);
  const poleGeo = new THREE.CylinderGeometry(0.045, 0.075, 1, 7).translate(0, 0.5, 0);
  const poles = new THREE.InstancedMesh(poleGeo, new THREE.MeshStandardMaterial({ color: 0xe9e9e6, roughness: 0.35, metalness: 0.5 }), list.length);
  const tops = new THREE.InstancedMesh(new THREE.SphereGeometry(0.13, 10, 8), new THREE.MeshStandardMaterial({ color: 0xd4af37, roughness: 0.3, metalness: 0.8 }), list.length);
  list.forEach((f, i) => {
    const y = f.y || 0, c = flagCell(f.code);
    cell.set([c.u, c.v], i * 2);
    poles.setMatrixAt(i, m.compose(new THREE.Vector3(f.x, y, f.z), q.identity(), new THREE.Vector3(1, f.h, 1)));
    tops.setMatrixAt(i, m.compose(new THREE.Vector3(f.x, y + f.h + 0.08, f.z), q, new THREE.Vector3(1, 1, 1)));
    flags.setMatrixAt(i, m.compose(new THREE.Vector3(f.x, y + f.h - 0.12, f.z), q.setFromAxisAngle(up, f.a), new THREE.Vector3(f.w, f.w, f.w)));
  });
  geo.setAttribute('cell', new THREE.InstancedBufferAttribute(cell, 2));
  poles.castShadow = shadows;
  flags.onBeforeRender = tickWind;
  group.add(flags, poles, tops);
}

// Перемешанный список стран; ООН и ЕС идут в общем ряду, но в первую двадцатку попадают всегда
export function flagMix(n) {
  const rest = NATIONS.filter((c) => c !== 'un' && c !== 'eu').sort(() => Math.random() - 0.5).slice(0, Math.max(0, n - 2));
  for (const c of ['un', 'eu']) rest.splice(Math.floor(Math.random() * Math.min(20, rest.length + 1)), 0, c);
  return rest.slice(0, n);
}
