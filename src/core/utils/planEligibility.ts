import { addDays, differenceInCalendarDays, format, parseISO } from 'date-fns';
import { Booking, FreezeExtension, FreezePeriod, Program, ProgramStatus, ZoneType } from '../types';
import { BookingPlanRequiredError, FreezeErrorReason, PlanRequiredReason, PlanWindow } from '../types/errors';
import { programEndDate } from './planDates';
import { formatDateInTimeZone } from './timezone';

/**
 * Reglas para reservar con plan, las mismas que las funciones SQL de las migraciones
 * 20261213000000_programs_require_plan (program_window_check, refresh_program_status y
 * pick_program_for_booking), 20261215000000_programs_freeze (freeze_program y días
 * congelados) y 20261216000000_programs_duo (plan dúo solo en el gym). Fechas como 'yyyy-MM-dd' en hora de Lima.
 */
export const PLAN_TIME_ZONE = 'America/Lima';

export type PlanCheck =
  | { ok: true }
  | { ok: false; reason: Exclude<PlanRequiredReason, 'no_plan'>; window?: PlanWindow };

const ymd = (date: Date): string => format(date, 'yyyy-MM-dd');

/** Día de la sesión en Lima; las reservas antiguas sin instante usan su fecha. */
export function sessionDay(booking: Pick<Booking, 'startsAt' | 'date'>): string {
  return booking.startsAt ? formatDateInTimeZone(booking.startsAt, PLAN_TIME_ZONE) : ymd(booking.date);
}

/** Periodo congelado del plan que contiene `date`, si lo hay (program_freeze_at). */
export function freezeAt(plan: Pick<Program, 'freezes'>, date: string): FreezePeriod | undefined {
  return plan.freezes?.find(f => date >= f.start && date <= f.end);
}

/** Periodo congelado que incluye `today` o, si no lo hay, el próximo; para los avisos. */
export function currentOrNextFreeze(plan: Pick<Program, 'freezes'>, today: string): FreezePeriod | undefined {
  return [...(plan.freezes ?? [])]
    .sort((a, b) => a.start.localeCompare(b.start))
    .find(f => f.end >= today);
}

/**
 * Días incluidos ya congelados del plan, sumando todos sus periodos. Los días de extensión que
 * aprobó el entrenador (hito 11) no cuentan.
 */
export function frozenDaysUsed(plan: Pick<Program, 'freezes'>): number {
  return (plan.freezes ?? []).reduce(
    (total, f) =>
      total + differenceInCalendarDays(parseISO(f.end), parseISO(f.start)) + 1 - (f.extensionDays ?? 0),
    0
  );
}

/** Días de congelamiento que le quedan al plan. */
export function freezeDaysLeft(plan: Pick<Program, 'freezes' | 'freezeDaysAllowed'>): number {
  return Math.max(0, (plan.freezeDaysAllowed ?? 0) - frozenDaysUsed(plan));
}

/** Días de un congelamiento de `days` días que pasan de los incluidos que le quedan al plan. */
export function freezeExtensionDays(plan: Pick<Program, 'freezes' | 'freezeDaysAllowed'>, days: number): number {
  return Math.max(0, days - freezeDaysLeft(plan));
}

/** Largo máximo de la nota de una extensión (como freeze_program). */
export const MAX_EXTENSION_NOTE = 200;

/** Nota válida de una extensión: de 1 a 200 caracteres sin los espacios de los extremos. */
export function validExtensionNote(note: string | undefined): boolean {
  const trimmed = (note ?? '').trim();
  return trimmed.length >= 1 && trimmed.length <= MAX_EXTENSION_NOTE;
}

/** Último día ('yyyy-MM-dd') de un congelamiento de `days` días desde `start`. */
export function freezeEnd(start: string, days: number): string {
  return ymd(addDays(parseISO(start), days - 1));
}

/**
 * Motivo por el que no se puede congelar el plan desde `start` por `days` días, o null si se
 * puede. Con `extension` el entrenador aprueba pasar de los días incluidos. Mismo orden de
 * validaciones que freeze_program.
 */
