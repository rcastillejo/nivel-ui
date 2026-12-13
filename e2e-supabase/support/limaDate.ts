export interface LimaDate {
  /** YYYY-MM-DD en hora de Lima. */
  isoDate: string;
  year: number;
  /** 0 = enero, como en Date y en el selector de mes del calendario. */
  monthIndex: number;
  day: number;
}

const LIMA_TZ = 'America/Lima';

function limaParts(instant: Date): { year: number; month: number; day: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: LIMA_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(instant);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return { year: get('year'), month: get('month'), day: get('day') };
}

/**
 * Primer día de lunes a sábado desde mañana (hora de Lima). El gimnasio no
 * abre domingo y reservar desde mañana evita que la hora ya haya pasado.
 */
export function nextBookableLimaDate(now: Date = new Date()): LimaDate {
  const today = limaParts(now);
  // Fecha civil en UTC: solo se usa para sumar días y leer el día de la semana.
  const candidate = new Date(Date.UTC(today.year, today.month - 1, today.day));
  do {
    candidate.setUTCDate(candidate.getUTCDate() + 1);
  } while (candidate.getUTCDay() === 0);

  const year = candidate.getUTCFullYear();
  const monthIndex = candidate.getUTCMonth();
  const day = candidate.getUTCDate();
  const isoDate = `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return { isoDate, year, monthIndex, day };
}

/** Lunes (fecha civil, en UTC) de la semana de una fecha YYYY-MM-DD. */
function mondayOf(isoDate: string): number {
  const [y, m, d] = isoDate.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  const sinceMonday = (date.getUTCDay() + 6) % 7;
  return Date.UTC(y, m - 1, d - sinceMonday);
}

/**
 * Cuántas semanas (de lunes a domingo) hay entre hoy en Lima y la fecha objetivo.
 * Sirve para pulsar "Semana siguiente" en Citas del entrenador.
 */
export function limaWeeksAhead(targetIsoDate: string, now: Date = new Date()): number {
  const today = limaParts(now);
  const todayIso = `${today.year}-${String(today.month).padStart(2, '0')}-${String(today.day).padStart(2, '0')}`;
  const weekMs = 7 * 24 * 60 * 60 * 1000;
  return Math.round((mondayOf(targetIsoDate) - mondayOf(todayIso)) / weekMs);
}

/** Fecha YYYY-MM-DD como la muestra la tabla de clientes de Planes (d/M/yyyy). */
export function planTableDate(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  return `${d}/${m}/${y}`;
}

/** Hoy en Lima (YYYY-MM-DD). */
export function limaTodayIso(now: Date = new Date()): string {
  const today = limaParts(now);
  return `${today.year}-${String(today.month).padStart(2, '0')}-${String(today.day).padStart(2, '0')}`;
}

/** Primer domingo después de hoy (hora de Lima). Con el horario actual el gimnasio no abre. */
export function nextLimaSunday(now: Date = new Date()): LimaDate {
  const today = limaParts(now);
  const candidate = new Date(Date.UTC(today.year, today.month - 1, today.day));
  do {
    candidate.setUTCDate(candidate.getUTCDate() + 1);
  } while (candidate.getUTCDay() !== 0);

  const year = candidate.getUTCFullYear();
  const monthIndex = candidate.getUTCMonth();
  const day = candidate.getUTCDate();
  const isoDate = `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return { isoDate, year, monthIndex, day };
}

/**
 * Primer lunes desde hoy + `days` (hora de Lima). Sirve para programar un horario
 * lejano que no choque con las reservas de las otras pruebas, dentro de los 2 meses del calendario.
 */
export function limaMondayAfterDays(days: number, now: Date = new Date()): LimaDate {
  const today = limaParts(now);
  const candidate = new Date(Date.UTC(today.year, today.month - 1, today.day + days));
  while (candidate.getUTCDay() !== 1) {
    candidate.setUTCDate(candidate.getUTCDate() + 1);
  }

  const year = candidate.getUTCFullYear();
  const monthIndex = candidate.getUTCMonth();
  const day = candidate.getUTCDate();
  const isoDate = `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return { isoDate, year, monthIndex, day };
}
