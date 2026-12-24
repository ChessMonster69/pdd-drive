// Машины для гонок: все бесплатные. Машины гаража + модели Kenney Car Kit (CC0)
import { CARS } from './cars.js';

// model — файл в public/kenney/cars, k — масштаб, paint — ячейка палитры, которую можно перекрасить
const KIT = [
  { id: 'k-race', model: 'race', name: 'Формула', cls: 'Гоночный болид', k: 1.75, paint: '13,1', open: true, maxSpeed: 315, accel100: 2.8, handling: 1, brake: 1 },
  { id: 'k-future', model: 'race-future', name: 'Формула Икс', cls: 'Болид будущего', k: 1.75, paint: '15,1', open: true, maxSpeed: 325, accel100: 3.0, handling: 0.97, brake: 1 },
  { id: 'k-sports', model: 'sedan-sports', name: 'Искра', cls: 'Спортседан', k: 1.6, paint: '13,1', maxSpeed: 265, accel100: 4.2, handling: 0.93, brake: 0.93 },
  { id: 'k-hatch', model: 'hatchback-sports', name: 'Оса', cls: 'Хот-хэтч', k: 1.5, paint: '7,1', maxSpeed: 245, accel100: 4.8, handling: 0.97, brake: 0.9 },
  { id: 'k-police', model: 'police', name: 'Патруль', cls: 'Полиция', k: 1.5, maxSpeed: 250, accel100: 5, handling: 0.9, brake: 0.9 },
  { id: 'k-sedan', model: 'sedan', name: 'Кубик', cls: 'Седан', k: 1.5, paint: '13,1', maxSpeed: 200, accel100: 8, handling: 0.8, brake: 0.8 },
  { id: 'k-taxi', model: 'taxi', name: 'Такси', cls: 'Такси', k: 1.5, paint: '9,1', maxSpeed: 205, accel100: 7.5, handling: 0.82, brake: 0.8 },
  { id: 'k-suvlux', model: 'suv-luxury', name: 'Барон', cls: 'Внедорожник', k: 1.5, paint: '9,1', maxSpeed: 220, accel100: 6.5, handling: 0.78, brake: 0.85 },
  { id: 'k-suv', model: 'suv', name: 'Следопыт', cls: 'Внедорожник', k: 1.5, paint: '7,1', maxSpeed: 190, accel100: 8.5, handling: 0.75, brake: 0.8 },
  { id: 'k-truck', model: 'truck', name: 'Пикап', cls: 'Пикап', k: 1.5, paint: '7,1', maxSpeed: 195, accel100: 8, handling: 0.74, brake: 0.78 },
  { id: 'k-van', model: 'van', name: 'Фургон', cls: 'Фургон', k: 1.55, paint: '15,1', maxSpeed: 175, accel100: 9.5, handling: 0.7, brake: 0.75 },
  { id: 'k-ambulance', model: 'ambulance', name: 'Скорая', cls: 'Скорая помощь', k: 1.55, maxSpeed: 185, accel100: 8.5, handling: 0.7, brake: 0.78 },
  { id: 'k-fire', model: 'firetruck', name: 'Пожарная', cls: 'Пожарная машина', k: 1.65, paint: '13,1', maxSpeed: 160, accel100: 11, handling: 0.62, brake: 0.72 },
  { id: 'k-delivery', model: 'delivery', name: 'Доставка', cls: 'Грузовик', k: 1.6, paint: '7,1', maxSpeed: 155, accel100: 12, handling: 0.62, brake: 0.7 },
  { id: 'k-garbage', model: 'garbage-truck', name: 'Мусоровоз', cls: 'Грузовик', k: 1.65, paint: '7,1', maxSpeed: 145, accel100: 13, handling: 0.6, brake: 0.7 },
  { id: 'k-tractor', model: 'tractor', name: 'Трактор', cls: 'Для смеха', k: 1.6, paint: '9,1', cabin: true, maxSpeed: 110, accel100: 14, handling: 0.7, brake: 0.7 },
];

export const RACE_CARS = [...KIT.slice(0, 5), ...[...CARS].reverse(), ...KIT.slice(5)];
export const raceCarById = (id) => RACE_CARS.find((c) => c.id === id) || RACE_CARS[0];
