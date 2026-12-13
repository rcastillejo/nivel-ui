import { WeeklyBusinessHours } from '../types';
import { BusinessHoursReason } from '../types/errors';

/**
 * Horario de atención del gimnasio (PRD horario-atencion-gym). La fuente es la tabla
 * gym_business_hours (migración 20261220000000); estas reglas son las mismas que sus CHECK.
 * Las fechas y horas son las de la cita, en hora del gimnasio.
 */
export const GYM_TIME_ZONE = 'America/Lima';

/** Horario actual: lunes a viernes 06:00–20:00, sábado 06:00–13:00 y domingo cerrado. */
export const DEFAULT_BUSINESS_HOURS: WeeklyBusinessHours = [
  { weekday: 0, isOpen: false, opensAt: null, lastStartAt: null },
  { weekday: 1, isOpen: true, opensAt: '06:00', lastStartAt: '20:00' },
  { weekday: 2, isOpen: true, opensAt: '06:00', lastStartAt: '20:00' },
  { weekday: 3, isOpen: true, opensAt: '06:00', lastStartAt: '20:00' },
  { weekday: 4, isOpen: true, opensAt: '06:00', lastStartAt: '20:00' },
  { weekday: 5, isOpen: true, opensAt: '06:00', lastStartAt: '20:00' },
  { weekday: 6, isOpen: true, opensAt: '06:00', lastStartAt: '13:00' },
];

/** Día de la semana (0 = domingo) de una fecha 'yyyy-MM-dd', sin depender de la zona del servidor. */
function weekdayOf(date: string): number {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

export type BusinessHoursCheck = 'open' | BusinessHoursReason;

/**
 * Si la cita del día `date` ('yyyy-MM-dd') a la hora `time` ('HH:mm') cae dentro del horario:
 * la apertura y el último inicio cuentan como dentro; un día cerrado o que falta, no.
 */
export function businessHoursCheck(hours: WeeklyBusinessHours, date: string, time: string): BusinessHoursCheck {
  const day = hours.find(d => d.weekday === weekdayOf(date));
  if (!day || !day.isOpen || !day.opensAt || !day.lastStartAt) {
    return 'closed_day';
  }
  return time >= day.opensAt && time <= day.lastStartAt ? 'open' : 'outside_hours';
}

export function isWithinBusinessHours(hours: WeeklyBusinessHours, date: string, time: string): boolean {
  return businessHoursCheck(hours, date, time) === 'open';
}

/** Si el gimnasio atiende el día `date` ('yyyy-MM-dd'); un día que falta cuenta como cerrado. */
export function isOpenDay(hours: WeeklyBusinessHours, date: string): boolean {
  const day = hours.find(d => d.weekday === weekdayOf(date));
  return Boolean(day?.isOpen && day.opensAt && day.lastStartAt);
}

const SLOT_STEP_MINUTES = 30;

const toMinutes = (time: string): number => {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
};

const toTime = (minutes: number): string =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/**
 * Horas de inicio que se pueden ofrecer un día de la semana (0 = domingo): cada 30 minutos,
 * de la apertura al último inicio, ambos incluidos. Un día cerrado o que falta no tiene horas.
 */
export function businessDaySlots(hours: WeeklyBusinessHours, weekday: number): string[] {
  const day = hours.find(d => d.weekday === weekday);
  if (!day || !day.isOpen || !day.opensAt || !day.lastStartAt) {
    return [];
  }
  const slots: string[] = [];
  for (let m = toMinutes(day.opensAt); m <= toMinutes(day.lastStartAt); m += SLOT_STEP_MINUTES) {
    slots.push(toTime(m));
  }
  return slots;
}

/** Día del horario (0 = domingo) de un día de la semana del entrenador (0 = lunes … 6 = domingo). */
export function trainerDayWeekday(trainerDayIndex: number): number {
  return (trainerDayIndex + 1) % 7;
}
