// Список тем, страница темы и пошаговая теория
import { el, esc, plural } from '../core/utils.js';
import { store } from '../core/save.js';
import { loadSigns, loadMarkup, loadQuestions } from '../core/data.js';
import { registerScreen, go, screen, topbar, reward, back } from './app.js';
import { TOPICS, topicById, REWARDS } from '../data/curriculum.js';
import { icon } from './icons.js';

export function isUnlocked(i) {
  if (store.s.settings.unlockAll || i === 0) return true;
  return !!store.s.topics[TOPICS[i - 1].id]?.testPassed;
}

function stepState(t) {
  const p = store.s.topics[t.id] || {};
  return { theory: !!p.theory, test: !!p.testPassed, practice: !!p.practicePassed, p };
}

registerScreen('topics', () => {
  const node = screen('topics-screen', [topbar('Обучение')]);
  const total = TOPICS.length;
  const done = TOPICS.filter((t) => stepState(t).test).length;
  const wrap = el(`<div class="content">
    <div class="topics-head">
      <div><h2>Темы ПДД</h2><p class="muted">Изучайте по порядку: <b>теория</b> → <b>тест</b> из реального экзамена → <b>практика</b> в городе. Пройденный тест открывает следующую тему.</p></div>
      <button class="btn btn-lg" data-exam>${icon('exam')}Экзамен</button><div class="topics-count glass"><b>${done}</b> / ${total}<small>тем сдано</small></div>
    </div>
    <div class="topics-grid"></div>
  </div>`);
  wrap.querySelector('[data-exam]').onclick = () => go('exam');
  const grid = wrap.querySelector('.topics-grid');
  TOPICS.forEach((t, i) => {
    const st = stepState(t);
    const open = isUnlocked(i);
    const card = el(`<div class="topic-card glass clickable ${open ? '' : 'locked'} ${st.test && st.practice && st.theory ? 'complete' : ''}" style="--accent:${t.color}">
      <div class="tc-num">${i + 1}</div>
      <div class="tc-icon">${t.icon}</div>
      <div class="tc-body">
        <div class="tc-chapter">${esc(t.chapter)}</div>
        <div class="tc-title">${esc(t.title)}</div>
        <div class="tc-steps">
          <span class="${st.theory ? 'ok' : ''}">Теория</span>
          <span class="${st.test ? 'ok' : ''}">Тест${st.p.testBest ? ' ' + st.p.testBest + '%' : ''}</span>
          <span class="${st.practice ? 'ok' : ''}">${t.practice.kind === 'drive' ? 'Вождение' : 'Блиц'}</span>
        </div>
      </div>
      ${open ? '' : '<div class="tc-lock">🔒</div>'}
    </div>`);
    card.onclick = () => open && go('topic', { id: t.id });
    grid.appendChild(card);
  });
  node.appendChild(wrap);
  return node;
});

registerScreen('topic', ({ id }) => {
  const t = topicById(id);
  const st = stepState(t);
  const node = screen('topic-screen', [topbar(t.chapter)]);
  const pr = t.practice;
  const body = el(`<div class="content narrow">
    <div class="topic-hero" style="--accent:${t.color}">
      <div class="th-icon">${t.icon}</div>
      <div><div class="th-chapter">${esc(t.chapter)}</div><h2>${esc(t.title)}</h2></div>
    </div>
    <div class="steps3">
      <div class="step3 glass ${st.theory ? 'done' : 'current'}">
        <div class="s3-n">1</div><div class="s3-t">Теория</div>
        <div class="s3-d">${t.steps.length} ${plural(t.steps.length, 'шаг', 'шага', 'шагов')} по главе ПДД</div>
        <button class="btn ${st.theory ? '' : 'btn-primary'}" data-act="theory">${st.theory ? 'Повторить' : store.s.topics[t.id]?.step ? 'Продолжить' : 'Начать'}</button>
      </div>
      <div class="step3 glass ${st.test ? 'done' : st.theory ? 'current' : ''}">
        <div class="s3-n">2</div><div class="s3-t">Тест</div>
        <div class="s3-d qcount">Вопросы из билетов ГИБДД</div>
        ${st.p.testBest ? `<div class="s3-best">Лучший результат: ${st.p.testBest}%</div>` : ''}
        <button class="btn ${st.theory && !st.test ? 'btn-primary' : ''}" data-act="test">${st.test ? 'Пройти снова' : 'Пройти тест'}</button>
      </div>
      <div class="step3 glass ${st.practice ? 'done' : st.test ? 'current' : ''}">
        <div class="s3-n">3</div><div class="s3-t">Практика</div>
        <div class="s3-d">${pr.kind === 'drive' ? esc(pr.mission.title) + ' — вождение по городу' : esc(pr.title)}</div>
        ${st.p.practiceBest ? `<div class="s3-best">Лучший результат: ${st.p.practiceBest}</div>` : ''}
        <button class="btn ${st.test && !st.practice ? 'btn-primary' : ''}" data-act="practice">${pr.kind === 'drive' ? 'В город' : 'Играть'}</button>
      </div>
    </div>
    <p class="muted center">Монеты: теория +${REWARDS.theoryDone}, верный ответ +${REWARDS.testCorrect}, сдача теста +${REWARDS.testPass}, практика — до +${REWARDS.practiceMax}</p>
  </div>`);
  node.appendChild(body);
  loadQuestions().then((qs) => {
    const n = qs.filter((q) => q.topics.some((x) => t.qTopics.includes(x))).length;
    const d = body.querySelector('.qcount');
    if (d) d.textContent = `${Math.min(10, n)} из ${n} вопросов билетов ГИБДД`;
  });
  body.querySelector('[data-act="theory"]').onclick = () => go('theory', { id, step: st.theory ? 0 : store.s.topics[t.id]?.step || 0 });
  body.querySelector('[data-act="test"]').onclick = () => go('quiz', { id });
  body.querySelector('[data-act="practice"]').onclick = () => (pr.kind === 'drive' ? go('brief', { id }) : go('blitz', { id }));
  return node;
});

