// Панель «Друзья»: код друга, заявки, переписка и приглашения в лобби. Открывается поверх меню и лобби.
import { el, esc } from '../core/utils.js';
import { cloud, onCloud, signIn } from '../core/cloud.js';
import { friends, onFriends, enableFriends, refresh, addFriend, accept, removeFriend, changeCode, loadMessages, sendMessage, markSeen, unread, MAX_TEXT } from '../core/friends.js';
import { app, toast, modal, bindSounds } from './app.js';
import { icon } from './icons.js';
import { characterById, characterImage } from '../data/characters.js';
import { cleanFlag, flagIcon } from '../data/flags.js';

const INVITE = /^#lobby=([A-Z0-9]{4,8})$/;
const CHAT_POLL = 4000, LIST_POLL = 45000;
const face = (f) => `<img src="${characterImage(characterById(f.char).id)}" alt="">`;
const nice = (code) => code.slice(0, 4) + '-' + code.slice(4);
const when = (at) => {
  if (!at) return '';
  const d = new Date(at), now = new Date();
  return d.toDateString() === now.toDateString() ? d.toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString('ru', { day: 'numeric', month: 'short' });
};
const preview = (f) => (INVITE.test(f.last) ? 'Приглашение в лобби' : f.last);
let panel = null;

// раз в 45 секунд смотрим новые сообщения, пока игрок в меню и вкладка открыта
setInterval(() => { if (!document.hidden && !app.session && friends.on) refresh(); }, LIST_POLL);

export function mailBadge(node, buttons) {
  const draw = () => {
    const n = unread();
    for (const b of buttons) {
      b.querySelector('.badge')?.remove();
      if (n) b.appendChild(el(`<i class="badge">${n}</i>`));
    }
  };
  node.onCleanup(onFriends(draw));
  draw();
}

