// Каркас интерфейса: маршрутизация экранов, верхняя панель, уведомления
import { el, esc } from '../core/utils.js';
import { store } from '../core/save.js';
import { sfx, initAudio } from '../core/audio.js';
import { music } from '../core/music.js';
import { icon } from './icons.js';

export const app = {
  root: null,
  engine: null,
  input: null,
  showroom: null,
  session: null,
  screens: {},
  current: null,
  history: [],
};

export function registerScreen(name, fn) {
  app.screens[name] = fn;
}

export function go(name, params = {}, { replace = false } = {}) {
  const fn = app.screens[name];
  if (!fn) throw new Error('Нет экрана ' + name);
  if (app.current && !replace) app.history.push(app.current);
  app.current = { name, params };
  render();
}

export function back() {
  const prev = app.history.pop();
  if (prev) {
    app.current = prev;
    render();
  } else go('menu', {}, { replace: true });
}

export function home() {
  app.history = [];
  app.current = { name: 'menu', params: {} };
  render();
}

// экраны, на фоне которых крутится 3D-шоурум (остальные — без рендера, чтобы не грузить видеокарту)
const SHOWROOM_SCREENS = new Set(['menu', 'garage', 'result', 'race', 'characters', 'lobby', 'tuning']);

// теория, тесты, экзамен и практика проходят в тишине
const QUIET = new Set(['topics', 'topic', 'theory', 'quiz', 'exam', 'blitz', 'brief', 'result']);

function render() {
  const { name, params } = app.current;
  if (QUIET.has(name)) music.stop();
  else music.play('menu');
  app.show3d = SHOWROOM_SCREENS.has(name);
  document.body.classList.toggle('bg-3d', app.show3d);
  document.body.dataset.screen = name;
  const old = app.root.firstElementChild;
  if (old?._cleanup) old._cleanup();
  app.showroom.deactivate();
  app.showroom.party(name === 'menu').catch((e) => console.error(e));
  app.stage = app.showroom; // экран может поставить свою сцену
  const node = app.screens[name](params);
  app.root.innerHTML = '';
  if (node) {
    node.classList.add('screen-enter');
    app.root.appendChild(node);
    requestAnimationFrame(() => node.classList.remove('screen-enter'));
  }
  bindSounds(app.root);
}

export function bindSounds(root) {
  for (const b of root.querySelectorAll('button, .clickable')) {
    if (b._snd) continue;
    b._snd = true;
    b.addEventListener('click', () => {
      initAudio();
      sfx.click();
    });
  }
}

export function coinsBadge() {
  const b = el(`<div class="coins"><span class="coin-ico"></span><b>${store.s.coins}</b></div>`);
  const off = store.onChange((s) => {
    const n = b.querySelector('b');
    if (+n.textContent !== s.coins) {
      n.textContent = s.coins;
      b.classList.remove('bump');
      void b.offsetWidth;
      b.classList.add('bump');
    }
  });
  b._cleanup = off;
  return b;
}

export function topbar(title, { backTo = true, extra = '' } = {}) {
  const t = el(`<div class="topbar">
    ${backTo ? `<button class="btn-icon back" title="Назад">${icon('back')}</button>` : '<div class="logo-mini">ПДД<span>Драйв</span></div>'}
    <div class="topbar-title">${esc(title || '')}</div>
    <div class="topbar-right">${extra}</div>
  </div>`);
  if (backTo) t.querySelector('.back').onclick = () => (typeof backTo === 'function' ? backTo() : back());
  t.querySelector('.topbar-right').appendChild(coinsBadge());
  return t;
}

export function screen(cls, children = []) {
  const s = el(`<div class="screen ${cls}"></div>`);
  for (const c of children) if (c) s.appendChild(c);
  const offs = [];
  s._cleanup = () => {
    for (const c of s.querySelectorAll('.coins')) c._cleanup?.();
    for (const f of offs) f();
  };
  s.onCleanup = (f) => offs.push(f);
  return s;
}

export function toast(html, kind = 'info', ms = 2400) {
  const t = document.getElementById('toast');
  const n = el(`<div class="toast-item ${kind}">${html}</div>`);
  t.appendChild(n);
  setTimeout(() => n.classList.add('out'), ms);
  setTimeout(() => n.remove(), ms + 500);
}

export function reward(n, reason) {
  const got = store.addCoins(n);
  if (got > 0) {
    sfx.coin();
    toast(`<span class="coin-ico"></span> +${got} ${esc(reason || '')}`, 'coin');
  }
  return got;
}

export function modal(html, buttons = []) {
  return new Promise((resolve) => {
    const m = el(`<div class="modal-back"><div class="modal glass">${html}<div class="modal-btns"></div></div></div>`);
    const bb = m.querySelector('.modal-btns');
    for (const b of buttons) {
      const btn = el(`<button class="btn ${b.cls || ''}">${esc(b.text)}</button>`);
      btn.onclick = () => {
        m.remove();
        resolve(b.value);
      };
      bb.appendChild(btn);
    }
    document.body.appendChild(m);
    bindSounds(m);
  });
}

// машинка наматывает круги вокруг конуса; разметка одна — та же, что на первой загрузке в index.html
const DRIFT = document.querySelector('#boot .drift').outerHTML;
export const loader = () => DRIFT;

export function loadingOverlay(text = 'Загрузка…') {
  const o = el(`<div class="loading">${DRIFT}<div class="loading-text">${esc(text)}</div></div>`);
  document.body.appendChild(o);
  return {
    set: (t) => (o.querySelector('.loading-text').textContent = t),
    close: () => {
      o.classList.add('out');
      setTimeout(() => o.remove(), 400);
    },
  };
}
