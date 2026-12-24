// Синтезированный звук (WebAudio): двигатель, поворотник, клаксон, удары, интерфейс
import { store } from './save.js';

let ctx = null;
let master = null;
let engine = null;
let hornNodes = null;
let sirenNodes = null;
let noiseBuf = null;

export function initAudio() {
  if (ctx) {
    if (ctx.state === 'suspended') ctx.resume();
    return;
  }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = store.s.settings.volume;
  const comp = ctx.createDynamicsCompressor();
  master.connect(comp).connect(ctx.destination);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 1, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
}

export function setVolume(v) {
  if (master) master.gain.value = v;
}

function env(node, t0, a, peak, dcy) {
  node.gain.setValueAtTime(0.0001, t0);
  node.gain.exponentialRampToValueAtTime(peak, t0 + a);
  node.gain.exponentialRampToValueAtTime(0.0001, t0 + a + dcy);
}

function tone(freq, dur, type = 'sine', vol = 0.2, when = 0) {
  if (!ctx) return;
  const t = ctx.currentTime + when;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.value = freq;
  env(g, t, 0.005, vol, dur);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + dur + 0.05);
}

function noise(dur, vol = 0.3, freq = 800, q = 0.7) {
  if (!ctx) return;
  const t = ctx.currentTime;
  const s = ctx.createBufferSource();
  s.buffer = noiseBuf;
  const f = ctx.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.value = freq;
  f.Q.value = q;
  const g = ctx.createGain();
  env(g, t, 0.003, vol, dur);
  s.connect(f).connect(g).connect(master);
  s.start(t);
  s.stop(t + dur + 0.05);
}

export const sfx = {
  click: () => tone(900, 0.05, 'triangle', 0.08),
  hover: () => tone(1400, 0.03, 'sine', 0.03),
  tick: (on) => tone(on ? 1800 : 1300, 0.025, 'square', 0.05),
  coin: () => {
    tone(1320, 0.12, 'triangle', 0.15);
    tone(1760, 0.25, 'triangle', 0.15, 0.08);
  },
  success: () => [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.3, 'triangle', 0.14, i * 0.11)),
  fail: () => [392, 330, 262].forEach((f, i) => tone(f, 0.35, 'sawtooth', 0.07, i * 0.15)),
  wrong: () => {
    tone(180, 0.25, 'sawtooth', 0.12);
    tone(140, 0.3, 'square', 0.06, 0.05);
  },
  right: () => {
    tone(880, 0.12, 'sine', 0.14);
    tone(1320, 0.2, 'sine', 0.12, 0.07);
  },
  violation: () => {
    tone(620, 0.12, 'square', 0.08);
    tone(460, 0.22, 'square', 0.08, 0.13);
  },
  checkpoint: () => {
    tone(988, 0.1, 'sine', 0.12);
    tone(1480, 0.18, 'sine', 0.12, 0.06);
  },
  crash: (strength = 1) => {
    noise(0.35 + 0.3 * strength, Math.min(0.9, 0.25 + strength * 0.5), 600 + 900 * strength);
    tone(70, 0.3, 'sine', 0.4 * Math.min(1, strength));
  },
  light: (go) => tone(go ? 1050 : 520, go ? 0.7 : 0.18, 'square', 0.09),
  nitro: () => {
    noise(1.9, 0.5, 2600, 0.4);
    tone(90, 1.6, 'sawtooth', 0.09);
  },
  seatbelt: () => {
    noise(0.05, 0.25, 3000, 2);
    tone(2400, 0.04, 'square', 0.04, 0.06);
  },
};

// ---- двигатель ----
export function startEngine() {
  if (!ctx || engine) return;
  const o1 = ctx.createOscillator();
  const o2 = ctx.createOscillator();
  const o3 = ctx.createOscillator();
  o1.type = 'sawtooth';
  o2.type = 'square';
  o3.type = 'triangle';
  const f = ctx.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.value = 400;
  f.Q.value = 2;
  const g1 = ctx.createGain(); g1.gain.value = 0.35;
  const g2 = ctx.createGain(); g2.gain.value = 0.18;
  const g3 = ctx.createGain(); g3.gain.value = 0.4;
  const out = ctx.createGain();
  out.gain.value = 0;
  // шум покрышек / ветра
  const ns = ctx.createBufferSource();
  ns.buffer = noiseBuf;
  ns.loop = true;
  const nf = ctx.createBiquadFilter();
  nf.type = 'bandpass';
  nf.frequency.value = 500;
  nf.Q.value = 0.5;
  const ng = ctx.createGain();
  ng.gain.value = 0;
  ns.connect(nf).connect(ng).connect(master);
  // визг шин
  const sq = ctx.createBufferSource();
  sq.buffer = noiseBuf;
  sq.loop = true;
  const sqf = ctx.createBiquadFilter();
  sqf.type = 'bandpass';
  sqf.frequency.value = 2600;
  sqf.Q.value = 8;
  const sqg = ctx.createGain();
  sqg.gain.value = 0;
  sq.connect(sqf).connect(sqg).connect(master);

  o1.connect(g1).connect(f);
  o2.connect(g2).connect(f);
  o3.connect(g3).connect(f);
  f.connect(out).connect(master);
  o1.start(); o2.start(); o3.start(); ns.start(); sq.start();
  engine = { o1, o2, o3, f, out, ng, nf, sqg };
}

