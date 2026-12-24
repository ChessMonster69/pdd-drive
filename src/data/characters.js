// Персонажи (Kenney Mini Characters, CC0). Все бесплатные.
export const CHARACTERS = [
  { id: 'male-f', name: 'Макс' },
  { id: 'female-f', name: 'Алиса' },
  { id: 'male-d', name: 'Марк в костюме' },
  { id: 'female-b', name: 'Соня' },
  { id: 'male-a', name: 'Дэни' },
  { id: 'female-d', name: 'Вера' },
  { id: 'male-c', name: 'Инспектор' },
  { id: 'female-e', name: 'Доктор' },
  { id: 'male-b', name: 'Борис' },
  { id: 'female-c', name: 'Нина' },
  { id: 'male-e', name: 'Учёный' },
  { id: 'female-a', name: 'Кира' },
  { id: 'worker', name: 'Строитель' },
  { id: 'raider', name: 'Искательница' },
  { id: 'male-g', name: 'Пират' },
  { id: 'soldier', name: 'Солдат' },
  { id: 'knight', name: 'Рыцарь' },
  { id: 'robot', name: 'Робот' },
  { id: 'alien', name: 'Инопланетянка' },
  { id: 'zombie', name: 'Зомби' },
];
export const characterById = (id) => CHARACTERS.find((c) => c.id === id) || CHARACTERS[0];
export const characterImage = (id) => `./kenney/previews/character-${id}.png`;
