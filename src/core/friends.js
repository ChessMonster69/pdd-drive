// Друзья и личные сообщения. Работает только после входа в аккаунт; доступ ограничивают правила в firestore.rules.
// profiles/{uid} — ник, персонаж, флаг и код; codes/{код} — чей это код; links/{a_b} — дружба двоих и переписка внутри.
import { store } from './save.js';
import { cloud, onCloud, firebase, beforeDelete } from './cloud.js';
import { cleanName } from './names.js';

const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', CODE = 8, SEEN = 'pdd-drive-chat-v1';
export const MAX_TEXT = 300;
export const friends = { on: false, code: null, list: [], error: null };
const listeners = new Set();
const emit = () => listeners.forEach((f) => f(friends));
export const onFriends = (f) => {
  listeners.add(f);
  return () => listeners.delete(f);
};

const doc = (...p) => firebase().doc(firebase().db, ...p);
const col = (...p) => firebase().collection(firebase().db, ...p);
const uid = () => cloud.user?.uid;
const seen = JSON.parse(localStorage.getItem(SEEN) || '{}');
const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(CODE)), (b) => ABC[b % ABC.length]).join('');
const myCard = () => ({ name: cleanName(store.s.race.name), char: store.s.character, flag: store.s.flag || null });
const explain = (e) => new Error(e.code === 'permission-denied' ? 'Нет доступа. Возможно, друзья ещё не включены на сервере.' : e.code ? 'Нет связи с сервером. Попробуйте ещё раз.' : e.message);

let mine = null; // мой профиль, как он лежит на сервере
const cards = new Map(); // uid → { at, ...профиль }

async function setProfile(code, old) {
  const fb = firebase(), b = fb.writeBatch(fb.db), next = { ...myCard(), code };
  if (code !== old) b.set(doc('codes', code), { uid: uid() });
  b.set(doc('profiles', uid()), next);
  if (old && code !== old) b.delete(doc('codes', old));
  await b.commit();
  mine = next;
  friends.code = code;
}

async function card(id) {
  const c = cards.get(id);
  if (c && performance.now() - c.at < 300000) return c;
  const s = await firebase().getDoc(doc('profiles', id)), d = s.exists() ? s.data() : null;
  const v = { at: performance.now(), name: d ? cleanName(d.name) : 'Удалённый игрок', char: String(d?.char || ''), flag: d?.flag || null };
  cards.set(id, v);
  return v;
}

const ms = (t) => t?.toMillis?.() || 0;

// первый вход в «Друзья» заводит профиль и код
export async function enableFriends() {
  try {
    if (!mine) {
      const s = await firebase().getDoc(doc('profiles', uid()));
      mine = s.exists() ? s.data() : null;
      if (!mine) await setProfile(newCode(), null);
      friends.code = mine.code;
      friends.on = true;
    }
    await refresh();
  } catch (e) {
    friends.error = explain(e).message;
    emit();
  }
}

export async function refresh() {
  const me = uid();
  if (!me || !friends.on) return;
  try {
    const c = myCard();
    if (c.name !== mine.name || c.char !== mine.char || c.flag !== mine.flag) await setProfile(mine.code, mine.code);
    const fb = firebase(), q = await fb.getDocs(fb.query(col('links'), fb.where('users', 'array-contains', me)));
    const list = await Promise.all(q.docs.map(async (d) => {
      const v = d.data(), other = v.users.find((u) => u !== me), at = ms(v.lastAt);
      return { id: d.id, uid: other, ...(await card(other)), ok: v.ok, mine: v.from === me, last: v.last, lastMine: v.lastFrom === me, at, unread: v.ok && !!v.last && v.lastFrom !== me && at > (seen[d.id] || 0) };
    }));
    if (me !== uid()) return; // пока ждали, вышли из аккаунта
    friends.list = list.sort((a, b) => b.at - a.at);
    friends.error = null;
  } catch (e) {
    console.warn('Друзья:', e.code || e.message);
    friends.error = explain(e).message;
  }
  emit();
}

export const unread = () => friends.list.filter((f) => f.unread || (!f.ok && !f.mine)).length;

export async function changeCode() {
  await setProfile(newCode(), mine.code).catch((e) => { throw explain(e); });
  emit();
}

