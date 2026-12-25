// Главное меню и настройки
import { el, esc } from '../core/utils.js';
import { store } from '../core/save.js';
import { setVolume } from '../core/audio.js';
import { music, MUSIC_AUTHORS } from '../core/music.js';
import { app, registerScreen, go, screen, topbar, coinsBadge, modal, toast } from './app.js';
import { TOPICS } from '../data/curriculum.js';
import { carById } from '../data/cars.js';
import { characterImage } from '../data/characters.js';
import { flagIcon, flagName } from '../data/flags.js';
import { randomNick } from '../data/nicks.js';
import { cleanName } from '../core/names.js';
import { readyCount } from '../core/tasks.js';
import { icon } from './icons.js';
import { dailyPanel } from './tasks.js';
import { openFriends, mailBadge } from './friends.js';
import { pickFlag } from './flags.js';
import { accountButton, accountCard } from './account.js';

function overallProgress() {
  let done = 0;
  for (const t of TOPICS) {
    const p = store.s.topics[t.id];
    if (!p) continue;
    done += (p.theory ? 1 : 0) + (p.testPassed ? 1 : 0) + (p.practicePassed ? 1 : 0);
  }
  return done / (TOPICS.length * 3);
}

// ник, персонаж и флаг: меняются прямо в меню
function profilePlate(node) {
  const s = store.s;
  if (!s.race.name) {
    s.race.name = randomNick();
    store.save();
  }
  const p = el(`<div class="plate glass">
    <button class="plate-face" data-face title="Сменить персонажа"><img src="${characterImage(s.character)}" alt="Ваш персонаж"></button>
    <div class="plate-mid"><label class="plate-name"><input maxlength="16" value="${esc(s.race.name)}" aria-label="Никнейм" title="Нажмите, чтобы сменить никнейм" spellcheck="false" autocomplete="off">${icon('pencil')}</label>
      <div class="plate-row"><button data-flag title="${esc(flagName(s.flag))}: сменить флаг">${flagIcon(s.flag) || '<i class="flag none"></i>'}Флаг</button><button data-dice title="Придумать никнейм за меня">${icon('dice')}Другой ник</button></div></div></div>`);
  const inp = p.querySelector('input');
  const keep = (v) => {
    s.race.name = inp.value = cleanName(v);
    store.save();
  };
  inp.onfocus = () => inp.select();
  inp.onkeydown = (e) => { // со скобками: если вернуть false, браузер не введёт символ
    if (e.key === 'Enter') inp.blur();
  };
  inp.onblur = () => inp.value !== s.race.name && keep(inp.value);
  p.querySelector('[data-face]').onclick = () => go('characters');
  p.querySelector('[data-dice]').onclick = () => keep(randomNick());
  p.querySelector('[data-flag]').onclick = () => pickFlag(s.flag, (f) => {
    s.flag = f;
    store.save();
    go('menu', {}, { replace: true });
  });
  const wrap = el('<div class="plate-wrap"></div>');
  wrap.append(p, accountButton(node));
  return wrap;
}

