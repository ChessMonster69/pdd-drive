// Вход через Google и сохранение прогресса в Firebase. Без входа игра работает как раньше.
import { store } from './save.js';
import { syncOnce } from './sync.js';

// это не секрет: ключ виден всем в коде сайта, доступ ограничивают правила в firestore.rules
const CONFIG = {
  apiKey: 'AIzaSyCDQemXmiFa815EkAvdHsjoamrBbdfiLFg',
  authDomain: 'pdd-drive-c32b9.firebaseapp.com',
  projectId: 'pdd-drive-c32b9',
  appId: '1:577288756507:web:8fa878c674841f278ac7be',
};
const META = 'pdd-drive-cloud-v1';
const meta = {
  read: () => JSON.parse(localStorage.getItem(META) || 'null'),
  write: (v) => localStorage.setItem(META, JSON.stringify(v)),
};

export const beforeDelete = []; // что ещё стереть вместе с аккаунтом
export const cloud = { ready: false, user: null, error: null };
const listeners = new Set();
let fb = null, onApply = () => {}, queue = Promise.resolve(), timer = 0;
const emit = () => listeners.forEach((f) => f(cloud));
export const firebase = () => fb;
export const onCloud = (f) => {
  listeners.add(f);
  return () => listeners.delete(f);
};

export async function initCloud(applied) {
  onApply = applied;
  try {
    const [app, auth, db] = await Promise.all([import('firebase/app'), import('firebase/auth'), import('firebase/firestore/lite')]);
    const instance = app.initializeApp(CONFIG);
    fb = { ...auth, ...db, auth: auth.getAuth(instance), db: db.getFirestore(instance) };
    fb.auth.languageCode = 'ru';
    fb.onAuthStateChanged(fb.auth, (user) => {
      cloud.user = user;
      cloud.ready = true;
      cloud.error = null;
      emit();
      if (user) sync();
    });
    store.onChange(() => {
      if (cloud.user && !timer) timer = setTimeout(sync, 10000);
    });
    document.addEventListener('visibilitychange', () => document.hidden && cloud.user && timer && sync());
  } catch (e) {
    console.warn('Вход недоступен:', e.message);
  }
}

const remote = {
  async get(uid) {
    const snap = await fb.getDoc(fb.doc(fb.db, 'users', uid));
    return snap.exists() ? snap.data().data : null;
  },
  set: (uid, data) => fb.setDoc(fb.doc(fb.db, 'users', uid), { data, updated: fb.serverTimestamp() }),
};

// очередь: два согласования одновременно не идут
export function sync() {
  clearTimeout(timer);
  timer = 0;
  queue = queue.then(async () => {
    const user = cloud.user;
    if (!user) return false;
    try {
      const changed = await syncOnce(user.uid, store, remote, meta);
      cloud.error = null;
      if (changed) onApply();
      emit();
      return true;
    } catch (e) {
      console.warn('Не удалось сохранить в аккаунт:', e.code || e.message);
      cloud.error = e.code === 'permission-denied' ? 'Нет доступа к хранилищу' : 'Нет связи с хранилищем';
      emit();
      return false;
    }
  });
  return queue;
}

// вызывать прямо из щелчка, иначе браузер заблокирует окно входа
export async function signIn() {
  if (!fb) throw new Error('Вход сейчас недоступен. Проверьте интернет и обновите страницу.');
  try {
    await fb.signInWithPopup(fb.auth, new fb.GoogleAuthProvider());
  } catch (e) {
    if (e.code === 'auth/popup-closed-by-user' || e.code === 'auth/cancelled-popup-request') return;
    const why = {
      'auth/popup-blocked': 'Браузер заблокировал окно входа. Разрешите всплывающие окна и нажмите ещё раз.',
      'auth/operation-not-allowed': 'Вход через Google ещё не включён.',
      'auth/configuration-not-found': 'Вход через Google ещё не включён.',
      'auth/unauthorized-domain': 'С этого адреса вход не разрешён.',
    }[e.code];
    throw new Error(why || 'Не получилось войти. Попробуйте ещё раз.');
  }
}

// выход: прогресс остаётся в аккаунте, а устройство начинает с чистого листа (для следующего игрока)
export async function signOutAccount() {
  if (!(await sync())) throw new Error('Не получилось сохранить прогресс, поэтому выход отменён.');
  await fb.signOut(fb.auth);
  localStorage.removeItem(META);
  store.reset();
}

// удаление: стирается всё в интернете, прогресс на устройстве остаётся
export async function deleteAccount() {
  const user = fb.auth.currentUser;
  await fb.reauthenticateWithPopup(user, new fb.GoogleAuthProvider());
  clearTimeout(timer);
  timer = 0;
  await queue;
  for (const f of beforeDelete) await f();
  await fb.deleteDoc(fb.doc(fb.db, 'users', user.uid));
  await fb.deleteUser(user);
  localStorage.removeItem(META);
}
