// Тюнинг: панель деталей (общая для лобби и отдельного экрана) и сам экран
import { el, esc } from '../core/utils.js';
import { store } from '../core/save.js';
import { app, registerScreen, screen, topbar, bindSounds } from './app.js';
import { PAINTS, carById } from '../data/cars.js';
import { RACE_CARS, raceCarById } from '../data/raceCars.js';
import { flagIcon, flagName } from '../data/flags.js';
import { pickFlag } from './flags.js';
import { PARTS, SET_NOTES, NEONS, TINTS, SMOKES, cleanTune, tuneOf, saveTune, randomTune } from '../data/tuning.js';

const TABS = { look: 'Краска', sign: 'Номер и флаг', body: 'Кузов', wheels: 'Колёса', light: 'Свет и дым', set: 'Настройка' };

export const colorsRow = (car, color) => (car.model && !car.paint
  ? '<small class="muted">Заводскую окраску этой машины менять нельзя, но полосы, обвес и подсветка работают</small>'
  : `<div class="swatches">${car.model ? `<button class="paint factory ${color ? '' : 'on'}" data-c="" title="Заводской"></button>` : ''}${PAINTS.map((p) => `<button class="paint ${color === p.c ? 'on' : ''}" data-c="${p.c}" title="${esc(p.n)}" style="--c:${p.c}"></button>`).join('')}</div>`);

// opts: { flag — свой флаг, onFlag(code), car, tune, color, paint — показывать ли цвет, race — показывать ли настройку, onTune(t), onColor(c) }
export function tunePanel(opts) {
  const node = el('<div class="tuner"></div>');
  let tab = 'look', { tune, color, flag } = opts;
  const { car } = opts;
  const seg = (k, title, hide = []) => `<h3>${title}</h3><div class="seg" data-key="${k}">${PARTS[k].map((n, i) => hide.includes(i) ? '' : `<button data-v="${i}" class="${tune[k] === i ? 'on' : ''}">${n}</button>`).join('')}</div>`;
  const dots = (k, list, none) => `<div class="swatches" data-dots="${k}">${none ? `<button class="paint nope ${tune[k] ? '' : 'on'}" data-c="" title="Нет"></button>` : ''}${list.map((c) => `<button class="paint ${tune[k] === c ? 'on' : ''}" data-c="${c}" style="--c:${c}"></button>`).join('')}</div>`;
  const pages = {
    look: () => `${opts.paint ? `<h3>Цвет</h3><div data-paint>${colorsRow(car, color)}</div>` : ''}${seg('finish', 'Покрытие')}${seg('stripe', 'Полосы')}${tune.stripe ? dots('sc', TINTS) : ''}${seg('art', car.open ? 'Рисунок на капоте' : 'Рисунок на капоте и крыше')}${tune.art && tune.art !== 3 ? dots('ac', TINTS) : ''}`,
    sign: () => `<h3>Ваш флаг</h3><button class="flag-now" data-act="flag">${flag ? flagIcon(flag) : '<i class="flag none"></i>'}<b>${esc(flagName(flag))}</b><small>Сменить</small></button>
      ${flag ? seg('flag', 'Флаг на машине', car.open ? [1, 2] : []) : '<p class="muted">Выберите флаг, и его можно будет поставить на машину</p>'}
      <h3>Гоночный номер</h3><div class="num"><button class="btn-icon" data-n="-1">−</button><input inputmode="numeric" maxlength="2" value="${tune.num || ''}" placeholder="нет"><button class="btn-icon" data-n="1">+</button></div>
      ${tune.num ? `${seg('nf', 'Табличка номера')}${dots('nc', TINTS)}` : ''}`,
    body: () => `${car.open ? '<p class="muted">У болида своё антикрыло, а капота и крыши нет, поэтому список деталей короче</p>' : seg('wing', 'Антикрыло') + seg('hood', 'Капот')}${seg('kit', 'Обвес')}<h3>Цвет деталей</h3>${dots('wc', TINTS)}${seg('pipe', 'Выхлоп')}${car.open ? '' : seg('top', 'На крышу')}${seg('low', 'Подвеска')}`,
    wheels: () => `${seg('rims', 'Диски')}${tune.rims ? dots('rc', TINTS) : ''}<h3>Полоса на шинах</h3>${dots('tc', TINTS, true)}`,
    light: () => `<h3>Подсветка днища</h3>${dots('neon', NEONS, true)}${tune.neon ? seg('nm', 'Режим подсветки') : ''}<h3>Свет фар</h3>${dots('hc', NEONS, true)}<h3>Пламя нитро</h3>${dots('fc', NEONS, true)}<h3>Дым из-под колёс</h3>${dots('sm', SMOKES, true)}`,
    set: () => `${seg('set', 'Характер машины')}<p class="muted">${SET_NOTES[tune.set]}</p><p class="muted">Действует только в гонках. Если в лобби включены «Равные машины», настройка не учитывается.</p>`,
  };
  const change = (patch) => {
    tune = cleanTune({ ...tune, ...patch });
    opts.onTune(tune);
    draw();
  };
  const draw = () => {
    node.innerHTML = `<div class="tabs">${Object.entries(TABS).filter(([k]) => k !== 'set' || opts.race).map(([k, n]) => `<button data-tab="${k}" class="${tab === k ? 'on' : ''}">${n}</button>`).join('')}</div>
      <div class="tuner-page">${pages[tab]()}</div>
      <div class="tuner-foot"><button class="btn" data-act="mix">Случайный</button><button class="btn" data-act="stock">Заводской</button></div>`;
    node.querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => { tab = b.dataset.tab; draw(); }));
    node.querySelectorAll('.seg button').forEach((b) => (b.onclick = () => change({ [b.parentElement.dataset.key]: +b.dataset.v })));
    node.querySelectorAll('[data-dots] .paint').forEach((b) => (b.onclick = () => change({ [b.parentElement.dataset.dots]: b.dataset.c || null })));
    node.querySelectorAll('[data-paint] .paint').forEach((b) => (b.onclick = () => { color = b.dataset.c || null; opts.onColor(color); draw(); }));
    const fl = node.querySelector('[data-act="flag"]');
    if (fl) fl.onclick = () => pickFlag(flag, (f) => {
      flag = f;
      opts.onFlag(f);
      if (f && !tune.flag) change({ flag: 3 }); // выбрали впервые — сразу ставим на машину
      else draw();
    });
    const inp = node.querySelector('.num input');
    if (inp) {
      inp.onchange = () => change({ num: Math.min(99, Math.max(0, parseInt(inp.value, 10) || 0)) });
      node.querySelectorAll('[data-n]').forEach((b) => (b.onclick = () => change({ num: (tune.num + +b.dataset.n + 100) % 100 })));
    }
    node.querySelector('[data-act="mix"]').onclick = () => change({ ...randomTune(tune.set), ...(flag ? {} : { flag: 0 }) });
    node.querySelector('[data-act="stock"]').onclick = () => change(cleanTune(null));
    bindSounds(node);
  };
  draw();
  return node;
}