registerScreen('menu', () => {
  app.showroom.activate();
  app.showroom.offsetX = window.innerWidth > 900 ? -0.45 : 0;
  const s = store.s;
  const car = carById(s.cars.selected);
  app.showroom.setCar(car.id, s.cars.colors[car.id] || '#d8342c');
  const prog = Math.round(overallProgress() * 100);
  const next = TOPICS.find((t) => !s.topics[t.id]?.testPassed) || TOPICS[TOPICS.length - 1];
  const item = (id, ico, name) => `<button class="mbtn" data-go="${id}">${icon(ico)}<b>${name}</b></button>`;
  const node = screen('menu-screen', [
    el('<div class="menu-top"><div class="menu-tools"></div></div>'),
    el(`<nav class="menu-nav">
      <button class="mbtn play" data-go="race">${icon('flag')}<b>Играть</b>${icon('next')}</button>
      <button class="mbtn learn" data-go="topics">${icon('book')}<b>Учить ПДД</b>${icon('next')}</button>
      ${item('garage', 'garage', 'Гараж')}${item('tuning', 'tune', 'Тюнинг')}${item('tasks', 'star', 'Задания')}${item('stats', 'stats', 'Статистика')}
      <button class="mbtn" data-friends>${icon('friends')}<b>Друзья</b></button>
    </nav>`),
    el('<div class="menu-right"></div>'),
    el('<button class="now-play" title="Другая музыка"></button>'),
  ]);
  node.querySelector('.menu-top').prepend(profilePlate(node));
  const tools = node.querySelector('.menu-tools');
  tools.append(coinsBadge(), el(`<button class="btn-icon" data-friends title="Сообщения друзей">${icon('mail')}</button>`), el(`<button class="btn-icon" data-go="settings" title="Настройки">${icon('gear')}</button>`));

  const star = node.querySelector('[data-go="tasks"]');
  const stars = () => {
    star.querySelector('.badge')?.remove();
    const n = readyCount();
    if (n) star.appendChild(el(`<i class="badge">${n}</i>`));
  };
  stars();
  const right = node.querySelector('.menu-right');
  right.append(dailyPanel(stars), el(`<section class="study glass"><header><b>Правила</b><span>пройдено ${prog}%</span></header><div class="task-bar"><i style="width:${prog}%"></i></div>
    <p>Дальше: <b>${esc(next.title)}</b></p><div class="study-row"><button class="btn btn-primary" data-next>Продолжить</button><button class="btn" data-go="exam">${icon('exam')}Экзамен</button></div></section>`));
  right.querySelector('[data-next]').onclick = () => go('topic', { id: next.id });

  const np = node.querySelector('.now-play');
  const song = () => (np.innerHTML = music.now ? `<i></i><b>${esc(music.now.name)}</b><small>${esc(music.now.by)}</small>` : '');
  song();
  np.onclick = () => music.next();
  node.onCleanup(music.onTrack(song));
  const fr = [...node.querySelectorAll('[data-friends]')];
  fr.forEach((b) => (b.onclick = openFriends));
  mailBadge(node, fr);
  for (const b of node.querySelectorAll('[data-go]')) b.onclick = () => go(b.dataset.go);
  return node;
});