let signsMap = null, markupMap = null;
async function media() {
  if (!signsMap) {
    const [s, m] = await Promise.all([loadSigns().catch(() => []), loadMarkup().catch(() => [])]);
    signsMap = new Map(s.map((x) => [x.num, x]));
    markupMap = new Map(m.map((x) => [x.num, x]));
  }
  return { signsMap, markupMap };
}

registerScreen('theory', ({ id, step = 0 }) => {
  const t = topicById(id);
  const prog = store.topic(id);
  const node = screen('theory-screen', [topbar(t.title, { backTo: () => go('topic', { id }, { replace: true }) })]);
  const body = el(`<div class="content narrow">
    <div class="theory-progress"></div>
    <div class="theory-card glass"></div>
    <div class="theory-nav">
      <button class="btn" data-act="prev">← Назад</button>
      <div class="theory-count"></div>
      <button class="btn btn-primary" data-act="next">Далее →</button>
    </div>
  </div>`);
  node.appendChild(body);
  const card = body.querySelector('.theory-card');
  const dots = body.querySelector('.theory-progress');
  let i = Math.min(step, t.steps.length - 1);

  const draw = async () => {
    const s = t.steps[i];
    dots.innerHTML = t.steps.map((_, k) => `<span class="${k < i ? 'done' : k === i ? 'cur' : ''}"></span>`).join('');
    body.querySelector('.theory-count').textContent = `${i + 1} / ${t.steps.length}`;
    card.innerHTML = `<div class="tcard-step">Шаг ${i + 1}</div><h2>${esc(s.t)}</h2><div class="tcard-html">${s.html}</div><div class="tcard-media"></div>${s.tip ? `<div class="tcard-tip"><b>Запомните</b>${esc(s.tip)}</div>` : ''}`;
    card.classList.remove('anim');
    void card.offsetWidth;
    card.classList.add('anim');
    body.querySelector('[data-act="prev"]').disabled = i === 0;
    body.querySelector('[data-act="next"]').textContent = i === t.steps.length - 1 ? 'Завершить ✓' : 'Далее →';
    if (s.signs || s.markup) {
      const { signsMap, markupMap } = await media();
      const box = card.querySelector('.tcard-media');
      const items = [
        ...(s.signs || []).map((n) => ({ n, it: signsMap.get(n), dir: 'signs', label: 'Знак' })),
        ...(s.markup || []).map((n) => ({ n, it: markupMap.get(n), dir: 'markup', label: 'Разметка' })),
      ];
      box.innerHTML = items
        .filter((x) => x.it?.img)
        .map(({ n, it, dir, label }) => `<div class="media-item ${dir}" title="${esc(it.desc || '')}">
          <img src="./pdd/${dir}/${it.img}" alt="${esc(n)}" loading="lazy">
          <div class="mi-num">${label} ${esc(n)}</div>
          ${it.title ? `<div class="mi-title">${esc(it.title)}</div>` : ''}
        </div>`)
        .join('');
      for (const m of box.querySelectorAll('.media-item')) {
        m.onclick = () => m.classList.toggle('expanded');
      }
    }
    // награда за новый шаг
    if (i >= prog.step && !prog.theory) {
      prog.step = i + 1;
      store.save();
      if (i > 0) reward(REWARDS.theoryStep, 'за изучение');
    }
  };
  body.querySelector('[data-act="prev"]').onclick = () => {
    if (i > 0) { i--; draw(); }
  };
  body.querySelector('[data-act="next"]').onclick = () => {
    if (i < t.steps.length - 1) {
      i++;
      draw();
    } else {
      const first = !prog.theory;
      prog.theory = true;
      prog.step = t.steps.length;
      store.save();
      if (first) reward(REWARDS.theoryDone, 'за теорию');
      go('topic', { id }, { replace: true });
    }
  };
  const key = (e) => {
    if (e.key === 'ArrowRight') body.querySelector('[data-act="next"]').click();
    if (e.key === 'ArrowLeft') body.querySelector('[data-act="prev"]').click();
  };
  window.addEventListener('keydown', key);
  node.onCleanup(() => window.removeEventListener('keydown', key));
  draw();
  return node;
});

export { back };
