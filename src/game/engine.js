// Рендер: WebGL, небо, свет, тени, пост-обработка, время суток, дождь
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { setMaxAnisotropy } from './textures.js';

export const QUALITY = {
  // fog — множитель дальности тумана (= дальность прорисовки квадратов города)
  // bloom: true — всегда, 'night' — только вечером/ночью (днём свечение почти не видно, а стоит дорого)
  low: { pixelRatio: 0.85, samples: 0, shadows: false, shadowMap: 1024, bloom: false, fog: 0.5 },
  medium: { pixelRatio: 1, samples: 2, shadows: true, shadowMap: 2048, bloom: 'night', fog: 0.68 },
  high: { pixelRatio: 1.5, samples: 4, shadows: true, shadowMap: 4096, bloom: true, fog: 1 },
};

const TIMES = {
  day: { elev: 48, azim: 160, sun: 3.2, sunColor: 0xfff4e2, hemi: 1.0, hemiSky: 0xcfe3ff, hemiGround: 0x6b6355, fog: 0xc4d4e4, fogNear: 180, fogFar: 1300, exposure: 0.92, night: 0, turbidity: 3, rayleigh: 1.2, bloom: 0.28, bloomTh: 2.4, env: 0.38 },
  evening: { elev: 5, azim: 250, sun: 2.2, sunColor: 0xffa060, hemi: 0.55, hemiSky: 0xffc8a0, hemiGround: 0x4a3c34, fog: 0xd59a76, fogNear: 120, fogFar: 950, exposure: 0.95, night: 0.45, turbidity: 8, rayleigh: 2.5, bloom: 0.45, bloomTh: 1.5, env: 0.3 },
  night: { elev: -12, azim: 250, sun: 0.35, sunColor: 0x8aa6ff, hemi: 0.22, hemiSky: 0x223355, hemiGround: 0x101010, fog: 0x0a1222, fogNear: 50, fogFar: 650, exposure: 1.05, night: 1, turbidity: 1, rayleigh: 0.3, bloom: 0.75, bloomTh: 0.95, env: 0.12 },
};
// Гонки, меню и лобби: небо — панорама Poly Haven (img), sunU — где на ней солнце (доля ширины), sky — яркость неба.
// У моделей Kenney светлая палитра, поэтому свет мягче.
const RACE = { ...TIMES.day, hemiGround: 0x7a6a54, fogNear: 160, exposure: 0.6, env: 0.4 };
TIMES['race-dawn'] = { ...RACE, img: 'dawn', sunU: 0.605, elev: 17, sun: 4.2, sunColor: 0xffd0a0, exposure: 0.7, hemi: 1.3, hemiSky: 0xc4d6ea, fog: 0x9fb0bf, sky: 1.35 };
TIMES['race-day'] = { ...RACE, img: 'day', sunU: 0.595, elev: 42, sun: 3.5, sunColor: 0xffefd6, exposure: 0.68, hemi: 0.75, hemiSky: 0xd4e2f2, fog: 0xb7c7dc, sky: 1.5 };
TIMES['race-sunset'] = { ...RACE, img: 'sunset', sunU: 0.635, elev: 11, sun: 5.2, sunColor: 0xffb070, hemi: 1.7, hemiSky: 0xc3b6de, hemiGround: 0x6a5048, fog: 0xb59fae, sky: 1.0, exposure: 0.84, env: 0.6, night: 0.3, bloom: 0.25, bloomTh: 2.2 };
TIMES['race-night'] = { ...RACE, img: 'night', sunU: 0.62, elev: 38, sun: 1.2, sunColor: 0x9db8ff, hemi: 1.5, hemiSky: 0x6f88c8, hemiGround: 0x2a2c38, fog: 0x141a28, sky: 0.42, exposure: 0.82, night: 1, bloom: 0.55, bloomTh: 0.95, env: 0.5 };