registerScreen('settings', () => {
  const st = store.s.settings;
  const node = screen('settings-screen', [topbar('Настройки')]);
  const body = el(`<div class="content narrow">
    <div class="card glass">
      <h3>Графика</h3>
      <div class="seg" data-key="quality">
        <button data-v="low">Низкая</button><button data-v="medium">Средняя</button><button data-v="high">Высокая</button>
      </div>
      <p class="muted">Высокая — мягкие тени, свечение фар и окон, больше деревьев и машин. Если игра тормозит — выберите среднюю или низкую.</p>
      <h3>Плотность трафика</h3>
      <div class="seg" data-key="traffic">
        <button data-v="0.5">Мало</button><button data-v="1">Норма</button><button data-v="1.4">Много</button>
      </div>
      <h3>Камера по умолчанию</h3>
      <div class="seg" data-key="camera">
        <button data-v="chase">Сзади</button><button data-v="fpv">Из салона</button><button data-v="hood">С капота</button><button data-v="top">Сверху</button>
      </div>
      <h3>Музыка</h3>
      <input type="range" min="0" max="1" step="0.05" value="${st.music}" class="range" data-key="music">
      <h3>Общая громкость</h3>
      <input type="range" min="0" max="1" step="0.05" value="${st.volume}" class="range" data-key="volume">
    </div>
    <div class="card glass">
      <h3>Обучение</h3>
      <label class="check"><input type="checkbox" data-key="unlockAll" ${st.unlockAll ? 'checked' : ''}> Открыть все темы сразу</label>
      <button class="btn btn-danger" data-act="reset">Сбросить весь прогресс</button>
    </div>
    <div class="card glass">
      <h3>Управление</h3>
      <div class="keys">
        <div><kbd>W</kbd><kbd>↑</kbd> газ</div><div><kbd>S</kbd><kbd>↓</kbd> тормоз / задний ход</div>
        <div><kbd>A</kbd><kbd>D</kbd> руль</div><div><kbd>Space</kbd> ручной тормоз, занос</div>
        <div><kbd>Shift</kbd> нитро (в гонках)</div><div><kbd>M</kbd> вся карта (в гонках)</div>
        <div><kbd>Q</kbd> левый поворотник</div><div><kbd>E</kbd> правый поворотник</div>
        <div><kbd>X</kbd> аварийная сигнализация</div><div><kbd>T</kbd> знак аварийной остановки</div>
        <div><kbd>L</kbd> ближний свет</div><div><kbd>K</kbd> дальний свет</div>
        <div><kbd>B</kbd> ремень безопасности</div><div><kbd>P</kbd> стояночный тормоз</div>
        <div><kbd>H</kbd> клаксон</div><div><kbd>C</kbd> следующая камера</div>
        <div><kbd>1</kbd><kbd>2</kbd><kbd>3</kbd><kbd>4</kbd> сзади, из салона, с капота, сверху</div><div><kbd>J</kbd> другая музыка (в гонках)</div>
        <div><kbd>V</kbd> взгляд назад</div><div><kbd>R</kbd> вернуть на дорогу</div>
        <div><kbd>N</kbd> время суток (свободная езда)</div><div><kbd>Esc</kbd> пауза</div>
        <div>Мышь (зажать) — осмотреться</div><div>Колесо — масштаб вида сверху</div>
      </div>
      <p class="muted">Поддерживается геймпад (Xbox/PlayStation) и сенсорное управление на телефоне.</p>
    </div>
    <div class="card glass">
      <h3>Об игре</h3>
      <p class="muted">Теория составлена по Правилам дорожного движения РФ. Вопросы тестов и экзамена — из официальных экзаменационных билетов ГИБДД категорий «A, B» (набор данных <a href="https://github.com/etspring/pdd_russia" target="_blank" rel="noopener">etspring/pdd_russia</a>).</p>
      <p class="muted">Улицы, здания, светофоры и переходы Москвы и Чебоксар — © участники <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>, лицензия ODbL.</p>
      <p class="muted">Контуры трасс Зандворт, Монца и Сахир — © участники OpenStreetMap. Персонажи, гоночные машины, фонари и трибуны — <a href="https://kenney.nl" target="_blank" rel="noopener">Kenney</a>, лицензия CC0. Деревья и скалы — Kenney Nature Kit. Небо, асфальт, трава, песок и снег — <a href="https://polyhaven.com" target="_blank" rel="noopener">Poly Haven</a>, CC0. Флаги — <a href="https://github.com/lipis/flag-icons" target="_blank" rel="noopener">flag-icons</a>, лицензия MIT.</p>
      <p class="muted">Музыка с <a href="https://opengameart.org" target="_blank" rel="noopener">OpenGameArt</a>, CC0: ${MUSIC_AUTHORS.map(esc).join('; ')}.</p>
      <p class="muted">Игра — учебный тренажёр и не заменяет занятий в автошколе.</p>
    </div>
  </div>`);
  node.appendChild(body);
  body.prepend(accountCard(node));
  for (const seg of body.querySelectorAll('.seg')) {
    const key = seg.dataset.key;
    const mark = () => seg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', String(st[key]) === b.dataset.v));
    mark();
    seg.querySelectorAll('button').forEach((b) => {
      b.onclick = () => {
        st[key] = isNaN(+b.dataset.v) ? b.dataset.v : +b.dataset.v;
        store.save();
        mark();
        if (key === 'quality') {
          st.autoQuality = false;
          store.save();
          app.engine.setQuality(st.quality);
        }
      };
    });
  }
  body.querySelector('[data-key="volume"]').oninput = (e) => {
    st.volume = +e.target.value;
    setVolume(st.volume);
    music.refresh();
    store.save();
  };
  body.querySelector('[data-key="music"]').oninput = (e) => {
    st.music = +e.target.value;
    music.refresh();
    store.save();
  };
  body.querySelector('[data-key="unlockAll"]').onchange = (e) => {
    st.unlockAll = e.target.checked;
    store.save();
  };
  body.querySelector('[data-act="reset"]').onclick = async () => {
    const ok = await modal('<h3>Сбросить прогресс?</h3><p>Монеты, машины и результаты по всем темам будут удалены.</p>', [
      { text: 'Отмена', value: false },
      { text: 'Сбросить', value: true, cls: 'btn-danger' },
    ]);
    if (ok) {
      store.reset();
      toast('Прогресс сброшен');
      go('menu', {}, { replace: true });
    }
  };
  return node;
});
