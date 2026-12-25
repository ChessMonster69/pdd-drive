// Тесты по темам и экзамен по билетам ГИБДД
import { el, esc, shuffle, formatTime } from '../core/utils.js';
import { store } from '../core/save.js';
import { count } from '../core/tasks.js';
import { sfx } from '../core/audio.js';
import { loadQuestions } from '../core/data.js';
import { registerScreen, go, screen, topbar, reward, modal, bindSounds, loader } from './app.js';
import { topicById, REWARDS, TOPICS } from '../data/curriculum.js';

function questionView(q, { index, total, onAnswer, onNext, label = '' }) {
  const order = q.a.map((_, i) => i);
  const card = el(`<div class="q-card glass">
    <div class="q-head"><span>Вопрос ${index + 1} из ${total}</span><span class="q-src">${q.ticket ? `Билет ${q.ticket}${q.num ? ', вопрос ' + q.num : ''}` : ''}${label}</span></div>
    ${q.img ? `<div class="q-img"><img src="./pdd/img/${q.img}" alt=""></div>` : ''}
    <div class="q-text">${esc(q.q)}</div>
    <div class="q-answers">${order.map((i, k) => `<button class="q-ans" data-i="${i}"><span class="q-k">${k + 1}</span><span>${esc(q.a[i])}</span></button>`).join('')}</div>
    <div class="q-explain"></div>
    <div class="q-foot"><button class="btn btn-primary q-next" disabled>Далее →</button></div>
  </div>`);
  let answered = false;
  const pick = (i) => {
    if (answered) return;
    answered = true;
    const ok = i === q.c;
    for (const b of card.querySelectorAll('.q-ans')) {
      const bi = +b.dataset.i;
      b.disabled = true;
      if (bi === q.c) b.classList.add('right');
      else if (bi === i) b.classList.add('wrong');
    }
    const ex = card.querySelector('.q-explain');
    ex.innerHTML = `<div class="qe-verdict ${ok ? 'ok' : 'bad'}">${ok ? 'Верно!' : 'Неверно'}</div>${q.tip ? `<div class="qe-tip">${esc(q.tip)}</div>` : ''}`;
    ex.classList.add('show');
    ok ? sfx.right() : sfx.wrong();
    card.querySelector('.q-next').disabled = false;
    onAnswer(ok, i);
  };
  for (const b of card.querySelectorAll('.q-ans')) b.onclick = () => pick(+b.dataset.i);
  card.querySelector('.q-next').onclick = () => onNext();
  card._key = (e) => {
    const n = parseInt(e.key, 10);
    if (!answered && n >= 1 && n <= q.a.length) pick(order[n - 1]);
    else if (answered && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      onNext();
    }
  };
  return card;
}

