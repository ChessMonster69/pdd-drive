// Игровой интерфейс поверх 3D: спидометр, мини-карта, задание, нарушения
import { el, esc, formatTime, clamp } from '../core/utils.js';
import { CAMERA_NAMES, CAMERA_MODES } from './camera.js';

const ICONS = {
  left: '<svg viewBox="0 0 24 24"><path d="M10 5 3 12l7 7v-4h11V9H10z"/></svg>',
  right: '<svg viewBox="0 0 24 24"><path d="m14 5 7 7-7 7v-4H3V9h11z"/></svg>',
  hazard: '<svg viewBox="0 0 24 24"><path d="M12 3 2 20h20L12 3zm0 4.5 6.5 11h-13L12 7.5z"/></svg>',
  low: '<svg viewBox="0 0 24 24"><path d="M10 6C6 6 3 8.7 3 12s3 6 7 6V6zm2 1h9v2h-9zm0 4h9v2h-9zm0 4h9v2h-9z"/></svg>',
  high: '<svg viewBox="0 0 24 24"><path d="M10 6C6 6 3 8.7 3 12s3 6 7 6V6zm2 0h9v2h-9zm0 5h9v2h-9zm0 5h9v2h-9z"/></svg>',
  belt: '<svg viewBox="0 0 24 24"><circle cx="12" cy="4.5" r="2.5"/><path d="M8 8h8l1 7h-3l-1 6h-2l-1-6H7zM7.5 9l9 9-1.4 1.4-9-9z"/></svg>',
  park: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path d="M9.5 7h3.5a3 3 0 0 1 0 6h-1.5v4h-2zm2 2v2h1.5a1 1 0 0 0 0-2z"/></svg>',
  horn: '<svg viewBox="0 0 24 24"><path d="M3 9v6h4l7 4V5L7 9H3zm13-1.5v9a5 5 0 0 0 0-9zm0-4v2a7 7 0 0 1 0 13v2a9 9 0 0 0 0-17z"/></svg>',
  triangle: '<svg viewBox="0 0 24 24"><path d="M12 2 1 21h22L12 2zm0 5 6.5 11.5h-13L12 7zm-3 13h6v2.5H9z"/></svg>',
  reset: '<svg viewBox="0 0 24 24"><path d="M12 5V1L6 6l6 5V7.5a5.5 5.5 0 1 1-5.5 5.5H4a8 8 0 1 0 8-8z"/></svg>',
};

// Кнопки управления: действие, значок, подпись, клавиша. Большие — поворотники и аварийка
const KEYS = [
  ['turnL', 'left', 'Налево', 'Q', 'big'], ['hazard', 'hazard', 'Аварийка', 'X', 'big'], ['turnR', 'right', 'Направо', 'E', 'big'],
  ['lights', 'low', 'Фары', 'L'], ['highbeam', 'high', 'Дальний', 'K'], ['seatbelt', 'belt', 'Ремень', 'B'], ['parking', 'park', 'Ручник', 'P'],
  ['horn', 'horn', 'Сигнал', 'H'], ['triangle', 'triangle', 'Знак', 'T'], ['reset', 'reset', 'На дорогу', 'R'],
];

