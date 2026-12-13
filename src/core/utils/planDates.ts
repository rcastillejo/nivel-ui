import { addDays, format, parseISO } from 'date-fns';
import { PLAN_DAYS_PER_MONTH, PlanType } from '../types';

/**
 * Último día de un plan que empieza en `start` ('yyyy-MM-dd'). Misma regla que la función SQL
 * public.program_end_date: los planes del catálogo duran 30 días por mes (30, 60 o 90) y el
 * Especial dura `days` días, siempre contando el día de inicio.
 */
export function programEndDate(
  start: string,
  planType: PlanType,
  months: number | null | undefined,
  days: number | null | undefined
): string {
  const length = planType === 'custom' ? (days ?? 1) : (months ?? 1) * PLAN_DAYS_PER_MONTH;
  return format(addDays(parseISO(start), length - 1), 'yyyy-MM-dd');
}
