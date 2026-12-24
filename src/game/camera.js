// Камеры: от третьего лица, из салона (от первого лица), сверху
import * as THREE from 'three';
import { clamp, damp, wrapAngle } from '../core/utils.js';

export const CAMERA_MODES = ['chase', 'fpv', 'hood', 'top']; // по клавишам 1, 2, 3, 4
export const CAMERA_NAMES = { chase: 'Сзади', fpv: 'Из салона', hood: 'С капота', top: 'Сверху' };

export class CameraRig {
  constructor(camera) {
    this.cam = camera;
    this.mode = 'chase';
    this.pos = new THREE.Vector3();
    this.look = new THREE.Vector3();
    this.yaw = 0;
    this.lookYaw = 0;
    this.lookPitch = 0;
    this.topZoom = 70;
    this.topRotate = true;
    this.first = true;
    this.shake = 0;
  }

  setMode(m) {
    this.mode = m;
    this.first = true;
    this.lookYaw = 0;
    this.lookPitch = 0;
  }

  next() {
    const i = CAMERA_MODES.indexOf(this.mode);
    this.setMode(CAMERA_MODES[(i + 1) % CAMERA_MODES.length]);
    return this.mode;
  }

  update(dt, car, vis, input) {
    const cam = this.cam;
    const h = car.heading + (input?.lookback ? Math.PI : 0);
    const fx = Math.sin(h), fz = Math.cos(h);
    const spd = Math.abs(car.speed);

    if (input?.mouse.down) {
      this.lookYaw = clamp(this.lookYaw - input.mouse.dx * 0.005, -2.6, 2.6);
      this.lookPitch = clamp(this.lookPitch - input.mouse.dy * 0.003, -0.6, 0.5);
    } else {
      this.lookYaw = damp(this.lookYaw, 0, 3, dt);
      this.lookPitch = damp(this.lookPitch, 0, 3, dt);
    }
    if (input?.mouse.wheel && this.mode === 'top') this.topZoom = clamp(this.topZoom + input.mouse.wheel * 8, 25, 180);
    this.shake = Math.max((car.boost || 0) * 0.12, this.shake - dt * 2);
    const sh = this.shake * 0.25;
    const jitter = () => (Math.random() - 0.5) * sh;

    if (this.mode === 'chase') {
      const dist = 5.6 + Math.min(1.8, spd * 0.03) + car.dims.L * 0.35;
      const height = 2.3 + car.dims.H * 0.5 + spd * 0.01;
      const yaw = h + this.lookYaw;
      if (this.first) this.yaw = yaw;
      this.yaw += wrapAngle(yaw - this.yaw) * (1 - Math.exp(-6 * dt));
      const tx = car.x - Math.sin(this.yaw) * dist;
      const tz = car.z - Math.cos(this.yaw) * dist;
      const target = new THREE.Vector3(tx, height + this.lookPitch * -6, tz);
      if (this.first) this.pos.copy(target);
      this.pos.lerp(target, 1 - Math.exp(-(10 + spd * 0.35) * dt)); // на скорости не отстаём
      cam.position.set(this.pos.x + jitter(), this.pos.y + jitter(), this.pos.z + jitter());
      this.look.set(car.x + fx * 3, 1.1 + car.dims.H * 0.3, car.z + fz * 3);
      cam.lookAt(this.look);
      cam.fov = damp(cam.fov, 58 + Math.min(20, spd * 0.24) + (car.boost || 0) * 9, 4, dt);
      cam.near = 0.2;
    } else if (this.mode === 'fpv') {
      // точка глаз водителя в системе машины
      const e = vis.eye;
      const ch = car.heading;
      const cfx = Math.sin(ch), cfz = Math.cos(ch);
      const crx = -cfz, crz = cfx;
      // eye.x > 0 — левая сторона (влево = -right)
      const wx = car.x - crx * e.x + cfx * e.z;
      const wz = car.z - crz * e.x + cfz * e.z;
      cam.position.set(wx + jitter() * 0.3, e.y + (vis.body.position.y || 0) + jitter() * 0.3, wz);
      const yaw = h + this.lookYaw;
      const pitch = this.lookPitch - 0.06 + car.pitch;
      this.look.set(wx + Math.sin(yaw) * Math.cos(pitch) * 10, e.y + Math.sin(pitch) * 10, wz + Math.cos(yaw) * Math.cos(pitch) * 10);
      cam.lookAt(this.look);
      cam.rotateZ(-car.roll * 0.6);
      cam.fov = damp(cam.fov, 70 + Math.min(12, spd * 0.14) + (car.boost || 0) * 8, 4, dt);
      cam.near = 0.05;
    } else if (this.mode === 'hood') {
      const s = vis.shape, z = s ? s.hoodZ : car.dims.L * 0.3, y = (s ? s.hoodY : car.dims.H * 0.6) + 0.42;
      const px = car.x + Math.sin(car.heading) * z, pz = car.z + Math.cos(car.heading) * z, yaw = h + this.lookYaw;
      cam.position.set(px + jitter() * 0.4, y + jitter() * 0.4, pz);
      this.look.set(px + Math.sin(yaw) * 10, y - 0.75 + this.lookPitch * 8, pz + Math.cos(yaw) * 10);
      cam.lookAt(this.look);
      cam.rotateZ(-car.roll * 0.6);
      cam.fov = damp(cam.fov, 68 + Math.min(14, spd * 0.16) + (car.boost || 0) * 8, 4, dt);
      cam.near = 0.05;
    } else {
      // сверху
      // узкий угол обзора и высокая камера — дома меньше «заваливаются» к краям экрана
      const z = (this.topZoom + spd * 0.4) * 1.6;
      const yaw = this.topRotate ? car.heading : Math.PI;
      if (this.first) this.yaw = yaw;
      this.yaw += wrapAngle(yaw - this.yaw) * (1 - Math.exp(-3 * dt));
      const ahead = 6 + spd * 0.6;
      const tx = car.x + fx * ahead, tz = car.z + fz * ahead;
      const target = new THREE.Vector3(tx - Math.sin(this.yaw) * z * 0.18, z, tz - Math.cos(this.yaw) * z * 0.18);
      if (this.first) this.pos.copy(target);
      this.pos.lerp(target, 1 - Math.exp(-5 * dt));
      cam.position.copy(this.pos);
      this.look.set(tx, 0, tz);
      cam.up.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
      cam.lookAt(this.look);
      cam.up.set(0, 1, 0);
      cam.fov = damp(cam.fov, 29, 4, dt);
      cam.near = 2;
    }
    cam.updateProjectionMatrix();
    vis.setInteriorView(this.mode === 'fpv');
    this.first = false;
  }
}
