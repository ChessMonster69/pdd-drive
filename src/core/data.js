// Загрузка данных (с кэшем)
const cache = new Map();

async function getJson(url) {
  if (cache.has(url)) return cache.get(url);
  const p = fetch(url).then((r) => {
    if (!r.ok) throw new Error(`Не удалось загрузить ${url}: ${r.status}`);
    return r.json();
  });
  cache.set(url, p);
  try {
    return await p;
  } catch (e) {
    cache.delete(url);
    throw e;
  }
}

export const loadQuestions = () => getJson('./pdd/questions.json');
export const loadSigns = () => getJson('./pdd/signs.json');
export const loadMarkup = () => getJson('./pdd/markup.json');
export const loadMap = (id) => getJson(`./maps/${id}.json`);

export const CITIES = [
  {
    id: 'moscow',
    name: 'Москва',
    area: 'Тверская улица, Пушкинская площадь, Бульварное кольцо',
    desc: 'Широкие проспекты, двойная сплошная, плотный трафик и множество светофоров в самом центре столицы.',
    regions: [77, 97, 99, 177, 197, 199, 777, 797, 799],
    gradient: 'linear-gradient(135deg,#7a1020,#d8342c 60%,#ffb02e)',
  },
  {
    id: 'cheboksary',
    name: 'Чебоксары',
    area: 'Центр города: проспект Ленина, Президентский бульвар',
    desc: 'Спокойные улицы, дворы и перекрёстки столицы Чувашии — отличное место для первых поездок.',
    regions: [21, 121],
    gradient: 'linear-gradient(135deg,#0f5e8c,#3ea0ff 60%,#3ee6a0)',
  },
];

export const cityById = (id) => CITIES.find((c) => c.id === id) || CITIES[0];
