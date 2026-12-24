// Связь игроков напрямую (WebRTC): все подключены к хозяину комнаты, он пересылает данные остальным.
// Публичный сервер PeerJS нужен только чтобы найти хозяина по коду.
const PREFIX = 'pdddrive-room-';
const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // без похожих букв и цифр
const PING = 2000, LOST = 15000;
export const CODE_LEN = 6;

const ERRORS = {
  'peer-unavailable': 'Лобби с таким кодом не найдено',
  network: 'Нет связи с сервером комнат',
  'server-error': 'Сервер комнат не отвечает',
  'browser-incompatible': 'Браузер не поддерживает соединение',
};
const explain = (e) => new Error(ERRORS[e?.type] || 'Не удалось соединиться');

// обёртка соединения: пинг, обрыв, разбор сообщений
function wire(conn, { open, msg, close }) {
  const w = { conn, rtt: 0, send: (m) => conn.open && conn.send(m) };
  let seen = performance.now(), dead = false, timer = 0;
  const end = () => {
    if (dead) return;
    dead = true;
    clearInterval(timer);
    conn.close();
    close?.();
  };
  const ping = () => {
    if (performance.now() - seen > LOST) end();
    else w.send({ t: 'ping', at: performance.now() });
  };
  conn.on('open', () => {
    seen = performance.now();
    timer = setInterval(ping, PING);
    ping();
    open?.();
  });
  conn.on('data', (m) => {
    if (dead || !m || typeof m !== 'object') return;
    seen = performance.now();
    if (m.t === 'ping') w.send({ t: 'pong', at: m.at });
    else if (m.t === 'pong') w.rtt = Math.min(1000, Math.max(0, seen - m.at) || 0);
    else msg?.(m);
  });
  conn.on('close', end);
  w.close = end;
  return w;
}

// Сервер комнат иногда не отвечает на первое подключение — не ждём, а пробуем заново
async function openPeer(makeId) {
  const { Peer } = await import('peerjs');
  let error;
  for (let i = 0; i < 5; i++) {
    const id = makeId?.();
    const peer = id ? new Peer(id) : new Peer();
    try {
      await new Promise((resolve, reject) => {
        const t = setTimeout(() => reject({ type: 'server-error' }), 4000 + i * 1500);
        peer.once('open', () => { clearTimeout(t); resolve(); });
        peer.once('error', (e) => { clearTimeout(t); reject(e); });
      });
      return peer;
    } catch (e) {
      error = e;
      peer.on('error', () => {}); // поздние ошибки брошенной попытки не важны
      peer.destroy();
      if (e.type === 'browser-incompatible') break;
    }
  }
  throw explain(error);
}

export async function hostNet() {
  let code;
  const peer = await openPeer(() => {
    code = Array.from(crypto.getRandomValues(new Uint8Array(CODE_LEN)), (b) => ABC[b % ABC.length]).join('');
    return PREFIX + code;
  });
  const wires = new Map();
  let next = 1;
  const net = {
    host: true, code, onJoin: null, onMsg: null, onLeave: null,
    send: (id, m) => wires.get(id)?.send(m),
    broadcast: (m) => { for (const w of wires.values()) w.send(m); },
    // отказать: сообщение должно успеть уйти до закрытия
    refuse: (id, why) => {
      const w = wires.get(id);
      wires.delete(id);
      w?.send({ t: 'no', why });
      setTimeout(() => w?.close(), 800);
    },
    maxRtt: () => Math.max(0, ...[...wires.values()].map((w) => w.rtt)),
    close: () => {
      net.onLeave = net.onMsg = net.onJoin = null;
      for (const w of wires.values()) w.close();
      peer.destroy();
    },
  };
  peer.on('error', (e) => console.info('Комната:', e.type)); // игру не прерывает
  peer.on('disconnected', () => setTimeout(() => !peer.destroyed && peer.disconnected && peer.reconnect(), 1500));
  peer.on('connection', (conn) => {
    const id = 'p' + next++;
    const w = wire(conn, {
      open: () => { wires.set(id, w); net.onJoin?.(id); },
      msg: (m) => wires.has(id) && net.onMsg?.(id, m),
      close: () => wires.delete(id) && net.onLeave?.(id),
    });
  });
  return net;
}

export async function joinNet(code) {
  const peer = await openPeer();
  return new Promise((resolve, reject) => {
    let done = false;
    const queue = [];
    const fail = (e) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      peer.destroy();
      reject(explain(e));
    };
    const timer = setTimeout(fail, 20000);
    peer.on('error', fail);
    const net = {
      host: false, code, onClose: null, handler: null,
      send: (m) => w.send(m),
      listen: (fn) => { net.handler = fn; while (queue.length) fn(queue.shift()); },
      close: () => { net.onClose = null; w.close(); peer.destroy(); },
    };
    const w = wire(peer.connect(PREFIX + code, { serialization: 'json' }), {
      open: () => { done = true; clearTimeout(timer); resolve(net); },
      msg: (m) => (net.handler ? net.handler(m) : queue.push(m)),
      close: () => { peer.destroy(); done ? net.onClose?.() : fail(); },
    });
  });
}
