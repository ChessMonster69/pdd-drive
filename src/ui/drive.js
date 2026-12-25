// Свободная езда, брифинг практики, запуск сессии, пауза, результаты
import { el, esc, formatTime } from '../core/utils.js';
import { store } from '../core/save.js';
import { initAudio } from '../core/audio.js';
import { CITIES, loadMap } from '../core/data.js';
import { count } from '../core/tasks.js';
import { app, registerScreen, go, screen, topbar, reward, loadingOverlay, bindSounds, toast, home } from './app.js';
import { topicById, REWARDS } from '../data/curriculum.js';
import { carById } from '../data/cars.js';
import { Session } from '../game/session.js';
import { music } from '../core/music.js';

const TIME_NAMES = { day: 'День', evening: 'Вечер', night: 'Ночь' };

function cityCards(selected, onPick) {
  const wrap = el(`<div class="city-grid"></div>`);
  for (const c of CITIES) {
    const card = el(`<div class="city-card clickable ${c.id === selected ? 'on' : ''}" style="--g:${c.gradient}">
      <div class="cc-art"><canvas width="320" height="150"></canvas></div>
      <div class="cc-body"><h3>${esc(c.name)}</h3><div class="cc-area">${esc(c.area)}</div><p>${esc(c.desc)}</p></div>
    </div>`);
    card.onclick = () => {
      wrap.querySelectorAll('.city-card').forEach((x) => x.classList.remove('on'));
      card.classList.add('on');
      onPick(c.id);
    };
    drawCityPreview(card.querySelector('canvas'), c.id);
    wrap.appendChild(card);
  }
  return wrap;
}

// мини-карта реальных улиц на карточке города
async function drawCityPreview(canvas, id) {
  try {
    const d = await loadMap(id);
    const g = canvas.getContext('2d');
    const b = d.bounds;
    const sx = canvas.width / (b.maxX - b.minX), sz = canvas.height / (b.maxZ - b.minZ);
    const k = Math.max(sx, sz);
    const ox = (canvas.width - (b.maxX - b.minX) * k) / 2, oz = (canvas.height - (b.maxZ - b.minZ) * k) / 2;
    g.clearRect(0, 0, canvas.width, canvas.height);
    g.fillStyle = 'rgba(255,255,255,0.10)';
    for (const bd of d.buildings) {
      g.beginPath();
      for (let i = 0; i < bd.p.length; i += 2) (i ? g.lineTo : g.moveTo).call(g, ox + (bd.p[i] - b.minX) * k, oz + (bd.p[i + 1] - b.minZ) * k);
      g.fill();
    }
    g.lineCap = 'round';
    for (const r of d.roads) {
      g.strokeStyle = r.t === 'service' ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.75)';
      g.lineWidth = Math.max(0.6, r.w * k * 0.8);
      g.beginPath();
      r.n.forEach((ni, i) => {
        const p = d.nodes[ni];
        (i ? g.lineTo : g.moveTo).call(g, ox + (p[0] - b.minX) * k, oz + (p[1] - b.minZ) * k);
      });
      g.stroke();
    }
  } catch {
    /* превью не критично */
  }
}

registerScreen('freeride', () => {
  const st = store.s.settings;
  let city = st.city || 'moscow';
  let time = 'day';
  let weather = 'clear';
  const node = screen('freeride-screen', [topbar('Свободная езда')]);
  const body = el(`<div class="content">
    <h2>Выберите город</h2>
    <p class="muted">Улицы, здания, светофоры и пешеходные переходы взяты из OpenStreetMap — это настоящие кварталы.</p>
    <div class="slot-cities"></div>
    <div class="ride-opts glass">
      <div><h3>Время суток</h3><div class="seg" data-k="time"><button data-v="day">День</button><button data-v="evening">Вечер</button><button data-v="night">Ночь</button></div></div>
      <div><h3>Погода</h3><div class="seg" data-k="weather"><button data-v="clear">Ясно</button><button data-v="rain">Дождь</button></div></div>
      <div class="ride-car"><h3>Автомобиль</h3><div class="rc-name"></div></div>
      <button class="btn btn-primary btn-lg" data-act="go">Поехали! →</button>
    </div>
    <p class="muted">За каждые 400 метров езды без нарушений — +3 монеты. Нарушения показываются, но не штрафуют.</p>
    <p class="muted small">Картографические данные © участники <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>, лицензия ODbL.</p>
  </div>`);
  node.appendChild(body);
  body.querySelector('.slot-cities').appendChild(cityCards(city, (id) => (city = id)));
  const car = carById(store.s.cars.selected);
  body.querySelector('.rc-name').textContent = `${car.name} · ${car.cls}`;
  for (const seg of body.querySelectorAll('.seg')) {
    const k = seg.dataset.k;
    const mark = () => seg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === (k === 'time' ? time : weather)));
    mark();
    seg.querySelectorAll('button').forEach((b) => (b.onclick = () => {
      if (k === 'time') time = b.dataset.v;
      else weather = b.dataset.v;
      mark();
    }));
  }
  body.querySelector('[data-act="go"]').onclick = () => {
    st.city = city;
    store.save();
    startSession({ city, mode: 'free', time, weather });
  };
  return node;
});

