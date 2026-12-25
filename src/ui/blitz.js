// Блиц-игра: знаки, разметка или вопросы темы на скорость
import { el, esc, shuffle } from '../core/utils.js';
import { store } from '../core/save.js';
import { count } from '../core/tasks.js';
import { sfx } from '../core/audio.js';
import { loadSigns, loadMarkup, loadQuestions } from '../core/data.js';
import { registerScreen, go, screen, topbar, reward, bindSounds } from './app.js';
import { topicById, REWARDS } from '../data/curriculum.js';

const shortDesc = (d) => {
  let s = d.replace(/\s+/g, ' ').trim();
  const cut = s.search(/[.;]/);
  if (cut > 20) s = s.slice(0, cut);
  if (s.length > 110) s = s.slice(0, 107).replace(/\s\S*$/, '') + '…';
  return s;
};

async function makeDeck(source, topic) {
  if (source === 'signs') {
    const signs = (await loadSigns()).filter((s) => s.img && s.title);
    return () => {
      const s = signs[Math.floor(Math.random() * signs.length)];
      const same = shuffle(signs.filter((x) => x.group === s.group && x.title !== s.title)).slice(0, 3);
      const opts = shuffle([s.title, ...same.map((x) => x.title)]);
      return { img: `./pdd/signs/${s.img}`, prompt: 'Что означает этот знак?', opts, correct: opts.indexOf(s.title), note: `Знак ${s.num}` };
    };
  }
  if (source === 'markup') {
    const mk = (await loadMarkup()).filter((m) => m.img && m.desc).map((m) => ({ ...m, short: shortDesc(m.desc) }));
    return () => {
      const m = mk[Math.floor(Math.random() * mk.length)];
      const others = shuffle(mk.filter((x) => x.short !== m.short)).slice(0, 3);
      const opts = shuffle([m.short, ...others.map((x) => x.short)]);
      return { img: `./pdd/markup/${m.img}`, prompt: 'Что обозначает эта разметка?', opts, correct: opts.indexOf(m.short), note: `Разметка ${m.num}`, wide: true };
    };
  }
  const qs = (await loadQuestions()).filter((q) => q.topics.some((x) => topic.qTopics.includes(x)));
  let bag = [];
  return () => {
    if (!bag.length) bag = shuffle(qs);
    const q = bag.pop();
    return { img: q.img ? `./pdd/img/${q.img}` : null, prompt: q.q, opts: q.a, correct: q.c, note: q.ticket ? `Билет ${q.ticket}` : '', long: true };
  };
}

