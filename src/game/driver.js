// Персонаж за рулём: снаружи виден целиком, от первого лица — только руки на руле
import * as THREE from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { loadKit } from './kit.js';
import { characterById } from '../data/characters.js';
import { clamp } from '../core/utils.js';
import { EMOTES } from '../data/emotes.js';

const Z = new THREE.Vector3(0, 0, 1);

// у каждой копии персонажа свой скелет с текстурой костей — её нужно освобождать самим
export const freeFigure = (root) => root.traverse((o) => o.isSkinnedMesh && o.skeleton.dispose());

// Клип из описания в data/emotes.js: считаем позу 24 раза в секунду
const clips = new Map();
const MID = 0.34; // середина тела: вокруг неё крутятся сальто
function emoteClip(charId, i) {
  const key = charId + i;
  if (clips.has(key)) return clips.get(key);
  const [name, dur, pose] = EMOTES[charId][i];
  const n = Math.round(dur * 24), times = [], tr = { root: [], torso: [], head: [], 'arm-left': [], 'arm-right': [], 'leg-left': [], 'leg-right': [] }, pos = [], size = [];
  const e = new THREE.Euler(), q = new THREE.Quaternion(), c = new THREE.Vector3();
  const put = (bone, x, y, z, order = 'YXZ') => q.setFromEuler(e.set(x, y, z, order)).toArray(tr[bone], tr[bone].length);
  for (let k = 0; k <= n; k++) {
    const { L = [0, -0.8], R = [0, -0.8], l = [0, 0], r = [0, 0], t = [0, 0, 0], h = [0, 0, 0], p = [0, 0, 0], q: turn = [0, 0, 0], z = 1 } = pose(k / n);
    times.push((k / n) * dur);
    put('arm-left', L[2] || 0, -L[0], L[1], 'YZX');
    put('arm-right', R[2] || 0, R[0], -R[1], 'YZX');
    put('leg-left', -l[0], 0, l[1]);
    put('leg-right', -r[0], 0, -r[1]);
    put('torso', ...t);
    put('head', ...h);
    put('root', ...turn);
    c.set(0, MID, 0).applyQuaternion(q);
    pos.push(p[0] - c.x, p[1] + MID - c.y, p[2] - c.z);
    size.push(2 - z > 1 ? 1 + (1 - z) * 0.5 : 1 / Math.sqrt(z), z, 2 - z > 1 ? 1 + (1 - z) * 0.5 : 1 / Math.sqrt(z));
  }
  const tracks = Object.entries(tr).map(([bone, v]) => new THREE.QuaternionKeyframeTrack(`${bone}.quaternion`, times, v));
  tracks.push(new THREE.VectorKeyframeTrack('root.position', times, pos), new THREE.VectorKeyframeTrack('root.scale', times, size));
  const clip = new THREE.AnimationClip(name, dur, tracks);
  clips.set(key, clip);
  return clip;
}

export async function createFigure(charId, anim, shadows = true) {
  const gltf = await loadKit(`chars/character-${characterById(charId).id}`);
  const root = clone(gltf.scene);
  root.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = shadows;
      o.frustumCulled = false;
    }
  });
  const mixer = new THREE.AnimationMixer(root);
  let base = null;
  // once — сыграть один раз и вернуться к основной анимации
  let current = null;
  const play = (name, once = false) => {
    const clip = typeof name === 'string' ? gltf.animations.find((a) => a.name === name) : name;
    if (!clip) return;
    const busy = current?.isRunning();
    if (busy) current.fadeOut(0.15);
    const act = mixer.clipAction(clip).reset();
    act.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, once ? 1 : Infinity);
    act.clampWhenFinished = once;
    if (once) {
      current = act;
      act.fadeIn(0.15).play();
      if (!busy) base?.fadeOut(0.15);
      const back = (e) => {
        if (e.action !== act) return;
        mixer.removeEventListener('finished', back);
        if (current !== act) return; // уже началась другая
        act.fadeOut(0.2);
        base?.reset().fadeIn(0.2).play();
      };
      mixer.addEventListener('finished', back);
    } else {
      if (base && base !== act) {
        base.fadeOut(0.2);
        act.fadeIn(0.2);
      }
      current = null;
      base = act;
      act.play();
    }
  };
  play(anim);
  mixer.update(0);
  root.updateMatrixWorld(true);
  const id = characterById(charId).id;
  // свои анимации персонажа: 0 и 1 — забавные, 2 — победная; loop — повторять без остановки
  const emote = (i, loop = false) => play(emoteClip(id, Math.min(i, EMOTES[id].length - 1)), !loop);
  return { root, mixer, play, emote };
}

