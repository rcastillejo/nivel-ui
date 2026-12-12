import { addDays, addMonths, format, parseISO } from 'date-fns';
import { PlanType } from '../types';

/**
 * Último día de un plan que empieza en `start` ('yyyy-MM-dd'). Misma regla que la función SQL
 * public.program_end_date: los planes del catálogo duran meses calendario (el fin es el día
 * anterior al mismo día del mes de destino; a fin de mes se ajusta al último día, como Postgres)
 * y "Otro" dura `days` días contando el de inicio.
 */
export function programEndDate(
  start: string,
  planType: PlanType,
  months: number | null | undefined,
  days: number | null | undefined
): string {
  const startDate = parseISO(start);
  const end = planType === 'custom'
    ? addDays(startDate, (days ?? 1) - 1)
    : addDays(addMonths(startDate, months ?? 1), -1);
  return format(end, 'yyyy-MM-dd');
}