registerScreen('brief', ({ id }) => {
  const t = topicById(id);
  const m = t.practice.mission;
  const st = store.s.settings;
  let city = st.city || 'moscow';
  const node = screen('brief-screen', [topbar(`Практика: ${t.title}`, { backTo: () => go('topic', { id }, { replace: true }) })]);
  const body = el(`<div class="content narrow">
    <div class="brief glass" style="--accent:${t.color}">
      <div class="brief-tag">${t.icon} Практика · ${esc(t.chapter)}</div>
      <h2>${esc(m.title)}</h2>
      <p class="brief-text">${esc(m.brief)}</p>
      <div class="brief-goals">${(m.goals || []).map((g) => `<div class="bg"><span>✓</span>${esc(g)}</div>`).join('')}</div>
      <div class="brief-meta">
        <span>${TIME_NAMES[m.time || 'day']}</span>${m.weather === 'rain' ? '<span>Дождь</span>' : ''}
        <span>Маршрут ~${Math.round(((m.route?.min || 400) + (m.route?.max || 900)) / 2 / 100) / 10} км</span>
        <span>Проходной балл: 60</span>
      </div>
      <h3>Город</h3>
      <div class="seg city-seg">${CITIES.map((c) => `<button data-v="${c.id}">${esc(c.name)}</button>`).join('')}</div>
      <button class="btn btn-primary btn-lg" data-act="go">Начать задание →</button>
    </div>
    <div class="brief-keys glass">
      <b>Управление:</b> W и S — газ и тормоз, A и D — руль, 1–4 — камера. Поворотники, аварийка, фары, ремень и ручник — кнопками внизу экрана или клавишами, которые на них написаны.
    </div>
  </div>`);
  node.appendChild(body);
  const seg = body.querySelector('.city-seg');
  const mark = () => seg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === city));
  mark();
  seg.querySelectorAll('button').forEach((b) => (b.onclick = () => { city = b.dataset.v; mark(); }));
  body.querySelector('[data-act="go"]').onclick = () => {
    st.city = city;
    store.save();
    startSession({ city, mode: 'mission', mission: m, topicId: id, time: m.time || 'day', weather: m.weather });
  };
  return node;
});

// ---------- сессия ----------
async function startSession(opts) {
  initAudio();
  if (opts.mode === 'mission') music.stop();
  const ld = loadingOverlay('Загрузка…');
  const ui = app.root;
  ui.innerHTML = '';
  app.showroom.deactivate();
  const cars = store.s.cars;
  const car = carById(cars.selected);
  let pauseEl = null;
  const session = new Session(app.engine, app.input, {
    ...opts,
    car: car.id,
    color: cars.colors[car.id] || '#d8342c',
    onPause: (on) => {
      if (on) pauseEl = showPause(session, opts);
      else {
        pauseEl?.remove();
        pauseEl = null;
      }
    },
    onEnd: (res) => {
      pauseEl?.remove();
      finishSession(session, opts, res);
    },
  });
  try {
    await session.load((t) => ld.set(t));
  } catch (e) {
    console.error(e);
    ld.close();
    session.dispose();
    toast('Не удалось загрузить город: ' + esc(e.message), 'warn', 5000);
    home();
    return;
  }
  app.session = session;
  ld.close();
  document.body.classList.add('in-game');
  session.start();
}

