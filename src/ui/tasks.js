// Задания дня, цели и статистика
import { el, esc } from '../core/utils.js';
import { store } from '../core/save.js';
import { sfx } from '../core/audio.js';
import { registerScreen, screen, topbar, toast, bindSounds } from './app.js';
import { icon } from './icons.js';
import { dailyTasks, goals, claim, hoursLeft } from '../core/tasks.js';
import { TOPICS } from '../data/curriculum.js';
import { MAPS } from '../data/maps.js';
import { BRIDGE } from '../game/bridgePlan.js';
import { lapTime } from '../game/raceHud.js';

const n1 = (v) => (Number.isInteger(v) ? v : v.toFixed(1).replace('.', ','));
const taskRow = (t) => `<div class="task ${t.got ? 'got' : t.done ? 'done' : ''}">${icon(t.icon)}
  <div class="task-mid"><b>${esc(t.t)}</b><div class="task-bar"><i style="width:${(t.v / t.n) * 100}%"></i></div></div><span class="task-n">${n1(t.v)} / ${t.n}</span>
  ${t.got ? '<span class="task-prize">Взято</span>' : t.done ? `<button class="btn btn-go" data-claim="${t.id}">Забрать ${t.r}</button>` : `<span class="task-prize"><span class="coin-ico"></span>${t.r}</span>`}</div>`;

// список с кнопками «Забрать»; draw перерисовывает того, кто показал список
function bindClaims(node, draw) {
  node.querySelectorAll('[data-claim]').forEach((b) => (b.onclick = () => {
    const n = claim(b.dataset.claim);
    if (n) {
      sfx.coin();
      toast(`<span class="coin-ico"></span> +${n} за задание`, 'coin');
    }
    draw();
  }));
  bindSounds(node);
}

export function dailyPanel(onChange) {
  const node = el('<section class="daily glass"></section>');
  const draw = () => {
    node.innerHTML = `<header><b>Задания дня</b><span>новые через ${hoursLeft()}</span></header>${dailyTasks().map(taskRow).join('')}`;
    bindClaims(node, () => { draw(); onChange?.(); });
  };
  draw();
  return node;
}

registerScreen('tasks', () => {
  const node = screen('tasks-screen', [topbar('Задания')]);
  const big = el('<section class="glass goals"></section>');
  const draw = () => {
    const list = goals().sort((a, b) => (b.done && !b.got) - (a.done && !a.got) || a.got - b.got);
    big.innerHTML = `<header><b>Цели</b><span>${list.filter((g) => g.got).length} из ${list.length}</span></header>${list.map(taskRow).join('')}`;
    bindClaims(big, draw);
  };
  draw();
  const wrap = el('<div class="content two"></div>');
  wrap.append(dailyPanel(), big);
  node.appendChild(wrap);
  return node;
});

registerScreen('stats', () => {
  const s = store.s, t = s.stats, node = screen('stats-screen', [topbar('Статистика')]);
  const races = t.races || 0, learned = TOPICS.filter((q) => s.topics[q.id]?.testPassed).length;
  const cell = (v, name) => `<div class="num-cell"><b>${v}</b><span>${name}</span></div>`;
  const best = (key, name) => `<div class="best-row"><span>${esc(name)}</span><b>${s.race.best[key] ? lapTime(s.race.best[key]) : 'нет рекорда'}</b></div>`;
  node.appendChild(el(`<div class="content two">
    <section class="glass"><header><b>За рулём</b></header><div class="nums">
      ${cell(races, 'гонок')}${cell(t.wins || 0, 'побед')}${cell(races ? Math.round(((t.wins || 0) / races) * 100) + '%' : '0%', 'доля побед')}
      ${cell(n1(Math.round((t.m || 0) / 100) / 10), 'км проехано')}${cell(t.bridges || 0, 'мостов вдвоём')}${cell(s.cars.owned.length, 'машин в гараже')}</div></section>
    <section class="glass"><header><b>Правила</b></header><div class="nums">
      ${cell(`${learned}/${TOPICS.length}`, 'тем сдано')}${cell(t.answers || 0, 'верных ответов')}${cell(t.practice || 0, 'практик пройдено')}
      ${cell(s.exam.passed, 'экзаменов сдано')}${cell(s.exam.attempts, 'попыток экзамена')}${cell(s.totalEarned, 'монет за всё время')}</div></section>
    <section class="glass"><header><b>Лучший круг</b></header>${MAPS.map((m) => best(m.id, m.name)).join('')}</section>
    <section class="glass"><header><b>Разрушающийся мост</b></header>${Object.entries(BRIDGE).map(([k, b]) => best('bridge-' + k, `${b.name} уровень`)).join('')}</section>
    <p class="muted">Гонки, километры и ответы считаются с этого обновления, рекорды и темы сохранились.</p>
  </div>`));
  return node;
});