// Вырезаем руку или ногу из общей модели тела и направляем её вдоль +Z от плеча или бедра
export function limbGeometry(body, boneName) {
  const { bones, boneInverses } = body.skeleton;
  const bi = bones.findIndex((b) => b.name === boneName);
  const src = body.geometry, si = src.attributes.skinIndex, sw = src.attributes.skinWeight;
  const isArm = (v) => {
    let w = 0;
    for (let k = 0; k < 4; k++) if (si.getComponent(v, k) === bi) w += sw.getComponent(v, k);
    return w > 0.5;
  };
  const idx = src.index, out = [];
  for (let i = 0; i < idx.count; i += 3) {
    const t = [idx.getX(i), idx.getX(i + 1), idx.getX(i + 2)];
    if (t.every(isArm)) out.push(...t);
  }
  const g = new THREE.BufferGeometry();
  for (const n of ['position', 'normal', 'uv']) g.setAttribute(n, src.attributes[n].clone());
  g.setIndex(out);
  g.applyMatrix4(boneInverses[bi]); // начало координат — плечевой сустав
  const p = g.attributes.position;
  let far = 0;
  if (boneName.startsWith('leg')) { // нога смотрит вниз, носок — вперёд
    for (const i of out) far = Math.min(far, p.getY(i));
    g.rotateX(-Math.PI / 2);
    return { g, len: -far || 0.28 };
  }
  for (const i of out) if (Math.abs(p.getX(i)) > Math.abs(far)) far = p.getX(i);
  g.rotateY(far > 0 ? -Math.PI / 2 : Math.PI / 2);
  return { g, len: Math.abs(far) || 0.28 };
}

export class Driver {
  // vis.seat: { x, top (низ крыши), z, s (масштаб), head (макс. высота головы, м) }
  constructor(vis, fig) {
    this.vis = vis;
    this.root = fig.root;
    this.mixer = fig.mixer;
    const seat = vis.seat;
    const meshes = [];
    this.root.traverse((o) => o.isSkinnedMesh && meshes.push(o));
    const head = meshes.find((m) => m.name.startsWith('head')) || meshes[0];
    const body = meshes.find((m) => m.name.startsWith('body')) || meshes[0];
    head.computeBoundingBox();
    const b = head.boundingBox;
    const s = Math.min(seat.s, seat.head / (b.max.y - b.min.y));
    this.root.scale.setScalar(s);
    this.root.position.set(seat.x - ((b.min.x + b.max.x) / 2) * s, seat.top - b.max.y * s, seat.z - ((b.min.z + b.max.z) / 2) * s);
    vis.body.add(this.root);

    this.arms = new THREE.Group();
    this.armList = [];
    if (vis.steeringWheel) {
      for (const [bone, side] of [['arm-left', 1], ['arm-right', -1]]) {
        const { g, len } = limbGeometry(body, bone);
        const mesh = new THREE.Mesh(g, body.material);
        mesh.frustumCulled = false;
        this.arms.add(mesh);
        this.armList.push({ mesh, side, len });
      }
    }
    this.arms.visible = false;
    vis.body.add(this.arms);
    this.setFpv(false);
  }

  setFpv(on) {
    this.root.visible = !on;
    this.arms.visible = on;
  }

  update(dt, steer = 0) {
    if (this.root.visible) this.mixer.update(dt);
    if (!this.arms.visible) return;
    const holder = this.vis.steeringWheel.parent; // колонка: положение и наклон руля
    const e = this.vis.eye;
    const turn = clamp(-steer * 1.6, -0.85, 0.85);
    for (const { mesh, side, len } of this.armList) {
      const a = turn + (side > 0 ? 0.45 : Math.PI - 0.45);
      const hand = new THREE.Vector3(Math.cos(a) * 0.18, Math.sin(a) * 0.18, 0).applyEuler(holder.rotation).add(holder.position);
      const shoulder = new THREE.Vector3(e.x + side * 0.27, e.y - 0.36, e.z + 0.02);
      const dir = hand.sub(shoulder);
      const d = dir.length();
      mesh.position.copy(shoulder);
      mesh.quaternion.setFromUnitVectors(Z, dir.divideScalar(d));
      mesh.scale.set(0.62, 0.62, d / len);
    }
  }

  dispose() {
    this.vis.body.remove(this.root, this.arms);
    this.mixer.stopAllAction();
    freeFigure(this.root);
    for (const a of this.armList) a.mesh.geometry.dispose();
  }
}

// Второй человек в машине: сидит справа от водителя
export async function mountMate(vis, charId, shadows = true) {
  const fig = await createFigure(charId, 'sit', shadows);
  const mate = new Driver({ seat: { ...vis.seat, x: -vis.seat.x }, body: vis.body }, fig);
  const update = vis.update.bind(vis), dispose = vis.dispose.bind(vis);
  vis.update = (dt, st) => { update(dt, st); mate.update(dt); };
  vis.dispose = () => { mate.dispose(); dispose(); };
  return mate;
}

export async function mountDriver(vis, charId, shadows = true) {
  const fig = await createFigure(charId, 'drive', shadows);
  vis.driver?.dispose();
  vis.driver = new Driver(vis, fig);
  vis.driver.update(0, 0);
  return vis.driver;
}
