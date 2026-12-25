// Управление: клавиатура, геймпад, сенсорные кнопки, мышь
import { clamp, damp } from '../core/utils.js';

const KEYMAP = {
  KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down',
  KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
  Space: 'handbrake', ShiftLeft: 'nitro', ShiftRight: 'nitro', KeyH: 'horn', KeyV: 'lookback', KeyF: 'stop',
};
const ACTIONS = {
  KeyC: 'camera', KeyQ: 'turnL', KeyE: 'turnR', KeyX: 'hazard', KeyL: 'lights', KeyK: 'highbeam',
  KeyB: 'seatbelt', KeyP: 'parking', KeyT: 'triangle', Escape: 'pause', KeyR: 'reset', F1: 'help', KeyM: 'map',
  Enter: 'confirm', KeyN: 'night', Digit1: 'cam0', Digit2: 'cam1', Digit3: 'cam2', Digit4: 'cam3', KeyJ: 'music',
};

export class Input {
  constructor() {
    this.held = new Set();
    this.pressed = new Set();
    this.virtual = { steer: 0, throttle: 0, brake: 0, handbrake: false };
    this.steer = 0;
    this.throttle = 0;
    this.brake = 0;
    this.handbrake = false;
    this.nitro = false;
    this.horn = false;
    this.lookback = false;
    this.mouse = { dx: 0, dy: 0, down: false, wheel: 0 };
    this.enabled = true;
    this.padPrev = [];
    this._kd = (e) => this.onKey(e, true);
    this._ku = (e) => this.onKey(e, false);
    this._blur = () => this.held.clear();
    window.addEventListener('keydown', this._kd);
    window.addEventListener('keyup', this._ku);
    window.addEventListener('blur', this._blur);
    const c = document.getElementById('scene');
    this._md = (e) => { if (e.button === 0 || e.button === 2) this.mouse.down = true; };
    this._mu = () => (this.mouse.down = false);
    this._mm = (e) => {
      if (this.mouse.down) {
        this.mouse.dx += e.movementX || 0;
        this.mouse.dy += e.movementY || 0;
      }
    };
    this._wh = (e) => (this.mouse.wheel += Math.sign(e.deltaY));
    c.addEventListener('pointerdown', this._md);
    window.addEventListener('pointerup', this._mu);
    window.addEventListener('pointermove', this._mm);
    c.addEventListener('wheel', this._wh, { passive: true });
    c.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  onKey(e, down) {
    if (!this.enabled) return;
    const t = e.target;
    if (down && (e.code === 'Space' || e.code === 'Enter') && t?.tagName === 'BUTTON') t.blur(); // иначе пробел «нажмёт» кнопку на экране
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
    const k = KEYMAP[e.code];
    if (k) {
      if (down) this.held.add(k);
      else this.held.delete(k);
      e.preventDefault();
    }
    const a = ACTIONS[e.code];
    if (a && down && !e.repeat) {
      this.pressed.add(a);
      e.preventDefault();
    }
  }

  press(action) {
    this.pressed.add(action);
  }

  consume(action) {
    if (this.pressed.has(action)) {
      this.pressed.delete(action);
      return true;
    }
    return false;
  }

  update(dt) {
    const h = this.held;
    let steerT = (h.has('left') ? 1 : 0) - (h.has('right') ? 1 : 0); // +1 = влево
    let thr = h.has('up') ? 1 : 0;
    let brk = h.has('down') ? 1 : 0;
    let hb = h.has('handbrake');
    let horn = h.has('horn');

    // геймпад
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const pad = pads && [...pads].find((p) => p && p.connected);
    let padSteer = null;
    this.pad = null; // геймпад для заезда вдвоём: руль и педали по отдельности
    if (pad) {
      const ax = pad.axes[0] || 0;
      if (Math.abs(ax) > 0.12) padSteer = -ax;
      const rt = pad.buttons[7]?.value || 0, lt = pad.buttons[6]?.value || 0;
      thr = Math.max(thr, rt);
      brk = Math.max(brk, lt);
      this.pad = { steer: padSteer || 0, gas: rt, stop: lt, back: pad.buttons[0]?.pressed ? 1 : 0 };
      if (pad.buttons[0]?.pressed) hb = true;
      if (pad.buttons[2]?.pressed) horn = true;
      const map = { 3: 'camera', 4: 'turnL', 5: 'turnR', 1: 'lights', 9: 'pause', 8: 'hazard', 12: 'seatbelt', 13: 'parking', 14: 'triangle', 15: 'highbeam' };
      for (const [i, a] of Object.entries(map)) {
        const p = !!pad.buttons[i]?.pressed;
        if (p && !this.padPrev[i]) this.pressed.add(a);
        this.padPrev[i] = p;
      }
    }
    // сенсор
    const v = this.virtual;
    if (v.steer) padSteer = v.steer;
    thr = Math.max(thr, v.throttle);
    brk = Math.max(brk, v.brake);
    hb = hb || v.handbrake;
    horn = horn || v.horn;

    if (padSteer !== null) this.steer = damp(this.steer, padSteer, 14, dt);
    else {
      // плавный руль с клавиатуры: быстрее возвращается в центр
      const rate = steerT === 0 ? 6 : Math.sign(steerT) !== Math.sign(this.steer) && this.steer !== 0 ? 9 : 3.2;
      this.steer = clamp(damp(this.steer, steerT, rate, dt), -1, 1);
    }
    this.throttle = damp(this.throttle, thr, 10, dt);
    this.brake = damp(this.brake, brk, 14, dt);
    this.handbrake = hb;
    this.nitro = h.has('nitro') || !!v.nitro || !!pad?.buttons[1]?.pressed;
    this.horn = horn;
    this.lookback = h.has('lookback');
  }

  endFrame() {
    this.pressed.clear();
    this.mouse.dx = this.mouse.dy = 0;
    this.mouse.wheel = 0;
  }

  dispose() {
    window.removeEventListener('keydown', this._kd);
    window.removeEventListener('keyup', this._ku);
    window.removeEventListener('blur', this._blur);
    window.removeEventListener('pointerup', this._mu);
    window.removeEventListener('pointermove', this._mm);
  }
}
