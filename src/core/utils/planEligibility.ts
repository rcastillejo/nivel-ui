import { format } from 'date-fns';
import { Booking, Program, ProgramStatus } from '../types';
import { BookingPlanRequiredError, PlanRequiredReason, PlanWindow } from '../types/errors';
import { programEndDate } from './planDates';
import { formatDateInTimeZone } from './timezone';

/**
 * Reglas para reservar con plan, las mismas que las funciones SQL de la migración
 * 20261213000000_programs_require_plan (program_window_check, refresh_program_status y
 * pick_program_for_booking). Fechas como 'yyyy-MM-dd' en hora de Lima.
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
  if (plan.usedSessions >= plan.totalSessions) {
    return { ok: false, reason: 'no_sessions' };
  }
  const { ok, window } = checkPlanWindow(plan, bookings, date, today, excludeBookingId);
  return ok ? { ok: true } : { ok: false, reason: 'out_of_range', window };
}

/**
 * Estado del plan a la fecha `today`: un plan activo vence al pasar su fin, o al agotar sus
 * sesiones si ya no le quedan citas desde hoy.
 */
export function effectiveStatus(plan: Program, bookings: Booking[], today: string): ProgramStatus {
  if (plan.status !== 'active' || !plan.endDate) {
    return plan.status;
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
  if (plan.status === 'active' && plan.endDate && ymd(plan.endDate) < today) {
    return 'expired';
  }
  return plan.status;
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
 * Plan del que sale la sesión de una cita nueva en `date`: el vigente y si no el pendiente.
 * Sin `requirePlan` se comporta como en el hito 1 (sin mirar fechas) y devuelve null si no hay
 * plan con sesiones. Con `requirePlan` lanza BookingPlanRequiredError si ninguno sirve.
 * `programs` debe tener el estado ya actualizado (ver effectiveStatus).
 */
export function pickPlanForBooking(
  programs: Program[],
  bookings: Booking[],
  clientId: string,
  date: string,
  today: string,
  requirePlan: boolean
): string | null {
  const own = programs.filter(p => p.clientIds.includes(clientId));
  const current = own.map(p => ({ ...p, status: effectiveStatus(p, bookings, today) }));
  const candidates = [
    ...current.filter(p => p.status === 'active'),
    ...current.filter(p => p.status === 'pending'),
  ];

  if (!requirePlan) {
    // El primero usable; si ninguno lo es, el primero con sesiones (como en el hito 1)
    const usable = candidates.find(p => checkPlanForDate(p, bookings, date, today).ok);
    const fallback = candidates.find(p => p.usedSessions < p.totalSessions);
    return (usable ?? fallback)?.id ?? null;
  }

  let failure: Exclude<PlanCheck, { ok: true }> | null = null;
  for (const plan of candidates) {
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