registerScreen('blitz', ({ id }) => {
  const t = topicById(id);
  const pr = t.practice;
  const node = screen('blitz-screen', [topbar(pr.title, { backTo: () => go('topic', { id }, { replace: true }) })]);
  const target = pr.source === 'topic' ? 6 : 10;
  const body = el(`<div class="content narrow">
    <div class="blitz-intro glass">
      <div class="bi-icon">⚡</div>
      <h2>${esc(pr.title)}</h2>
      <p>У вас <b>60 секунд</b>. Верный ответ: +1 очко и +2 секунды, серия из 3 подряд удваивает очки. Ошибка отнимает 5 секунд.</p>
      <p>Чтобы пройти практику, наберите <b>${target}</b> очков.</p>
      <button class="btn btn-primary btn-lg" data-act="go">Старт!</button>
    </div>
  </div>`);
  node.appendChild(body);
  let raf = 0;
  let keyHandler = null;
  const onKey = (e) => keyHandler?.(e);
  window.addEventListener('keydown', onKey);
  node.onCleanup(() => {
    cancelAnimationFrame(raf);
    window.removeEventListener('keydown', onKey);
  });

  body.querySelector('[data-act="go"]').onclick = async () => {
    const next = await makeDeck(pr.source, t);
    let time = 60, score = 0, streak = 0, answered = 0, right = 0;
    let last = performance.now();
    let locked = false;
    body.innerHTML = `<div class="blitz-hud"><div class="bh-score">0</div><div class="bh-time"><div></div></div><div class="bh-streak"></div></div><div class="blitz-slot"></div>`;
    const slot = body.querySelector('.blitz-slot');
    const tbar = body.querySelector('.bh-time > div');
    const scoreEl = body.querySelector('.bh-score');
    const streakEl = body.querySelector('.bh-streak');
    let ended = false;
    const loop = (now) => {
      const dt = (now - last) / 1000;
      last = now;
      time -= dt;
      tbar.style.width = `${Math.max(0, (time / 60) * 100)}%`;
      tbar.classList.toggle('warn', time < 10);
      if (time <= 0) return end();
      raf = requestAnimationFrame(loop);
    };
    const show = () => {
      const c = next();
      locked = false;
      const card = el(`<div class="blitz-card glass ${c.long ? 'long' : ''}">
        ${c.img ? `<div class="bc-img ${c.wide ? 'wide' : ''}"><img src="${c.img}" alt=""></div>` : ''}
        <div class="bc-prompt">${esc(c.prompt)}</div>
        <div class="bc-opts">${c.opts.map((o, i) => `<button class="bc-opt" data-i="${i}"><span class="q-k">${i + 1}</span>${esc(o)}</button>`).join('')}</div>
        <div class="bc-note">${esc(c.note || '')}</div>
      </div>`);
      const pick = (i) => {
        if (locked || ended) return;
        locked = true;
        answered++;
        const ok = i === c.correct;
        card.querySelectorAll('.bc-opt').forEach((b) => {
          const bi = +b.dataset.i;
          if (bi === c.correct) b.classList.add('right');
          else if (bi === i) b.classList.add('wrong');
        });
        if (ok) {
          right++;
          streak++;
          const pts = streak >= 3 ? 2 : 1;
          score += pts;
          time = Math.min(60, time + 2);
          sfx.right();
          card.classList.add('ok');
        } else {
          streak = 0;
          time -= 5;
          sfx.wrong();
          card.classList.add('bad');
        }
        scoreEl.textContent = score;
        scoreEl.classList.remove('pop');
        void scoreEl.offsetWidth;
        scoreEl.classList.add('pop');
        streakEl.textContent = streak >= 3 ? `🔥 серия ×${streak} — очки ×2` : streak ? `серия ${streak}` : '';
        setTimeout(() => !ended && show(), ok ? 450 : 1100);
      };
      card.querySelectorAll('.bc-opt').forEach((b) => (b.onclick = () => pick(+b.dataset.i)));
      keyHandler = (e) => {
        const n = parseInt(e.key, 10);
        if (n >= 1 && n <= c.opts.length) pick(n - 1);
      };
      slot.innerHTML = '';
      slot.appendChild(card);
      bindSounds(card);
    };
    const end = () => {
      ended = true;
      keyHandler = null;
      cancelAnimationFrame(raf);
      const prog = store.topic(id);
      const passed = score >= target;
      const first = passed && !prog.practicePassed;
      const factor = prog.practicePassed ? REWARDS.repeatFactor : 1;
      const coins = Math.round(Math.min(REWARDS.practiceMax, score * 6) * factor * (passed ? 1 : 0.4));
      prog.practiceBest = Math.max(prog.practiceBest || 0, score);
      if (passed) {
        prog.practicePassed = true;
        count('practice');
      }
      store.save();
      if (coins) reward(coins, 'за блиц');
      passed ? sfx.success() : sfx.fail();
      slot.innerHTML = '';
      body.querySelector('.blitz-hud').remove();
      const res = el(`<div class="result glass">
        <div class="ring ${passed ? 'ok' : 'bad'}" style="--p:${Math.min(100, (score / target) * 100)}"><span>${score}</span></div>
        <h2>${passed ? (first ? 'Практика пройдена!' : 'Отличный результат!') : 'Почти получилось'}</h2>
        <p>Ответов: ${answered}, верных: ${right}. ${passed ? '' : `Нужно ${target} очков.`}</p>
        ${coins ? `<div class="res-coins"><span class="coin-ico"></span> +${coins}</div>` : ''}
        <div class="res-btns"><button class="btn" data-act="topic">К теме</button><button class="btn btn-primary" data-act="again">Ещё раз</button></div>
      </div>`);
      slot.appendChild(res);
      bindSounds(res);
      res.querySelector('[data-act="topic"]').onclick = () => go('topic', { id }, { replace: true });
      res.querySelector('[data-act="again"]').onclick = () => go('blitz', { id }, { replace: true });
    };
    show();
    raf = requestAnimationFrame(loop);
  };
  return node;
});