registerScreen('quiz', ({ id }) => {
  const t = topicById(id);
  const node = screen('quiz-screen', [topbar(`Тест: ${t.title}`, { backTo: () => go('topic', { id }, { replace: true }) })]);
  const body = el(`<div class="content narrow"><div class="quiz-bar"><div></div></div><div class="quiz-slot">${loader()}</div></div>`);
  node.appendChild(body);
  let keyHandler = null;
  const onKey = (e) => keyHandler?.(e);
  window.addEventListener('keydown', onKey);
  node.onCleanup(() => window.removeEventListener('keydown', onKey));

  loadQuestions().then((all) => {
    const pool = all.filter((q) => q.topics.some((x) => t.qTopics.includes(x)));
    const qs = shuffle(pool).slice(0, Math.min(10, pool.length));
    let i = 0, correct = 0;
    const wrong = [];
    const slot = body.querySelector('.quiz-slot');
    const bar = body.querySelector('.quiz-bar > div');
    const show = () => {
      bar.style.width = `${(i / qs.length) * 100}%`;
      const v = questionView(qs[i], {
        index: i, total: qs.length,
        onAnswer: (ok) => {
          if (ok) correct++;
          else wrong.push(qs[i]);
        },
        onNext: () => {
          i++;
          if (i < qs.length) show();
          else finish();
        },
      });
      keyHandler = v._key;
      slot.innerHTML = '';
      slot.appendChild(v);
      bindSounds(v);
    };
    const finish = () => {
      keyHandler = null;
      bar.style.width = '100%';
      const pct = Math.round((correct / qs.length) * 100);
      const passed = pct >= 80;
      const prog = store.topic(id);
      const firstPass = passed && !prog.testPassed;
      const factor = prog.testPassed ? REWARDS.repeatFactor : 1;
      prog.testBest = Math.max(prog.testBest || 0, pct);
      if (passed) prog.testPassed = true;
      store.save();
      let coins = Math.round(correct * REWARDS.testCorrect * factor);
      if (firstPass) coins += REWARDS.testPass;
      if (correct) count('answers', correct);
      if (passed) count('tests');
      if (coins) reward(coins, passed ? 'за тест' : 'за верные ответы');
      passed ? sfx.success() : sfx.fail();
      const idx = TOPICS.findIndex((x) => x.id === id);
      slot.innerHTML = '';
      const res = el(`<div class="result glass">
        <div class="ring ${passed ? 'ok' : 'bad'}" style="--p:${pct}"><span>${pct}%</span></div>
        <h2>${passed ? 'Тест сдан!' : 'Тест не сдан'}</h2>
        <p>${correct} из ${qs.length} правильных ответов. ${passed ? (firstPass && idx < TOPICS.length - 1 ? `Открыта следующая тема: «${esc(TOPICS[idx + 1].title)}».` : '') : 'Нужно не менее 80%. Повторите теорию и попробуйте снова.'}</p>
        ${coins ? `<div class="res-coins"><span class="coin-ico"></span> +${coins}</div>` : ''}
        ${wrong.length ? `<details class="res-wrong"><summary>Ошибки (${wrong.length})</summary>${wrong.map((q) => `<div class="rw"><b>${esc(q.q)}</b><div class="rw-a">✓ ${esc(q.a[q.c])}</div>${q.tip ? `<div class="rw-tip">${esc(q.tip)}</div>` : ''}</div>`).join('')}</details>` : ''}
        <div class="res-btns">
          <button class="btn" data-act="again">Ещё раз</button>
          ${passed ? '<button class="btn btn-primary" data-act="practice">К практике →</button>' : '<button class="btn btn-primary" data-act="theory">Повторить теорию</button>'}
        </div>
      </div>`);
      slot.appendChild(res);
      bindSounds(res);
      res.querySelector('[data-act="again"]').onclick = () => go('quiz', { id }, { replace: true });
      const pBtn = res.querySelector('[data-act="practice"]');
      if (pBtn) pBtn.onclick = () => go(t.practice.kind === 'drive' ? 'brief' : 'blitz', { id }, { replace: true });
      const tBtn = res.querySelector('[data-act="theory"]');
      if (tBtn) tBtn.onclick = () => go('theory', { id, step: 0 }, { replace: true });
    };
    if (!qs.length) {
      slot.innerHTML = '<p>Нет вопросов по этой теме.</p>';
      return;
    }
    show();
  });
  return node;
});

