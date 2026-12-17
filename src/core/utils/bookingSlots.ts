/**
 * Duración de las reservas y solape entre ellas (QA #297, hito 5).
 *
 * Una reserva dura 60 minutos y ocupa [inicio, inicio + duración). La disponibilidad se ofrece
 * en franjas de 30 minutos, así que una reserva de 09:00 también ocupa lo que cae a las 09:30.
 * El aforo, los duplicados y la ocupación se miden por solape de intervalos, no por la hora de
 * inicio exacta.
 */

/** Duración de una reserva de entrenamiento, en minutos. */
export const BOOKING_DURATION_MINUTES = 60;

/** Paso de las franjas que se ofrecen, en minutos. */
export const SLOT_MINUTES = 30;

const toMinutes = (time: string): number => {
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
};

/** Si dos reservas del mismo día se solapan: cada una empieza antes de que termine la otra. */
export function bookingsOverlap(aTime: string, aDuration: number, bTime: string, bDuration: number): boolean {
  const aStart = toMinutes(aTime);
  const bStart = toMinutes(bTime);
  return aStart < bStart + bDuration && bStart < aStart + aDuration;
}

/** Una reserva con los cupos que ocupa (una reserva dúo ocupa 2). */
export interface SeatedInterval {
  time: string;
  duration: number;
  seats: number;
}

/**
 * Máximo de cupos ocupados a la vez dentro de [time, time + duration). Es el que decide si cabe
 * una reserva nueva: dos reservas que se solapan con la nueva pero no entre sí no se suman.
 * El máximo ocurre al empezar el intervalo o al empezar alguna reserva dentro de él.
 */
export function peakSeats(taken: SeatedInterval[], time: string, duration: number): number {
  const start = toMinutes(time);
  const end = start + duration;
  const startsInside = taken.map(t => toMinutes(t.time)).filter(s => s > start && s < end);
  let peak = 0;
  for (const instant of [start, ...startsInside]) {
    const seats = taken
      .filter(t => toMinutes(t.time) <= instant && instant < toMinutes(t.time) + t.duration)
      .reduce((total, t) => total + t.seats, 0);
    peak = Math.max(peak, seats);
  }
  return peak;
}
