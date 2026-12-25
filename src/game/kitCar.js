// Машина из набора Kenney: прозрачные окна, перекраска, крутящиеся колёса, вид из салона
import * as THREE from 'three';
import { loadKit } from './kit.js';
import { CarVisual } from './carModel.js';
import { mountDriver } from './driver.js';
import { shadowBlobTexture } from './textures.js';
import { buildCabin } from './cabin.js';
import { softSun } from './glare.js';
import { measure, applyTune, removeTune } from './tuning.js';
import { cleanTune } from '../data/tuning.js';

const WINDOW = '1,3'; // ячейка палитры, которой у Kenney покрашены окна
let glass = null, dark = null, rubber = null, blobMat = null;

function materials() {
  glass ||= softSun(new THREE.MeshPhysicalMaterial({ color: 0xbfe0f5, transparent: true, opacity: 0.22, roughness: 0.05, metalness: 0, side: THREE.DoubleSide, depthWrite: false }));
  dark ||= new THREE.MeshStandardMaterial({ color: 0x24262c, roughness: 0.85 });
  rubber ||= new THREE.MeshStandardMaterial({ color: 0x121316, roughness: 0.7 });
  blobMat ||= new THREE.MeshBasicMaterial({ map: shadowBlobTexture(), transparent: true, depthWrite: false, opacity: 0.85 });
}

// делим кузов по цвету палитры: окна / краска / остальное
const splits = new Map();
function split(model, geo, paint) {
  if (splits.has(model)) return splits.get(model);
  const uv = geo.attributes.uv, idx = geo.index;
  const at = (i) => (idx ? idx.getX(i) : i);
  const sets = { glass: [], paint: [], rest: [] };
  const n = idx ? idx.count : uv.count;
  for (let i = 0; i < n; i += 3) {
    const t = [at(i), at(i + 1), at(i + 2)];
    const u = (uv.getX(t[0]) + uv.getX(t[1]) + uv.getX(t[2])) / 3, v = (uv.getY(t[0]) + uv.getY(t[1]) + uv.getY(t[2])) / 3;
    const key = `${Math.floor(u * 16)},${Math.floor(v * 4)}`;
    (key === WINDOW ? sets.glass : key === paint ? sets.paint : sets.rest).push(...t);
  }
  const res = {};
  for (const k in sets) {
    const g = new THREE.BufferGeometry();
    for (const a in geo.attributes) g.setAttribute(a, geo.attributes[a]);
    g.setIndex(sets[k]);
    res[k] = g;
  }
  const box = new THREE.Box3(), p = new THREE.Vector3();
  for (const i of sets.glass) box.expandByPoint(p.fromBufferAttribute(geo.attributes.position, i));
  res.glassBox = box;
  splits.set(model, res);
  return res;
}

// Кузов без внутренних полок, проходящих через объём салона [yMin, yMax, zMin, zMax]; наружные поверхности (шире wide) не трогаем
function hollow(geo, [y0, y1, z0, z1], wide) {
  const p = geo.attributes.position, idx = geo.index, keep = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < idx.count; i += 3) {
    const t = [idx.getX(i), idx.getX(i + 1), idx.getX(i + 2)];
    a.fromBufferAttribute(p, t[0]);
    b.fromBufferAttribute(p, t[1]);
    c.fromBufferAttribute(p, t[2]);
    const ys = [a.y, b.y, c.y], zs = [a.z, b.z, c.z], xs = [a.x, b.x, c.x].map(Math.abs);
    const up = Math.abs(b.sub(a).cross(c.sub(a)).normalize().y);
    if (up > 0.8 && Math.max(...xs) < wide && Math.max(...ys) > y0 && Math.min(...ys) < y1 && Math.max(...zs) > z0 && Math.min(...zs) < z1) continue;
    keep.push(...t);
  }
  const g = new THREE.BufferGeometry();
  for (const n in geo.attributes) g.setAttribute(n, geo.attributes[n]);
  g.setIndex(keep);
  return g;
}

