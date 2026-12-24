// Выбор персонажа: он сидит за рулём во всех режимах
import { el, esc } from '../core/utils.js';
import { store } from '../core/save.js';
import { app, registerScreen, screen, topbar, bindSounds } from './app.js';
import { emoteNames } from '../data/emotes.js';
import { CHARACTERS, characterImage } from '../data/characters.js';

registerScreen('characters', () => {
  app.showroom.activate();
  app.showroom.offsetX = window.innerWidth > 900 ? -2.2 : window.innerWidth >= window.innerHeight ? -1.8 : 0;
  const node = screen('characters-screen', [topbar('Персонаж')]);
  const panel = el(`<div class="garage-panel glass"><h2 class="gp-name">Кто за рулём?</h2>
    <p class="muted">Все персонажи бесплатные. Выбранный виден в машине и на практике, и в гонках.</p>
    <div class="emote-row"></div>
    <div class="char-grid">${CHARACTERS.map((c) => `<button data-id="${c.id}"><img src="${characterImage(c.id)}" alt=""><span>${esc(c.name)}</span></button>`).join('')}</div></div>`);
  const drawEmotes = () => {
    const row = panel.querySelector('.emote-row');
    row.innerHTML = emoteNames(store.s.character).map((n, i) => `<button data-e="${i}">${i === 2 ? '<small>Победа</small>' : ''}${esc(n)}</button>`).join('');
    row.querySelectorAll('button').forEach((b) => (b.onclick = () => app.showroom.figure?.emote(+b.dataset.e)));
    bindSounds(row);
  };
  const mark = () => panel.querySelectorAll('[data-id]').forEach((b) => b.classList.toggle('on', b.dataset.id === store.s.character));
  panel.querySelectorAll('[data-id]').forEach((b) => (b.onclick = () => {
    store.s.character = b.dataset.id;
    store.save();
    mark();
    drawEmotes();
    app.showroom.setFigure(b.dataset.id).then(() => app.showroom.figure?.emote(0));
  }));
  mark();
  drawEmotes();
  node.appendChild(panel);
  app.showroom.setFigure(store.s.character);
  return node;
});
