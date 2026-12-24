// Общая декорация меню, гаража и лобби: стартовая прямая на закате, полные трибуны, прожекторы.
// Там же — вращение мышью: горизонталь, наклон, колесо, инерция.
import * as THREE from 'three';
import { Crowd, masts, horizon, STAND } from './stands.js';
import { Sparks } from './sparks.js';
import { surface } from './surfaces.js';
import { scatter } from './kit.js';
import { Build } from './build.js';
import { flagField, flagMix } from './flags.js';
import { clamp, damp } from '../core/utils.js';

const SKY = 'race-sunset', TURN = 2.95; // поворот неба: солнце за трибунами
export function buildLot(engine, scene) {
  const haze = 0x8f7892;
  scene.background = new THREE.Color(haze);
  scene.fog = new THREE.Fog(haze, 45, 420);
  scene.add(new THREE.HemisphereLight(0xc9bfe6, 0x7a5c50, 0.65));
  const sun = new THREE.DirectionalLight(0xffb27a, 1.35);
  sun.position.set(-9, 8, -13);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -14, right: 14, top: 12, bottom: -12, near: 1, far: 50 });
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.03;
  const key = new THREE.DirectionalLight(0xfff0dc, 1.9); // прожектор со стороны зрителя
  key.position.set(8, 9, 12);
  scene.add(sun, key);
  engine.loadSky(SKY).then(() => {
    const dir = engine.dress(scene, SKY, TURN);
    scene.environmentIntensity = 0.8;
    scene.backgroundIntensity = 0.62;
    sun.position.copy(dir).multiplyScalar(20).setY(9);
  }).catch((e) => console.error(e));

  const set = new THREE.Group();
  scene.add(set);
  const flat = (w, d, x, y, z, mat) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), mat);
    const uv = m.geometry.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * w) / 6, (uv.getY(i) * d) / 6);
    m.position.set(x, y, z);
    m.receiveShadow = true;
    set.add(m);
  };
  Promise.all([surface('asphalt', { roughness: 0.38, bump: 0.9, color: 0xb9b4bd }), surface('grass')]).then(([road, lawn]) => {
    flat(400, 60, 0, 0, 10, road);
    flat(900, 700, 0, -0.05, -340, lawn);
    flat(400, 9, 0, -0.02, -32, road);
  }).catch((e) => console.error(e));

  // разметка стартовой решётки, поребрик, ограждение
  const paint = new THREE.MeshStandardMaterial({ color: 0xf0eee6, roughness: 0.6 });
  flat(400, 0.25, 0, 0.012, -9.6, paint);
  for (let i = -4; i <= 4; i++) {
    flat(0.16, 4.6, i * 5.2 + 2.6, 0.012, -1, paint);
    flat(2.6, 0.16, i * 5.2 + 1.38, 0.012, 1.3, paint);
  }
  const m = new THREE.Matrix4(), c = new THREE.Color();
  const row = (n, geo, step, y, z, colors) => {
    const inst = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ roughness: 0.6 }), n);
    for (let i = 0; i < n; i++) {
      inst.setMatrixAt(i, m.makeTranslation((i - (n - 1) / 2) * step, y, z));
      inst.setColorAt(i, c.set(colors[i % colors.length]));
    }
    inst.castShadow = inst.receiveShadow = true;
    set.add(inst);
  };
  row(90, new THREE.BoxGeometry(2, 0.06, 1), 2, 0.03, -10.4, [0xc3281f, 0xe9e6dd]);
  row(90, new THREE.BoxGeometry(1.96, 0.95, 0.4), 2, 0.47, -14, [0xc3281f, 0xe9e6dd]);

  const crowd = new Crowd(set, { density: engine.Q.shadows ? 0.62 : 0.35, night: 0.35 });
  const stands = Array.from({ length: 11 }, (_, i) => ({ x: (i - 5) * 20.6, z: -40, a: 0 }));
  crowd.stands(stands, true);
  masts(set, [-82, -41, -20.6, 0, 20.6, 41, 82].map((x) => ({ x: x + 10.3, z: -37.5, a: 0, px: x + 10.3, pz: -24 })), { night: 0.75, h: 15 });
  horizon(set, 0, 0, { h: 150, base: '#4a4a5e', top: '#7d6f86', rough: 0.9 }, haze, 700);
  const trees = Array.from({ length: 60 }, (_, i) => ({ x: (i - 30) * 9 + Math.sin(i * 5) * 4, z: -66 - ((i * 13) % 30), a: i, s: 11 + (i % 5) }));
  scatter('nature/tree_pineTallC_detailed', trees, { fit: true }).then((g) => set.add(g));

  // флаги над ограждением, стартовая ферма с огнями, лучи прожекторов
  const codes = flagMix(26);
  flagField(set, codes.map((code, i) => ({ x: (i - 12.5) * 6.2, z: -17.5 - (i % 2) * 1.6, code, h: 5.6 + (i % 3) * 0.5, w: 2.4, a: 0.15 + Math.sin(i * 3) * 0.2 })));
  const g = new Build().at(0, -12.6);
  for (const s of [-1, 1]) {
    g.box(1.6, 0.8, 1.6, s * 13.4, 0, 0, '#d5261c');
    for (const x of [-0.45, 0.45]) for (const z of [-0.45, 0.45]) g.box(0.13, 5.4, 0.13, s * 13.4 + x, 0.8, z, '#c9ced3');
    for (let y = 1.4; y < 5.9; y += 1.1) g.box(1, 0.09, 1, s * 13.4, y, 0, '#c9ced3');
  }
  g.box(28.4, 1.7, 0.9, 0, 5.6, 0, '#d5261c').box(28.6, 0.16, 1.1, 0, 5.5, 0, '#f4f3ee').box(28.6, 0.16, 1.1, 0, 7.24, 0, '#f4f3ee');
  for (let i = 0; i < 5; i++) g.box(0.95, 0.95, 0.4, (i - 2) * 1.15, 4.5, 0.15, '#17191c');
  g.mesh(set, { cast: true, rough: 0.5 });
  const bulbs = new THREE.InstancedMesh(new THREE.CircleGeometry(0.32, 20), new THREE.MeshStandardMaterial({ color: 0x5a0d08, emissive: 0xff1408, emissiveIntensity: 1.5 }), 5);
  for (let i = 0; i < 5; i++) bulbs.setMatrixAt(i, m.makeTranslation((i - 2) * 1.15, 4.97, -12.6 + 0.37));
  set.add(bulbs);
  const word = document.createElement('canvas'), wg = word.getContext('2d');
  word.width = 2048;
  word.height = 128;
  const board = new THREE.CanvasTexture(word);
  board.colorSpace = THREE.SRGBColorSpace;
  board.anisotropy = 8;
  const write = () => {
    wg.fillStyle = '#d5261c';
    wg.fillRect(0, 0, 2048, 128);
    wg.fillStyle = '#ffffff';
    wg.font = '850 118px "Sofia Sans Extra Condensed Variable", sans-serif';
    wg.textAlign = 'center';
    wg.textBaseline = 'middle';
    for (const x of [300, 1024, 1748]) wg.fillText('ПДД ДРАЙВ', x, 72);
    board.needsUpdate = true;
  };
  write();
  document.fonts?.load('850 118px "Sofia Sans Extra Condensed Variable"', 'ПДД').then(write).catch(() => {});
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(27.6, 1.4), new THREE.MeshStandardMaterial({ map: board, roughness: 0.6, emissive: 0xffffff, emissiveMap: board, emissiveIntensity: 0.25 }));
  plate.position.set(0, 6.45, -12.13);
  set.add(plate);
  const ray = new THREE.CylinderGeometry(0.5, 6.5, 26, 20, 1, true).translate(0, -13, 0), fade = ray.attributes.position, tint = new Float32Array(fade.count * 3);
  for (let i = 0; i < fade.count; i++) tint.fill(Math.max(0, 1 + fade.getY(i) / 26) ** 2, i * 3, i * 3 + 3);
  ray.setAttribute('color', new THREE.BufferAttribute(tint, 3));
  const rays = [-41, -20.6, 0, 20.6, 41].map((x, i) => {
    const r = new THREE.Mesh(ray, new THREE.MeshBasicMaterial({ color: 0xffe2b8, vertexColors: true, transparent: true, opacity: 0.075, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
    r.position.set(x + 10.3, 15.4, -37);
    r.userData.i = i;
    set.add(r);
    return r;
  });

  const sparks = new Sparks(scene);
  let clock = 0, party = 1.5;
  const deep = STAND.rows * STAND.depth;
  return {
    fest: false, // салют — только на стартовом экране
    light() {
      engine.renderer.toneMappingExposure = 0.6;
      engine.applyBloom(0.22, 1.9, engine.Q.bloom !== false);
    },
    update(dt) {
      crowd.update(dt, this.fest ? 0.6 : 0.3);
      clock += dt;
      for (const r of rays) r.rotation.set(-0.95 + Math.sin(clock * 0.35 + r.userData.i) * 0.16, 0, Math.sin(clock * 0.27 + r.userData.i * 2) * 0.35);
      if (this.fest && (party -= dt) < 0) {
        party = 2.2 + Math.random() * 3;
        sparks.firework((Math.random() - 0.5) * 90, 24 + Math.random() * 14, -78 - Math.random() * 20);
      }
      if (Math.random() < dt * 5) sparks.spawn({ x: (Math.random() - 0.5) * 120, y: 2 + Math.random() * 4.5, z: -40 - Math.random() * deep, g: 0, life: 0.14, size: 1.5, color: '#ffffff', power: 3 });
      // пылинки в лучах прожекторов
      if (Math.random() < dt * 7) sparks.spawn({ x: (Math.random() - 0.5) * 22, y: 0.3 + Math.random() * 2.5, z: -6 + Math.random() * 8, vx: 0.3, vy: 0.25, g: -0.05, drag: 0, life: 4, size: 0.045, color: '#ffc27a', power: 2.2 });
      sparks.update(dt);
    },
  };
}

const CONTROLS = 'button, input, label, a, select, .glass, .topbar button, .modal-back, .pause-back, .loading';

export class Turner {
  constructor(angle = 0.6) {
    this.angle = angle;
    this.tilt = 0; // −0.15…1 — насколько камера поднята
    this.zoom = 1;
    this.spin = 0;
    this.idle = 0; // пауза перед самостоятельным вращением
    this.drag = null;
    this.down = (e) => {
      if (e.button || e.target.closest?.(CONTROLS)) return;
      this.drag = { x: e.clientX, y: e.clientY };
      this.spin = 0;
      document.body.classList.add('grabbing');
    };
    this.move = (e) => {
      if (!this.drag) return;
      const dx = e.clientX - this.drag.x, dy = e.clientY - this.drag.y;
      this.drag = { x: e.clientX, y: e.clientY };
      this.angle += dx * 0.009;
      this.spin = dx * 0.35;
      this.tilt = clamp(this.tilt + dy * 0.004, -0.12, 1);
    };
    this.up = () => {
      this.drag = null;
      this.idle = 4;
      document.body.classList.remove('grabbing');
    };
    this.wheel = (e) => {
      if (!e.target.closest?.('.glass')) this.zoom = clamp(this.zoom + Math.sign(e.deltaY) * 0.07, 0.62, 1.25);
    };
  }

  on() {
    if (this.active) return;
    this.active = true;
    window.addEventListener('pointerdown', this.down);
    window.addEventListener('pointermove', this.move);
    window.addEventListener('pointerup', this.up);
    window.addEventListener('pointercancel', this.up);
    window.addEventListener('wheel', this.wheel, { passive: true });
  }

  off() {
    this.active = false;
    this.up();
    window.removeEventListener('pointerdown', this.down);
    window.removeEventListener('pointermove', this.move);
    window.removeEventListener('pointerup', this.up);
    window.removeEventListener('pointercancel', this.up);
    window.removeEventListener('wheel', this.wheel);
  }

  update(dt, auto = 0) {
    if (this.drag) return;
    this.angle += this.spin * dt;
    this.spin = damp(this.spin, 0, 3, dt);
    this.idle -= dt;
    if (this.idle <= 0) this.angle += auto * dt;
  }
}