export class KitCar {
  constructor(spec, gltf, { color = null, shadows = true } = {}) {
    materials();
    const k = spec.k;
    this.root = new THREE.Group();
    this.body = new THREE.Group();
    this.root.add(this.body);
    this.wheels = [];
    const bodyNode = gltf.scene.getObjectByName('body');
    const off = bodyNode.position;
    const parts = split(spec.model, bodyNode.geometry, spec.paint);
    this.base = softSun(bodyNode.material.clone());
    this.base.side = THREE.DoubleSide;
    this.paint = softSun(new THREE.MeshPhysicalMaterial({ roughness: 0.4, metalness: 0.15, side: THREE.DoubleSide }));
    const shell = new THREE.Group();
    shell.scale.setScalar(k);
    shell.position.copy(off).multiplyScalar(k);
    const add = (geo, mat, cast) => {
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = cast && shadows;
      shell.add(m);
      return m;
    };
    add(parts.rest, this.base, true);
    this.paintMesh = add(parts.paint, this.paint, true);
    this.glassMesh = add(parts.glass, glass, false);
    this.body.add(shell);
    this.setColor(color);

    const box = new THREE.Box3().setFromObject(gltf.scene);
    const zs = [];
    let r = 0.3;
    for (const n of gltf.scene.children.concat(bodyNode.children)) {
      if (!n.isMesh || !n.name.startsWith('wheel')) continue;
      const pivot = new THREE.Group();
      pivot.position.copy(n.position).multiplyScalar(k);
      const w = new THREE.Mesh(n.geometry, n.material);
      w.scale.setScalar(k);
      w.castShadow = shadows;
      pivot.add(w);
      this.root.add(pivot);
      n.geometry.computeBoundingBox();
      const rad = n.geometry.boundingBox.max.y;
      const front = n.name.includes('front');
      if (front) r = rad;
      this.wheels.push({ pivot, spin: w, front, r: rad * k });
      zs.push(n.position.z);
    }
    this.dims = { L: (box.max.z - box.min.z) * k, W: Math.min(2.3, (box.max.x - box.min.x) * k), H: box.max.y * k, wb: Math.max(1.8, (Math.max(...zs) - Math.min(...zs)) * k), r: r * k };

    // место водителя — по стёклам
    const g = parts.glassBox;
    const top = off.y + g.max.y, front = off.z + g.max.z, rear = off.z + g.min.z;
    this.seat = spec.open
      ? { x: 0, top: (top + 0.3) * k, z: (rear - 0.16) * k, s: k * 0.85, head: 0.8 }
      : { x: spec.cabin ? 0 : 0.21 * k, top: (top + 0.05) * k, z: spec.cabin ? ((front + rear) / 2) * k : Math.max((rear + 0.2) * k, (front - 0.5) * k), s: k * 0.95, head: 0.5 * k };
    const eyeY = this.seat.top - (spec.open ? 0.11 : 0.19) * k;
    this.eye = new THREE.Vector3(this.seat.x, eyeY, this.seat.z + 0.05);

    // салон; для вида от первого лица руль и панель стоят чуть иначе
    // Внутри кузова у Kenney глухие панели — убираем те, что пересекают салон
    const inside = [this.eye.y / k - off.y - 0.42, this.eye.y / k - off.y + 0.02, (this.eye.z - 0.45) / k - off.z, spec.open ? -9 : g.max.z - 0.02];
    if (!spec.open) for (const m of [this.paintMesh, shell.children[0]]) m.geometry = hollow(m.geometry, inside, Math.max(-g.min.x, g.max.x) + 0.01);
    this.interior = new THREE.Group();
    const col = new THREE.Group();
    col.position.set(this.eye.x, eyeY - (spec.open ? 0.24 : 0.3), this.eye.z + (spec.open ? 0.44 : 0.5));
    col.rotation.x = 0.4;
    this.steeringWheel = new THREE.Group();
    this.steeringWheel.add(new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.024, 10, 32), rubber), new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.045, 0.025), dark), new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.04, 16).rotateX(Math.PI / 2), dark));
    col.add(this.steeringWheel);
    const dash = (this.dash = new THREE.Mesh(new THREE.BoxGeometry(spec.open ? 0.55 : Math.min(1.5, k), 0.27, 0.3), dark));
    dash.position.set(0, eyeY - 0.36, this.eye.z + 0.74);
    this.interior.add(col, dash);
    if (spec.open) {
      const s = Math.min(this.seat.s, this.seat.head / 0.45);
      this.wheelAt = [col, col.position.clone(), new THREE.Vector3(0, this.seat.top - 0.475 * s, this.seat.z + 0.235 * s)];
    } else {
      const sill = (off.y + g.min.y) * k, far = Math.min(this.seat.z - 0.42, rear * k + 0.1);
      this.cabin = buildCabin({ seat: this.seat, half: Math.min(-g.min.x, g.max.x) * k - 0.12, floor: Math.max(0.3, this.seat.top - 1.12 * k * 0.72), sill, front: front * k - 0.06, rear: spec.cabin ? this.seat.z - 0.35 : Math.max(far, this.seat.z - 0.6), single: spec.cabin });
      this.interior.add(this.cabin.mesh);
      this.wheelAt = [col, col.position.clone(), this.cabin.wheel];
    }
    this.body.add(this.interior);
    this.setInteriorView(false);

    const blob = new THREE.Mesh(new THREE.PlaneGeometry(this.dims.W * 1.3, this.dims.L * 1.2), blobMat);
    blob.rotation.x = -Math.PI / 2;
    blob.position.y = 0.035;
    blob.renderOrder = 1;
    this.root.add(blob);
    this.angle = 0;
  }

  setInteriorView(on) {
    const [wheel, inside, outside] = this.wheelAt;
    wheel.position.copy(on ? inside : outside);
    this.dash.visible = on;
    if (this.cabin) this.cabin.mesh.visible = !on;
    this.glassMesh.visible = !on;
    this.driver?.setFpv(on);
  }

  // null — заводской цвет
  setColor(c) {
    this.paintMesh.material = c ? this.paint : this.base;
    if (c) this.paint.color.set(c);
  }

  update(dt, st) {
    this.angle += st.speed * dt;
    for (const w of this.wheels) {
      w.spin.rotation.x = this.angle / w.r;
      if (w.front) w.pivot.rotation.y = st.steer;
    }
    this.steeringWheel.rotation.z = -st.steer * 4.5;
    this.body.rotation.x = st.pitch || 0;
    this.body.rotation.z = st.roll || 0;
    this.driver?.update(dt, st.steer);
  }

  dispose() {
    this.driver?.dispose();
    this.interior.traverse((o) => o.isMesh && o.geometry.dispose());
    this.base.dispose();
    this.paint.dispose();
  }
}

// Любая машина игрока вместе с персонажем
export async function createCar(spec, charId, { color = null, shadows = true, region = 77, tune = null, flag = null } = {}) {
  const vis = spec.model
    ? new KitCar(spec, await loadKit(`cars/${spec.model}`), { color: spec.paint ? color : null, shadows })
    : new CarVisual(spec.type, { color: color || '#d8342c', interior: true, seeThrough: true, region, shadows });
  measure(vis, spec.id);
  vis.setTune = (t, f = flag) => applyTune(vis, cleanTune(t), { open: spec.open, shadows, flag: (flag = f) });
  vis.setTune(tune);
  const update = vis.update.bind(vis);
  vis.update = (dt, st) => {
    update(dt, st);
    for (const fn of vis.ticks) fn(performance.now() / 1000, dt, st.speed); // мигающий неон, флажки, пропеллер
  };
  const dispose = vis.dispose.bind(vis);
  vis.dispose = () => {
    removeTune(vis);
    vis.root.traverse((o) => o.geometry?.type === 'PlaneGeometry' && o.geometry.dispose()); // тень под машиной и таблички
    dispose();
  };
  if (charId) await mountDriver(vis, charId, shadows); // в лобби персонаж стоит рядом, машина пустая
  return vis;
}
