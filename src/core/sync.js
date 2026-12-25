// Согласование прогресса на устройстве с прогрессом в аккаунте
const union = (a = [], b = []) => [...new Set([...a, ...b])];
const max = (a, b) => (a == null ? b : b == null ? a : Math.max(a, b));

// Оба варианта менялись: берём лучшее из каждого. Монеты не складываются, чтобы не удваивались.
export function merge(localJson, remoteJson) {
  const a = JSON.parse(localJson), b = JSON.parse(remoteJson);
  const [rich, poor] = a.totalEarned > b.totalEarned ? [a, b] : [b, a];
  const out = { ...poor, ...rich, cars: { ...poor.cars, ...rich.cars }, race: { ...poor.race, ...rich.race } };
  out.cars.owned = union(a.cars.owned, b.cars.owned);
  out.cars.ownedColors = union(a.cars.ownedColors, b.cars.ownedColors);
  out.cars.colors = { ...poor.cars.colors, ...rich.cars.colors };
  out.tuning = { ...poor.tuning, ...rich.tuning };
  out.topics = {};
  for (const id of union(Object.keys(a.topics), Object.keys(b.topics))) {
    const x = a.topics[id] || {}, y = b.topics[id] || {};
    out.topics[id] = {
      theory: !!(x.theory || y.theory), step: max(x.step, y.step) ?? 0,
      testBest: max(x.testBest, y.testBest) ?? 0, testPassed: !!(x.testPassed || y.testPassed),
      practiceBest: max(x.practiceBest, y.practiceBest) ?? 0, practicePassed: !!(x.practicePassed || y.practicePassed),
    };
  }
  // рекорды кругов: лучше тот, что меньше
  const best = { ...a.race.best };
  for (const [k, v] of Object.entries(b.race.best || {})) best[k] = best[k] == null ? v : Math.min(best[k], v);
  out.race.best = best;
  out.exam = { attempts: max(a.exam.attempts, b.exam.attempts), passed: max(a.exam.passed, b.exam.passed), best: max(a.exam.best, b.exam.best) };
  out.stats = {};
  for (const k of union(Object.keys(a.stats || {}), Object.keys(b.stats || {}))) out.stats[k] = max(a.stats?.[k], b.stats?.[k]);
  out.goals = union(a.goals, b.goals);
  // задания: важнее более поздний день; за один и тот же день награду дважды не даём
  const d = a.daily || { day: '' }, e = b.daily || { day: '' };
  out.daily = d.day === e.day ? { day: d.day, base: { ...out.stats, ...(rich.daily?.base || {}) }, got: union(d.got, e.got) } : d.day > e.day ? d : e;
  out.freeride = { distance: max(a.freeride.distance, b.freeride.distance) };
  return JSON.stringify(out);
}

// local: { progress(), replace(json), blank() }; remote: { get(uid), set(uid, json) }; meta: { read(), write(v) }
export async function syncOnce(uid, local, remote, meta) {
  const theirs = await remote.get(uid);
  const mine = local.progress(), seen = meta.read();
  const other = seen && seen.uid !== uid; // на устройстве прогресс чужого аккаунта — не смешиваем
  const done = (json) => meta.write({ uid, base: json });
  let next;
  if (theirs == null) next = other ? local.blank() : mine;
  else {
    const cloud = JSON.stringify(JSON.parse(theirs));
    if (other || (seen && mine === seen.base)) next = cloud;
    else if (seen && cloud === seen.base) next = mine;
    else next = merge(mine, cloud);
  }
  if (next !== mine) local.replace(next);
  const result = local.progress();
  if (theirs !== result) await remote.set(uid, result);
  done(result);
  return result !== mine;
}
