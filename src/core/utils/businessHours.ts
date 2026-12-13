import { BusinessDayHours, BusinessHoursSchedule, WeeklyBusinessHours } from '../types';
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

/** Fecha desde la que rige el horario inicial (la de la migración de vigencias). */
export const INITIAL_EFFECTIVE_FROM = '2000-01-01';

/** Un horario semanal como única versión, vigente desde `effectiveFrom`. */
export function scheduleFrom(hours: WeeklyBusinessHours, effectiveFrom = INITIAL_EFFECTIVE_FROM): BusinessHoursSchedule {
  return [{ effectiveFrom, hours }];
}

/**
 * Horario semanal que rige el día `date` ('yyyy-MM-dd'): la última versión que empezó ese día o antes.
 * Para una fecha anterior a todas usa la más antigua, y sin versiones, el horario actual del gimnasio.
 */
export function hoursOn(schedule: BusinessHoursSchedule, date: string): WeeklyBusinessHours {
  if (schedule.length === 0) return DEFAULT_BUSINESS_HOURS;
  const ordered = [...schedule].sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
  let current = ordered[0];
  for (const version of ordered) {
    if (version.effectiveFrom <= date) current = version;
  }
  return current.hours;
}

const DAY_NAMES = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const HALF_HOUR = /^([01]\d|2[0-3]):(00|30)$/;

/**
 * Qué está mal en un horario semanal que un administrador quiere guardar, o null si está bien.
 * Mismas reglas que save_gym_business_hours: los 7 días una vez, y en un día abierto
 * apertura ≤ último inicio, en punto o y media.
 */
export function weeklyHoursProblem(hours: WeeklyBusinessHours): string | null {
  const weekdays = new Set(hours.map(d => d.weekday));
  if (hours.length !== 7 || weekdays.size !== 7 || [0, 1, 2, 3, 4, 5, 6].some(w => !weekdays.has(w))) {
    return 'Faltan días en el horario';
  }
  for (const day of [...hours].sort((a, b) => ((a.weekday + 6) % 7) - ((b.weekday + 6) % 7))) {
    if (!day.isOpen) continue;
    const name = DAY_NAMES[day.weekday];
    if (!day.opensAt || !day.lastStartAt) {
      return `${name}: indica la hora de apertura y la del último inicio`;
    }
    if (!HALF_HOUR.test(day.opensAt) || !HALF_HOUR.test(day.lastStartAt)) {
      return `${name}: usa horas en punto o y media`;
    }
    if (day.opensAt > day.lastStartAt) {
      return `${name}: la apertura debe ser antes o igual al último inicio`;
    }
  }
  return null;
}

/** El horario ordenado de domingo a sábado, sin horas en los días cerrados. */
export function normalizeWeeklyHours(hours: WeeklyBusinessHours): WeeklyBusinessHours {
  return [...hours]
    .sort((a, b) => a.weekday - b.weekday)
    .map((day): BusinessDayHours =>
      day.isOpen
        ? { weekday: day.weekday, isOpen: true, opensAt: day.opensAt, lastStartAt: day.lastStartAt }
        : { weekday: day.weekday, isOpen: false, opensAt: null, lastStartAt: null },
    );
}

/**
 * Filtro de días del calendario para un horario: sin horario cargado no bloquea ninguno
 * (el servidor rechaza igual un día cerrado). La fecha se lee con su día local, como la muestra el calendario.
 */
export function openDateFilter(schedule: BusinessHoursSchedule | null): (date: Date) => boolean {
  if (!schedule) return () => true;
  return (date: Date) => {
    const day = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    return isOpenDay(hoursOn(schedule, day), day);
  };
}
