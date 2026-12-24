// Сборщик построек: раскрашенные простые формы складываются в одну сетку, светящиеся окна и лампы — во вторую
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const C = new THREE.Color();
export class Build {
  constructor() {
    this.solid = [];
    this.light = [];
    this.at(0, 0, 0);
  }

  // дальше все координаты — от этой точки, с поворотом a вокруг вертикали и размером s
  at(x, z, a = 0, y = 0, s = 1) {
    this.m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), a), new THREE.Vector3(s, s, s));
    return this;
  }

  put(geo, color, glow = false) {
    const g = geo.index ? geo.toNonIndexed() : geo, n = g.attributes.position.count, a = new Float32Array(n * 3);
    C.set(color);
    for (let i = 0; i < n; i++) C.toArray(a, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    g.deleteAttribute('uv');
    g.applyMatrix4(this.m);
    (glow ? this.light : this.solid).push(g);
    return this;
  }

  // низ коробки — на высоте y
  box(w, h, d, x, y, z, color, glow) { return this.put(new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z), color, glow); }
  cyl(r0, r1, h, x, y, z, color, n = 16) { return this.put(new THREE.CylinderGeometry(r1, r0, h, n).translate(x, y + h / 2, z), color); }
  // двускатная крыша: конёк вдоль x
  roof(w, h, d, x, y, z, color) {
    const s = new THREE.Shape([[-d / 2, 0], [d / 2, 0], [0, h]].map(([a, b]) => new THREE.Vector2(a, b)));
    return this.put(new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false }).rotateY(Math.PI / 2).translate(x - w / 2, y, z), color);
  }

  // night 0…1: насколько ярко светятся окна
  mesh(group, { night = 0, cast = true, rough = 0.8, day = 0 } = {}) {
    if (this.solid.length) {
      const m = new THREE.Mesh(mergeGeometries(this.solid), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: rough }));
      m.castShadow = m.receiveShadow = cast;
      group.add(m);
    }
    if (this.light.length) {
      const k = Math.max(day, night);
      const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.12, metalness: 0.35, emissive: 0xffd9a0, emissiveIntensity: k > 0.25 ? k * 0.8 : 0 });
      group.add(new THREE.Mesh(mergeGeometries(this.light), mat));
    }
    this.solid = [];
    this.light = [];
  }
}