export async function addFriend(text) {
  const code = text.toUpperCase().replace(/[^A-Z0-9]/g, ''), me = uid();
  if (code.length !== CODE) throw new Error(`Код друга состоит из ${CODE} символов`);
  if (code === friends.code) throw new Error('Это ваш собственный код. Нужен код друга.');
  try {
    const fb = firebase(), s = await fb.getDoc(doc('codes', code));
    if (!s.exists()) throw new Error('Игрока с таким кодом нет. Проверьте буквы и цифры.');
    const other = s.data().uid, was = friends.list.find((f) => f.uid === other);
    if (was?.ok) throw new Error('Вы уже друзья');
    if (was && !was.mine) return await accept(was.id); // он уже звал нас сам
    if (was) throw new Error('Заявка уже отправлена. Ждём ответа.');
    const users = [me, other].sort();
    await fb.setDoc(doc('links', users.join('_')), { users, from: me, ok: false, last: '', lastFrom: '', lastAt: fb.serverTimestamp() });
  } catch (e) {
    throw explain(e);
  }
  await refresh();
}

export async function accept(id) {
  await firebase().updateDoc(doc('links', id), { ok: true }).catch((e) => { throw explain(e); });
  await refresh();
}

// отклонить заявку или удалить из друзей: переписка стирается у обоих
async function drop(id) {
  const fb = firebase();
  for (;;) {
    const s = await fb.getDocs(fb.query(col('links', id, 'messages'), fb.limit(200)));
    if (!s.size) break;
    const b = fb.writeBatch(fb.db);
    s.docs.forEach((d) => b.delete(d.ref));
    await b.commit();
  }
  await fb.deleteDoc(doc('links', id));
  delete seen[id];
}
export async function removeFriend(id) {
  await drop(id).catch((e) => { throw explain(e); });
  await refresh();
}

export function markSeen(id, at) {
  if (!(at > (seen[id] || 0))) return;
  seen[id] = at;
  localStorage.setItem(SEEN, JSON.stringify(seen));
  const f = friends.list.find((q) => q.id === id);
  if (f?.unread) {
    f.unread = false;
    emit();
  }
}

// новые сообщения после отметки времени (без неё — последние 50)
export async function loadMessages(id, after) {
  const fb = firebase(), at = 'at';
  const q = after ? fb.query(col('links', id, 'messages'), fb.where(at, '>', after), fb.orderBy(at), fb.limit(50)) : fb.query(col('links', id, 'messages'), fb.orderBy(at, 'desc'), fb.limit(50));
  const s = await fb.getDocs(q).catch((e) => { throw explain(e); });
  const list = s.docs.map((d) => ({ id: d.id, mine: d.data().from === uid(), text: String(d.data().text), stamp: d.data().at, at: ms(d.data().at) }));
  return after ? list : list.reverse();
}

export async function sendMessage(id, text) {
  text = text.trim().slice(0, MAX_TEXT);
  if (!text) return;
  const fb = firebase(), b = fb.writeBatch(fb.db), now = fb.serverTimestamp();
  b.set(fb.doc(col('links', id, 'messages')), { from: uid(), text, at: now });
  b.update(doc('links', id), { last: text, lastFrom: uid(), lastAt: now });
  await b.commit().catch((e) => { throw e.code === 'permission-denied' ? new Error('Не отправилось. Пишите не чаще раза в секунду. Если не помогло, возможно, друг удалил переписку.') : explain(e); });
}

// перед удалением аккаунта: стираем дружбу, переписку, код и профиль
beforeDelete.push(async () => {
  if (!friends.on) return;
  await refresh();
  if (friends.error) throw new Error('Не получилось удалить друзей и переписку, поэтому аккаунт оставлен. Попробуйте позже.');
  for (const f of friends.list) await drop(f.id);
  await firebase().deleteDoc(doc('profiles', uid()));
  await firebase().deleteDoc(doc('codes', mine.code));
});

onCloud(async () => {
  if (!cloud.user) {
    mine = null;
    cards.clear();
    Object.assign(friends, { on: false, code: null, list: [], error: null, for: null });
    return emit();
  }
  if (friends.for === cloud.user.uid) return;
  const me = (friends.for = cloud.user.uid);
  // профиль уже есть — показываем новые сообщения сразу; нет — ничего не создаём, пока игрок не откроет «Друзей»
  const s = await firebase().getDoc(doc('profiles', me)).catch(() => null);
  if (!s?.exists() || uid() !== me) return;
  mine = s.data();
  friends.code = mine.code;
  friends.on = true;
  refresh();
});
