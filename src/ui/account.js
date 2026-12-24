// Кнопка входа в меню и карточка «Аккаунт» в настройках
import { el, esc } from '../core/utils.js';
import { cloud, onCloud, signIn, signOutAccount, deleteAccount } from '../core/cloud.js';
import { modal, toast, bindSounds } from './app.js';

const run = (fn, done) => fn().then(() => done && toast(done)).catch((e) => toast(esc(e.message), 'warn', 5000));

export function accountButton(node) {
  const b = el('<button class="btn btn-primary sign-in" hidden>Войти и сохранить прогресс</button>');
  const draw = () => (b.hidden = !cloud.ready || !!cloud.user);
  b.onclick = () => run(signIn);
  node.onCleanup(onCloud(draw));
  draw();
  return b;
}

export function accountCard(node) {
  const card = el('<div class="card glass account"></div>');
  const draw = () => {
    const u = cloud.user;
    card.innerHTML = `<h3>Аккаунт</h3>${u
      ? `<p>Вы вошли как <b>${esc(u.email || '')}</b></p><p class="muted">${cloud.error ? esc(cloud.error) + '. Прогресс пока только на этом устройстве.' : 'Прогресс сохраняется в аккаунте и откроется на любом устройстве.'}</p>
         <button class="btn" data-act="out">Выйти</button> <button class="btn btn-danger" data-act="del">Удалить аккаунт</button>`
      : `<p class="muted">Без входа прогресс хранится только в этом браузере. Войдите, чтобы не потерять его и играть с любого устройства.</p>
         <button class="btn btn-primary" data-act="in" ${cloud.ready ? '' : 'disabled'}>Войти через Google</button>`}
      <p class="muted"><a href="./privacy.html" target="_blank" rel="noopener">Конфиденциальность</a></p>`;
    const on = (a, f) => { const b = card.querySelector(`[data-act="${a}"]`); if (b) b.onclick = f; };
    on('in', () => run(signIn));
    on('out', async () => {
      if (await modal('<h3>Выйти из аккаунта?</h3><p>Прогресс останется в аккаунте. На этом устройстве игра начнётся заново.</p>', [{ text: 'Отмена', value: false }, { text: 'Выйти', value: true, cls: 'btn-primary' }])) run(signOutAccount, 'Вы вышли из аккаунта');
    });
    on('del', async () => {
      if (await modal('<h3>Удалить аккаунт?</h3><p>Сохранение и ваш email будут стёрты из игры. Прогресс на этом устройстве останется. Google попросит войти ещё раз для подтверждения.</p>', [{ text: 'Отмена', value: false }, { text: 'Удалить', value: true, cls: 'btn-danger' }])) run(deleteAccount, 'Аккаунт удалён');
    });
    bindSounds(card);
  };
  node.onCleanup(onCloud(draw));
  draw();
  return card;
}