export class Minimap {
  constructor(canvas, map) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.map = map;
    this.k = 1;
    this.prerender();
  }

  prerender() {
    const b = this.map.bounds, k = this.k;
    const w = Math.ceil((b.maxX - b.minX) * k), h = Math.ceil((b.maxZ - b.minZ) * k);
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d');
    const X = (x) => (x - b.minX) * k, Z = (z) => (z - b.minZ) * k;
    g.fillStyle = '#d9dcd4';
    g.fillRect(0, 0, w, h);
    const poly = (flat, fill) => {
      g.beginPath();
      for (let i = 0; i < flat.length; i += 2) (i ? g.lineTo : g.moveTo).call(g, X(flat[i]), Z(flat[i + 1]));
      g.closePath();
      g.fillStyle = fill;
      g.fill();
    };
    for (const a of this.map.data.areas) poly(a.p, a.k === 'water' ? '#8fb9d3' : a.k === 'parking' ? '#c5c8c3' : '#b4cfa0');
    for (const bd of this.map.data.buildings) poly(bd.p, '#bdb6aa');
    g.lineCap = 'round';
    g.lineJoin = 'round';
    const roads = [...this.map.edges].sort((a, b) => a.rank - b.rank);
    for (const pass of [0, 1]) {
      for (const e of roads) {
        g.beginPath();
        e.pts.forEach((p, i) => (i ? g.lineTo(X(p[0]), Z(p[1])) : g.moveTo(X(p[0]), Z(p[1]))));
        if (pass === 0) {
          g.strokeStyle = '#8d8a82';
          g.lineWidth = (e.w + 3) * k;
        } else {
          g.strokeStyle = e.minor ? '#f7f6f1' : e.rank >= 4 ? '#ffd34d' : '#ffffff';
          g.lineWidth = Math.max(2, e.w * k);
        }
        g.stroke();
      }
    }
    this.off = c;
  }

  draw(player, route, target, cars, zoom = 1.6) {
    const g = this.ctx, cw = this.canvas.width, ch = this.canvas.height;
    const b = this.map.bounds, k = this.k * zoom;
    g.clearRect(0, 0, cw, ch);
    g.save();
    g.beginPath();
    g.rect(0, 0, cw, ch);
    g.clip();
    g.fillStyle = '#d9dcd4';
    g.fillRect(0, 0, cw, ch);
    g.translate(cw / 2, ch * 0.6);
    const h = player.heading;
    const th = -Math.PI / 2 - Math.atan2(Math.cos(h), Math.sin(h));
    g.rotate(th);
    g.scale(zoom, zoom);
    g.translate(-(player.x - b.minX) * this.k, -(player.z - b.minZ) * this.k);
    g.drawImage(this.off, 0, 0);
    const X = (x) => (x - b.minX) * this.k, Z = (z) => (z - b.minZ) * this.k;
    if (route && route.length > 1) {
      g.strokeStyle = '#1f6fc4';
      g.lineWidth = 5 / zoom * 1.4;
      g.lineCap = 'round';
      g.lineJoin = 'round';
      g.beginPath();
      route.forEach((p, i) => (i ? g.lineTo(X(p[0]), Z(p[1])) : g.moveTo(X(p[0]), Z(p[1]))));
      g.stroke();
    }
    if (cars) {
      g.fillStyle = '#5c6167';
      for (const c of cars) {
        g.beginPath();
        g.arc(X(c.x), Z(c.z), 2.6 / zoom * 1.5, 0, Math.PI * 2);
        g.fill();
      }
    }
    if (target) {
      g.fillStyle = target.last ? '#d5261c' : '#1f6fc4';
      g.strokeStyle = '#0d1116';
      g.lineWidth = 2 / zoom;
      g.beginPath();
      g.arc(X(target.x), Z(target.z), 7 / zoom * 1.4, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    }
    g.restore();
    // игрок
    g.save();
    g.translate(cw / 2, ch * 0.6);
    g.fillStyle = '#d5261c';
    g.strokeStyle = '#fff';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(0, -11);
    g.lineTo(8, 9);
    g.lineTo(0, 4);
    g.lineTo(-8, 9);
    g.closePath();
    g.fill();
    g.stroke();
    g.restore();
    // указатель на цель за краем
    if (target) {
      const dx = target.x - player.x, dz = target.z - player.z;
      const ang = Math.atan2(dz, dx) + th;
      const dist = Math.hypot(dx, dz) * zoom * this.k;
      if (dist > cw * 0.42) {
        const r = cw / 2 - 10;
        g.save();
        g.translate(cw / 2 + Math.cos(ang) * r, ch / 2 + Math.sin(ang) * r);
        g.rotate(ang);
        g.fillStyle = target.last ? '#d5261c' : '#1f6fc4';
        g.beginPath();
        g.moveTo(8, 0);
        g.lineTo(-6, -6);
        g.lineTo(-6, 6);
        g.closePath();
        g.fill();
        g.restore();
      }
    }
    // север
    g.save();
    const na = th - Math.PI / 2;
    g.translate(cw / 2 + Math.cos(na) * (cw / 2 - 13), ch / 2 + Math.sin(na) * (cw / 2 - 13));
    g.fillStyle = '#ff5a6a';
    g.font = 'bold 12px "Manrope Variable", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('С', 0, 0);
    g.restore();
  }
}

