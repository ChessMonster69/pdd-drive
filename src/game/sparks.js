// Светящиеся и цветные частицы: фары, стоп-сигналы, салют, конфетти, искры, вспышки камер
import * as THREE from 'three';

const GLOWS = 80, N = 1100;
const PARTY = ['#ff3b3b', '#ffc400', '#3aa0ff', '#45e07a', '#ff5ad0', '#ffffff', '#ff8a2a'];

export class Sparks {
  constructor(scene) {
    const g = (this.geo = new THREE.BufferGeometry());
    const attr = (name, n) => {
      const a = new THREE.BufferAttribute(new Float32Array(N * n), n).setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(name, a);
      return a;
    };
    this.pos = attr('position', 3);
    this.col = attr('tint', 4); // a — непрозрачность
    this.look = attr('look', 2); // размер (м), доля свечения
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: { h: { value: 800 } },
      vertexShader: 'attribute vec4 tint; attribute vec2 look; varying vec4 c; varying float glow; uniform float h; void main() { c = tint; glow = look.y; vec4 p = modelViewMatrix * vec4(position, 1.0); gl_Position = tint.a > 0.003 ? projectionMatrix * p : vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = clamp(look.x * h * projectionMatrix[1][1] * 0.5 / max(0.5, -p.z), 1.5, 300.0); }',
      fragmentShader: 'varying vec4 c; varying float glow; void main() { float d = length(gl_PointCoord - 0.5) * 2.0; if (d > 1.0) discard; float k = mix(1.0, pow(1.0 - d, 2.2) * 1.6, glow) * c.a; gl_FragColor = vec4(c.rgb * k, k * (1.0 - glow)); }',
    });
    this.mesh = new THREE.Points(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
    scene.add(this.mesh);
    this.list = Array.from({ length: N }, () => null);
    this.next = GLOWS;
    this.jobs = [];
    this.c = new THREE.Color();
  }

  // постоянный огонёк в своей ячейке
  glow(slot, x, y, z, color, size, alpha) {
    if (slot >= GLOWS) return;
    this.c.set(color);
    this.pos.setXYZ(slot, x, y, z);
    this.col.setXYZW(slot, this.c.r, this.c.g, this.c.b, alpha);
    this.look.setXY(slot, size, 1);
  }

  spawn(p) {
    this.list[this.next] = { t: 0, vx: 0, vy: 0, vz: 0, g: 9, drag: 0.6, size: 0.3, glow: 1, life: 1, power: 1, ...p };
    this.next = this.next + 1 < N ? this.next + 1 : GLOWS;
  }

  firework(x, y, z, color = PARTY[Math.floor(Math.random() * PARTY.length)]) {
    const two = PARTY[Math.floor(Math.random() * PARTY.length)], v = 13 + Math.random() * 8;
    for (let i = 0; i < 80; i++) {
      const u = Math.random() * 2 - 1, a = Math.random() * 6.283, s = Math.sqrt(1 - u * u) * v * (0.85 + Math.random() * 0.2);
      this.spawn({ x, y, z, vx: Math.cos(a) * s, vy: u * v, vz: Math.sin(a) * s, g: 4, drag: 1.1, life: 1.4 + Math.random() * 0.8, size: 1.1, color: i % 3 ? color : two, power: 2.2 });
    }
  }

  confetti(x, y, z, n = 60) {
    for (let i = 0; i < n; i++) this.spawn({ x: x + (Math.random() - 0.5) * 9, y: y + Math.random() * 2, z: z + (Math.random() - 0.5) * 9, vx: (Math.random() - 0.5) * 7, vy: 3 + Math.random() * 5, vz: (Math.random() - 0.5) * 7, g: 3.2, drag: 1.3, life: 3 + Math.random() * 2, size: 0.13, glow: 0, color: PARTY[i % PARTY.length], flutter: true });
  }

  // огненный фонтан: время работы, с
  fountain(x, z, time = 1.6) { this.jobs.push({ x, z, time, owe: 0 }); }

  // салют в течение time секунд вокруг точки; onShot — для звука
  show(x, z, time, onShot) { this.jobs.push({ x, z, time, wait: 0, onShot }); }

  impact(x, y, z, vx, vz, n) {
    for (let i = 0; i < n; i++) this.spawn({ x, y, z, vx: vx * 0.6 + (Math.random() - 0.5) * 7, vy: 1 + Math.random() * 4, vz: vz * 0.6 + (Math.random() - 0.5) * 7, life: 0.25 + Math.random() * 0.4, size: 0.11, color: '#ffb347', power: 4 });
  }

  update(dt) {
    this.jobs = this.jobs.filter((j) => (j.time -= dt) > 0);
    for (const j of this.jobs) {
      if (j.onShot) {
        if ((j.wait -= dt) <= 0) {
          j.wait = 0.25 + Math.random() * 0.45;
          this.firework(j.x + (Math.random() - 0.5) * 110, 34 + Math.random() * 26, j.z + (Math.random() - 0.5) * 110);
          j.onShot();
        }
      } else for (j.owe += dt * 110; j.owe > 1; j.owe--) this.spawn({ x: j.x, y: 1, z: j.z, vx: (Math.random() - 0.5) * 2.4, vy: 9 + Math.random() * 5, vz: (Math.random() - 0.5) * 2.4, life: 0.7 + Math.random() * 0.5, size: 0.4, color: Math.random() < 0.6 ? '#ffb13d' : '#ff6a1a', power: 2.4 });
    }
    for (let i = GLOWS; i < N; i++) {
      const p = this.list[i];
      if (!p) continue;
      p.t += dt;
      if (p.t >= p.life) {
        this.list[i] = null;
        this.col.setW(i, 0);
        continue;
      }
      const k = Math.exp(-p.drag * dt);
      p.vx *= k;
      p.vy = p.vy * k - p.g * dt;
      p.vz *= k;
      p.x += p.vx * dt + (p.flutter ? Math.sin(p.t * 5 + i) * dt : 0);
      p.y = Math.max(0.05, p.y + p.vy * dt);
      p.z += p.vz * dt;
      const left = 1 - p.t / p.life;
      this.c.set(p.color).multiplyScalar(p.power);
      this.pos.setXYZ(i, p.x, p.y, p.z);
      this.col.setXYZW(i, this.c.r, this.c.g, this.c.b, Math.min(1, left * 2.5));
      this.look.setXY(i, p.size, p.glow);
    }
    this.pos.needsUpdate = this.col.needsUpdate = this.look.needsUpdate = true;
    this.mat.uniforms.h.value = window.innerHeight * Math.min(1.5, window.devicePixelRatio || 1);
  }

  clear() {
    this.jobs = [];
    this.list.fill(null);
    this.col.array.fill(0);
  }

  dispose() {
    this.mesh.removeFromParent();
    this.geo.dispose();
    this.mat.dispose();
  }
}
