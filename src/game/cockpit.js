// Два окошка слева в заезде вдвоём: водитель за рулём и ноги второго человека на педалях.
// Салон собран отдельно от машины, поэтому хорошо виден на любой модели; цвет дверей — как у машины.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createFigure, freeFigure, limbGeometry } from './driver.js';
import { part, seat, cabinMat } from './cabin.js';
import { damp } from '../core/utils.js';

const S = 1.5; // размер персонажа
const FAR = 40; // вторая декорация стоит в стороне от первой
const Z = new THREE.Vector3(0, 0, 1), Q = new THREE.Quaternion(), E = new THREE.Euler();
export const PEDALS = [['back', 'S', 'Назад', '#1f6fc4'], ['stop', 'F', 'Тормоз', '#d5261c'], ['gas', 'W', 'Газ', '#2f9e55']];

function pedalFace(color, icon) {
  const c = document.createElement('canvas');
  c.width = 96;
  c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#17191c';
  g.fillRect(0, 0, 96, 128);
  g.fillStyle = color;
  g.fillRect(7, 7, 82, 114);
  g.strokeStyle = g.fillStyle = '#f4f3ee';
  g.lineWidth = 11;
  g.beginPath();
  g.translate(0, -26);
  if (icon === 'stop') g.rect(29, 45, 38, 38);
  else {
    const d = icon === 'gas' ? 1 : -1;
    g.moveTo(48, 64 - 30 * d);
    g.lineTo(76, 64 + 4 * d);
    g.lineTo(58, 64 + 4 * d);
    g.lineTo(58, 64 + 30 * d);
    g.lineTo(38, 64 + 30 * d);
    g.lineTo(38, 64 + 4 * d);
    g.lineTo(20, 64 + 4 * d);
    g.closePath();
  }
  g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export class Cockpit {
  // who: { wheel, pedals } — id персонажей; color — цвет машины
  static async load(engine, who, color) {
    const c = new Cockpit(engine);
    await c.build(who, color || '#c9ced4');
    return c;
  }

  constructor(engine) {
    this.engine = engine;
    this.scene = new THREE.Scene();
    this.cams = [new THREE.PerspectiveCamera(36, 1, 0.05, 60), new THREE.PerspectiveCamera(46, 1, 0.03, 60)];
    this.cams[0].position.set(0.34, 0.68, 1.62);
    this.cams[0].lookAt(-0.02, 0.5, 0);
    this.cams[1].position.set(FAR + 0.02, 0.86, -0.02);
    this.cams[1].lookAt(FAR, -0.2, 0.42);
    this.feet = { gas: 0, stop: 0, back: 0 };
    this.rects = [null, null];
    this.own = [];
  }

  async build(who, color) {
    const list = [], s = S, dark = '#3b4048', soft = '#6a717b', light = '#8d949d';
    // ---- водитель ----
    seat(list, 0, 0, 0, s);
    seat(list, -0.92, 0, 0, s);
    const P = (w, h, d, x, y, z, c, o) => part(list, w, h, d, x, y, z, c, o);
    for (const x of [0.52, -1.44]) {
      P(0.08, 0.62, 2.2, x, -0.02, -0.1, color);
      P(0.05, 0.5, 2.1, x - Math.sign(x) * 0.06, -0.04, -0.1, soft);
      P(0.06, 0.05, 0.5, x - Math.sign(x) * 0.1, 0.16, 0.12, light, { r: 0.02 });
      P(0.07, 0.95, 0.11, x, 0.66, -0.42, color);
      P(0.07, 0.95, 0.1, x, 0.66, -1.12, color);
      P(0.07, 0.08, 1.9, x, 1.12, -0.25, color);
    }
    P(2.1, 0.06, 1.9, -0.46, 1.17, -0.25, soft);
    P(2, 0.62, 0.08, -0.46, -0.02, -1.15, soft);
    P(2, 0.1, 0.5, -0.46, 0.27, -1.0, dark);
    P(1.95, 0.08, 0.08, -0.46, 1.1, -1.15, color);
    P(0.09, 0.2, 0.05, 0.4, 0.72, -0.4, dark, { r: 0.02 }); // ремень
    P(2.2, 0.05, 2.4, -0.46, -0.42, 0, dark);
    // ---- ноги и педали ----
    const x0 = FAR;
    const legs = (w, h, d, x, y, z, c, o) => P(w, h, d, x0 + x, y, z, c, o);
    legs(0.62, 0.17, 0.5, 0, -0.17, -0.04, '#4a4f58', { r: 0.06 });
    legs(0.42, 0.03, 0.42, 0, -0.085, -0.02, '#6b717b', { r: 0.012 });
    legs(1.7, 0.04, 1.5, 0, -0.46, 0.45, '#41464e');
    legs(0.86, 0.025, 0.66, 0, -0.43, 0.34, '#5a616b', { r: 0.01 });
    for (let i = 0; i < 6; i++) legs(0.8, 0.012, 0.02, 0, -0.412, 0.1 + i * 0.09, '#747c87');
    legs(1.7, 0.75, 0.05, 0, -0.1, 0.94, dark, { tilt: 0.32 });
    legs(0.09, 0.62, 1.4, 0.6, -0.16, 0.3, color);
    legs(0.05, 0.5, 1.3, 0.54, -0.16, 0.3, soft);
    legs(0.2, 0.44, 1.2, -0.58, -0.24, 0.25, soft, { r: 0.04 });
    legs(0.1, 0.03, 0.3, -0.58, -0.01, 0.1, light, { r: 0.01 });
    legs(0.03, 0.12, 0.03, -0.58, 0.05, 0.3, '#aeb4bb');
    legs(0.075, 0.06, 0.075, -0.58, 0.13, 0.3, '#17191c', { r: 0.028 });
    legs(1.7, 0.2, 0.25, 0, 0.3, 0.85, dark, { r: 0.05 });
    const mesh = new THREE.Mesh(mergeGeometries(list), cabinMat());
    this.scene.add(mesh);
    this.own.push(mesh.geometry);

    // руль
    const rubber = new THREE.MeshStandardMaterial({ color: 0x1b1d21, roughness: 0.6 }), metal = new THREE.MeshStandardMaterial({ color: 0x7d858e, roughness: 0.4, metalness: 0.3 });
    const col = new THREE.Group();
    col.position.set(0, 0.165 * s, 0.29 * s);
    col.rotation.x = 0.42;
    this.wheel = new THREE.Group();
    this.wheel.add(new THREE.Mesh(new THREE.TorusGeometry(0.225, 0.027, 12, 40), rubber), new THREE.Mesh(new THREE.BoxGeometry(0.41, 0.05, 0.024), metal), new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.2, 0.024).translate(0, -0.1, 0), metal), new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.05, 24).rotateX(Math.PI / 2), rubber));
    const mark = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.058, 0.058).translate(0, 0.225, 0), new THREE.MeshStandardMaterial({ color: 0xffc400, roughness: 0.5 })); // метка «прямо»
    this.wheel.add(mark);
    col.add(this.wheel);
    this.scene.add(col);
    this.col = col;

    // педали
    this.pedals = {};
    PEDALS.forEach(([id, , , c], i) => {
      const g = new THREE.Group(), w = 0.2;
      const side = new THREE.MeshStandardMaterial({ color: 0x17191c, roughness: 0.7 }), face = new THREE.MeshStandardMaterial({ map: pedalFace(c, id), roughness: 0.6, emissive: 0xffffff, emissiveIntensity: 0 });
      face.emissiveMap = face.map;
      const plate = new THREE.Mesh(new THREE.BoxGeometry(w, 0.28, 0.03).translate(0, -0.12, 0), [side, side, side, side, side, face]);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.28, 0.025).translate(0, 0.08, 0.03), metal);
      g.add(plate, arm);
      g.position.set(FAR + (1 - i) * 0.235, -0.09, 0.6);
      this.scene.add(g);
      this.pedals[id] = { g, face };
    });

    const [a, b] = await Promise.all([createFigure(who.wheel, 'drive', false), createFigure(who.pedals, 'sit', false)]);
    a.root.scale.setScalar(s);
    b.root.scale.setScalar(s);
    b.root.position.x = -0.92;
    this.scene.add(a.root, b.root);
    this.figs = [a, b];
    this.head = a.root.getObjectByName('head');
    this.base = new Map();
    this.armBones = [a.root.getObjectByName('arm-left'), a.root.getObjectByName('arm-right')];
    for (const o of [this.head, ...this.armBones]) this.base.set(o, o.quaternion.clone());
    // ноги второго человека вырезаны из его же модели
    let body = null;
    b.root.traverse((o) => { if (o.isSkinnedMesh && o.name.startsWith('body')) body = o; });
    this.legs = [['leg-left', 1], ['leg-right', -1]].map(([bone, k]) => {
      const { g, len } = limbGeometry(body, bone), m = new THREE.Mesh(g, body.material);
      m.frustumCulled = false;
      this.scene.add(m);
      this.own.push(g);
      return { m, len, k, foot: new THREE.Vector3(FAR + k * 0.16, -0.3, 0.4) };
    });

    const T = this.engine.T;
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xb8ada0, 2.2));
    const sun = new THREE.DirectionalLight(T.sunColor, 2.2);
    sun.position.set(1.2, 2.4, 3);
    this.scene.add(sun);
    const front = new THREE.DirectionalLight(0xffffff, 1.5); // из салона темнота съедала бы лицо и педали
    front.position.set(-0.6, 1.6, 0.4);
    this.scene.add(front);
    const w = this.engine.scene;
    this.scene.background = w.background;
    this.scene.backgroundIntensity = w.backgroundIntensity;
    this.turn = w.backgroundRotation.y;

    this.rt = new THREE.WebGLRenderTarget(8, 8, { type: THREE.HalfFloatType, samples: this.engine.Q.samples || 2 });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({ map: this.rt.texture, depthTest: false, depthWrite: false }));
    this.quad.frustumCulled = false;
    this.flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  }

  // st: { wheel −1…1, gas, stop, back, heading, bump }
  update(dt, st) {
    const turn = st.wheel * 1.75;
    this.wheel.rotation.z = -turn; // камера смотрит на водителя спереди: влево для него — вправо для нас
    for (const f of this.figs) f.mixer.update(dt);
    this.look = damp(this.look || 0, st.wheel, 5, dt);
    const bend = (o, x, y, z) => o.quaternion.copy(this.base.get(o)).premultiply(Q.setFromEuler(E.set(x, y, z))); // поза «за рулём» плюс поворот
    bend(this.armBones[0], -st.wheel * 0.38, 0, 0);
    bend(this.armBones[1], st.wheel * 0.38, 0, 0);
    bend(this.head, 0, this.look * 0.38, -this.look * 0.07);
    this.shake = Math.max(0, (this.shake || 0) - dt * 2.4, st.bump || 0);
    const j = this.shake * 0.05 + Math.min(1, Math.abs(st.speed || 0) / 25) * 0.0022;
    this.figs[0].root.position.y = (Math.random() - 0.5) * j;

    const f = this.feet;
    for (const k in f) f[k] = damp(f[k], st[k], 16, dt);
    for (const [id, p] of Object.entries(this.pedals)) {
      p.g.rotation.x = 0.85 - f[id] * 0.5;
      p.face.emissiveIntensity = f[id] * 0.55;
    }
    const right = f.stop > f.gas ? ['stop', f.stop] : ['gas', f.gas];
    const rest = [new THREE.Vector3(FAR + 0.14, -0.36, 0.33), new THREE.Vector3(FAR - 0.11, -0.36, 0.33)];
    this.legs.forEach((l, i) => {
      const [id, on] = i ? right : ['back', f.back], to = rest[i];
      if (on > 0.03) {
        const p = this.pedals[id].g.position;
        to.lerp(new THREE.Vector3(p.x, p.y - 0.2, p.z - 0.2 + on * 0.07), Math.min(1, on * 2.2));
      }
      l.foot.lerp(to, 1 - Math.exp(-20 * dt));
      const hip = new THREE.Vector3(FAR + l.k * 0.125, -0.02, 0.0), dir = l.foot.clone().sub(hip), d = dir.length();
      l.m.position.copy(hip);
      l.m.quaternion.setFromUnitVectors(Z, dir.divideScalar(d));
      l.m.scale.set(S * 0.8, S * 0.8, d / l.len);
    });
    this.scene.backgroundRotation.y = this.turn - st.heading;
  }

  // прямоугольники окошек на экране, px
  place(rects) {
    this.rects = rects;
    const r = Math.min(1.5, this.engine.renderer.getPixelRatio()), [a, b] = rects;
    this.rt.setSize(Math.max(8, Math.round(a.width * r)), Math.max(8, Math.round((a.height + b.height) * r)));
    rects.forEach((q, i) => {
      this.cams[i].aspect = q.width / q.height;
      this.cams[i].fov = [36, 46][i] * Math.max(1, Math.min(1.35, 1.05 / this.cams[i].aspect));
      this.cams[i].updateProjectionMatrix();
    });
  }

  draw(R) {
    const [a, b] = this.rects;
    if (!a || this.hidden) return;
    const W = this.rt.width, H = this.rt.height, hb = Math.round((H * b.height) / (a.height + b.height)), auto = R.autoClear, sh = R.shadowMap.autoUpdate;
    R.shadowMap.autoUpdate = false;
    this.rt.scissorTest = true;
    [[hb, H - hb], [0, hb]].forEach(([y, h], i) => {
      this.rt.viewport.set(0, y, W, h);
      this.rt.scissor.set(0, y, W, h);
      R.setRenderTarget(this.rt);
      R.render(this.scene, this.cams[i]);
    });
    this.rt.scissorTest = false;
    R.setRenderTarget(null);
    R.autoClear = false;
    const ih = window.innerHeight, uv = this.quad.geometry.attributes.uv;
    [[a, hb / H, 1], [b, 0, hb / H]].forEach(([q, v0, v1]) => {
      [[0, v1], [1, v1], [0, v0], [1, v0]].forEach(([u, v], i) => uv.setXY(i, u, v));
      uv.needsUpdate = true;
      R.setViewport(q.left, ih - q.bottom, q.width, q.height);
      R.render(this.quad, this.flat);
    });
    R.setViewport(0, 0, window.innerWidth, ih);
    R.autoClear = auto;
    R.shadowMap.autoUpdate = sh;
  }

  dispose() {
    this.rt?.dispose();
    this.figs?.forEach((f) => { f.mixer.stopAllAction(); freeFigure(f.root); });
    this.own.forEach((g) => g.dispose());
    this.col?.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
    for (const p of Object.values(this.pedals || {})) p.g.traverse((o) => { o.geometry?.dispose(); for (const m of [].concat(o.material || [])) { m.map?.dispose(); m.dispose(); } });
    this.quad?.geometry.dispose();
    this.quad?.material.dispose();
  }
}