export function updateEngine(rpm, throttle, speed, skid = 0) {
  if (!engine || !ctx) return;
  const t = ctx.currentTime;
  const base = rpm / 60 * 2; // 4 цилиндра
  engine.o1.frequency.setTargetAtTime(base, t, 0.03);
  engine.o2.frequency.setTargetAtTime(base * 0.5, t, 0.03);
  engine.o3.frequency.setTargetAtTime(base * 2.02, t, 0.03);
  engine.f.frequency.setTargetAtTime(250 + throttle * 900 + rpm * 0.12, t, 0.05);
  engine.out.gain.setTargetAtTime(0.1 + throttle * 0.12, t, 0.05);
  engine.ng.gain.setTargetAtTime(Math.min(0.12, speed / 300), t, 0.1);
  engine.nf.frequency.setTargetAtTime(300 + speed * 12, t, 0.1);
  engine.sqg.gain.setTargetAtTime(Math.min(0.12, skid * 0.12), t, 0.05);
}

export function stopEngine() {
  if (!engine) return;
  const e = engine;
  engine = null;
  try {
    e.out.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
    e.ng.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
    e.sqg.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
    setTimeout(() => [e.o1, e.o2, e.o3].forEach((o) => o.stop()), 300);
  } catch { /* noop */ }
  horn(false);
  siren(false);
}

export function horn(on) {
  if (!ctx) return;
  if (on && !hornNodes) {
    const g = ctx.createGain();
    g.gain.value = 0.09;
    const a = ctx.createOscillator(); a.type = 'square'; a.frequency.value = 415;
    const b = ctx.createOscillator(); b.type = 'square'; b.frequency.value = 523;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1800;
    a.connect(f); b.connect(f); f.connect(g).connect(master);
    a.start(); b.start();
    hornNodes = { a, b, g };
  } else if (!on && hornNodes) {
    const h = hornNodes;
    hornNodes = null;
    h.g.gain.setTargetAtTime(0, ctx.currentTime, 0.02);
    setTimeout(() => { h.a.stop(); h.b.stop(); }, 120);
  }
}

// Сирена спецтранспорта; vol — громкость в зависимости от расстояния
export function siren(on, vol = 0.1) {
  if (!ctx) return;
  if (on && !sirenNodes) {
    const g = ctx.createGain();
    g.gain.value = 0;
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.9;
    const lg = ctx.createGain(); lg.gain.value = 350;
    o.frequency.value = 950;
    lfo.connect(lg).connect(o.frequency);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2500;
    o.connect(f).connect(g).connect(master);
    o.start(); lfo.start();
    sirenNodes = { o, lfo, g };
  }
  if (on && sirenNodes) sirenNodes.g.gain.setTargetAtTime(vol, ctx.currentTime, 0.1);
  if (!on && sirenNodes) {
    const s = sirenNodes;
    sirenNodes = null;
    s.g.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
    setTimeout(() => { s.o.stop(); s.lfo.stop(); }, 200);
  }
}

// ---- трибуны: гул толпы, громкость 0…1 ----
let crowdNodes = null;
export function crowd(level) {
  if (!ctx) return;
  if (level > 0.01 && !crowdNodes) {
    const g = ctx.createGain();
    g.gain.value = 0;
    const s = ctx.createBufferSource();
    s.buffer = noiseBuf;
    s.loop = true;
    s.playbackRate.value = 0.7;
    // три голосовые полосы с разным медленным качанием звучат как толпа
    for (const [freq, rate] of [[520, 0.9], [1050, 1.7], [1900, 2.6]]) {
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = freq;
      f.Q.value = 1.6;
      const v = ctx.createGain();
      v.gain.value = 0.7;
      const lfo = ctx.createOscillator(), lg = ctx.createGain();
      lfo.frequency.value = rate;
      lg.gain.value = 0.3;
      lfo.connect(lg).connect(v.gain);
      lfo.start();
      s.connect(f).connect(v).connect(g);
      (crowdNodes ||= { g, s, lfos: [] }).lfos.push(lfo);
    }
    g.connect(master);
    s.start();
  }
  if (!crowdNodes) return;
  crowdNodes.g.gain.setTargetAtTime(level * 0.5, ctx.currentTime, 0.25);
}

export function stopCrowd() {
  if (!crowdNodes) return;
  const c = crowdNodes;
  crowdNodes = null;
  c.g.gain.setTargetAtTime(0, ctx.currentTime, 0.15);
  setTimeout(() => [c.s, ...c.lfos].forEach((n) => n.stop()), 800);
}

export function boom(vol = 0.3) {
  noise(0.9, vol, 420, 0.4);
  tone(58, 0.5, 'sine', vol * 0.7);
}