// ---------------- экзамен ----------------
registerScreen('exam', () => {
  const node = screen('quiz-screen exam-screen', [topbar('Экзамен')]);
  const body = el(`<div class="content narrow">
    <div class="exam-intro glass">
      <h2>Теоретический экзамен</h2>
      <p>Как в ГИБДД: <b>20 вопросов</b> одного билета, <b>20 минут</b>.</p>
      <ul>
        <li>Без ошибок — экзамен сдан.</li>
        <li>За каждую ошибку (максимум 2) добавляются <b>5 дополнительных вопросов</b> и 5 минут. В дополнительных вопросах ошибаться нельзя.</li>
        <li>3 ошибки и больше — экзамен не сдан.</li>
      </ul>
      <div class="exam-stats">Попыток: ${store.s.exam.attempts} · Сдано: ${store.s.exam.passed}</div>
      <div class="exam-choose">
        <button class="btn btn-primary btn-lg" data-act="random">Случайный билет</button>
        <select class="select" data-act="ticket"><option value="">Выбрать билет…</option>${Array.from({ length: 40 }, (_, i) => `<option value="${i + 1}">Билет ${i + 1}</option>`).join('')}</select>
      </div>
    </div>
  </div>`);
  node.appendChild(body);
  let timerId = null;
  let keyHandler = null;
  const onKey = (e) => keyHandler?.(e);
  window.addEventListener('keydown', onKey);
  node.onCleanup(() => {
    window.removeEventListener('keydown', onKey);
    clearInterval(timerId);
  });

  const start = async (ticket) => {
    const all = await loadQuestions();
    let qs = all.filter((q) => q.ticket === ticket).sort((a, b) => (a.num || 0) - (b.num || 0));
    if (qs.length < 20) qs = shuffle(all).slice(0, 20);
    qs = qs.slice(0, 20);
    store.s.exam.attempts++;
    store.save();
    let i = 0, errors = 0, extraErrors = 0, extraStart = qs.length;
    let timeLeft = 20 * 60;
    const used = new Set(qs.map((q) => q.id));
    body.innerHTML = `<div class="exam-top glass"><span class="exam-ticket">Билет ${ticket}</span><span class="exam-err">Ошибок: 0</span><span class="exam-timer">20:00</span></div><div class="quiz-bar"><div></div></div><div class="quiz-slot"></div>`;
    const slot = body.querySelector('.quiz-slot');
    const bar = body.querySelector('.quiz-bar > div');
    const timerEl = body.querySelector('.exam-timer');
    const errEl = body.querySelector('.exam-err');
    timerId = setInterval(() => {
      timeLeft--;
      timerEl.textContent = formatTime(timeLeft);
      timerEl.classList.toggle('warn', timeLeft < 120);
      if (timeLeft <= 0) finish(false, 'Время вышло');
    }, 1000);
    const addExtra = (q) => {
      const pool = shuffle(all.filter((x) => !used.has(x.id) && x.topics.some((t) => q.topics.includes(t))));
      const more = pool.length >= 5 ? pool.slice(0, 5) : shuffle(all.filter((x) => !used.has(x.id))).slice(0, 5);
      for (const m of more) used.add(m.id);
      qs.push(...more);
      timeLeft += 5 * 60;
    };
    let done = false;
    const show = () => {
      bar.style.width = `${(i / qs.length) * 100}%`;
      const extra = i >= extraStart;
      const v = questionView(qs[i], {
        index: i, total: qs.length, label: extra ? ' · доп. вопрос' : '',
        onAnswer: (ok) => {
          if (ok) return;
          if (extra) {
            extraErrors++;
          } else {
            errors++;
            if (errors <= 2) addExtra(qs[i]);
          }
          errEl.textContent = `Ошибок: ${errors + extraErrors}`;
        },
        onNext: () => {
          if (extraErrors > 0) return finish(false, 'Ошибка в дополнительном вопросе');
          if (errors > 2) return finish(false, 'Больше двух ошибок');
          i++;
          if (i < qs.length) show();
          else finish(true);
        },
      });
      keyHandler = v._key;
      slot.innerHTML = '';
      slot.appendChild(v);
      bindSounds(v);
    };
    const finish = (passed, reason = '') => {
      if (done) return;
      done = true;
      clearInterval(timerId);
      keyHandler = null;
      const ex = store.s.exam;
      const first = passed && ex.passed === 0;
      if (passed) ex.passed++;
      store.save();
      let coins = 0;
      if (passed) coins = Math.round(REWARDS.examPass * (first ? 1 : REWARDS.repeatFactor));
      if (coins) reward(coins, 'за экзамен');
      passed ? sfx.success() : sfx.fail();
      slot.innerHTML = '';
      const res = el(`<div class="result glass">
        <div class="ring ${passed ? 'ok' : 'bad'}" style="--p:${passed ? 100 : 30}"><span>${passed ? '✓' : '✗'}</span></div>
        <h2>${passed ? 'Экзамен сдан!' : 'Экзамен не сдан'}</h2>
        <p>${passed ? `Ошибок: ${errors}. Отличная работа!` : esc(reason)}</p>
        ${coins ? `<div class="res-coins"><span class="coin-ico"></span> +${coins}</div>` : ''}
        <div class="res-btns"><button class="btn" data-act="menu">В меню</button><button class="btn btn-primary" data-act="again">Другой билет</button></div>
      </div>`);
      slot.appendChild(res);
      bindSounds(res);
      res.querySelector('[data-act="menu"]').onclick = () => go('menu', {}, { replace: true });
      res.querySelector('[data-act="again"]').onclick = () => go('exam', {}, { replace: true });
    };
    show();
  };
  body.querySelector('[data-act="random"]').onclick = () => start(1 + Math.floor(Math.random() * 40));
  body.querySelector('[data-act="ticket"]').onchange = (e) => e.target.value && start(+e.target.value);
  return node;
});

export { modal };
