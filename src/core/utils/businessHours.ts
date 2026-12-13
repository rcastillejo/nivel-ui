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
