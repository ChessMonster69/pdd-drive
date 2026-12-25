// Заезд вдвоём: машины, где спереди помещаются два человека, и места в экипажах
import { RACE_CARS } from './raceCars.js';

const IDS = ['suv', 'wagon', 'sedan', 'compact', 'ev', 'sport', 'k-hatch', 'k-police', 'k-sedan', 'k-taxi', 'k-suvlux', 'k-suv', 'k-truck', 'k-van'];
export const DUO_CARS = IDS.map((id) => RACE_CARS.find((c) => c.id === id));
export const duoCarById = (id) => DUO_CARS.find((c) => c.id === id) || DUO_CARS[0];

export const DUO_MAX = 4; // две машины по два человека
export const ROLES = { pick: 'На выбор', random: 'Случайно' };
export const SEATS = ['wheel', 'pedals']; // место 0 и 2 — руль, 1 и 3 — педали
export const SEAT_NAMES = { wheel: 'Руль', pedals: 'Педали' };
export const seatOf = (spot) => SEATS[spot % 2];
export const teamOf = (spot) => Math.floor(spot / 2);