export function openFriends() {
  if (panel) return;
  const back = (panel = el('<div class="modal-back side-back"><aside class="friends glass"></aside></div>')), box = back.firstElementChild;
  let chat = null, timer = 0, busy = false, drawn = '';
  const offs = [];
  const close = () => {
    clearInterval(timer);
    offs.forEach((f) => f());
    window.removeEventListener('keydown', key, true);
    back.remove();
    panel = null;
  };
  const key = (e) => {
    if (e.key !== 'Escape' || document.querySelector('.modal-back .modal')) return;
    e.stopPropagation();
    if (chat) openList();
    else close();
  };
  window.addEventListener('keydown', key, true);
  back.onpointerdown = (e) => { if (e.target === back) close(); };
  // одно действие за раз, ошибки показываем словами
  const act = async (fn, done) => {
    if (busy) return;
    busy = true;
    try {
      await fn();
      if (done) toast(done);
    } catch (e) {
      toast(esc(e.message), 'warn', 5000);
    }
    busy = false;
  };
  const head = (title, inner = '') => `<header class="fr-head">${inner}<b>${title}</b><button class="btn-icon" data-close title="Закрыть">×</button></header>`;
  const wire = () => {
    box.querySelector('[data-close]').onclick = close;
    bindSounds(box);
  };
  const on = (sel, fn) => box.querySelectorAll(sel).forEach((b) => (b.onclick = () => fn(b)));

  const openList = () => {
    clearInterval(timer);
    chat = null;
    drawList(true);
    refresh();
  };

  const drawList = (force) => {
    if (chat) return;
    // перерисовываем, только если что-то изменилось: иначе кнопка исчезнет из-под курсора посреди щелчка
    const sign = JSON.stringify([cloud.user?.uid, cloud.ready, friends.on, friends.code, friends.error, friends.list]);
    if (!force && sign === drawn) return;
    if (!force && box.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return; // не сбиваем ввод кода
    drawn = sign;
    if (!cloud.user) {
      box.innerHTML = `${head('Друзья')}<div class="fr-empty">${icon('friends')}<p>Чтобы добавлять друзей и писать им, войдите в аккаунт. Заодно сохранится прогресс.</p><button class="btn btn-primary btn-lg" data-in ${cloud.ready ? '' : 'disabled'}>Войти через Google</button></div>`;
      on('[data-in]', () => act(signIn));
      return wire();
    }
    if (!friends.on) {
      box.innerHTML = `${head('Друзья')}<div class="fr-empty">${friends.error ? `${icon('friends')}<p>${esc(friends.error)}</p><button class="btn" data-again>Попробовать ещё раз</button>` : '<p>Открываем список…</p>'}</div>`;
      on('[data-again]', () => act(enableFriends));
      return wire();
    }
    const asks = friends.list.filter((f) => !f.ok && !f.mine), sent = friends.list.filter((f) => !f.ok && f.mine), ok = friends.list.filter((f) => f.ok);
    const name = (f) => `<b>${flagIcon(cleanFlag(f.flag))}<span>${esc(f.name)}</span></b>`;
    box.innerHTML = `${head('Друзья')}
      <div class="fr-code"><small>Ваш код друга</small><div><b>${nice(friends.code)}</b><button class="btn" data-copy>${icon('copy')}Копировать</button></div><button class="link" data-new>Сменить код</button></div>
      <form class="fr-add"><input maxlength="12" placeholder="Код друга" aria-label="Код друга" autocomplete="off" spellcheck="false"><button class="btn btn-primary">Добавить</button></form>
      ${friends.error ? `<p class="fr-err">${esc(friends.error)}</p>` : ''}
      <div class="fr-list">
        ${asks.length ? `<h3>Хотят дружить</h3>${asks.map((f) => `<div class="fr-row">${face(f)}<div>${name(f)}</div><button class="btn btn-go" data-yes="${f.id}">Принять</button><button class="btn" data-no="${f.id}">Нет</button></div>`).join('')}` : ''}
        ${ok.map((f) => `<button class="fr-row ${f.unread ? 'new' : ''}" data-chat="${f.id}">${face(f)}<div>${name(f)}<small>${f.last ? (f.lastMine ? 'Вы: ' : '') + esc(preview(f)) : 'Напишите первым'}</small></div><time>${when(f.at)}</time></button>`).join('')}
        ${sent.length ? `<h3>Ждём ответа</h3>${sent.map((f) => `<div class="fr-row">${face(f)}<div>${name(f)}</div><button class="btn" data-no="${f.id}">Отменить</button></div>`).join('')}` : ''}
        ${friends.list.length ? '' : '<p class="muted center">Пока никого нет. Отправьте свой код другу или введите его код выше.</p>'}
      </div>`;
    box.querySelector('form').onsubmit = (e) => {
      e.preventDefault();
      const inp = e.target.querySelector('input');
      act(async () => { await addFriend(inp.value); inp.blur(); drawList(true); }, 'Готово');
    };
    on('[data-copy]', () => navigator.clipboard.writeText(nice(friends.code)).then(() => toast('Код скопирован, отправьте его другу'), () => toast('Не удалось скопировать, выделите код вручную', 'warn')));
    on('[data-new]', async () => {
      if (await modal('<h3>Сменить код друга?</h3><p>По старому коду вас больше не найдут. Нынешние друзья останутся.</p>', [{ text: 'Отмена', value: false }, { text: 'Сменить', value: true, cls: 'btn-primary' }])) act(changeCode, 'Код изменён');
    });
    on('[data-yes]', (b) => act(() => accept(b.dataset.yes), 'Теперь вы друзья'));
    on('[data-no]', (b) => act(() => removeFriend(b.dataset.no)));
    on('[data-chat]', (b) => openChat(b.dataset.chat));
    wire();
  };

  const openChat = (id) => {
    const f = friends.list.find((q) => q.id === id), me = (chat = { id, last: null, ids: new Set() });
    const code = app.lobbyCode?.();
    box.innerHTML = `${head(`${flagIcon(cleanFlag(f.flag))} ${esc(f.name)}`, `<button class="btn-icon" data-back title="К списку">${icon('back')}</button>`)}
      <div class="chat"><p class="muted center">Загружаем…</p></div>
      ${code ? `<button class="btn btn-go fr-invite" data-inv>${icon('flag')}Позвать в лобби</button>` : ''}
      <form class="fr-add"><input maxlength="${MAX_TEXT}" placeholder="Сообщение" aria-label="Сообщение" autocomplete="off"><button class="btn btn-primary" title="Отправить">${icon('send')}</button></form>
      <button class="link" data-del>Удалить из друзей</button>`;
    const log = box.querySelector('.chat');
    const load = async () => {
      if (me.wait || document.hidden) return;
      me.wait = true;
      try {
        const list = (await loadMessages(id, me.last)).filter((m) => !me.ids.has(m.id));
        if (chat !== me) return;
        if (!me.last && !me.ids.size) log.innerHTML = list.length ? '' : '<p class="muted center">Сообщений пока нет</p>';
        else if (list.length) log.querySelector(':scope > p')?.remove();
        const low = log.scrollHeight - log.scrollTop - log.clientHeight < 60;
        for (const m of list) {
          me.ids.add(m.id);
          me.last = m.stamp;
          const inv = INVITE.exec(m.text);
          const n = el(`<div class="msg ${m.mine ? 'mine' : ''}">${inv ? `<span>${m.mine ? 'Вы позвали в лобби' : 'Зовёт вас в лобби'}</span>${m.mine ? '' : '<button class="btn btn-go">Войти</button>'}` : `<span>${esc(m.text)}</span>`}<time>${when(m.at)}</time></div>`);
          if (inv && !m.mine) n.querySelector('button').onclick = () => { close(); app.joinByCode(inv[1]); };
          log.appendChild(n);
        }
        if (list.length && (low || list.some((m) => m.mine) || me.fresh !== false)) log.scrollTop = log.scrollHeight;
        me.fresh = false;
        const at = Math.max(0, ...list.map((m) => m.at));
        if (at) markSeen(id, at);
      } catch (e) {
        if (chat === me && !me.ids.size) log.innerHTML = `<p class="fr-err">${esc(e.message)}</p>`;
      } finally {
        me.wait = false;
      }
    };
    const send = async (text) => { await sendMessage(id, text); await load(); };
    box.querySelector('form').onsubmit = (e) => {
      e.preventDefault();
      const inp = e.target.querySelector('input'), text = inp.value;
      if (text.trim()) act(async () => { await send(text); if (inp.value === text) inp.value = ''; });
    };
    on('[data-inv]', () => act(() => send('#lobby=' + code), 'Приглашение отправлено'));
    on('[data-back]', openList);
    on('[data-del]', async () => {
      if (await modal(`<h3>Удалить «${esc(f.name)}» из друзей?</h3><p>Переписка сотрётся у вас обоих.</p>`, [{ text: 'Отмена', value: false }, { text: 'Удалить', value: true, cls: 'btn-danger' }])) act(async () => { await removeFriend(id); openList(); }, 'Удалено');
    });
    wire();
    if (matchMedia('(hover: hover)').matches) box.querySelector('.fr-add input').focus();
    load();
    clearInterval(timer);
    timer = setInterval(load, CHAT_POLL);
  };

  offs.push(onFriends(() => {
    if (chat && !friends.list.some((f) => f.id === chat.id && f.ok)) openList(); // друг удалил переписку
    else drawList();
  }));
  offs.push(onCloud(() => {
    drawList(true);
    if (cloud.user && !friends.on && !friends.error) act(enableFriends);
  }));
  document.body.appendChild(back);
  drawList(true);
  if (cloud.user) act(enableFriends);
}
