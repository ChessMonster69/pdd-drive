// Экран заезда вдвоём: слева окошки экипажа, сверху — путь по мосту и обвал, внизу скорость
import { esc, clamp } from '../core/utils.js';
import { flagIcon } from '../data/flags.js';
import { lapTime } from './raceHud.js';
import { PEDALS } from './cockpit.js';

export class DuoHud {
  // on: { menu(), touch(имя, нажато) }; crew: { wheel, pedals } — имена; role — моё место
  constructor(root, level, crew, role, on) {
    this.level = level;
    const you = '<em>вы</em>';
    root.innerHTML = `<div class="rh dh"><div class="rh-shade"></div><div class="rh-intro" hidden></div><div class="rh-track"></div>
      <div class="dh-side">
        <div class="dh-cam ${role === 'wheel' ? 'mine' : ''}"><div class="dh-view"></div><div class="dh-bar"><b>Руль</b><span>${esc(crew.wheel)}</span>${role === 'wheel' ? you : ''}
          <div class="dh-keys"><button data-t="left"><kbd>A</kbd></button><button data-t="right"><kbd>D</kbd></button></div></div></div>
        <div class="dh-cam ${role === 'pedals' ? 'mine' : ''}"><div class="dh-view"></div><div class="dh-bar"><b>Педали</b><span>${esc(crew.pedals)}</span>${role === 'pedals' ? you : ''}
          <div class="dh-keys">${PEDALS.map(([id, key, name, c]) => `<button data-t="${id}" style="--c:${c}" title="${name}"><kbd>${key}</kbd>${name}</button>`).join('')}</div></div></div>
      </div>
      <div class="dh-main">
        <div class="dh-top"><div class="dh-way"><i class="dh-gone"></i><i class="dh-end"></i></div><div class="dh-info"><b class="dh-time"></b><span class="dh-falls"></span></div></div>
        <div class="dh-danger" hidden></div>
        <div class="rh-lights" hidden><i></i><i></i><i></i></div>
        <div class="race-big"></div><div class="race-flash" hidden></div>
        <div class="dh-speed"><b>0</b><small>км/ч</small></div>
      </div>
      <div class="rh-tools"><button data-menu>Меню</button></div>
      <div class="race-board" hidden></div></div>`;
    const q = (s) => root.querySelector(s);
    this.$ = { box: q('.rh'), intro: q('.rh-intro'), track: q('.rh-track'), way: q('.dh-way'), gone: q('.dh-gone'), time: q('.dh-time'), falls: q('.dh-falls'), danger: q('.dh-danger'), lights: q('.rh-lights'), big: q('.race-big'), flash: q('.race-flash'), kmh: q('.dh-speed b') };
    this.views = [...root.querySelectorAll('.dh-view')];
    this.board = q('.race-board');
    this.keys = Object.fromEntries([...root.querySelectorAll('[data-t]')].map((b) => [b.dataset.t, b]));
    q('[data-menu]').onclick = (e) => { on.menu(); e.target.blur(); };
    const mine = role === 'wheel' ? ['left', 'right'] : ['back', 'stop', 'gas'];
    for (const [id, b] of Object.entries(this.keys)) {
      b.tabIndex = -1;
      b.disabled = !mine.includes(id);
      b.onpointerdown = (e) => { e.preventDefault(); on.touch(id, true); };
      b.onpointerup = b.onpointerleave = b.onpointercancel = () => on.touch(id, false);
    }
  }

  // значки машин на полосе пути
  cars(list) {
    this.marks = list.map((c) => {
      const m = document.createElement('div');
      m.className = 'dh-mark' + (c.mine ? ' mine' : '');
      m.style.setProperty('--t', c.tint);
      m.innerHTML = flagIcon(c.flag) || '<i class="flag none"></i>';
      this.$.way.appendChild(m);
      return m;
    });
  }

  rects() { return this.views.map((v) => v.getBoundingClientRect()); }

  big(text, small = false) {
    this.$.big.textContent = text;
    this.$.big.classList.toggle('small', small);
  }

  intro(name, note) {
    this.$.box.classList.toggle('cine', !!name);
    this.$.intro.hidden = !name;
    if (name) this.$.intro.innerHTML = `<b>${esc(name)}</b><span>${esc(note)}</span>`;
  }

  track(t) {
    const n = this.$.track;
    n.innerHTML = `<b>${esc(t.name)}</b>${esc(t.by)}`;
    n.classList.add('on');
    clearTimeout(this.trackT);
    this.trackT = setTimeout(() => n.classList.remove('on'), 6000);
  }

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

  update({ me, list, ctl, time }) {
    const $ = this.$, L = this.level, k = (s) => clamp((s - 30) / (L.finish - 30), 0, 1) * 100;
    $.kmh.textContent = Math.round(Math.abs(me.shown.speed) * 3.6);
    $.time.textContent = lapTime(me.result ? me.result.time : time);
    const falls = 'Падений: ' + me.falls;
    if ($.falls.textContent !== falls) $.falls.textContent = falls;
    $.gone.style.width = k(L.front) + '%';
    list.forEach((c, i) => (this.marks[i].style.left = k(c.s) + '%'));
    const near = me.s - L.front, danger = L.hold <= 0 && near < 45 && !me.result && !me.sink;
    $.danger.hidden = !danger;
    if (danger) $.danger.textContent = `Мост рушится сзади: ${Math.max(0, Math.round(near / 5) * 5)} м`;
    const on = { left: ctl.wheel > 0.12, right: ctl.wheel < -0.12, gas: ctl.gas > 0.15, stop: ctl.stop > 0.15, back: ctl.back > 0.15 };
    for (const id in on) this.keys[id].classList.toggle('on', on[id]);
  }

  dispose() {
    clearTimeout(this.flashT);
    clearTimeout(this.trackT);
  }
}
