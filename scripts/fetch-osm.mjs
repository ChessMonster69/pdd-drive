// Загружает реальные улицы и здания из OpenStreetMap (Overpass API) и
// конвертирует их в компактный JSON для игры: public/maps/<id>.json
//   npm run fetch-maps            — все города
//   npm run fetch-maps -- moscow  — один город
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'public', 'maps');
const cacheDir = path.join(root, '.cache', 'osm');
fs.mkdirSync(outDir, { recursive: true });
fs.mkdirSync(cacheDir, { recursive: true });

export const CITIES = {
  moscow: {
    name: 'Москва — Тверская и Бульварное кольцо',
    bbox: [55.7570, 37.5945, 55.7700, 37.6210], // S, W, N, E
  },
  cheboksary: {
    name: 'Чебоксары — центр',
    bbox: [56.1290, 47.2330, 56.1460, 47.2620],
  },
};

const ENDPOINTS = [
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

function buildQuery([s, w, n, e]) {
  return `[out:json][timeout:240][bbox:${s},${w},${n},${e}];
(
  way["highway"~"^(motorway|motorway_link|trunk|trunk_link|primary|primary_link|secondary|secondary_link|tertiary|tertiary_link|unclassified|residential|living_street|service|pedestrian)$"]["area"!="yes"];
)->.r;
.r out body;
.r >;
out body qt;
(
  way["building"];
  relation["building"]["type"="multipolygon"];
  way["natural"~"^(water|wood|scrub|grassland)$"];
  relation["natural"="water"];
  way["leisure"~"^(park|garden|pitch|playground)$"];
  relation["leisure"~"^(park|garden)$"];
  way["landuse"~"^(grass|forest|recreation_ground|village_green|meadow|flowerbed)$"];
  way["amenity"="parking"];
);
out geom;
node["natural"="tree"];
out qt;`;
}

async function overpass(query) {
  let lastErr;
  for (const url of ENDPOINTS) {
    try {
      console.log('  запрос:', url);
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'pdd-game-map-fetch/1.0' },
        body: 'data=' + encodeURIComponent(query),
        signal: AbortSignal.timeout(300000),
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return await res.json();
    } catch (e) {
      console.warn('  ошибка:', e.message);
      lastErr = e;
    }
  }
  throw lastErr;
}

// ---------- геометрия ----------
const r1 = (v) => Math.round(v * 10) / 10;

function makeProjector([s, w, n, e]) {
  const lat0 = (s + n) / 2, lon0 = (w + e) / 2;
  const kx = 111320 * Math.cos((lat0 * Math.PI) / 180);
  const kz = 110574;
  return {
    lat0, lon0,
    // x — восток, z — юг (как в three.js: север = -Z)
    p: (lat, lon) => [(lon - lon0) * kx, -(lat - lat0) * kz],
  };
}

function polyArea(pts) {
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += (pts[j][0] - pts[i][0]) * (pts[j][1] + pts[i][1]);
  return a / 2;
}

function clipRect(pts, minX, minZ, maxX, maxZ) {
  // Сазерленд–Ходжман по прямоугольнику
  const edges = [
    (p) => p[0] >= minX, (p) => p[0] <= maxX, (p) => p[1] >= minZ, (p) => p[1] <= maxZ,
  ];
  const inter = [
    (a, b) => { const t = (minX - a[0]) / (b[0] - a[0]); return [minX, a[1] + t * (b[1] - a[1])]; },
    (a, b) => { const t = (maxX - a[0]) / (b[0] - a[0]); return [maxX, a[1] + t * (b[1] - a[1])]; },
    (a, b) => { const t = (minZ - a[1]) / (b[1] - a[1]); return [a[0] + t * (b[0] - a[0]), minZ]; },
    (a, b) => { const t = (maxZ - a[1]) / (b[1] - a[1]); return [a[0] + t * (b[0] - a[0]), maxZ]; },
  ];
  let poly = pts;
  for (let k = 0; k < 4; k++) {
    const res = [];
    for (let i = 0; i < poly.length; i++) {
      const cur = poly[i], prev = poly[(i + poly.length - 1) % poly.length];
      const ci = edges[k](cur), pi = edges[k](prev);
      if (ci) {
        if (!pi) res.push(inter[k](prev, cur));
        res.push(cur);
      } else if (pi) res.push(inter[k](prev, cur));
    }
    poly = res;
    if (!poly.length) break;
  }
  return poly;
}

// Сборка колец мультиполигона из линий-членов
function assembleRings(ways) {
  const segs = ways.map((w) => w.slice());
  const rings = [];
  const key = (p) => p[0].toFixed(7) + ',' + p[1].toFixed(7);
  while (segs.length) {
    let ring = segs.shift();
    let guard = 0;
    while (key(ring[0]) !== key(ring[ring.length - 1]) && guard++ < 10000) {
      const end = key(ring[ring.length - 1]);
      let found = -1, rev = false;
      for (let i = 0; i < segs.length; i++) {
        if (key(segs[i][0]) === end) { found = i; break; }
        if (key(segs[i][segs[i].length - 1]) === end) { found = i; rev = true; break; }
      }
      if (found < 0) break;
      let s = segs.splice(found, 1)[0];
      if (rev) s = s.reverse();
      ring = ring.concat(s.slice(1));
    }
    if (ring.length >= 4 && key(ring[0]) === key(ring[ring.length - 1])) rings.push(ring);
  }
  return rings;
}

