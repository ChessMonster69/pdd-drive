// Награждение: пьедестал на стартовой арке, призёры танцуют свои победные анимации, за спиной — их флаги
import * as THREE from 'three';
import { createFigure, freeFigure } from './driver.js';
import { disposeGroup } from './kit.js';
import { wavingFlag, flagAtlas } from './flags.js';
import { flagIndex, COLS, ROWS } from '../data/flags.js';
import { boom } from '../core/audio.js';

const TOP = 8.1; // верх арки
const STEPS = [{ x: 0, h: 1.05, c: '#d4af37' }, { x: 2.15, h: 0.7, c: '#b9c0c7' }, { x: -2.15, h: 0.42, c: '#b5733c' }];

export class Podium {
  // light — направление на солнце: призёры стоят к нему лицом
  constructor(level, scene, light) {
    const s = level.at(0);
    this.scene = scene;
    this.group = new THREE.Group();
    this.group.position.set(s.x, TOP, s.z);
    this.turn = s.heading + (light.x * Math.sin(s.heading) + light.z * Math.cos(s.heading) < 0 ? Math.PI : 0);
    this.group.rotation.y = this.turn;
    this.center = { x: s.x, z: s.z };
    this.time = 0;
    this.places = [null, null, null];
    const add = (geo, color, more) => {
      const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.55, ...more }));
      m.castShadow = m.receiveShadow = true;
      this.group.add(m);
      return m;
    };
    add(new THREE.BoxGeometry(8.4, 0.3, 4).translate(0, 0.15, 0), '#23262a');
    add(new THREE.BoxGeometry(8.5, 0.12, 4.1).translate(0, 0.02, 0), '#d5261c');
    for (const p of STEPS) add(new THREE.BoxGeometry(2.1, p.h, 1.9).translate(p.x, 0.3 + p.h / 2, 0), '#f1efe8');
    for (const p of STEPS) add(new THREE.BoxGeometry(2.14, 0.08, 1.94).translate(p.x, 0.3 + p.h, 0), p.c, { metalness: 0.7, roughness: 0.3 });
    scene.add(this.group);
  }

  // standings — все участники по местам; на пьедестал встают только финишировавшие
  set(standings) {
    standings.slice(0, 3).forEach((c, i) => {
      if (!c.result || this.places[i]?.id === c.id) return;
      this.clear(i);
      this.fill(i, c);
    });
  }

  async fill(i, c) {
    const st = STEPS[i], y = 0.34 + st.h, own = new THREE.Group(), slot = (this.places[i] = { id: c.id, own, next: 0.8 + i * 1.3, k: 0 });
    this.group.add(own);
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(2, 0.42), new THREE.MeshStandardMaterial({ map: plateTexture(i + 1, c), roughness: 0.6 }));
    plate.position.set(st.x, 0.3 + Math.max(0.21, st.h / 2), 0.96);
    own.add(plate);
    if (c.flag) {
      const { geo, mat } = wavingFlag(c.flag), h = 3.6 - i * 0.45, w = 2.1;
      const flag = new THREE.Mesh(geo, mat), pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.045, h, 8).translate(0, h / 2, 0), new THREE.MeshStandardMaterial({ color: 0xe9e9e6, metalness: 0.5, roughness: 0.35 }));
      pole.position.set(st.x - 0.75, y - 0.1, -1.15);
      flag.position.set(st.x - 0.75, y + h - 0.15, -1.15);
      flag.scale.setScalar(w);
      own.add(flag, pole);
    }
    // в заезде вдвоём на ступеньке стоят оба
    const chars = c.chars || [c.char], figs = await Promise.all(chars.map((id) => createFigure(id, 'idle').catch((e) => console.error(e))));
    if (this.places[i] !== slot) return figs.forEach((f) => f && freeFigure(f.root));
    slot.figs = figs.filter(Boolean);
    slot.figs.forEach((fig, k) => {
      fig.root.scale.setScalar(chars.length > 1 ? 2.1 : 2.7);
      fig.root.position.set(st.x + (chars.length > 1 ? (k ? -0.52 : 0.52) : 0), y, 0.15);
      own.add(fig.root);
      if (i === 0) fig.emote(2, true);
    });
  }

  update(dt, cam, sparks) {
    this.time += dt;
    this.places.forEach((p, i) => {
      if (!p?.figs) return;
      for (const f of p.figs) f.mixer.update(dt);
      if (i && (p.next -= dt) < 0) { // второй и третий веселятся по-своему
        for (const f of p.figs) f.emote(p.k % 2);
        p.k++;
        p.next = 4.5 + Math.random() * 2;
      }
    });
    const a = this.turn + Math.sin(this.time * 0.25) * 0.3, d = 10.4 - Math.min(2, this.time * 0.5);
    const fx = Math.sin(a), fz = Math.cos(a), wide = window.innerWidth > 1000, sh = wide ? 2.1 : 0;
    // таблица результатов слева, поэтому сдвигаем призёров вправо
    const cx = this.center.x - fz * sh, cz = this.center.z + fx * sh;
    cam.position.set(cx + fx * d, TOP + 1.6 + Math.sin(this.time * 0.2) * 0.25, cz + fz * d);
    cam.lookAt(cx, TOP + (wide ? 2.15 : 1.4), cz);
    cam.fov = 44;
    cam.near = 0.2;
    cam.updateProjectionMatrix();
    this.party = (this.party ?? 0.2) - dt;
    if (this.party < 0) {
      this.party = 3.2;
      const s = Math.random() < 0.5 ? -1 : 1;
      sparks.confetti(this.center.x + fz * s * 3, TOP + 4.5, this.center.z - fx * s * 3, 45);
      if (this.time < 16) sparks.show(this.center.x - fx * 70 + fz * s * 25, this.center.z - fz * 70 - fx * s * 25, 1, () => boom(0.12));
    }
  }

  clear(i) {
    const p = this.places[i];
    if (!p) return;
    this.places[i] = null;
    for (const f of p.figs || []) {
      p.own.remove(f.root);
      freeFigure(f.root);
    }
    p.own.removeFromParent();
    disposeGroup(p.own);
  }

  dispose() {
    for (let i = 0; i < 3; i++) this.clear(i);
    this.scene.remove(this.group);
    disposeGroup(this.group);
  }
}

function plateTexture(n, p) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 108;
  const g = c.getContext('2d');
  g.fillStyle = '#23262a';
  g.fillRect(0, 0, 512, 108);
  g.fillStyle = STEPS[n - 1].c;
  g.fillRect(0, 0, 96, 108);
  g.font = '850 100px "Sofia Sans Extra Condensed Variable", sans-serif';
  g.textBaseline = 'middle';
  g.textAlign = 'center';
  g.fillStyle = '#17191c';
  g.fillText(n, 48, 60);
  const t = new THREE.CanvasTexture(c), i = flagIndex(p.flag), im = flagAtlas().image;
  let x = 116;
  if (i >= 0 && im?.width) {
    const w = im.width / COLS, h = im.height / ROWS;
    g.drawImage(im, (i % COLS) * w, Math.floor(i / COLS) * h, w, h, x, 24, 80, 60);
    x += 98;
  }
  g.textAlign = 'left';
  g.fillStyle = '#f4f3ee';
  g.font = '800 68px "Sofia Sans Extra Condensed Variable", sans-serif';
  g.fillText(p.name, x, 59, 500 - x);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
