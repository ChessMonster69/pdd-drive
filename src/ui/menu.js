// Главное меню и настройки
import { el, esc } from '../core/utils.js';
import { store } from '../core/save.js';
import { setVolume } from '../core/audio.js';
import { music, MUSIC_AUTHORS } from '../core/music.js';
import { app, registerScreen, go, screen, topbar, coinsBadge, modal, toast } from './app.js';
import { TOPICS } from '../data/curriculum.js';
import { carById } from '../data/cars.js';
import { characterImage } from '../data/characters.js';
import { flagIcon } from '../data/flags.js';
import { accountButton, accountCard } from './account.js';

const ICON = {
  race: '<svg viewBox="0 0 48 48"><path d="M8 4h4v40H8zM14 6h26v24H14z"/><path class="cut" d="M14 6h6.5v6H14zM27 6h6.5v6H27zM20.5 12H27v6h-6.5zM33.5 12H40v6h-6.5zM14 18h6.5v6H14zM27 18h6.5v6H27zM20.5 24H27v6h-6.5zM33.5 24H40v6h-6.5z"/></svg>',
  topics: '<svg viewBox="0 0 48 48"><path d="M4 9c8-3 14-2 18 2v30c-4-4-10-5-18-2zM44 9c-8-3-14-2-18 2v30c4-4 10-5 18-2z"/></svg>',
  freeride: '<svg viewBox="0 0 48 48"><path d="M18 5h12l13 39H5z"/><path class="cut" d="M22.5 9h3l.4 6h-3.8zM21.7 20h4.6l.5 8h-5.6zM20.9 33h6.2l.6 9h-7.4z"/></svg>',
  exam: '<svg viewBox="0 0 48 48"><path d="M8 4h32v40H8z"/><path class="cut" d="m14 15 3-3 3 3 6-6 3 3-9 9zM14 29l3-3 3 3 6-6 3 3-9 9zM14 38h20v3H14z"/></svg>',
};

function overallProgress() {
  let done = 0;
  for (const t of TOPICS) {
    const p = store.s.topics[t.id];
    if (!p) continue;
    done += (p.theory ? 1 : 0) + (p.testPassed ? 1 : 0) + (p.practicePassed ? 1 : 0);
  }
  return done / (TOPICS.length * 3);
}

registerScreen('menu', () => {
  app.showroom.activate();
  app.showroom.offsetX = window.innerWidth > 900 ? 0.45 : 0;
  const s = store.s;
  const car = carById(s.cars.selected);
  app.showroom.setCar(car.id, s.cars.colors[car.id] || '#d8342c');
  const prog = overallProgress();
  const next = TOPICS.find((t) => !store.s.topics[t.id]?.testPassed) || TOPICS[TOPICS.length - 1];
  const node = screen('menu-screen', [
    el(`<div class="menu-top"><button class="me" data-go="characters" title="Сменить персонажа"><img src="${characterImage(s.character)}" alt=""><span>${s.flag ? flagIcon(s.flag) : ''}<b>${esc(s.race?.name || 'Игрок')}</b></span></button></div>`),
    el(`<div class="hero"><div class="logo"><span class="logo-a">ПДД</span><span class="logo-b">ДРАЙВ</span></div><div class="hero-arrows"></div></div>`),
    el(`<div class="menu-panel">
      <nav class="board">
        <button data-go="race">${ICON.race}<b>Гонки</b><small>5 карт, день и ночь, друзья и боты</small></button>
        <button data-go="topics">${ICON.topics}<b>Обучение</b><small>теория, тесты, практика</small></button>
        <button data-go="freeride">${ICON.freeride}<b>Свободная езда</b><small>Москва и Чебоксары</small></button>
        <button data-go="exam">${ICON.exam}<b>Экзамен</b><small>20 вопросов как в ГИБДД</small></button>
      </nav>
      <div class="menu-row">
        <button class="btn" data-go="garage">Гараж</button><button class="btn" data-go="tuning">Тюнинг</button><button class="btn" data-go="characters">Персонаж</button><button class="btn" data-go="settings">Настройки</button>
      </div>
      <div class="menu-progress glass">
        <div class="mp-row"><span>Пройдено правил</span><b>${Math.round(prog * 100)}%</b></div>
        <div class="bar"><div style="width:${prog * 100}%"></div></div>
        <div class="mp-next">Дальше: <b>${esc(next.title)}</b></div>
      </div>
    </div>`),
    el('<button class="now-play" title="Другая музыка"></button>'),
  ]);
  const np = node.querySelector('.now-play');
  const song = () => (np.innerHTML = music.now ? `<i></i><b>${esc(music.now.name)}</b><small>${esc(music.now.by)}</small>` : '');
  song();
  np.onclick = () => music.next();
  node.onCleanup(music.onTrack(song));
  const top = node.querySelector('.menu-top');
  top.prepend(accountButton(node));
  top.appendChild(coinsBadge());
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