export function freezeError(
  plan: Program,
  start: string,
  days: number,
  today: string,
  extension?: FreezeExtension
): FreezeErrorReason | null {
  const startDate = plan.startDate ? ymd(plan.startDate) : null;
  const status = baseStatus(plan, today);
  if (status === 'pending' || (STARTED.includes(status) && (startDate === null || startDate > today))) {
    return 'not_started';
  }
  if (!STARTED.includes(status) || !plan.endDate) return 'not_ongoing';
  if (!extension && (plan.freezeDaysAllowed ?? 0) <= 0) return 'no_freeze_days';
  if (!Number.isInteger(days) || days < 1) return 'too_many_days';
  if (freezeExtensionDays(plan, days) > 0) {
    if (!extension) return 'too_many_days';
    if (!validExtensionNote(extension.note)) return 'note_required';
  }
  if (start < today) return 'start_in_past';
  if (start > ymd(plan.endDate)) return 'start_after_end';
  const end = freezeEnd(start, days);
  if ((plan.freezes ?? []).some(f => start <= f.end && end >= f.start)) return 'overlap';
  return null;
}

const STARTED: ProgramStatus[] = ['active', 'frozen'];

/**
 * Plan con fecha de inicio manual (hito 10) que la base aún tiene pendiente pero cuyo inicio ya
 * llegó: empieza ese día, sin esperar a la primera reserva. La base lo pasa a vigente al refrescar.
 */
export function startedByManualDate(plan: Program, today: string): boolean {
  return plan.status === 'pending' && plan.autoDates === false && plan.startDate !== null && ymd(plan.startDate) <= today;
}

/** Estado guardado, con el plan de inicio manual que ya empezó tomado como vigente. */
function baseStatus(plan: Program, today: string): ProgramStatus {
  return startedByManualDate(plan, today) ? 'active' : plan.status;
}

function planDays(plan: Program, bookings: Booking[], excludeBookingId?: string): string[] {
  return bookings
    .filter(b => b.programId === plan.id && b.status === 'confirmed' && b.id !== excludeBookingId)
    .map(sessionDay)
    .sort();
}

/**
 * Periodo en el que cabe una cita en `date`. Con fechas fijas o un inicio que ya llegó, es el del
 * plan; con el inicio por ocurrir, empieza en la cita más temprana (contando la nueva) y todas
 * las citas del plan deben caber. No mira las sesiones libres (al reprogramar ya está tomada).
 */
export function checkPlanWindow(
  plan: Program,
  bookings: Booking[],
  date: string,
  today: string,
  excludeBookingId?: string
): { ok: boolean; window?: PlanWindow } {
  const start = plan.startDate ? ymd(plan.startDate) : null;
  const end = plan.endDate ? ymd(plan.endDate) : null;

  if (!plan.autoDates || (start !== null && start <= today)) {
    const ok = (start === null || date >= start) && (end === null || date <= end);
    return { ok, window: start && end ? { start, end } : undefined };
  }

  const days = [...planDays(plan, bookings, excludeBookingId), date].sort();
  const first = days[0];
  const last = days[days.length - 1];
  const windowEnd = programEndDate(first, plan.planType ?? 'custom', plan.durationMonths, plan.durationDays);
  return { ok: last <= windowEnd, window: { start: first, end: windowEnd } };
}

/** ¿Puede este plan cubrir una cita en `date`? Al reprogramar, `excludeBookingId` es la cita que se mueve. */
export function checkPlanForDate(
  plan: Program,
  bookings: Booking[],
  date: string,
  today: string,
  excludeBookingId?: string
): PlanCheck {
  const freeze = freezeAt(plan, date);
  if (freeze) {
    return { ok: false, reason: 'frozen', window: freeze };
  }
  if (plan.usedSessions >= plan.totalSessions) {
    return { ok: false, reason: 'no_sessions' };
  }
  const { ok, window } = checkPlanWindow(plan, bookings, date, today, excludeBookingId);
  return ok ? { ok: true } : { ok: false, reason: 'out_of_range', window };
}

/** Vigente o congelado según si `today` cae en un periodo congelado; los demás estados no cambian. */
function frozenOnDate(plan: Program, today: string): ProgramStatus {
  const status = baseStatus(plan, today);
  if (!STARTED.includes(status)) return status;
  return freezeAt(plan, today) ? 'frozen' : 'active';
}

/**
 * Estado del plan a la fecha `today`: congelado mientras hoy cae en un periodo congelado (y no
 * vence); un plan activo vence al pasar su fin, o al agotar sus sesiones si ya no le quedan
 * citas desde hoy.
 */
