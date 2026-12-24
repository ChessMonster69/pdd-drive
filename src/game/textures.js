// Процедурные текстуры (canvas): асфальт, плитка, трава, фасады, номера, вода
import * as THREE from 'three';
import { mulberry32 } from '../core/utils.js';

let maxAniso = 8;
export const setMaxAnisotropy = (v) => (maxAniso = v);

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function toTex(canvas, { srgb = true, repeat = true } = {}) {
  const t = new THREE.CanvasTexture(canvas);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = maxAniso;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.needsUpdate = true;
  return t;
}

// Тайлящийся value-noise
function noiseField(size, scale, rnd, octaves = 4) {
  const out = new Float32Array(size * size);
  let amp = 1, total = 0;
  for (let o = 0; o < octaves; o++) {
    const cells = Math.max(2, Math.round(scale * 2 ** o));
    const grid = new Float32Array(cells * cells);
    for (let i = 0; i < grid.length; i++) grid[i] = rnd();
    for (let y = 0; y < size; y++) {
      const fy = (y / size) * cells, y0 = Math.floor(fy), ty = fy - y0;
      const sy = ty * ty * (3 - 2 * ty);
      for (let x = 0; x < size; x++) {
        const fx = (x / size) * cells, x0 = Math.floor(fx), tx = fx - x0;
        const sx = tx * tx * (3 - 2 * tx);
        const a = grid[(y0 % cells) * cells + (x0 % cells)];
        const b = grid[(y0 % cells) * cells + ((x0 + 1) % cells)];
        const c = grid[((y0 + 1) % cells) * cells + (x0 % cells)];
        const d = grid[((y0 + 1) % cells) * cells + ((x0 + 1) % cells)];
        out[y * size + x] += amp * ((a + (b - a) * sx) * (1 - sy) + (c + (d - c) * sx) * sy);
      }
    }
    total += amp;
    amp *= 0.5;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

const cache = {};

export function asphaltTexture() {
  if (cache.asphalt) return cache.asphalt;
  const S = 512;
  const c = makeCanvas(S, S);
  const g = c.getContext('2d');
  const rnd = mulberry32(7);
  const n = noiseField(S, 6, rnd, 5);
  const img = g.createImageData(S, S);
  for (let i = 0; i < S * S; i++) {
    let v = 52 + n[i] * 26;
    const r = rnd();
    if (r > 0.985) v += 40 * rnd();
    else if (r < 0.02) v -= 18 * rnd();
    img.data[i * 4] = v;
    img.data[i * 4 + 1] = v + 1;
    img.data[i * 4 + 2] = v + 4;
    img.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  // заплатки и трещины
  g.globalAlpha = 0.18;
  for (let i = 0; i < 6; i++) {
    g.fillStyle = rnd() > 0.5 ? '#2a2b2e' : '#4a4b4f';
    const w = 40 + rnd() * 120, h = 30 + rnd() * 90;
    g.fillRect(rnd() * S, rnd() * S, w, h);
  }
  g.globalAlpha = 0.35;
  g.strokeStyle = '#1e1f22';
  g.lineWidth = 1.2;
  for (let i = 0; i < 10; i++) {
    g.beginPath();
    let x = rnd() * S, y = rnd() * S;
    g.moveTo(x, y);
    for (let k = 0; k < 8; k++) {
      x += (rnd() - 0.5) * 40;
      y += (rnd() - 0.5) * 40;
      g.lineTo(x, y);
    }
    g.stroke();
  }
  cache.asphalt = toTex(c);
  return cache.asphalt;
}

export function asphaltRoughness() {
  if (cache.asphaltR) return cache.asphaltR;
  const S = 256;
  const c = makeCanvas(S, S);
  const g = c.getContext('2d');
  const rnd = mulberry32(11);
  const n = noiseField(S, 4, rnd, 4);
  const img = g.createImageData(S, S);
  for (let i = 0; i < S * S; i++) {
    const v = 170 + n[i] * 85;
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v;
    img.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  cache.asphaltR = toTex(c, { srgb: false });
  return cache.asphaltR;
}

export function pavingTexture() {
  if (cache.paving) return cache.paving;
  const S = 512;
  const c = makeCanvas(S, S);
  const g = c.getContext('2d');
  const rnd = mulberry32(3);
  g.fillStyle = '#8e8a84';
  g.fillRect(0, 0, S, S);
  const tile = S / 8;
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const off = y % 2 ? tile / 2 : 0;
      const v = 150 + rnd() * 30;
      g.fillStyle = `rgb(${v},${v - 4},${v - 10})`;
      g.fillRect(x * tile + off + 2, y * tile + 2, tile - 4, tile - 4);
      if (off && x === 0) g.fillRect(-tile / 2 + 2, y * tile + 2, tile - 4, tile - 4);
    }
  }
  const n = noiseField(S, 8, rnd, 3);
  const img = g.getImageData(0, 0, S, S);
  for (let i = 0; i < S * S; i++) {
    const k = 0.85 + n[i] * 0.3;
    img.data[i * 4] *= k;
    img.data[i * 4 + 1] *= k;
    img.data[i * 4 + 2] *= k;
  }
  g.putImageData(img, 0, 0);
  cache.paving = toTex(c);
  return cache.paving;
}

export function grassTexture() {
  if (cache.grass) return cache.grass;
  const S = 512;
  const c = makeCanvas(S, S);
  const g = c.getContext('2d');
  const rnd = mulberry32(5);
  const n = noiseField(S, 5, rnd, 5);
  const img = g.createImageData(S, S);
  for (let i = 0; i < S * S; i++) {
    const v = n[i];
    const r = rnd() * 18;
    img.data[i * 4] = 52 + v * 40 + r;
    img.data[i * 4 + 1] = 92 + v * 60 + r;
    img.data[i * 4 + 2] = 34 + v * 22;
    img.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  cache.grass = toTex(c);
  return cache.grass;
}

export function groundTexture() {
  if (cache.ground) return cache.ground;
  const S = 512;
  const c = makeCanvas(S, S);
  const g = c.getContext('2d');
  const rnd = mulberry32(9);
  const n = noiseField(S, 3, rnd, 5);
  const n2 = noiseField(S, 12, rnd, 3);
  const img = g.createImageData(S, S);
  for (let i = 0; i < S * S; i++) {
    const t = n[i];
    // смесь утоптанного грунта, плитки и травы
    const grass = Math.max(0, (t - 0.55) * 3);
    const base = 96 + n2[i] * 30;
    img.data[i * 4] = base * (1 - grass) + 70 * grass;
    img.data[i * 4 + 1] = base * (1 - grass) + 105 * grass + 2;
    img.data[i * 4 + 2] = base * (1 - grass) * 0.95 + 48 * grass;
    img.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  cache.ground = toTex(c);
  return cache.ground;
}

export function roofTexture() {
  if (cache.roof) return cache.roof;
  const S = 256;
  const c = makeCanvas(S, S);
  const g = c.getContext('2d');
  const rnd = mulberry32(13);
  const n = noiseField(S, 6, rnd, 4);
  const img = g.createImageData(S, S);
  for (let i = 0; i < S * S; i++) {
    const v = 92 + n[i] * 40;
    img.data[i * 4] = v;
    img.data[i * 4 + 1] = v;
    img.data[i * 4 + 2] = v + 3;
    img.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  g.strokeStyle = 'rgba(40,40,44,0.35)';
  for (let i = 0; i < S; i += 32) {
    g.beginPath(); g.moveTo(i, 0); g.lineTo(i, S); g.stroke();
  }
  cache.roof = toTex(c);
  return cache.roof;
}

// ---------- фасады ----------
// Тайл = 4 окна по ширине (12 м) × 4 этажа (12.8 м)
export const FACADE_TILE = { w: 12, h: 12.8 };

function drawWindow(g, x, y, w, h, rnd, style) {
  // откос / рама
  g.fillStyle = 'rgba(0,0,0,0.25)';
  g.fillRect(x - 3, y - 3, w + 6, h + 6);
  const grad = g.createLinearGradient(x, y, x + w, y + h);
  const tint = rnd();
  if (style === 'glass') {
    grad.addColorStop(0, `rgb(${60 + tint * 30},${90 + tint * 30},${115 + tint * 30})`);
    grad.addColorStop(1, `rgb(${25 + tint * 20},${40 + tint * 20},${58 + tint * 20})`);
  } else {
    grad.addColorStop(0, `rgb(${70 + tint * 40},${88 + tint * 40},${105 + tint * 40})`);
    grad.addColorStop(0.55, `rgb(${30 + tint * 20},${38 + tint * 20},${48 + tint * 20})`);
    grad.addColorStop(1, `rgb(${45 + tint * 25},${55 + tint * 25},${66 + tint * 25})`);
  }
  g.fillStyle = grad;
  g.fillRect(x, y, w, h);
  // переплёт
  g.fillStyle = style === 'glass' ? '#9aa6ae' : '#f4f1ea';
  const t = style === 'glass' ? 2 : 3;
  g.fillRect(x + w / 2 - t / 2, y, t, h);
  if (style !== 'glass') g.fillRect(x, y + h * 0.32, w, t);
  g.strokeStyle = style === 'glass' ? '#8c979e' : '#f4f1ea';
  g.lineWidth = t;
  g.strokeRect(x, y, w, h);
  // занавески
  if (style !== 'glass' && rnd() > 0.6) {
    g.fillStyle = `rgba(${200 + rnd() * 55},${190 + rnd() * 50},${160 + rnd() * 60},0.35)`;
    g.fillRect(x + 3, y + 3, w * 0.3, h - 6);
  }
}

function facadeStyle(style, seed) {
  const S = 512;
  const c = makeCanvas(S, S);
  const e = makeCanvas(S, S);
  const g = c.getContext('2d');
  const ge = e.getContext('2d');
  const rnd = mulberry32(seed);
  ge.fillStyle = '#000';
  ge.fillRect(0, 0, S, S);
  const cols = 4, rows = 4;
  const cw = S / cols, rh = S / rows;

  // стена
  if (style === 'glass') {
    g.fillStyle = '#c9d3da';
  } else {
    g.fillStyle = '#ebe6dc';
  }
  g.fillRect(0, 0, S, S);
  const n = noiseField(S, 10, rnd, 3);
  const img = g.getImageData(0, 0, S, S);
  for (let i = 0; i < S * S; i++) {
    const k = 0.9 + n[i] * 0.14;
    img.data[i * 4] *= k;
    img.data[i * 4 + 1] *= k;
    img.data[i * 4 + 2] *= k;
  }
  g.putImageData(img, 0, 0);

  for (let r = 0; r < rows; r++) {
    const y0 = r * rh;
    if (style === 'classic') {
      // карниз между этажами
      g.fillStyle = 'rgba(255,255,255,0.55)';
      g.fillRect(0, y0 + rh - 10, S, 5);
      g.fillStyle = 'rgba(0,0,0,0.18)';
      g.fillRect(0, y0 + rh - 5, S, 4);
    } else if (style === 'panel') {
      g.fillStyle = 'rgba(0,0,0,0.2)';
      g.fillRect(0, y0 + rh - 2, S, 2);
    } else if (style === 'glass') {
      g.fillStyle = '#7d8a93';
      g.fillRect(0, y0 + rh - 8, S, 8);
    }
    for (let k = 0; k < cols; k++) {
      const x0 = k * cw;
      if (style === 'panel') {
        g.fillStyle = 'rgba(0,0,0,0.2)';
        g.fillRect(x0 + cw - 2, y0, 2, rh);
      }
      let wx, wy, ww, wh;
      if (style === 'classic') { ww = cw * 0.42; wh = rh * 0.6; wx = x0 + (cw - ww) / 2; wy = y0 + rh * 0.16; }
      else if (style === 'panel') { ww = cw * 0.55; wh = rh * 0.48; wx = x0 + (cw - ww) / 2; wy = y0 + rh * 0.22; }
      else if (style === 'glass') { ww = cw - 6; wh = rh - 14; wx = x0 + 3; wy = y0 + 3; }
      else { ww = cw * 0.38; wh = rh * 0.62; wx = x0 + (cw - ww) / 2; wy = y0 + rh * 0.15; }

      if (style === 'old') {
        // арочное окно
        g.fillStyle = 'rgba(255,255,255,0.5)';
        g.beginPath();
        g.arc(wx + ww / 2, wy + 8, ww / 2 + 6, Math.PI, 0);
        g.fill();
      }
      drawWindow(g, wx, wy, ww, wh, rnd, style === 'glass' ? 'glass' : 'normal');
      if (style === 'classic') {
        // наличник
        g.fillStyle = 'rgba(255,255,255,0.6)';
        g.fillRect(wx - 8, wy - 12, ww + 16, 6);
        g.fillRect(wx - 6, wy + wh + 3, ww + 12, 5);
      }
      if (style === 'panel' && rnd() > 0.6) {
        // балкон
        g.fillStyle = 'rgba(120,120,120,0.85)';
        g.fillRect(wx - 10, wy + wh - 4, ww + 20, rh * 0.22);
        g.fillStyle = 'rgba(0,0,0,0.25)';
        g.fillRect(wx - 10, wy + wh - 4, ww + 20, 3);
      }
      // ночное освещение
      if (rnd() < 0.42) {
        const warm = rnd();
        ge.fillStyle = warm > 0.25 ? `rgb(255,${190 + rnd() * 40},${110 + rnd() * 50})` : `rgb(${190 + rnd() * 40},${215 + rnd() * 30},255)`;
        ge.globalAlpha = 0.55 + rnd() * 0.45;
        ge.fillRect(wx, wy, ww, wh);
        ge.globalAlpha = 1;
      }
    }
  }
  return { map: toTex(c), emissive: toTex(e) };
}

export function facadeTextures() {
  if (cache.facades) return cache.facades;
  cache.facades = [
    facadeStyle('classic', 21),
    facadeStyle('panel', 22),
    facadeStyle('glass', 23),
    facadeStyle('old', 24),
  ];
  return cache.facades;
}

// ---------- номерные знаки РФ ----------
const PLATE_LETTERS = 'АВЕКМНОРСТУХ';
export function plateTexture(region, seed) {
  const rnd = mulberry32(seed);
  const c = makeCanvas(256, 56);
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, 256, 56);
  g.strokeStyle = '#111';
  g.lineWidth = 3;
  g.strokeRect(2, 2, 252, 52);
  g.beginPath(); g.moveTo(190, 2); g.lineTo(190, 54); g.stroke();
  const L = () => PLATE_LETTERS[Math.floor(rnd() * PLATE_LETTERS.length)];
  const D = () => Math.floor(rnd() * 10);
  g.fillStyle = '#111';
  g.font = 'bold 34px Arial, sans-serif';
  g.textBaseline = 'middle';
  g.fillText(L(), 12, 31);
  g.font = 'bold 42px Arial, sans-serif';
  g.fillText(`${D()}${D()}${D()}`, 36, 29);
  g.font = 'bold 34px Arial, sans-serif';
  g.fillText(L() + L(), 118, 31);
  g.font = 'bold 26px Arial, sans-serif';
  g.textAlign = 'center';
  g.fillText(String(region), 222, 22);
  g.font = 'bold 11px Arial, sans-serif';
  g.fillText('RUS', 212, 44);
  g.fillStyle = '#fff'; g.fillRect(230, 39, 16, 10);
  g.fillStyle = '#1c3fa8'; g.fillRect(230, 42, 16, 4);
  g.fillStyle = '#d52b1e'; g.fillRect(230, 45.5, 16, 3.5);
  g.strokeStyle = '#555'; g.lineWidth = 0.6; g.strokeRect(230, 39, 16, 10);
  return toTex(c, { repeat: false });
}

export function checkerTexture() {
  if (cache.checker) return cache.checker;
  const c = makeCanvas(128, 32);
  const g = c.getContext('2d');
  g.fillStyle = '#f5c400';
  g.fillRect(0, 0, 128, 32);
  g.fillStyle = '#111';
  for (let y = 0; y < 2; y++) for (let x = 0; x < 8; x++) if ((x + y) % 2) g.fillRect(x * 16, y * 16, 16, 16);
  cache.checker = toTex(c, { repeat: false });
  return cache.checker;
}

export function waterNormal() {
  if (cache.waterN) return cache.waterN;
  const S = 256;
  const rnd = mulberry32(17);
  const h = noiseField(S, 8, rnd, 4);
  const c = makeCanvas(S, S);
  const g = c.getContext('2d');
  const img = g.createImageData(S, S);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const i = y * S + x;
      const dx = h[y * S + ((x + 1) % S)] - h[y * S + ((x - 1 + S) % S)];
      const dy = h[((y + 1) % S) * S + x] - h[((y - 1 + S) % S) * S + x];
      img.data[i * 4] = 128 - dx * 400;
      img.data[i * 4 + 1] = 128 - dy * 400;
      img.data[i * 4 + 2] = 255;
      img.data[i * 4 + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  cache.waterN = toTex(c, { srgb: false });
  return cache.waterN;
}

// Мягкое круглое пятно (для фар, теней, частиц)
export function glowTexture() {
  if (cache.glow) return cache.glow;
  const c = makeCanvas(128, 128);
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.25, 'rgba(255,255,255,0.6)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  cache.glow = toTex(c, { repeat: false });
  return cache.glow;
}

export function shadowBlobTexture() {
  if (cache.blob) return cache.blob;
  const c = makeCanvas(128, 128);
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 10, 64, 64, 64);
  grd.addColorStop(0, 'rgba(0,0,0,0.75)');
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  cache.blob = toTex(c, { repeat: false, srgb: false });
  return cache.blob;
}

// Знаки на столбах: загрузка SVG из базы в текстуру
const signCache = new Map();
export function signTexture(url) {
  if (signCache.has(url)) return signCache.get(url);
  const c = makeCanvas(256, 256);
  const tex = toTex(c, { repeat: false });
  const img = new Image();
  img.onload = () => {
    const g = c.getContext('2d');
    g.clearRect(0, 0, 256, 256);
    const iw = img.naturalWidth || img.width || 256, ih = img.naturalHeight || img.height || 256;
    const k = Math.min(240 / iw, 240 / ih);
    const w = iw * k, h = ih * k;
    g.drawImage(img, (256 - w) / 2, (256 - h) / 2, w, h);
    tex.needsUpdate = true;
  };
  img.src = url;
  signCache.set(url, tex);
  return tex;
}
