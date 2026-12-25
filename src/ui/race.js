// Гонки: выбор режима, лобби и запуск заезда
import * as THREE from 'three';
import { el, esc } from '../core/utils.js';
import { store } from '../core/save.js';
import { initAudio, sfx } from '../core/audio.js';
import { CODE_LEN } from '../core/net.js';
import { app, registerScreen, go, screen, topbar, toast, modal, loadingOverlay, bindSounds } from './app.js';
import { PAINTS } from '../data/cars.js';
import { RACE_CARS, raceCarById } from '../data/raceCars.js';
import { CHARACTERS, characterById, characterImage } from '../data/characters.js';
import { MAPS, mapById, mapOutline } from '../data/maps.js';
import { tunePanel } from './tuning.js';
import { pickFlag } from './flags.js';
import { flagIcon, flagName } from '../data/flags.js';
import { emoteNames } from '../data/emotes.js';
import { music } from '../core/music.js';
import { icon } from './icons.js';
import { openFriends } from './friends.js';
import { Room, MAX, TIMES, MODES, LEVELS, LAPS, SLOT_COLORS } from '../game/room.js';
import { LobbyStage } from '../game/lobbyStage.js';
import { Race } from '../game/race.js';
import { DuoRace } from '../game/duoRace.js';
import { BRIDGE } from '../game/bridgePlan.js';
import { DUO_CARS, DUO_MAX, ROLES, SEAT_NAMES, seatOf, teamOf } from '../data/duo.js';

app.lobbyCode = () => room?.code; // чтобы звать друзей из переписки
app.joinByCode = (code) => joinByCode(code);

let room = null, stage = null, race = null, overlay = null;

function toMenu(screenName = 'race') {
  app.history = [];
  app.current = { name: 'menu', params: {} };
  go(screenName);
}

function leaveRoom() {
  room?.close();
  room = null;
}

// ---------- выбор: боты, друзья, код ----------
registerScreen('race', () => {
  app.showroom.activate();
  app.showroom.offsetX = 0;
  const r = store.s.race;
  app.showroom.setCar(raceCarById(r.car).id, r.colors[r.car] || (raceCarById(r.car).model ? null : '#d8342c'));
  const node = screen('race-screen', [topbar('Играть')]);
  const body = el(`<div class="race-choice">
    <button class="choice main" data-act="bots">${icon('bot')}<b>Против ботов</b><small>5 карт, от 1 до 5 соперников</small></button>
    <button class="choice" data-act="friends">${icon('friends')}<b>Гонка с друзьями</b><small>До ${MAX} участников, свободные места займут боты</small></button>
    <button class="choice" data-act="duo">${icon('duo')}<b>Вдвоём в машине</b><small>Один рулит, другой жмёт педали, а мост рушится</small></button>
    <button class="choice" data-act="free">${icon('road')}<b>Свободная езда</b><small>Улицы Москвы и Чебоксар по правилам</small></button>
    <div class="choice code">${icon('key')}<b>Войти по коду</b>
      <form class="join"><input maxlength="${CODE_LEN}" placeholder="Код лобби" aria-label="Код лобби" autocomplete="off" spellcheck="false"><button class="btn btn-primary">Войти</button></form></div>
  </div>`);
  node.appendChild(body);
  body.querySelector('[data-act="free"]').onclick = () => go('freeride');
  body.querySelector('[data-act="bots"]').onclick = () => enter(Room.local(3));
  const online = async (mode) => {
    const ld = loadingOverlay('Создаём лобби…');
    const r2 = Room.local(0, mode);
    try {
      await r2.openOnline();
      r2.setCfg(mode === 'duo' ? { bots: 2 } : { humans: 4 }); // вдвоём веселее с соперниками, их можно убрать
      enter(r2);
    } catch (e) {
      r2.close();
      toast(esc(e.message), 'warn', 4000);
    }
    ld.close();
  };
  body.querySelector('[data-act="friends"]').onclick = () => online();
  body.querySelector('[data-act="duo"]').onclick = () => online('duo');
  body.querySelector('form').onsubmit = (e) => {
    e.preventDefault();
    joinByCode(body.querySelector('input').value);
  };
  return node;
});

