// Гараж и магазин: покупка машин и покраска
import { el, esc } from '../core/utils.js';
import { store } from '../core/save.js';
import { sfx } from '../core/audio.js';
import { app, registerScreen, go, screen, topbar, toast, modal, bindSounds } from './app.js';
import { CARS, PAINTS, carById } from '../data/cars.js';

// витринный цвет для ещё не купленных машин
const SHOWCASE = { compact: '#d8342c', sedan: '#2e6bd8', wagon: '#2f8f5b', suv: '#3b4148', ev: '#eef1f4', sport: '#ffc21a', hyper: '#ff5a1a' };

const stat = (label, v, max, unit = '') =>
  `<div class="stat"><div class="stat-l">${label}</div><div class="stat-bar"><div style="width:${Math.min(100, (v / max) * 100)}%"></div></div><div class="stat-v">${v}${unit}</div></div>`;

registerScreen('garage', () => {
  app.showroom.activate();
  app.showroom.offsetX = window.innerWidth > 900 ? -2.2 : 0;
  const cars = store.s.cars;
  let idx = Math.max(0, CARS.findIndex((c) => c.id === cars.selected));
  const node = screen('garage-screen', [topbar('Гараж')]);
  const panel = el(`<div class="garage-panel glass"></div>`);
  const nav = el(`<div class="garage-nav"><button class="btn-icon" data-d="-1">‹</button><div class="garage-dots"></div><button class="btn-icon" data-d="1">›</button></div>`);
  node.appendChild(panel);
  node.appendChild(nav);

  const draw = () => {
    const c = CARS[idx];
    const owned = cars.owned.includes(c.id);
    const color = cars.colors[c.id] || SHOWCASE[c.id] || '#d8342c';
    app.showroom.setCar(c.id, color);
    nav.querySelector('.garage-dots').innerHTML = CARS.map((x, i) => `<span class="${i === idx ? 'on' : ''} ${cars.owned.includes(x.id) ? 'own' : ''}"></span>`).join('');
    panel.innerHTML = `
      <div class="gp-cls">${esc(c.cls)}</div>
      <h2 class="gp-name">${esc(c.name)}</h2>
      <p class="muted">${esc(c.desc)}</p>
      <div class="stats">
        ${stat('Макс. скорость', c.maxSpeed, 320, ' км/ч')}
        ${stat('Разгон 0–100', c.accel100, 12, ' с').replace(/width:[\d.]+%/, `width:${Math.min(100, (13 - c.accel100) / 10.5 * 100)}%`)}
        ${stat('Управляемость', Math.round(c.handling * 100), 100)}
        ${stat('Тормоза', Math.round(c.brake * 100), 100)}
      </div>
      ${owned ? `
        <div class="paints-title">Покраска</div>
        <div class="paints">${PAINTS.map((p) => {
          const has = cars.ownedColors.includes(p.c) || p.price === 0;
          return `<button class="paint ${color === p.c ? 'on' : ''} ${has ? '' : 'locked'}" data-c="${p.c}" title="${esc(p.n)}${has ? '' : ' — ' + p.price + ' монет'}" style="--c:${p.c}">${has ? '' : `<small>${p.price}</small>`}</button>`;
        }).join('')}</div>
        <button class="btn btn-primary btn-lg" data-act="select" ${cars.selected === c.id ? 'disabled' : ''}>${cars.selected === c.id ? '✓ Выбрана' : 'Выбрать'}</button>
        <button class="btn btn-lg" data-act="tune">Тюнинг</button>`
      : `<button class="btn btn-primary btn-lg" data-act="buy"><span class="coin-ico"></span> Купить за ${c.price}</button>
         ${store.s.coins < c.price ? `<p class="muted center">Не хватает ${c.price - store.s.coins} монет — проходите темы и практику!</p>` : ''}`}
    `;
    const tune = panel.querySelector('[data-act="tune"]');
    if (tune) tune.onclick = () => go('tuning', { garage: c.id });
    const sel = panel.querySelector('[data-act="select"]');
    if (sel) sel.onclick = () => {
      cars.selected = c.id;
      store.save();
      toast(`Выбрана «${esc(c.name)}»`);
      draw();
    };
    const buy = panel.querySelector('[data-act="buy"]');
    if (buy) buy.onclick = async () => {
      if (store.s.coins < c.price) {
        sfx.wrong();
        toast('Недостаточно монет', 'warn');
        return;
      }
      const ok = await modal(`<h3>Купить «${esc(c.name)}»?</h3><p>Стоимость: <b>${c.price}</b> монет.</p>`, [
        { text: 'Отмена', value: false },
        { text: 'Купить', value: true, cls: 'btn-primary' },
      ]);
      if (!ok) return;
      if (store.spend(c.price)) {
        cars.owned.push(c.id);
        cars.colors[c.id] = '#d8342c';
        cars.selected = c.id;
        store.save();
        sfx.success();
        toast(`«${esc(c.name)}» теперь ваша!`, 'coin');
        draw();
      }
    };
    for (const b of panel.querySelectorAll('.paint')) {
      b.onclick = async () => {
        const p = PAINTS.find((x) => x.c === b.dataset.c);
        const has = cars.ownedColors.includes(p.c) || p.price === 0;
        if (!has) {
          if (store.s.coins < p.price) {
            sfx.wrong();
            toast('Недостаточно монет', 'warn');
            return;
          }
          const ok = await modal(`<h3>Купить цвет «${esc(p.n)}»?</h3><p>Цвет будет доступен для всех ваших машин. Цена: <b>${p.price}</b> монет.</p>`, [
            { text: 'Отмена', value: false },
            { text: 'Купить', value: true, cls: 'btn-primary' },
          ]);
          if (!ok || !store.spend(p.price)) return;
          cars.ownedColors.push(p.c);
          sfx.coin();
        }
        cars.colors[c.id] = p.c;
        store.save();
        draw();
      };
    }
    bindSounds(panel);
  };
  for (const b of nav.querySelectorAll('[data-d]')) {
    b.onclick = () => {
      idx = (idx + +b.dataset.d + CARS.length) % CARS.length;
      draw();
    };
  }
  const key = (e) => {
    if (e.key === 'ArrowLeft') nav.querySelector('[data-d="-1"]').click();
    if (e.key === 'ArrowRight') nav.querySelector('[data-d="1"]').click();
  };
  window.addEventListener('keydown', key);
  node.onCleanup(() => window.removeEventListener('keydown', key));
  draw();
  return node;
});

export { carById };