function exitSession() {
  const s = app.session;
  if (!s) return;
  s.quit();
  s.dispose();
  app.session = null;
  document.body.classList.remove('in-game');
}

function showPause(session, opts) {
  const p = el(`<div class="pause-back"><div class="pause glass">
    <h2>Пауза</h2>
    <button class="btn btn-primary btn-lg" data-act="resume">Продолжить</button>
    ${opts.mode === 'mission' ? '<button class="btn" data-act="restart">Начать заново</button>' : ''}
    <button class="btn" data-act="camera">Камера: сменить</button>
    <button class="btn btn-ghost" data-act="exit">Выйти в меню</button>
  </div></div>`);
  document.body.appendChild(p);
  bindSounds(p);
  p.querySelector('[data-act="resume"]').onclick = () => session.togglePause(false);
  p.querySelector('[data-act="camera"]').onclick = () => session.cycleCamera();
  const r = p.querySelector('[data-act="restart"]');
  if (r) r.onclick = () => {
    p.remove();
    exitSession();
    startSession(opts);
  };
  p.querySelector('[data-act="exit"]').onclick = () => {
    p.remove();
    exitSession();
    if (opts.topicId) {
      app.history = [{ name: 'menu', params: {} }, { name: 'topics', params: {} }];
      app.current = null;
      go('topic', { id: opts.topicId });
    } else home();
  };
  return p;
}

function finishSession(session, opts, res) {
  exitSession();
  if (res.free) {
    home();
    return;
  }
  const id = opts.topicId;
  const prog = store.topic(id);
  const first = res.passed && !prog.practicePassed;
  const factor = prog.practicePassed ? REWARDS.repeatFactor : 1;
  const coins = res.passed ? Math.round(res.score * 2 * factor) : 0;
  prog.practiceBest = Math.max(prog.practiceBest || 0, res.score);
  if (res.passed) {
    prog.practicePassed = true;
    count('practice');
  }
  store.save();
  if (coins) reward(coins, 'за практику');
  app.history = [{ name: 'menu', params: {} }, { name: 'topics', params: {} }, { name: 'topic', params: { id } }];
  app.current = null;
  go('result', { id, res, coins, first, opts });
}

registerScreen('result', ({ id, res, coins, first, opts }) => {
  app.showroom.activate(false);
  const t = topicById(id);
  const node = screen('result-screen', [topbar('Результат', { backTo: () => go('topic', { id }, { replace: true }) })]);
  const grouped = {};
  for (const v of res.violations) {
    grouped[v.code] ||= { ...v, n: 0 };
    grouped[v.code].n++;
  }
  const body = el(`<div class="content narrow">
    <div class="result glass">
      <div class="ring ${res.passed ? 'ok' : 'bad'}" style="--p:${res.score}"><span>${res.score}</span></div>
      <h2>${res.passed ? (first ? 'Практика пройдена!' : 'Задание выполнено!') : res.state === 'failed' ? 'Задание провалено' : 'Недостаточно баллов'}</h2>
      <p>${res.failReason ? esc(res.failReason) + '. ' : ''}Время: ${formatTime(res.time)} · Маршрут: ${(res.len / 1000).toFixed(1)} км · Нарушений: ${res.violations.length}</p>
      ${coins ? `<div class="res-coins"><span class="coin-ico"></span> +${coins}</div>` : ''}
      ${Object.values(grouped).length ? `<div class="viol-list">${Object.values(grouped).map((v) => `<div class="vl"><span class="vl-p">−${v.p * v.n}</span><div><b>${esc(v.t)}</b>${v.n > 1 ? ` ×${v.n}` : ''}<div class="muted">${esc(v.c)}</div></div></div>`).join('')}</div>` : '<p class="perfect">Ни одного нарушения — образцовая езда!</p>'}
      <div class="res-btns">
        <button class="btn" data-act="topic">К теме</button>
        <button class="btn btn-primary" data-act="again">Ещё раз</button>
      </div>
    </div>
  </div>`);
  node.appendChild(body);
  body.querySelector('[data-act="topic"]').onclick = () => go('topic', { id }, { replace: true });
  body.querySelector('[data-act="again"]').onclick = () => startSession(opts);
  return node;
});

export { exitSession };
