// Гоночные карты. theme — оформление, pts — свой контур, иначе берётся public/tracks/<id>.json
import { CIRCUIT } from '../game/raceCity.js';

const SNOW = [
  [0, 0], [120, 0], [240, 4], [360, 18], [455, 66], [488, 150], [446, 226], [352, 250], [262, 228], [184, 250], [160, 318], [214, 376], [318, 388], [424, 388],
  [520, 424], [548, 506], [486, 580], [380, 598], [270, 576], [170, 548], [80, 568], [0, 606], [-96, 590], [-142, 508], [-108, 424], [-34, 370], [14, 304],
  [-4, 232], [-74, 192], [-160, 170], [-206, 100], [-178, 28], [-94, 2],
];

export const MAPS = [
  { id: 'zandvoort', name: 'Зандворт', note: 'Дюны у Северного моря', ground: 'meadow', theme: 'dunes' },
  { id: 'monza', name: 'Монца', note: 'Скоростная трасса в парке', ground: 'grass', theme: 'forest' },
  { id: 'sakhir', name: 'Сахир', note: 'Пустыня, песок и пальмы', ground: 'sand', theme: 'desert' },
  { id: 'snow', name: 'Белый перевал', note: 'Снежные горы, скользко', ground: 'snow', theme: 'snow', pts: SNOW },
  { id: 'city', name: 'Новый город', note: 'Гонка между домами', theme: 'city', pts: CIRCUIT },
];
export const mapById = (id) => MAPS.find((m) => m.id === id) || MAPS[0];

const outlines = new Map();
// контур карты для кнопки: путь SVG в квадрате 100×64
export async function mapOutline(id) {
  if (!outlines.has(id)) {
    const m = mapById(id);
    const pts = m.pts || (await (await fetch(`./tracks/${id}.json`)).json()).pts;
    const xs = pts.map((p) => p[0]), zs = pts.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
    const turn = z1 - z0 > x1 - x0; // вытянутые кладём набок
    const w = turn ? z1 - z0 : x1 - x0, h = turn ? x1 - x0 : z1 - z0, k = Math.min(88 / w, 52 / h);
    outlines.set(id, 'M' + pts.map(([x, z]) => {
      const a = turn ? z - z0 : x - x0, b = turn ? x1 - x : z - z0;
      return `${(50 + (a - w / 2) * k).toFixed(1)} ${(32 + (b - h / 2) * k).toFixed(1)}`;
    }).join('L') + 'Z');
  }
  return outlines.get(id);
}