export async function joinByCode(text) {
  const code = text.trim().toUpperCase();
  if (code.length !== CODE_LEN) return toast(`Код состоит из ${CODE_LEN} символов`, 'warn');
  const ld = loadingOverlay('Входим в лобби…');
  try {
    enter(await Room.join(code));
  } catch (e) {
    toast(esc(e.message), 'warn', 4500);
  }
  ld.close();
}

function enter(r) {
  leaveRoom();
  room = r;
  r.onStart = startRace;
  r.onBack = () => endRace();
  r.onClosed = (why) => {
    if (room === r) room = null;
    if (race) endRace('race');
    else toMenu();
    toast(esc(why), 'warn', 5000);
  };
  go('lobby');
}

// ---------- лобби ----------
registerScreen('lobby', () => {
  if (!room) {
    queueMicrotask(() => toMenu());
    return null;
  }
  const r = room;
  stage ||= new LobbyStage(app.engine);
  stage.activate();
  app.stage = stage;
  const node = screen('lobby-screen', [topbar('Лобби', { backTo: () => { leaveRoom(); toMenu(); } })]);
  const tags = el('<div class="lobby-tags"></div>');
  const code = el('<div class="lobby-code"></div>');
  const side = el('<div class="lobby-side glass"></div>');
  const bar = el('<div class="lobby-bar glass"></div>');
  const tuner = el('<div class="lobby-tuner glass" hidden></div>');
  const fun = el('<div class="lobby-fun"></div>');
  node.append(tags, code, side, fun, bar, tuner);
  let tuned = null; // машина, для которой открыт тюнинг
  const drawTuner = () => {
    const me = r.me;
    tuner.hidden = !tuned;
    code.hidden = !!tuned;
    if (!tuned || tuned === me.car + 'ok') return;
    tuned = me.car + 'ok';
    const car = raceCarById(me.car);
    tuner.innerHTML = `<div class="tuner-head"><b>${esc(car.name)}</b><button class="btn-icon" title="Закрыть">×</button></div>`;
    tuner.querySelector('button').onclick = () => { tuned = null; draw(); };
    tuner.appendChild(tunePanel({ car, tune: me.tune, color: me.color, paint: true, race: true, flag: me.flag, onFlag: (flag) => r.setMe({ flag }), onTune: (tune) => r.setMe({ tune }), onColor: (color) => r.setMe({ color }) }));
    bindSounds(tuner);
  };

  const step = (list, id, d) => list[(list.findIndex((x) => x.id === id) + d + list.length) % list.length].id;
  // я — в центре, дальше остальные, затем свободные места для друзей
  const slots = () => {
    if (r.duo) { // экипажи стоят парами; машина одна на двоих и видна у того, кто на педалях
      const all = r.players.map((p) => ({ ...p, tint: r.color(p.id) }));
      for (let i = 0; i < r.cfg.humans; i++) if (!all.some((p) => p.spot === i)) all.push({ id: 'e' + i, empty: true, spot: i, tint: SLOT_COLORS[i] });
      const two = all.some((p) => p.spot > 1), pick = r.cfg.roles === 'pick';
      for (const p of all) {
        const mid = two ? (teamOf(p.spot) ? 2.7 : -2.7) : 0;
        p.x = mid + (p.spot % 2 ? 1.15 : -1.15);
        p.noCar = pick && seatOf(p.spot) === 'wheel';
        p.carX = pick ? mid - p.x : 0;
      }
      return all.sort((a, b) => (b.id === r.myId) - (a.id === r.myId));
    }
    const others = r.players.filter((p) => p.id !== r.myId);
    const empty = Math.max(0, Math.min(MAX - r.players.length, r.cfg.humans - r.humans.length));
    return [r.me, ...others].map((p) => ({ ...p, tint: r.color(p.id) }))
      .concat(Array.from({ length: empty }, (_, i) => ({ id: 'e' + i, empty: true, tint: SLOT_COLORS[(r.players.length + i) % MAX] })));
  };

  const drawTags = () => {
    const list = slots();
    stage.set(list);
    tags.innerHTML = list.map((p) => (p.empty
      ? `<button class="tag empty" data-id="${p.id}">＋<small>Ждём друга</small></button>`
      : `<div class="tag ${p.id === r.myId ? 'mine' : ''}" data-id="${esc(p.id)}" style="--t:${p.tint}"><b>${p.noCar ? '' : p.bot && r.isHost ? `<button class="tag-flag" title="Сменить флаг бота">${flagIcon(p.flag) || '<i class="flag none"></i>'}</button>` : flagIcon(p.flag)}<span>${esc(p.name)}</span></b>
        <small>${r.duo && r.cfg.roles === 'pick' ? `${SEAT_NAMES[seatOf(p.spot)]}${p.noCar ? '' : ' · ' + esc(raceCarById(p.car).name)}` : esc(raceCarById(p.car).name)}</small><em class="${p.ready ? 'ok' : ''}">${p.bot ? 'Бот' : p.id === 'host' ? 'Хозяин' : p.ready ? 'Готов' : 'Не готов'}</em></div>`)).join('');
    tags.querySelectorAll('.empty').forEach((b) => (b.onclick = () => (r.code ? copy(r.code, 'Код скопирован — отправьте его другу') : invite())));
    const mine = tags.querySelector('.mine');
    if (mine) mine.onclick = () => r.emote(Math.random() < 0.5 ? 0 : 1);
    tags.querySelectorAll('.tag-flag').forEach((b) => {
      const id = b.closest('.tag').dataset.id;
      b.onclick = () => pickFlag(r.players.find((p) => p.id === id)?.flag, (f) => r.setBotFlag(id, f), 'Флаг бота');
    });
  };

  const copy = async (text, msg) => {
    try {
      await navigator.clipboard.writeText(text);
      toast(msg);
    } catch {
      toast('Не удалось скопировать — выделите код вручную', 'warn');
    }
  };

  const local = /^(localhost|127\.|\[::1\])/.test(location.host);
  const drawCode = () => {
    code.innerHTML = r.code
      ? `<small>Код лобби</small><b class="room-code">${r.code}</b><button class="btn" data-act="copy">Скопировать код</button>${local ? '' : '<button class="btn" data-act="link">Скопировать ссылку</button>'}<button class="btn btn-go" data-act="fr">${icon('friends')}Позвать друга</button>`
      : '<button class="btn" data-act="invite">Пригласить друзей</button>';
    const on = (a, fn) => { const b = code.querySelector(`[data-act="${a}"]`); if (b) b.onclick = fn; };
    on('copy', () => copy(r.code, 'Код скопирован'));
    on('link', () => copy(`${location.origin}${location.pathname}#lobby=${r.code}`, 'Ссылка скопирована — друг откроет её и сразу попадёт сюда'));
    on('invite', invite);
    on('fr', openFriends);
    bindSounds(code);
  };
  const invite = async () => {
    const ld = loadingOverlay('Открываем лобби…');
    await r.openOnline().catch((e) => toast(esc(e.message), 'warn', 4000));
    ld.close();
  };

  // настройки заезда вдвоём
  const drawDuo = (c, off, seg) => {
    const seatBtn = (i) => {
      const p = r.players.find((q) => q.spot === i), free = i < c.humans, name = p ? p.name : free ? 'Свободно' : '—';
      return `<button data-spot="${i}" class="${p?.id === r.myId ? 'on' : ''}" ${!free || c.roles === 'random' ? 'disabled' : ''}><small>${SEAT_NAMES[seatOf(i)]}</small><b>${esc(name)}</b></button>`;
    };
    const two = c.humans > 2 || c.bots > 0, B = BRIDGE[c.level];
    side.innerHTML = `<h3>Экипажи</h3><div class="crews">${[0, 1].slice(0, two ? 2 : 1).map((k) => `<div class="crew"><span>Машина ${k + 1}</span>${seatBtn(k * 2)}${seatBtn(k * 2 + 1)}</div>`).join('')}</div>
      <p class="muted">${c.roles === 'random' ? 'Кто рулит, а кто на педалях — решит случай на старте' : 'Нажмите на место, чтобы пересесть. Машину, номер и флаг выбирает тот, кто на педалях'}</p>
      <h3>Роли</h3>${seg('roles', Object.entries(ROLES))}
      <h3>Мост</h3>${seg('level', Object.entries(BRIDGE).map(([k, b]) => [k, b.name]))}
      <p class="muted">${{ easy: 'Плавные повороты, препятствий немного', normal: 'Повороты круче, плиты чаще падают прямо перед машиной', hard: 'Крутые повороты и больше провалов' }[c.level]}. Обрушение идёт со скоростью ${Math.round(B.front * 3.6)} км/ч</p>
      <h3>Время суток</h3>${seg('time', Object.entries(TIMES))}
      <h3>Игроков</h3>${seg('humans', [[2, 'Двое'], [DUO_MAX, 'Четверо']])}
      ${c.humans > 2 ? '' : `<h3>Соперники</h3>${seg('bots', [[0, 'Нет'], [2, 'Два бота']])}${c.bots && r.isHost ? '<button class="btn btn-ghost" data-act="shuffle">Другие боты</button>' : ''}`}
      <h3>Режим</h3>${seg('mode', Object.entries(MODES))}
      ${r.isHost ? '' : '<p class="muted">Настройки меняет хозяин лобби, место выбираете вы</p>'}`;
    side.querySelectorAll('.seg button').forEach((b) => (b.onclick = () => {
      const k = b.parentElement.dataset.key;
      r.setCfg({ [k]: k === 'humans' || k === 'bots' ? +b.dataset.v : b.dataset.v });
    }));
    side.querySelectorAll('[data-spot]').forEach((b) => (b.onclick = () => r.sit(+b.dataset.spot)));
    const sh = side.querySelector('[data-act="shuffle"]');
    if (sh) sh.onclick = () => r.shuffleBots();
    bindSounds(side);
  };

  const drawSide = () => {
    const c = r.cfg, off = r.isHost ? '' : 'disabled';
    const seg = (key, items) => `<div class="seg" data-key="${key}">${items.map(([v, n]) => `<button data-v="${v}" class="${String(c[key]) === String(v) ? 'on' : ''}" ${off}>${n}</button>`).join('')}</div>`;
    const stepper = (key, label, lo, hi) => `<div class="stepper"><span>${label}</span><button class="btn-icon" data-step="${key}" data-d="-1" ${off || (c[key] <= lo ? 'disabled' : '')}>−</button><b>${c[key]}</b><button class="btn-icon" data-step="${key}" data-d="1" ${off || (c[key] >= hi ? 'disabled' : '')}>+</button></div>`;
    const maps = [...MAPS, { id: 'random', name: 'Случайная' }];
    if (r.duo) return drawDuo(c, off, seg);
    side.innerHTML = `<h3>Карта</h3><div class="maps">${maps.map((m) => `<button data-map="${m.id}" class="${c.place === m.id ? 'on' : ''}" ${off} title="${esc(m.note || 'Карту выберет случай')}">${m.id === 'random' ? '<i>?</i>' : `<svg viewBox="0 0 100 64"><path data-path="${m.id}"/></svg>`}<span>${esc(m.name)}</span></button>`).join('')}</div>
      <h3>Время суток</h3>${seg('time', Object.entries(TIMES))}
      <h3>Режим</h3>${seg('mode', Object.entries(MODES))}
      ${c.mode === 'race' ? `<h3>Круги</h3>${seg('laps', LAPS.map((n) => [n, n]))}` : ''}
      <h3>Участники <small>${c.humans + c.bots} из ${MAX}</small></h3>
      ${r.net ? stepper('humans', 'Мест для людей', Math.max(1, r.humans.length), MAX) : ''}
      ${stepper('bots', 'Ботов', 0, MAX - r.humans.length)}
      ${c.bots ? `${seg('level', Object.entries(LEVELS))}${r.isHost ? '<button class="btn btn-ghost" data-act="shuffle">Другие боты</button>' : ''}` : ''}
      <label class="check"><input type="checkbox" ${c.equal ? 'checked' : ''} ${off}> Равные машины<small>У всех одинаковая скорость, различается только вид</small></label>
      ${r.isHost ? '' : '<p class="muted">Настройки меняет хозяин лобби</p>'}`;
    side.querySelectorAll('[data-path]').forEach((p) => mapOutline(p.dataset.path).then((d) => p.setAttribute('d', d)).catch(() => {}));
    side.querySelectorAll('[data-map]').forEach((b) => (b.onclick = () => r.setCfg({ place: b.dataset.map })));
    side.querySelectorAll('.seg button').forEach((b) => (b.onclick = () => {
      const k = b.parentElement.dataset.key;
      if (b.dataset.v === 'duo' && r.humans.length > DUO_MAX) return toast('В заезде вдвоём не больше четырёх игроков', 'warn');
      r.setCfg({ [k]: k === 'laps' ? +b.dataset.v : b.dataset.v });
    }));
    side.querySelectorAll('[data-step]').forEach((b) => (b.onclick = () => r.setCfg({ [b.dataset.step]: r.cfg[b.dataset.step] + +b.dataset.d })));
    side.querySelector('input').onchange = (e) => r.setCfg({ equal: e.target.checked });
    const sh = side.querySelector('[data-act="shuffle"]');
    if (sh) sh.onclick = () => r.shuffleBots();
    bindSounds(side);
  };

  const drawEmotes = () => {
    fun.innerHTML = emoteNames(r.me.char).map((n, i) => `<button data-e="${i}" title="Показать всем">${esc(n)}</button>`).join('');
    fun.hidden = !!tuned;
    fun.querySelectorAll('button').forEach((b) => (b.onclick = () => r.emote(+b.dataset.e)));
    bindSounds(fun);
  };

  let hold = false;
  const drawBar = () => {
    const me = r.me, car = raceCarById(me.car);
    const typing = bar.contains(document.activeElement) && document.activeElement.tagName === 'INPUT';
    if (typing || hold) return; // не сбиваем ввод ника и щелчок сразу после него
    const own = r.choosesCar, mate = r.duo && !own ? r.mate(me) : null;
    bar.innerHTML = `
      <div class="nick"><small>${own ? 'Флаг и никнейм' : 'Никнейм'}</small><div>${own ? `<button class="flag-btn" data-act="flag" title="${esc(flagName(me.flag))} — сменить флаг">${flagIcon(me.flag) || '<i class="flag none"></i>'}</button>` : ''}<input maxlength="16" value="${esc(me.name)}" aria-label="Никнейм" spellcheck="false" autocomplete="off"></div></div>
      <div class="pick"><button class="btn-icon" data-char="-1">‹</button><div class="pick-mid"><img src="${characterImage(me.char)}" alt=""><b>${esc(characterById(me.char).name)}</b></div><button class="btn-icon" data-char="1">›</button></div>
      ${own ? `<div class="pick wide"><button class="btn-icon" data-car="-1">‹</button><div class="pick-mid"><small>${esc(car.cls)}</small><b>${esc(car.name)}</b><small>${r.duo ? 'Места впереди: 2' : `${car.maxSpeed} км/ч · ${car.accel100} с до сотни`}</small></div><button class="btn-icon" data-car="1">›</button></div>
      <button class="btn tune-btn ${tuned ? 'on' : ''}" data-act="tune">Тюнинг</button>
      <div class="paints">${car.model && !car.paint ? '<small class="muted">Эту машину нельзя перекрасить</small>' : `${car.model ? `<button class="paint factory ${me.color ? '' : 'on'}" data-c="" title="Заводской"></button>` : ''}${PAINTS.map((p) => `<button class="paint ${me.color === p.c ? 'on' : ''}" data-c="${p.c}" title="${esc(p.n)}" style="--c:${p.c}"></button>`).join('')}`}</div>` : `<div class="mate-note"><b>Вы за рулём</b><small>${mate ? `Машину, номер и флаг выбирает ${esc(mate.name)}` : 'Машину, номер и флаг выберет напарник на педалях'}</small></div>`}
      ${r.isHost ? '<button class="btn btn-primary btn-lg go" data-act="start">Старт!</button>' : `<button class="btn btn-lg go ${me.ready ? '' : 'btn-primary'}" data-act="ready">${me.ready ? 'Не готов' : 'Готов!'}</button>`}`;
    const nick = bar.querySelector('.nick input');
    nick.onkeydown = (e) => { if (e.key === 'Enter') nick.blur(); };
    nick.onblur = () => {
      if (nick.value === me.name || hold) return;
      // панель перерисуем, когда мышь отпустят: иначе нажатая кнопка исчезнет из-под курсора
      hold = true;
      const free = () => {
        if (!hold) return;
        hold = false;
        if (node.isConnected && r.me) drawBar();
      };
      window.addEventListener('pointerup', () => setTimeout(free), { once: true });
      setTimeout(free, 1200);
      if (r.me) r.setMe({ name: nick.value });
    };
    bar.querySelectorAll('[data-char]').forEach((b) => (b.onclick = () => r.setMe({ char: step(CHARACTERS, me.char, +b.dataset.char) })));
    bar.querySelectorAll('[data-car]').forEach((b) => (b.onclick = () => r.setMe({ car: step(r.duo ? DUO_CARS : RACE_CARS, me.car, +b.dataset.car) })));
    bar.querySelectorAll('.paint').forEach((b) => (b.onclick = () => r.setMe({ color: b.dataset.c || null })));
    const on = (a, fn) => { const b = bar.querySelector(`[data-act="${a}"]`); if (b) b.onclick = fn; };
    on('flag', () => pickFlag(me.flag, (flag) => { r.setMe({ flag }); if (tuned) { tuned = 'new'; draw(); } }));
    on('tune', () => { tuned = tuned ? null : 'new'; draw(); });
    on('ready', () => r.setMe({ ready: !me.ready }));
    on('start', async () => {
      if (r.blocker) return toast(r.blocker, 'warn', 4000);
      if (!r.allReady && !(await modal('<h3>Не все готовы</h3><p>Начать, не дожидаясь остальных?</p>', [{ text: 'Подождать', value: false }, { text: 'Начать', value: true, cls: 'btn-primary' }]))) return;
      if (room === r && r.phase === 'lobby') r.start();
    });
    bindSounds(bar);
  };

  const draw = () => {
    if (!r.me) return;
    if (!r.choosesCar) tuned = null;
    drawTags();
    drawCode();
    drawSide();
    drawEmotes();
    drawBar();
    if (tuned && tuned !== r.me.car + 'ok') tuned = 'new';
    drawTuner();
  };
  let known = r.players.length;
  r.onChange = () => {
    if (r.humans.length > known) sfx.coin();
    known = r.humans.length;
    draw();
  };
  known = r.humans.length;
  r.onEmote = (id, i) => stage.emote(id, i);

  // ники держим под ногами персонажей
  const v = new THREE.Vector3();
  stage.onFrame = () => {
    stage.focus = !!tuned;
    stage.side = window.innerWidth > 900 ? side.offsetWidth / window.innerWidth + 0.02 : 0;
    tags.classList.toggle('away', !!tuned);
    for (const t of tags.children) {
      const p = stage.feet(t.dataset.id, v);
      if (p) t.style.transform = `translate(-50%, 0) translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
    }
  };
  node.onCleanup(() => {
    stage.onFrame = null;
    stage.focus = false;
    stage.deactivate();
    if (r.onChange) r.onChange = null;
    r.onEmote = null;
  });
  draw();
  return node;
});

// ---------- заезд ----------
async function startRace() {
  const r = room;
  initAudio();
  document.activeElement?.blur();
  document.querySelectorAll('.modal-back').forEach((m) => m.remove());
  const ld = (overlay = loadingOverlay('Загрузка…'));
  app.root.firstElementChild?._cleanup?.();
  app.root.innerHTML = '';
  app.showroom.deactivate();
  app.show3d = false;
  const place = mapById((r.play || r.cfg).place);
  if (!r.duo) ld.set(`${place.name}…`);
  const me = (race = new (r.duo ? DuoRace : Race)(app.engine, app.input, r, {
    onLobby: () => r.backToLobby(),
    onLeave: () => { leaveRoom(); endRace('race'); },
  }));
  r.onChange = () => me.sync();
  try {
    await me.load((t) => ld.set(t));
  } catch (e) {
    console.error(e);
    if (race === me) {
      leaveRoom();
      endRace('race');
      toast('Не удалось запустить гонку: ' + esc(e.message), 'warn', 5000);
    }
    return;
  }
  if (race !== me) return me.dispose(); // за время загрузки всех вернули в лобби
  me.sync();
  app.session = me;
  document.body.classList.add('in-game');
  ld.close();
  me.start();
}

function endRace(screenName = 'lobby') {
  const old = race;
  race = null;
  overlay?.close();
  overlay = null;
  app.session = null;
  document.body.classList.remove('in-game');
  if (old && screenName !== null) music.play('menu');
  if (old?.runner) old.dispose();
  else if (old) old.ended = true;
  if (screenName === 'lobby' && !room) screenName = 'race';
  toMenu(screenName);
}