function parseHeight(tags) {
  const h = parseFloat(tags.height);
  if (!isNaN(h) && h > 0) return h;
  const lv = parseFloat(tags['building:levels']);
  if (!isNaN(lv) && lv > 0) return lv * 3.2 + 1;
  return 0;
}

const DEFAULT_LANES = {
  motorway: 3, trunk: 3, primary: 2, secondary: 2, tertiary: 1, unclassified: 1, residential: 1,
  living_street: 1, service: 1, pedestrian: 1,
};

function convert(id, city, osm) {
  const { p } = makeProjector(city.bbox);
  const [s, w, n, e] = city.bbox;
  const [minX, maxZ] = p(s, w);
  const [maxX, minZ] = p(n, e);
  const bounds = { minX: r1(minX), maxX: r1(maxX), minZ: r1(minZ), maxZ: r1(maxZ) };

  const nodes = new Map();
  for (const el of osm.elements) if (el.type === 'node') nodes.set(el.id, el);

  // ---- дороги ----
  const nodeIndex = new Map();
  const outNodes = [];
  const idx = (osmId) => {
    if (nodeIndex.has(osmId)) return nodeIndex.get(osmId);
    const nd = nodes.get(osmId);
    const [x, z] = p(nd.lat, nd.lon);
    nodeIndex.set(osmId, outNodes.length);
    outNodes.push([r1(x), r1(z)]);
    return outNodes.length - 1;
  };

  const roads = [];
  const paths = [];
  for (const el of osm.elements) {
    if (el.type !== 'way' || !el.tags?.highway) continue;
    const t = el.tags;
    if (t.tunnel && t.tunnel !== 'no') continue;
    if (t.area === 'yes') continue;
    let type = t.highway.replace('_link', '');
    const isLink = t.highway.endsWith('_link');
    if (type === 'pedestrian') {
      const pts = el.nodes.filter((nid) => nodes.has(nid)).map((nid) => { const nd = nodes.get(nid); return p(nd.lat, nd.lon).map(r1); });
      if (pts.length >= 2) paths.push({ p: pts.flat() });
      continue;
    }
    if (type === 'service' && ['driveway', 'parking_aisle', 'drive-through'].includes(t.service) ) {
      // мелкие проезды оставляем, но помечаем
      type = 'service';
    }
    const ns = el.nodes.filter((nid) => nodes.has(nid));
    if (ns.length < 2) continue;
    let oneway = 0;
    if (t.oneway === 'yes' || t.oneway === 'true' || t.oneway === '1') oneway = 1;
    else if (t.oneway === '-1' || t.oneway === 'reverse') oneway = -1;
    else if (t.junction === 'roundabout' || t.junction === 'circular') oneway = 1;
    else if (['motorway'].includes(type)) oneway = 1;
    let lanes = parseInt(t.lanes, 10);
    if (isNaN(lanes) || lanes <= 0) lanes = (oneway ? 1 : 2) * (DEFAULT_LANES[type] ?? 1);
    if (isLink) lanes = Math.min(lanes, oneway ? 1 : 2);
    if (type === 'service' && t.service) lanes = Math.min(lanes, 1);
    lanes = Math.min(lanes, 8);
    let maxspeed = parseInt(t.maxspeed, 10);
    if (isNaN(maxspeed)) maxspeed = type === 'living_street' ? 20 : type === 'service' ? 20 : 60;
    const laneW = type === 'service' ? 3.0 : 3.5;
    roads.push({
      n: ns.map(idx),
      t: type,
      name: t.name || '',
      lanes,
      ow: oneway,
      ms: maxspeed,
      w: r1(Math.max(lanes * laneW, type === 'service' ? 4 : 5.5)),
      svc: t.service || undefined,
      rb: t.junction === 'roundabout' ? 1 : undefined,
    });
  }

  // узлы со значимыми тегами
  const signals = [], crossings = [], stops = [], giveWays = [];
  for (const [osmId, i] of nodeIndex) {
    const t = nodes.get(osmId).tags;
    if (!t) continue;
    if (t.highway === 'traffic_signals') signals.push(i);
    else if (t.highway === 'crossing' || t.crossing) {
      if (t.crossing === 'traffic_signals') signals.push(i);
      crossings.push(i);
    } else if (t.highway === 'stop') stops.push(i);
    else if (t.highway === 'give_way') giveWays.push(i);
  }

  // ---- здания и площади ----
  const buildings = [];
  const areas = [];
  const toLocal = (geom) => geom.map((g) => p(g.lat, g.lon));
  const inside = (pt) => pt[0] > minX - 20 && pt[0] < maxX + 20 && pt[1] > minZ - 20 && pt[1] < maxZ + 20;

  const areaKind = (t) => {
    if (t.natural === 'water') return 'water';
    if (t.natural === 'wood' || t.landuse === 'forest') return 'forest';
    if (t.leisure === 'park' || t.leisure === 'garden') return 'park';
    if (t.leisure === 'pitch') return 'pitch';
    if (t.leisure === 'playground') return 'playground';
    if (t.amenity === 'parking') return 'parking';
    return 'grass';
  };

  const pushPoly = (list, outer, holes, extra) => {
    const fix = (ring, cw) => {
      let r = ring.slice(0, -1).map((q) => [r1(q[0]), r1(q[1])]);
      if (r.length < 3) return null;
      const a = polyArea(r);
      if ((a > 0) !== cw) r.reverse();
      return r;
    };
    const o = fix(outer, true);
    if (!o) return;
    const hs = holes.map((h) => fix(h, false)).filter(Boolean);
    list.push({ ...extra, p: o.flat(), holes: hs.length ? hs.map((h) => h.flat()) : undefined });
  };

  for (const el of osm.elements) {
    if (!el.tags) continue;
    const t = el.tags;
    if (el.type === 'way' && el.geometry) {
      const pts = toLocal(el.geometry);
      if (pts.length < 4) continue;
      const closed = el.nodes[0] === el.nodes[el.nodes.length - 1];
      if (!closed) continue;
      if (t.building) {
        if (t.building === 'roof' || t.location === 'underground') continue;
        const c = pts.reduce((a, q) => [a[0] + q[0] / pts.length, a[1] + q[1] / pts.length], [0, 0]);
        if (!inside(c)) continue;
        pushPoly(buildings, pts, [], { h: r1(parseHeight(t)), mh: r1(parseFloat(t.min_height) || 0) || undefined, k: t.building, c: t['building:colour'] || undefined });
      } else {
        let ring = clipRect(pts.slice(0, -1), minX, minZ, maxX, maxZ);
        if (ring.length < 3) continue;
        ring.push(ring[0]);
        pushPoly(areas, ring, [], { k: areaKind(t) });
      }
    } else if (el.type === 'relation' && el.members) {
      const outers = [], inners = [];
      for (const m of el.members) {
        if (m.type !== 'way' || !m.geometry) continue;
        const g = toLocal(m.geometry);
        (m.role === 'inner' ? inners : outers).push(g);
      }
      const oRings = assembleRings(outers);
      const iRings = assembleRings(inners);
      if (t.building) {
        for (const o of oRings) {
          const c = o.reduce((a, q) => [a[0] + q[0] / o.length, a[1] + q[1] / o.length], [0, 0]);
          if (!inside(c)) continue;
          pushPoly(buildings, o, iRings, { h: r1(parseHeight(t)), k: t.building });
        }
      } else {
        const kind = areaKind(t);
        for (const o of oRings) {
          const ring = clipRect(o.slice(0, -1), minX, minZ, maxX, maxZ);
          if (ring.length < 3) continue;
          ring.push(ring[0]);
          const holes = iRings
            .map((h) => clipRect(h.slice(0, -1), minX, minZ, maxX, maxZ))
            .filter((h) => h.length >= 3)
            .map((h) => [...h, h[0]]);
          pushPoly(areas, ring, holes, { k: kind });
        }
      }
    }
  }

  const trees = [];
  for (const el of osm.elements) {
    if (el.type === 'node' && el.tags?.natural === 'tree') {
      const [x, z] = p(el.lat, el.lon);
      if (x > minX && x < maxX && z > minZ && z < maxZ) trees.push(r1(x), r1(z));
    }
  }

  return {
    id,
    name: city.name,
    center: [(s + n) / 2, (w + e) / 2],
    bounds,
    nodes: outNodes,
    roads,
    paths,
    signals,
    crossings,
    stops,
    giveWays,
    buildings,
    areas,
    trees,
  };
}

async function main() {
  const want = process.argv.slice(2);
  const ids = want.length ? want : Object.keys(CITIES);
  for (const id of ids) {
    const city = CITIES[id];
    if (!city) { console.error('Неизвестный город', id); continue; }
    console.log(`== ${city.name}`);
    const cacheFile = path.join(cacheDir, id + '.osm.json');
    let osm;
    if (fs.existsSync(cacheFile)) {
      osm = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
      console.log('  из кэша');
    } else {
      osm = await overpass(buildQuery(city.bbox));
      fs.writeFileSync(cacheFile, JSON.stringify(osm));
    }
    const map = convert(id, city, osm);
    const file = path.join(outDir, id + '.json');
    fs.writeFileSync(file, JSON.stringify(map));
    console.log(`  дорог: ${map.roads.length}, узлов: ${map.nodes.length}, зданий: ${map.buildings.length}, площадей: ${map.areas.length}, светофоров: ${map.signals.length}, переходов: ${map.crossings.length}, деревьев: ${map.trees.length}`);
    console.log(`  размер: ${(fs.statSync(file).size / 1024).toFixed(0)} КБ`);
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