// params.garage — id машины из гаража: цвет там покупается, поэтому меняем только детали
registerScreen('tuning', ({ garage } = {}) => {
  const show = app.showroom, r = store.s.race;
  show.activate();
  show.offsetX = window.innerWidth > 900 ? -2.2 : 0;
  const node = screen('tuning-screen', [topbar('Тюнинг')]);
  const panel = el('<div class="garage-panel glass"></div>');
  node.appendChild(panel);
  let id = garage || raceCarById(r.car).id;
  const colorOf = (car) => (garage ? store.s.cars.colors[garage] : r.colors[car.id]) || (car.model ? null : '#d8342c');
  const draw = () => {
    const car = raceCarById(id);
    show.setCar(id, colorOf(car));
    panel.innerHTML = `<div class="gp-cls">${esc(car.cls)}</div><h2 class="gp-name">${esc(garage ? carById(id).name : car.name)}</h2>`;
    panel.appendChild(tunePanel({
      car, tune: tuneOf(id), color: colorOf(car), paint: !garage, race: true, flag: store.s.flag,
      onFlag: (f) => { store.s.flag = f; store.save(); show.vis?.setTune(tuneOf(id), f); },
      onTune: (t) => { saveTune(id, t); show.vis?.setTune(t); },
      onColor: (c) => { r.colors[id] = c || undefined; store.save(); show.vis?.setColor(c); },
    }));
    bindSounds(panel);
  };
  if (!garage) {
    const nav = el('<div class="garage-nav"><button class="btn-icon" data-d="-1">‹</button><b class="nav-hint">Другая машина</b><button class="btn-icon" data-d="1">›</button></div>');
    nav.querySelectorAll('[data-d]').forEach((b) => (b.onclick = () => {
      id = RACE_CARS[(RACE_CARS.findIndex((c) => c.id === id) + +b.dataset.d + RACE_CARS.length) % RACE_CARS.length].id;
      r.car = id;
      store.save();
      draw();
    }));
    node.appendChild(nav);
  }
  draw();
  return node;
});
