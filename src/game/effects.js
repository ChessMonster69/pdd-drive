// Эффекты гонки: следы шин, дым из-под колёс, пламя нитро
import * as THREE from 'three';

const MARKS = 900, PUFFS = 140;
const TONE = new THREE.Color();

export class Effects {
  constructor(scene) {
    this.group = new THREE.Group();
    scene.add(this.group);

    // следы: кольцевой буфер четырёхугольников
    this.pos = new Float32Array(MARKS * 12);
    const idx = [];
    for (let i = 0; i < MARKS; i++) idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 1, i * 4 + 3, i * 4 + 2);
    this.markGeo = new THREE.BufferGeometry();
    this.markGeo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.markGeo.setIndex(idx);
    const marks = new THREE.Mesh(this.markGeo, new THREE.MeshBasicMaterial({ color: 0x0c0c0e, transparent: true, opacity: 0.42, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 }));
    marks.frustumCulled = false;
    marks.renderOrder = 1;
    this.group.add(marks);
    this.mark = 0;
    this.last = new Map(); // машина → прошлые точки задних колёс

    // дым: точки с собственным размером и прозрачностью
    this.puffs = Array.from({ length: PUFFS }, () => ({ life: 0, max: 1, x: 0, y: -9, z: 0, vx: 0, vz: 0, size: 1, a: 0 }));
    this.puffGeo = new THREE.BufferGeometry();
    this.puffGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(PUFFS * 3), 3));
    this.puffGeo.setAttribute('look', new THREE.BufferAttribute(new Float32Array(PUFFS * 2), 2));
    this.puffGeo.setAttribute('tone', new THREE.BufferAttribute(new Float32Array(PUFFS * 3).fill(1), 3));
    const smoke = new THREE.Points(this.puffGeo, new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { h: { value: 800 } },
      vertexShader: 'attribute vec2 look; attribute vec3 tone; varying vec3 vc; varying float a; uniform float h; void main() { a = look.y; vc = tone; vec4 p = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * p; gl_PointSize = min(260.0, look.x * h * projectionMatrix[1][1] * 0.5 / max(0.6, -p.z)); }',
      fragmentShader: 'varying vec3 vc; varying float a; void main() { float d = length(gl_PointCoord - 0.5) * 2.0; float k = smoothstep(1.0, 0.1, d) * a; if (k < 0.004) discard; gl_FragColor = vec4(vc * 0.62, k); }',
    }));
    smoke.frustumCulled = false;
    this.smoke = smoke;
    this.group.add(smoke);
    this.next = 0;

    this.flameGeo = new THREE.ConeGeometry(0.16, 1.5, 10, 1, true).rotateX(-Math.PI / 2).translate(0, 0, -0.75);
    this.flameMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.15, 0.7, 4), transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    this.coreMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 3, 3), transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
  }

  // выхлоп нитро: две струи под задним бампером
  flame(vis) {
    const g = new THREE.Group(), color = vis.tune?.fc;
    let mat = this.flameMat;
    if (color) {
      mat = this.flameMat.clone();
      mat.color.set(color).multiplyScalar(3);
      this.group.userData.mats = [...(this.group.userData.mats || []), mat];
    }
    g.position.set(0, Math.max(0.35, vis.dims.r), -vis.dims.L / 2 + 0.05);
    for (const x of [-vis.dims.W * 0.22, vis.dims.W * 0.22]) {
      const a = new THREE.Mesh(this.flameGeo, mat), b = new THREE.Mesh(this.flameGeo, this.coreMat);
      a.position.x = b.position.x = x;
      b.scale.set(0.45, 0.45, 0.55);
      g.add(a, b);
    }
    g.visible = false;
    vis.root.add(g);
    return g;
  }

  // s — положение машины {x, z, heading, speed}, skid 0…1
  wheels(id, s, dims, skid, dt, color = '#ffffff') {
    const fx = Math.sin(s.heading), fz = Math.cos(s.heading);
    const back = dims.wb / 2, half = dims.W * 0.4;
    const now = [-1, 1].map((k) => ({ x: s.x - fx * back - fz * half * k, z: s.z - fz * back + fx * half * k }));
    const prev = this.last.get(id);
    if (skid > 0.12) {
      if (prev) {
        const moved = Math.hypot(now[0].x - prev[0].x, now[0].z - prev[0].z);
        if (moved < 0.35) return;
        if (moved < 6) now.forEach((p, i) => this.quad(prev[i], p));
      }
      this.last.set(id, now);
      this.owe = (this.owe || 0) + dt * 40 * skid;
      while (this.owe > 1) {
        this.owe--;
        const p = now[Math.random() < 0.5 ? 0 : 1];
        this.puff(p.x, 0.25, p.z, fx * s.speed * 0.25, fz * s.speed * 0.25, 0.32 * skid, color);
      }
    } else if (prev) this.last.delete(id);
  }

  quad(a, b) {
    const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1;
    const nx = (-dz / l) * 0.11, nz = (dx / l) * 0.11;
    this.pos.set([a.x - nx, 0.036, a.z - nz, a.x + nx, 0.036, a.z + nz, b.x - nx, 0.036, b.z - nz, b.x + nx, 0.036, b.z + nz], this.mark * 12);
    this.mark = (this.mark + 1) % MARKS;
    this.markGeo.attributes.position.needsUpdate = true;
  }

  puff(x, y, z, vx, vz, a, color) {
    const p = this.puffs[this.next];
    TONE.set(color);
    this.puffGeo.attributes.tone.setXYZ(this.next, TONE.r, TONE.g, TONE.b);
    this.puffGeo.attributes.tone.needsUpdate = true;
    this.next = (this.next + 1) % PUFFS;
    Object.assign(p, { x, y, z, vx: vx + (Math.random() - 0.5) * 1.5, vz: vz + (Math.random() - 0.5) * 1.5, a, max: 0.9 + Math.random() * 0.5, life: 0, size: 0.7 + Math.random() * 0.5 });
    p.on = true;
  }

  update(dt) {
    const pos = this.puffGeo.attributes.position, look = this.puffGeo.attributes.look;
    this.puffs.forEach((p, i) => {
      if (p.on) {
        p.life += dt;
        const k = p.life / p.max;
        if (k >= 1) p.on = false;
        p.x += p.vx * dt;
        p.z += p.vz * dt;
        p.y += dt * 0.7;
        pos.setXYZ(i, p.x, p.y, p.z);
        look.setXY(i, p.size * (1 + k * 2.6), p.on ? p.a * (1 - k) * Math.min(1, k * 8) : 0);
      } else look.setXY(i, 0, 0);
    });
    pos.needsUpdate = look.needsUpdate = true;
    this.smoke.material.uniforms.h.value = window.innerHeight;
    this.flameMat.opacity = 0.55 + Math.random() * 0.35;
  }

  clear() {
    this.pos.fill(0);
    this.markGeo.attributes.position.needsUpdate = true;
    this.last.clear();
    this.puffs.forEach((p) => (p.on = false));
  }

  dispose() {
    this.group.removeFromParent();
    this.group.traverse((o) => {
      o.geometry?.dispose();
      o.material?.dispose();
    });
    this.flameGeo.dispose();
    this.flameMat.dispose();
    this.group.userData.mats?.forEach((m) => m.dispose());
    this.coreMat.dispose();
  }
}