export function effectiveStatus(plan: Program, bookings: Booking[], today: string): ProgramStatus {
  const status = frozenOnDate(plan, today);
  if (status !== 'active' || !plan.endDate) {
    return status;
  }
  if (ymd(plan.endDate) < today) {
    return 'expired';
  }
  if (plan.usedSessions >= plan.totalSessions && !planDays(plan, bookings).some(day => day >= today)) {
    return 'expired';
  }
  return 'active';
}

/** Día de hoy en Lima ('yyyy-MM-dd'), el que usan las reglas del plan. */
export function planToday(now: Date = new Date()): string {
  return formatDateInTimeZone(now, PLAN_TIME_ZONE);
}

/**
 * Estado para mostrar sin mirar las citas: un plan vigente cuyo fin ya pasó está vencido aunque
 * la base de datos aún no lo haya marcado (lo marca en la siguiente reserva del cliente). El
 * vencimiento por sesiones agotadas lo decide la base de datos, porque depende de las citas.
 */
export function statusOnDate(plan: Program, today: string): ProgramStatus {
  const status = frozenOnDate(plan, today);
  if (status === 'active' && plan.endDate && ymd(plan.endDate) < today) {
    return 'expired';
  }
  return status;
}

/** Un plan que venció por agotar sesiones pero sigue dentro de fechas. */
export function isExpiredBySessions(plan: Program, today: string): boolean {
  return (
    plan.status === 'expired' &&
    plan.usedSessions >= plan.totalSessions &&
    plan.endDate !== null &&
    ymd(plan.endDate) >= today
  );
}

/**
 * Plan del que sale la sesión de una cita nueva en `date`: el vigente o congelado y si no el
 * pendiente. Un día congelado de cualquiera de ellos falla con `frozen`, con o sin bloqueo.
 * Sin `requirePlan` se comporta como en el hito 1 (sin mirar fechas) y devuelve null si no hay
 * plan con sesiones. Con `requirePlan` lanza BookingPlanRequiredError si ninguno sirve.
 * Un plan dúo solo cubre reservas en el gym: en otra zona no es candidato y, si es lo único que
 * impide reservar, el motivo es `gym_only`. Sin `zone` se entiende el gym, como en la base.
 * `programs` debe tener el estado ya actualizado (ver effectiveStatus).
 */
export function pickPlanForBooking(
  programs: Program[],
  bookings: Booking[],
  clientId: string,
  date: string,
  today: string,
  requirePlan: boolean,
  zone: ZoneType = 'gym'
): string | null {
  const own = programs.filter(p => p.clientIds.includes(clientId));
  const current = own.map(p => ({ ...p, status: effectiveStatus(p, bookings, today) }));
  const candidates = [
    ...current.filter(p => STARTED.includes(p.status)),
    ...current.filter(p => p.status === 'pending'),
  ];
  const duoOutsideGym = (plan: Program): boolean => plan.isDuo === true && zone !== 'gym';
  const coverZone = candidates.filter(p => !duoOutsideGym(p));

  // Un día congelado de un plan en curso no admite reservas, con o sin bloqueo
  for (const plan of coverZone) {
    const freeze = freezeAt(plan, date);
    if (freeze) throw new BookingPlanRequiredError('frozen', freeze);
  }

  if (!requirePlan) {
    // El primero usable; si ninguno lo es, el primero con sesiones (como en el hito 1)
    const usable = coverZone.find(p => checkPlanForDate(p, bookings, date, today).ok);
    const fallback = coverZone.find(p => p.usedSessions < p.totalSessions);
    return (usable ?? fallback)?.id ?? null;
  }

  let failure: Exclude<PlanCheck, { ok: true }> | null = null;
  for (const plan of candidates) {
    if (duoOutsideGym(plan)) {
      failure = failure ?? { ok: false, reason: 'gym_only' };
      continue;
    }
    const check = checkPlanForDate(plan, bookings, date, today);
    if (check.ok) return plan.id;
    failure = failure ?? check;
  }

  if (failure) {
    throw new BookingPlanRequiredError(failure.reason, failure.window);
  }
  if (current.some(p => isExpiredBySessions(p, today))) {
    throw new BookingPlanRequiredError('no_sessions');
  }
  throw new BookingPlanRequiredError('no_plan');
}
