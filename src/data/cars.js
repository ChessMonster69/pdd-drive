// Автомобили магазина. Скорость — км/ч, разгон 0–100 — секунды.
export const CARS = [
  {
    id: 'compact', name: 'Пчёлка', cls: 'Городской хэтчбек', type: 'hatch', price: 0,
    maxSpeed: 160, accel100: 12, handling: 0.75, brake: 0.7,
    desc: 'Маленький, юркий и экономичный. Идеален для обучения.',
  },
  {
    id: 'sedan', name: 'Классик', cls: 'Седан', type: 'sedan', price: 900,
    maxSpeed: 185, accel100: 10, handling: 0.72, brake: 0.75,
    desc: 'Надёжный семейный седан с просторным салоном.',
  },
  {
    id: 'wagon', name: 'Турист', cls: 'Универсал', type: 'wagon', price: 1600,
    maxSpeed: 190, accel100: 9.4, handling: 0.74, brake: 0.78,
    desc: 'Огромный багажник и уверенное поведение на дороге.',
  },
  {
    id: 'suv', name: 'Тайга', cls: 'Внедорожник', type: 'suv', price: 2600,
    maxSpeed: 180, accel100: 8.8, handling: 0.66, brake: 0.8,
    desc: 'Высокая посадка, полный привод и отличный обзор.',
  },
  {
    id: 'ev', name: 'Вольт', cls: 'Электрокар', type: 'ev', price: 4200,
    maxSpeed: 210, accel100: 5.2, handling: 0.84, brake: 0.88,
    desc: 'Мгновенный разгон и тишина в салоне.', electric: true,
  },
  {
    id: 'sport', name: 'Стрела', cls: 'Спорткупе', type: 'sport', price: 7000,
    maxSpeed: 260, accel100: 4.3, handling: 0.92, brake: 0.93,
    desc: 'Низкий, широкий и очень быстрый. Не забывайте про ограничения!',
  },
  {
    id: 'hyper', name: 'Комета', cls: 'Гиперкар', type: 'super', price: 14000,
    maxSpeed: 320, accel100: 2.9, handling: 1, brake: 1,
    desc: 'Вершина инженерии. Только для тех, кто знает ПДД наизусть.',
  },
];

export const carById = (id) => CARS.find((c) => c.id === id) || CARS[0];

export const PAINTS = [
  { c: '#d8342c', n: 'Красный', price: 0 },
  { c: '#f2f2f2', n: 'Белый', price: 0 },
  { c: '#1d1f24', n: 'Чёрный', price: 0 },
  { c: '#9aa3ad', n: 'Серебро', price: 120 },
  { c: '#1f4fa8', n: 'Синий', price: 150 },
  { c: '#2a7d4f', n: 'Зелёный', price: 150 },
  { c: '#f5b31b', n: 'Жёлтый', price: 200 },
  { c: '#ff6a13', n: 'Оранжевый', price: 250 },
  { c: '#6b2fa3', n: 'Фиолетовый', price: 300 },
  { c: '#0fb5ae', n: 'Бирюза', price: 300 },
  { c: '#7a1020', n: 'Вишня', price: 350 },
  { c: '#c9b28a', n: 'Шампань', price: 350 },
  { c: '#e64e9a', n: 'Розовый', price: 400 },
  { c: '#5a6b3a', n: 'Хаки', price: 400 },
  { c: '#38e0ff', n: 'Неон', price: 600 },
  { c: '#d4af37', n: 'Золото', price: 1000 },
];

// Цвета машин в потоке (реалистичное распределение)
export const TRAFFIC_COLORS = [
  '#f0f0f0', '#f0f0f0', '#e8e8e8', '#16181c', '#16181c', '#1a1c20', '#8f969e', '#a7adb3', '#5d636a',
  '#1e3a6e', '#2b4c8c', '#8a1c1c', '#b3261e', '#c9b89a', '#5a3a26', '#2f5a3a', '#6d7f8f',
];
