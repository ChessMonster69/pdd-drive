// Выбор своего флага: все страны, ООН и ЕС, с поиском
import { el, esc } from '../core/utils.js';
import { FLAGS, flagIcon } from '../data/flags.js';
import { bindSounds } from './app.js';

const norm = (s) => s.toLowerCase().replaceAll('ё', 'е');

// onPick(code | null)
export function pickFlag(current, onPick, title = 'Ваш флаг') {
  const node = el(`<div class="modal-back flag-back"><div class="flag-pick glass">
    <div class="tuner-head"><b>${title}</b><button class="btn-icon" data-close title="Закрыть">×</button></div>
    <input class="flag-find" placeholder="Найти страну" autocomplete="off" spellcheck="false">
    <div class="flag-grid"><button data-f="" class="${current ? '' : 'on'}"><i class="flag none"></i><span>Без флага</span></button>${FLAGS.map(([c, n]) => `<button data-f="${c}" class="${c === current ? 'on' : ''}">${flagIcon(c)}<span>${esc(n)}</span></button>`).join('')}</div>
    <p class="muted" hidden>Такой страны в списке нет. Попробуйте другое название.</p>
  </div></div>`);
  const close = () => {
    node.remove();
    window.removeEventListener('keydown', key, true);
  };
  const key = (e) => {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    close();
  };
  window.addEventListener('keydown', key, true);
  node.onclick = (e) => e.target === node && close();
  node.querySelector('[data-close]').onclick = close;
  const find = node.querySelector('input'), list = [...node.querySelectorAll('[data-f]')], empty = node.querySelector('p');
  find.oninput = () => {
    const q = norm(find.value.trim());
    let n = 0;
    for (const b of list) if (!(b.hidden = !norm(b.textContent).includes(q))) n++;
    empty.hidden = n > 0;
  };
  list.forEach((b) => (b.onclick = () => { onPick(b.dataset.f || null); close(); }));
  document.body.appendChild(node);
  bindSounds(node);
  node.querySelector('.on')?.scrollIntoView({ block: 'center' });
  if (matchMedia('(hover: hover)').matches) find.focus();
}
