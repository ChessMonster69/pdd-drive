// Контуры настоящих гоночных трасс из OpenStreetMap → public/tracks/<id>.json
import { writeFileSync, mkdirSync } from 'node:fs';

const ALL = [
  { id: 'zandvoort', name: 'Зандворт', bbox: '52.380,4.530,52.397,4.560', length: 4259 },
  { id: 'monza', name: 'Монца', bbox: '45.610,9.278,45.633,9.300', length: 5793 },
  { id: 'sakhir', name: 'Сахир', bbox: '26.022,50.500,26.042,50.522', length: 5412 },
];
const only = process.argv.slice(2); // node scripts/fetch-track.mjs monza sakhir
const TRACKS = only.length ? ALL.filter((t) => only.includes(t.id)) : ALL;
const API = 'https://maps.mail.ru/osm/tools/overpass/api/interpreter';

mkdirSync('public/tracks', { recursive: true });
for (const t of TRACKS) {
  const q = `[out:json][timeout:60];way["highway"="raceway"](${t.bbox});out body;>;out skel qt;`;
  let res;
  for (let i = 0; i < 8 && !res?.ok; i++) res = await fetch(API, { method: 'POST', body: new URLSearchParams({ data: q }) }).catch(() => null);
  if (!res) throw new Error('Overpass недоступен');
  if (!res.ok) throw new Error('Overpass ' + res.status);
  const { elements } = await res.json();
  const nodes = new Map(elements.filter((e) => e.type === 'node').map((n) => [n.id, n]));
  const ways = elements.filter((e) => e.type === 'way' && !/pit/i.test(`${e.tags.name || ''} ${e.tags.service || ''} ${e.tags.raceway || ''}`) && e.tags.area !== 'yes');
  const lat0 = Math.max(...[...nodes.values()].map((n) => n.lat)), lon0 = Math.min(...[...nodes.values()].map((n) => n.lon));
  const xz = (id) => {
    const n = nodes.get(id);
    return [(n.lon - lon0) * 111320 * Math.cos((lat0 * Math.PI) / 180), (lat0 - n.lat) * 110540];
  };
  const dist = (a, b) => Math.hypot(xz(a)[0] - xz(b)[0], xz(a)[1] - xz(b)[1]);

  // граф из отрезков; ищем замкнутый круг, длина которого ближе всего к официальной
  const adj = new Map();
  for (const w of ways)
    for (let i = 1; i < w.nodes.length; i++) {
      const a = w.nodes[i - 1], b = w.nodes[i], oneway = w.tags.oneway === 'yes';
      (adj.get(a) || adj.set(a, []).get(a)).push(b);
      if (!oneway) (adj.get(b) || adj.set(b, []).get(b)).push(a);
    }
  let best = null, budget = 3e6;
  const start = [...ways].sort((a, b) => b.nodes.length - a.nodes.length)[0].nodes[0];
  const seen = new Set([start]), path = [start];
  const walk = (cur, len) => {
    if (--budget < 0 || len > t.length * 1.15) return;
    for (const nx of adj.get(cur) || []) {
      if (nx === start && path.length > 20) {
        const total = len + dist(cur, nx);
        if (!best || Math.abs(total - t.length) < Math.abs(best.len - t.length)) best = { len: total, path: [...path] };
      }
      if (seen.has(nx)) continue;
      seen.add(nx); path.push(nx);
      walk(nx, len + dist(cur, nx));
      seen.delete(nx); path.pop();
    }
  };
  walk(start, 0);
  if (!best) throw new Error(`Не удалось собрать круг: ${t.id} (отрезков ${ways.length})`);
  const pts = best.path.map(xz).map(([x, z]) => [+x.toFixed(1), +z.toFixed(1)]);
  writeFileSync(`public/tracks/${t.id}.json`, JSON.stringify({ id: t.id, name: t.name, source: '© участники OpenStreetMap', pts }));
  console.log(t.id, 'точек', pts.length, 'длина', Math.round(best.len), 'м, официальная', t.length);
}
