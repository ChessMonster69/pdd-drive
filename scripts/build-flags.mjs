// Собирает флаги (flag-icons, лицензия MIT) в один лист public/flags.webp и список src/data/flags.js
//   node scripts/build-flags.mjs <папка flag-icons> <скрипт puppeteer-core> <путь к Chrome>
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [dir, pup, chrome] = process.argv.slice(2);
const W = 128, H = 96, COLS = 16;
const SKIP = new Set(['xx', 'afu', 'asean', 'cefta', 'arab', 'eac', 'nato', 'pc', 'cp', 'dg', 'ic', 'pt-20', 'pt-30', 'sh-hl', 'sh-ac', 'sh-ta', 'bq-bo', 'bq-se', 'es-ct', 'es-ga', 'es-pv', 'iq-kr', 'gb-nir', 'um', 'bv', 'hm', 'mf', 'sj', 'gf', 'gp', 're', 'yt', 'pm', 'bl', 'wf', 'mq']);
const NAMES = { un: 'ООН', eu: 'Европейский союз', 'gb-eng': 'Англия', 'gb-sct': 'Шотландия', 'gb-wls': 'Уэльс', xk: 'Косово', hk: 'Гонконг', mo: 'Макао', ps: 'Палестина', cd: 'ДР Конго', cg: 'Республика Конго', mm: 'Мьянма' };
// территории: в выборе есть, у трасс не вывешиваем
const LAND = 'ai as aw ax bm bq cc ck cw cx eh fk fo gb-eng gb-sct gb-wls gg gi gl gs gu hk im io je ky mo mp ms nc nf nu pf pn pr sh sx tc tf tk vg vi aq'.split(' ');
const ru = new Intl.DisplayNames(['ru'], { type: 'region' });
const codes = fs.readdirSync(path.join(dir, 'flags/4x3')).map((f) => f.slice(0, -4)).filter((c) => !SKIP.has(c));
const list = codes.map((c) => [c, NAMES[c] || ru.of(c.toUpperCase())]).sort((a, b) => a[1].localeCompare(b[1], 'ru'));

const RU = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 480"><path fill="#fff" d="M0 0h640v480H0z"/><path fill="#1c6fd1" d="M0 160h640v160H0z"/></svg>';
const svgs = list.map(([c]) => (c === 'ru' ? RU : fs.readFileSync(path.join(dir, 'flags/4x3', c + '.svg'), 'utf8')));
const { default: puppeteer } = await import(pathToFileURL(pup));
const b = await puppeteer.launch({ executablePath: chrome, headless: 'new' });
const p = await b.newPage();
const url = await p.evaluate(async (svgs, W, H, COLS) => {
  const c = document.createElement('canvas');
  c.width = W * COLS;
  c.height = H * Math.ceil(svgs.length / COLS);
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  for (let i = 0; i < svgs.length; i++) {
    const s = svgs[i].replace(/<svg /, '<svg width="640" height="480" ');
    const im = new Image();
    im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(s);
    await im.decode();
    g.drawImage(im, (i % COLS) * W, Math.floor(i / COLS) * H, W, H);
  }
  return c.toDataURL('image/webp', 0.92);
}, svgs, W, H, COLS);
await b.close();
fs.writeFileSync('public/flags.webp', Buffer.from(url.split(',')[1], 'base64'));
fs.writeFileSync('src/data/flags.js', `// Создано scripts/build-flags.mjs. Порядок = место на листе public/flags.webp (${COLS} в ряд)
export const FLAGS = ${JSON.stringify(list).replace(/\],\[/g, '],\n  [').replace('[[', '[\n  [').replace(']]', '],\n]')};
export const COLS = ${COLS}, ROWS = ${Math.ceil(list.length / COLS)};
const LAND = new Set(${JSON.stringify(LAND)});
const index = new Map(FLAGS.map(([c], i) => [c, i]));
export const flagIndex = (code) => index.get(code) ?? -1;
export const flagName = (code) => FLAGS[flagIndex(code)]?.[1] || 'Без флага';
export const cleanFlag = (code) => (index.has(code) ? code : null);
// государства, ООН и ЕС — на равных
export const NATIONS = FLAGS.map(([c]) => c).filter((c) => !LAND.has(c));
// значок для интерфейса
export const flagIcon = (code, cls = '') => {
  const i = flagIndex(code);
  return i < 0 ? '' : \`<i class="flag \${cls}" title="\${FLAGS[i][1]}" style="background-position:\${((i % COLS) / (COLS - 1)) * 100}% \${(Math.floor(i / COLS) / (ROWS - 1)) * 100}%"></i>\`;
};
`);
console.log(list.length, 'флагов', fs.statSync('public/flags.webp').size);