export class Hud {
  constructor(root, { map, mode, mission, input, onPause, onCamera, carMax = 240 }) {
    this.root = root;
    this.input = input;
    this.carMax = Math.max(160, Math.ceil(carMax / 20) * 20);
    root.innerHTML = '';
    const isTouch = matchMedia('(pointer: coarse)').matches;
    this.el = el(`
      <div class="hud">
        <div class="hud-tl glass">
          <div class="hud-mission-title"></div>
          <div class="hud-mission-goal"></div>
          <div class="hud-progress"><div></div></div>
          <div class="hud-stats"><span class="hud-score"></span><span class="hud-time"></span><span class="hud-dist"></span></div>
        </div>
        <div class="hud-top">
          <div class="hud-street glass"><span class="hud-street-name">—</span></div>
          <div class="hud-limit"><span>60</span></div>
        </div>
        <div class="hud-tr rh-tools">${CAMERA_MODES.map((m, i) => `<button data-cam="${i}"><kbd>${i + 1}</kbd>${CAMERA_NAMES[m]}</button>`).join('')}${mission ? '' : '<button data-p="night" class="hud-time-btn"><kbd>N</kbd>Время</button>'}<button data-menu>Меню</button></div>
        <div class="hud-violations"></div>
        <div class="hud-flash"></div>
        <div class="hud-prompt glass"></div>
        <div class="hud-bl"><canvas class="hud-minimap" width="220" height="220"></canvas></div>
        <div class="hud-br">
          <div class="speedo">
            <svg viewBox="0 0 200 200" class="speedo-svg">
              <circle cx="100" cy="100" r="86" class="speedo-bg"/>
              <circle cx="100" cy="100" r="78" class="speedo-track"/>
              <circle cx="100" cy="100" r="78" class="speedo-fill"/>
              <circle cx="100" cy="100" r="66" class="speedo-rpm-track"/>
              <circle cx="100" cy="100" r="66" class="speedo-rpm"/>
              <g class="speedo-ticks"></g>
              <line x1="100" y1="12" x2="100" y2="30" class="speedo-limit-mark"/>
            </svg>
            <div class="speedo-num">0</div>
            <div class="speedo-unit">км/ч</div>
            <div class="speedo-gear">1</div>
          </div>
        </div>
        <div class="ctl">${KEYS.map(([act, ico, name, key, big]) => `<button data-p="${act}" class="${big || ''}" title="${name} — клавиша ${key}">${ICONS[ico]}<span>${name}</span><kbd>${key}</kbd></button>`).join('')}</div>
        <div class="hud-hint"><kbd>W</kbd> газ <kbd>S</kbd> тормоз <kbd>A</kbd> <kbd>D</kbd> руль <kbd>Пробел</kbd> занос. Кнопки ниже можно нажимать мышкой</div>
        ${isTouch ? `<div class="touch">
          <div class="touch-left"><button data-t="left">${ICONS.left}</button><button data-t="right">${ICONS.right}</button></div>
          <div class="touch-right"><button data-t="brake" class="pedal brake">Тормоз</button><button data-t="gas" class="pedal gas">Газ</button></div>
        </div>` : ''}
      </div>`);
    root.appendChild(this.el);
    const q = (s) => this.el.querySelector(s);
    this.$ = {
      tl: q('.hud-tl'), title: q('.hud-mission-title'), goal: q('.hud-mission-goal'), prog: q('.hud-progress > div'),
      score: q('.hud-score'), time: q('.hud-time'), dist: q('.hud-dist'),
      street: q('.hud-street-name'), limit: q('.hud-limit'), limitNum: q('.hud-limit span'),
      viol: q('.hud-violations'), flash: q('.hud-flash'), prompt: q('.hud-prompt'),
      num: q('.speedo-num'), gear: q('.speedo-gear'), fill: q('.speedo-fill'), rpm: q('.speedo-rpm'), mark: q('.speedo-limit-mark'),
      hint: q('.hud-hint'), keys: Object.fromEntries(KEYS.map(([act]) => [act, q(`.ctl [data-p="${act}"]`)])),
    };
    // шкала
    const ticks = q('.speedo-ticks');
    const step = this.carMax > 240 ? 40 : 20;
    let svg = '';
    for (let v = 0; v <= this.carMax; v += step) {
      const a = (135 + (v / this.carMax) * 270) * (Math.PI / 180);
      const x1 = 100 + Math.cos(a) * 86, y1 = 100 + Math.sin(a) * 86;
      const x2 = 100 + Math.cos(a) * 92, y2 = 100 + Math.sin(a) * 92;
      svg += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
    }
    ticks.innerHTML = svg;
    this.C1 = 2 * Math.PI * 78;
    this.C2 = 2 * Math.PI * 66;
    for (const [c, C] of [[this.$.fill, this.C1], [this.$.rpm, this.C2]]) {
      c.style.strokeDasharray = `0 ${C}`;
    }
    q('.speedo-track').style.strokeDasharray = `${this.C1 * 0.75} ${this.C1}`;
    q('.speedo-rpm-track').style.strokeDasharray = `${this.C2 * 0.75} ${this.C2}`;

    q('[data-menu]').onclick = () => onPause?.();
    // мышь и палец: срабатывает сразу при нажатии и не забирает клавиатуру у игры
    for (const b of this.el.querySelectorAll('[data-p], [data-cam]')) {
      b.tabIndex = -1;
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        if (b.dataset.p === 'horn') {
          b.setPointerCapture(e.pointerId);
          input.virtual.horn = true;
        } else input.press(b.dataset.p || 'cam' + b.dataset.cam);
      });
    }
    for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) this.$.keys.horn.addEventListener(ev, () => (input.virtual.horn = false));
    if (mission && !mission.spec.require?.triangle) this.$.keys.triangle.hidden = true;
    this.minimap = new Minimap(q('.hud-minimap'), map);
    this.mode = mode;
    if (!mission) {
      this.$.title.textContent = 'Свободная езда';
      this.$.goal.textContent = map.name;
      q('.hud-progress').style.display = 'none';
    } else {
      this.$.title.textContent = mission.spec.title;
      this.$.goal.textContent = mission.spec.goals?.[0] || '';
    }
    if (isTouch) this.bindTouch();
    setTimeout(() => this.$.hint.classList.add('fade'), 9000);
    this.lastText = {};
  }

  bindTouch() {
    const v = this.input.virtual;
    for (const b of this.el.querySelectorAll('[data-t]')) {
      const t = b.dataset.t;
      const set = (on) => {
        if (t === 'left') v.steer = on ? 1 : 0;
        if (t === 'right') v.steer = on ? -1 : 0;
        if (t === 'gas') v.throttle = on ? 1 : 0;
        if (t === 'brake') v.brake = on ? 1 : 0;
        b.classList.toggle('on', on);
      };
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); b.setPointerCapture(e.pointerId); set(true); });
      b.addEventListener('pointerup', () => set(false));
      b.addEventListener('pointercancel', () => set(false));
    }
  }

  text(key, node, value) {
    if (this.lastText[key] !== value) {
      this.lastText[key] = value;
      node.textContent = value;
    }
  }

  setCamera(mode) {
    this.el.querySelectorAll('[data-cam]').forEach((b) => b.classList.toggle('on', CAMERA_MODES[b.dataset.cam] === mode));
  }

  update(s) {
    const $ = this.$;
    const kmh = Math.round(s.kmh);
    this.text('kmh', $.num, String(kmh));
    this.text('gear', $.gear, String(s.gear));
    const f = clamp(s.kmh / this.carMax, 0, 1) * 0.75;
    $.fill.style.strokeDasharray = `${this.C1 * f} ${this.C1}`;
    const r = clamp(s.rpm / 7000, 0, 1) * 0.75;
    $.rpm.style.strokeDasharray = `${this.C2 * r} ${this.C2}`;
    const la = 135 + (clamp(s.limit / this.carMax, 0, 1)) * 270;
    $.mark.setAttribute('transform', `rotate(${la + 90} 100 100)`);
    $.num.classList.toggle('over', s.warn);
    this.text('limit', $.limitNum, String(s.limit));
    $.limit.classList.toggle('warn', s.warn);
    this.text('street', $.street, s.street || 'Без названия');
    const c = s.ctl;
    const on = (act, v, cls = 'on') => $.keys[act].classList.toggle(cls, !!v);
    on('turnL', (c.turnL || c.hazard) && s.blink);
    on('turnR', (c.turnR || c.hazard) && s.blink);
    on('turnL', c.turnL, 'set');
    on('turnR', c.turnR, 'set');
    on('hazard', c.hazard);
    on('lights', c.lights >= 1);
    on('highbeam', c.lights === 2);
    on('seatbelt', c.seatbelt);
    on('seatbelt', !c.seatbelt, 'need');
    on('parking', c.parkingBrake);
    on('horn', this.input.horn);
    if (s.mission) {
      const m = s.mission;
      $.prog.style.width = `${(m.progress * 100).toFixed(1)}%`;
      this.text('score', $.score, `${Math.round(m.score)} баллов`);
      this.text('time', $.time, formatTime(m.time));
      this.text('dist', $.dist, m.distToTarget > 0 ? `${Math.round(m.distToTarget)} м` : '');
      this.setPrompt(m.prompt);
    } else if (s.free) {
      this.text('score', $.score, `+${s.free.coins} монет`);
      this.text('time', $.time, formatTime(s.free.time));
      this.text('dist', $.dist, `${(s.free.dist / 1000).toFixed(1)} км`);
    }
  }

  setPrompt(t) {
    if (this.lastPrompt === t) return;
    this.lastPrompt = t;
    this.$.prompt.textContent = t || '';
    this.$.prompt.classList.toggle('show', !!t);
  }

  flash(text, kind = 'info', dur = 2.2) {
    const f = el(`<div class="flash ${kind}">${esc(text)}</div>`);
    this.$.flash.appendChild(f);
    setTimeout(() => f.classList.add('out'), dur * 1000);
    setTimeout(() => f.remove(), dur * 1000 + 600);
  }

  violation(v) {
    const card = el(`<div class="viol">
      <div class="viol-pen">−${v.p}</div>
      <div class="viol-body"><div class="viol-title">${esc(v.t)}</div><div class="viol-clause">${esc(v.c)}${v.detail ? ' · ' + esc(v.detail) : ''}</div></div>
    </div>`);
    this.$.viol.prepend(card);
    while (this.$.viol.children.length > 4) this.$.viol.lastChild.remove();
    setTimeout(() => card.classList.add('out'), 5500);
    setTimeout(() => card.remove(), 6200);
  }

  dispose() {
    this.input.virtual.horn = false;
    this.root.innerHTML = '';
  }
}