// Практика и свободная езда: те же панорамы неба, что и в гонках
TIMES.day = { ...TIMES['race-day'], fogNear: 180, exposure: 0.86, hemi: 1.25, sky: 1.2 };
TIMES.evening = { ...TIMES['race-sunset'], fogNear: 130, night: 0.45, exposure: 0.95, sky: 0.9, bloom: 0.35, bloomTh: 1.6 };
TIMES.night = { ...TIMES['race-night'], fogNear: 90, exposure: 1, hemi: 1.7 };

export class Engine {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    setMaxAnisotropy(Math.min(8, this.renderer.capabilities.getMaxAnisotropy()));

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(62, 1, 0.2, 4000);
    this.camera.position.set(0, 30, 60);

    // небо
    this.panoramas = new Map();
    this.sky = new Sky();
    this.sky.scale.setScalar(9000);
    const u = this.sky.material.uniforms;
    u.mieCoefficient.value = 0.004;
    u.mieDirectionalG.value = 0.82;
    if (u.cloudCoverage) u.cloudCoverage.value = 0.35;
    if (u.cloudDensity) u.cloudDensity.value = 0.35;
    this.scene.add(this.sky);
    this.stars = this.makeStars();
    this.scene.add(this.stars);

    this.hemi = new THREE.HemisphereLight(0xcfe3ff, 0x6b6355, 1);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xffffff, 3);
    this.sun.castShadow = true;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.04;
    const sc = this.sun.shadow.camera;
    sc.left = -80; sc.right = 80; sc.top = 80; sc.bottom = -80; sc.near = 1; sc.far = 600;
    this.scene.add(this.sun, this.sun.target);
    this.sunDir = new THREE.Vector3(0.5, 0.8, 0.3).normalize();

    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envScene = new THREE.Scene();
    this.envSky = new Sky();
    this.envSky.scale.setScalar(1000);
    this.envScene.add(this.envSky);
    this.envRT = null;

    this.clock = new THREE.Clock();
    this.time = 0;
    this.timeOfDay = 'day';
    this.night = 0;
    this.rain = null;
    this.setQuality('high');
    this.setTimeOfDay('day');
    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  makeStars() {
    const n = 1500;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const th = Math.random() * Math.PI * 2;
      const ph = Math.acos(Math.random() * 0.95);
      const r = 3000;
      pos[i * 3] = Math.sin(ph) * Math.cos(th) * r;
      pos[i * 3 + 1] = Math.cos(ph) * r;
      pos[i * 3 + 2] = Math.sin(ph) * Math.sin(th) * r;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const m = new THREE.PointsMaterial({ color: 0xffffff, size: 2.2, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false });
    const p = new THREE.Points(g, m);
    p.renderOrder = -1;
    return p;
  }

  setQuality(q) {
    this.qualityName = q;
    const Q = (this.Q = QUALITY[q] || QUALITY.high);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, Q.pixelRatio));
    this.renderer.shadowMap.enabled = Q.shadows;
    this.sun.castShadow = Q.shadows;
    if (this.sun.shadow.map) {
      this.sun.shadow.map.dispose();
      this.sun.shadow.map = null;
    }
    this.sun.shadow.mapSize.set(Q.shadowMap, Q.shadowMap);
    this.buildComposer();
    this.resize();
  }

  buildComposer() {
    this.bloom?.dispose(); // у свечения свои 11 буферов, composer их не освобождает
    this.composer?.dispose();
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    const rt = new THREE.WebGLRenderTarget(Math.max(1, size.x), Math.max(1, size.y), {
      type: THREE.HalfFloatType,
      samples: this.Q.samples,
    });
    this.composer = new EffectComposer(this.renderer, rt);
    this.renderPass = new RenderPass(this.activeScene || this.scene, this.activeCamera || this.camera);
    this.composer.addPass(this.renderPass);
    this.bloom = null;
    if (this.Q.bloom) {
      this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), this.T?.bloom ?? 0.3, 0.5, this.T?.bloomTh ?? 2.4);
      this.composer.addPass(this.bloom);
      if (this.T) this.applyBloom(this.T.bloom, this.T.bloomTh);
    }
    this.composer.addPass(new OutputPass());
  }

  view(scene, camera) {
    this.renderPass.scene = scene;
    this.renderPass.camera = camera;
    this.activeScene = scene;
    this.activeCamera = camera;
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.composer?.setSize(w, h);
    for (const cam of [this.camera, this.activeCamera]) {
      if (cam?.isPerspectiveCamera) {
        cam.aspect = w / h;
        cam.updateProjectionMatrix();
      }
    }
  }

  // панорама неба для гоночных времён суток; вызвать до setTimeOfDay('race-…')
  async loadSky(name) {
    const { img } = TIMES[name];
    if (this.panoramas.has(img)) return;
    const map = await new THREE.TextureLoader().loadAsync(`./sky/${img}.jpg`);
    map.mapping = THREE.EquirectangularReflectionMapping;
    map.colorSpace = THREE.SRGBColorSpace;
    this.panoramas.set(img, { map, env: this.pmrem.fromEquirectangular(map).texture });
  }

  // небо и освещение сцены по панораме; turn — поворот неба вокруг вертикали. Возвращает направление на солнце
  dress(scene, name, turn = 0) {
    const T = TIMES[name], p = this.panoramas.get(T.img);
    scene.background = p.map;
    scene.backgroundIntensity = T.sky;
    scene.environment = p.env;
    scene.environmentIntensity = T.env;
    scene.backgroundRotation.set(0, turn, 0);
    scene.environmentRotation.set(0, turn, 0);
    const a = (T.sunU - 0.5) * Math.PI * 2 - turn, e = THREE.MathUtils.degToRad(T.elev);
    return new THREE.Vector3(Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e));
  }

  setTimeOfDay(name) {
    const T = TIMES[name] || TIMES.day;
    this.timeOfDay = name;
    this.T = T;
    this.night = T.night;
    const phi = THREE.MathUtils.degToRad(90 - T.elev);
    const theta = THREE.MathUtils.degToRad(T.azim);
    const sunPos = new THREE.Vector3().setFromSphericalCoords(1, phi, theta);
    for (const s of [this.sky, this.envSky]) {
      const u = s.material.uniforms;
      u.sunPosition.value.copy(sunPos);
      u.turbidity.value = T.turbidity;
      u.rayleigh.value = T.rayleigh;
    }
    // направление основного света: солнце или луна
    const lightDir = T.elev > 0 ? sunPos.clone() : new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(50), theta + 2);
    this.sunDir.copy(lightDir).normalize();
    this.sun.color.set(T.sunColor);
    this.sun.intensity = T.sun;
    this.hemi.color.set(T.hemiSky);
    this.hemi.groundColor.set(T.hemiGround);
    this.hemi.intensity = T.hemi;
    const fq = this.Q.fog;
    this.scene.fog = new THREE.Fog(T.fog, T.fogNear * fq, T.fogFar * fq);
    this.renderer.toneMappingExposure = T.exposure;
    this.stars.material.opacity = T.night > 0.8 ? 0.9 : 0;
    this.sky.material.uniforms.showSunDisc && (this.sky.material.uniforms.showSunDisc.value = T.elev > 0 ? 1 : 0);
    this.applyBloom(T.bloom, T.bloomTh);
    const pano = T.img && this.panoramas.has(T.img);
    this.sky.visible = !pano;
    if (pano) {
      this.sunDir.copy(this.dress(this.scene, name));
      this.stars.material.opacity = 0;
    } else {
      this.scene.background = null;
      this.scene.environmentRotation.set(0, 0, 0);
      this.updateEnvironment();
    }
    this.applyRainFog();
  }

  updateEnvironment() {
    if (this.envRT) this.envRT.dispose();
    this.envRT = this.pmrem.fromScene(this.envScene, 0, 0.1, 1000);
    this.scene.environment = this.envRT.texture;
    this.scene.environmentIntensity = this.T.env;
  }

  applyBloom(strength, threshold, force = false) {
    if (!this.bloom) return;
    this.bloom.strength = strength;
    this.bloom.threshold = threshold;
    this.bloom.enabled = force || this.Q.bloom === true || this.night > 0.3;
  }

  setRain(on) {
    if (on && !this.rain) {
      const n = 5000;
      const pos = new Float32Array(n * 6);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      const m = new THREE.LineBasicMaterial({ color: 0xaabbd0, transparent: true, opacity: 0.45, depthWrite: false });
      const lines = new THREE.LineSegments(g, m);
      lines.frustumCulled = false;
      this.rain = { lines, n, seeds: new Float32Array(n * 3) };
      for (let i = 0; i < n; i++) {
        this.rain.seeds[i * 3] = (Math.random() - 0.5) * 80;
        this.rain.seeds[i * 3 + 1] = Math.random() * 40;
        this.rain.seeds[i * 3 + 2] = (Math.random() - 0.5) * 80;
      }
      this.scene.add(lines);
    } else if (!on && this.rain) {
      this.scene.remove(this.rain.lines);
      this.rain.lines.geometry.dispose();
      this.rain = null;
    }
    this.applyRainFog();
  }

  applyRainFog() {
    if (!this.scene.fog || !this.T) return;
    this.scene.backgroundBlurriness = 0;
    if (this.rain) {
      this.scene.fog.near = this.T.fogNear * 0.4 * this.Q.fog;
      this.scene.fog.far = Math.max(220, this.T.fogFar * 0.5 * this.Q.fog);
      this.scene.fog.color.lerp(new THREE.Color(0x6b7480), 0.5);
      this.scene.backgroundIntensity = this.T.sky * 0.45;
      this.scene.backgroundBlurriness = 0.35;
      this.sun.intensity = this.T.sun * 0.4;
    }
  }

  updateRain(dt, cam) {
    if (!this.rain) return;
    const { seeds, n, lines } = this.rain;
    const p = lines.geometry.attributes.position.array;
    for (let i = 0; i < n; i++) {
      let y = seeds[i * 3 + 1] - dt * 22;
      if (y < 0) y += 40;
      seeds[i * 3 + 1] = y;
      const x = cam.x + ((((seeds[i * 3] - cam.x) % 80) + 80) % 80) - 40;
      const z = cam.z + ((((seeds[i * 3 + 2] - cam.z) % 80) + 80) % 80) - 40;
      const wy = cam.y - 15 + y;
      p[i * 6] = x; p[i * 6 + 1] = wy; p[i * 6 + 2] = z;
      p[i * 6 + 3] = x + 0.05; p[i * 6 + 4] = wy - 0.7; p[i * 6 + 5] = z + 0.1;
    }
    lines.geometry.attributes.position.needsUpdate = true;
  }

  // тени следуют за игроком
  followShadow(target) {
    const d = this.sunDir;
    const snap = 160 / this.Q.shadowMap;
    const tx = Math.round(target.x / snap) * snap, tz = Math.round(target.z / snap) * snap;
    this.sun.target.position.set(tx, 0, tz);
    this.sun.position.set(tx + d.x * 250, Math.max(40, d.y * 250), tz + d.z * 250);
    this.sun.target.updateMatrixWorld();
    this.sky.position.set(target.x, 0, target.z);
    this.stars.position.set(target.x, 0, target.z);
  }

  render() {
    // без постобработки (низкое качество) — рисуем сразу на экран, это заметно быстрее
    if (!this.Q.bloom && !this.Q.samples) this.renderer.render(this.activeScene || this.scene, this.activeCamera || this.camera);
    else this.composer.render();
    this.overlay?.(this.renderer); // окошки с экипажем в заезде вдвоём
  }
}
