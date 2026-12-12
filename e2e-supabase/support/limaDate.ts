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
