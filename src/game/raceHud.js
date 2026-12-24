// Экран гонки: таблица мест, приборы, светофор старта, навигатор
import { esc, clamp } from '../core/utils.js';
import { flagIcon } from '../data/flags.js';
import { CAMERA_MODES, CAMERA_NAMES } from './camera.js';

export const lapTime = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, '0')}`;
const REV = 16; // делений тахометра
const MW = 340, MH = 250;

export class RaceHud {
  // on: { camera(mode), menu(), nitro(bool) }
  constructor(root, level, free, on) {
    this.level = level;
    this.free = free;
    root.innerHTML = `<div class="rh"><div class="rh-shade"></div><div class="rh-lines"></div>
      <div class="rh-intro" hidden></div><div class="rh-track"></div><div class="rh-draft">Воздушный мешок</div>
      <div class="rh-tower"><div class="rh-head"><b class="rh-lap"></b><span class="rh-time"></span></div><div class="rh-rows"></div><div class="rh-best"></div></div>
      <div class="rh-tools">${CAMERA_MODES.map((m, i) => `<button data-cam="${m}"><kbd>${i + 1}</kbd>${CAMERA_NAMES[m]}</button>`).join('')}<button data-menu>Меню</button></div>
      <canvas class="rh-map" width="${MW}" height="${MH}"></canvas>
      <div class="rh-dash">
        <div class="rh-rev">${'<i></i>'.repeat(REV)}</div>
        <div class="rh-speed"><span class="rh-gear">1</span><b>0</b><small>км/ч</small></div>
        <button class="rh-nitro"><i></i><span>Нитро</span><kbd>Shift</kbd></button>
      </div>
      <div class="rh-lights" hidden><i></i><i></i><i></i></div>
      <div class="race-big"></div><div class="race-flash" hidden></div><div class="rh-wrong" hidden>Разворот!</div>
      <div class="race-board" hidden></div>
      <div class="rh-keys"><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> езда <kbd>Shift</kbd> нитро <kbd>Пробел</kbd> занос <kbd>1</kbd>–<kbd>4</kbd> камера <kbd>M</kbd> вся карта <kbd>J</kbd> музыка <kbd>R</kbd> на трассу</div>
    </div>`;
    const q = (s) => root.querySelector(s);
    this.$ = { lap: q('.rh-lap'), time: q('.rh-time'), rows: q('.rh-rows'), best: q('.rh-best'), rev: [...root.querySelectorAll('.rh-rev i')], gear: q('.rh-gear'), kmh: q('.rh-speed b'), nitro: q('.rh-nitro'), fill: q('.rh-nitro i'), lights: q('.rh-lights'), big: q('.race-big'), flash: q('.race-flash'), wrong: q('.rh-wrong'), keys: q('.rh-keys'), box: q('.rh'), intro: q('.rh-intro'), track: q('.rh-track') };
    this.board = q('.race-board');
    root.querySelectorAll('[data-cam]').forEach((b) => (b.onclick = () => { on.camera(b.dataset.cam); b.blur(); }));
    q('[data-menu]').onclick = (e) => { on.menu(); e.target.blur(); };
    this.$.nitro.onpointerdown = () => on.nitro(true);
    this.$.nitro.onpointerup = this.$.nitro.onpointerleave = () => on.nitro(false);
    this.cams = [...root.querySelectorAll('[data-cam]')];
    this.map = q('.rh-map').getContext('2d');
    this.whole = false;
    this.zoom = 1.1;
    this.wait = 0;
    this.route = path(level.outline(), true);
    this.streets = (level.streets?.() || []).map((s) => path(s, false));
    const xs = level.pts.map((p) => p.x), zs = level.pts.map((p) => p.z);
    this.box = { x: (Math.min(...xs) + Math.max(...xs)) / 2, z: (Math.min(...zs) + Math.max(...zs)) / 2, k: Math.min((MW - 40) / (Math.max(...xs) - Math.min(...xs)), (MH - 40) / (Math.max(...zs) - Math.min(...zs))) };
    this.hintTimer = setTimeout(() => this.$.keys.classList.add('out'), 12000);
  }

  camera(mode) {
    this.cams.forEach((b) => b.classList.toggle('on', b.dataset.cam === mode));
  }

  big(text, small = false) {
    this.$.big.textContent = text;
    this.$.big.classList.toggle('small', small);
  }

  // заставка перед стартом; null — убрать
  intro(map, laps, time) {
    this.$.box.classList.toggle('cine', !!map);
    this.$.intro.hidden = !map;
    if (map) this.$.intro.innerHTML = `<b>${esc(map.name)}</b><span>${esc(map.note)}</span><em>${{ dawn: 'Рассвет', day: 'День', sunset: 'Закат', night: 'Ночь' }[time]} · кругов: ${laps} · ${(this.level.length / 1000).toFixed(1)} км</em>`;
  }

  // какая музыка играет
  track(t) {
    const n = this.$.track;
    n.innerHTML = `<b>${esc(t.name)}</b>${esc(t.by)} <kbd>J</kbd> другая`;
    n.classList.add('on');
    clearTimeout(this.trackT);
    this.trackT = setTimeout(() => n.classList.remove('on'), 6000);
  }

  // светофор: 0 — погашен, 1 — красный, 2 — красный и жёлтый, 3 — зелёный
  lights(n) {
    this.$.lights.hidden = !n;
    this.$.lights.dataset.n = n;
  }

  flash(text, ms = 2600) {
    this.$.flash.textContent = text;
    this.$.flash.hidden = false;
    clearTimeout(this.flashT);
    this.flashT = setTimeout(() => (this.$.flash.hidden = true), ms);
  }

  // cars — в порядке мест
  update(dt, { me, list, laps, runner, throttle }) {
    const $ = this.$, v = runner.veh;
    $.kmh.textContent = Math.round(v.kmh);
    $.gear.textContent = v.gear;
    const lit = clamp((v.rpm - 900) / 6000, 0, 1) * REV;
    $.rev.forEach((b, i) => b.classList.toggle('on', i < lit));
    const active = runner.nitro > 0;
    $.box.classList.toggle('boost', active);
    $.box.classList.toggle('draft', v.draft > 0.35);
    $.fill.style.transform = `scaleX(${active ? clamp(runner.nitro / 2.2, 0, 1) : runner.charge})`;
    $.nitro.classList.toggle('ready', !active && runner.charge >= 1);
    $.nitro.classList.toggle('active', active);
    $.time.textContent = this.free ? '' : lapTime(runner.finish ? runner.finish.time : runner.time);
    this.wait -= dt;
    if (this.wait <= 0) {
      this.wait = 0.2;
      $.lap.textContent = this.free ? this.level.name : `Круг ${runner.lap}/${laps}`;
      const lead = way(list[0]);
      $.rows.innerHTML = list.length < 2 ? '' : list.map((c, i) => {
        const gap = this.free ? '' : c.result ? 'финиш' : i ? `+${Math.max(0, (lead - way(c)) / Math.max(18, Math.abs(c.shown.speed))).toFixed(1)}` : '';
        return `<div class="${c === me ? 'mine' : ''}"><b style="background:${c.tint}">${this.free ? '' : i + 1}</b>${flagIcon(c.flag)}<span>${esc(c.name)}</span><em>${gap}</em></div>`;
      }).join('');
      $.best.textContent = this.free ? '' : runner.best === null ? '' : `Лучший круг ${lapTime(runner.best)}`;
      // едем против движения
      const p = this.level.pts[runner.hint];
      $.wrong.hidden = this.free || !!runner.finish || v.speed < 4 || v.fx * p.dx + v.fz * p.dz > -0.4;
    }
    this.drawMap(dt, me, list, v);
  }

  drawMap(dt, me, list, v) {
    const c = this.map;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, MW, MH);
    let k, turn;
    if (this.whole) {
      k = this.box.k;
      turn = 0;
      c.translate(MW / 2, MH / 2);
      c.scale(k, k);
      c.translate(-this.box.x, -this.box.z);
    } else {
      // навигатор: дорога всегда смотрит вверх, на скорости обзор шире
      this.zoom += (clamp(1.35 - Math.abs(v.speed) * 0.011, 0.6, 1.35) - this.zoom) * Math.min(1, dt * 2);
      k = this.zoom;
      turn = v.heading + Math.PI;
      c.translate(MW / 2, MH * 0.74);
      c.scale(k, k);
      c.rotate(turn);
      c.translate(-v.x, -v.z);
    }
    c.lineJoin = c.lineCap = 'round';
    const line = (p, w, style) => { c.lineWidth = w; c.strokeStyle = style; c.stroke(p); };
    const thin = this.whole ? 1.6 / k : 0;
    for (const s of this.streets) line(s, 13 + thin * 2, 'rgba(24,26,29,0.75)');
    for (const s of this.streets) line(s, 8, this.free ? '#f1efe8' : '#8b9096');
    const w = Math.max(15, 5 / k);
    line(this.route, w + 9 / k, '#181a1d');
    line(this.route, w, this.free && this.streets.length ? '#f1efe8' : '#ffc400');
    const s = this.level.at(0);
    c.save();
    c.translate(s.x, s.z);
    c.rotate(-s.heading);
    c.fillStyle = '#fff';
    c.fillRect(-w * 0.75, -2.5 / k, w * 1.5, 5 / k);
    c.restore();
    for (const q of [...list.filter((x) => x !== me), me]) {
      const p = q === me ? v : q.shown, r = (q === me ? 11 : 8) / k;
      c.save();
      c.translate(p.x, p.z);
      c.rotate(-p.heading);
      c.beginPath();
      c.moveTo(0, r * 1.25);
      c.lineTo(r * 0.85, -r * 0.8);
      c.lineTo(0, -r * 0.35);
      c.lineTo(-r * 0.85, -r * 0.8);
      c.closePath();
      c.lineWidth = 4 / k;
      c.strokeStyle = q === me ? '#fff' : '#181a1d';
      c.stroke();
      c.fillStyle = q === me ? '#d5261c' : q.tint;
      c.fill();
      c.restore();
    }
  }

  dispose() {
    clearTimeout(this.flashT);
    clearTimeout(this.trackT);
    clearTimeout(this.hintTimer);
  }
}

const way = (c) => (c.runner ? c.runner.progress : c.net.progress);

function path(pts, closed) {
  const p = new Path2D();
  pts.forEach((q, i) => p[i ? 'lineTo' : 'moveTo'](q.x, q.z));
  if (closed) p.closePath();
  return p;
}
