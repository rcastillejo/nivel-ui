import { describe, it, expect } from 'vitest';
import { PLAN_CATALOG } from '@/core/types';
import { programEndDate } from '@/core/utils/planDates';

// Misma regla que la función SQL public.program_end_date (migración 20261212100000)
describe('programEndDate', () => {
  it('un plan mensual dura un mes calendario: termina el día anterior al mismo día del mes siguiente', () => {
    expect(programEndDate('2026-12-15', 'monthly', 1, null)).toBe('2027-01-14');
  });

  it('bimestral y trimestral suman 2 y 3 meses', () => {
    expect(programEndDate('2026-12-15', 'bimonthly', 2, null)).toBe('2027-02-14');
    expect(programEndDate('2026-12-15', 'quarterly', 3, null)).toBe('2027-03-14');
  });

  it('a fin de mes se ajusta como Postgres: 31 de enero + 1 mes es 28 de febrero, menos un día', () => {
    expect(programEndDate('2027-01-31', 'monthly', 1, null)).toBe('2027-02-27');
  });

  it('un plan "Otro" dura los días indicados contando el día de inicio', () => {
    expect(programEndDate('2026-12-15', 'custom', null, 30)).toBe('2027-01-13');
    expect(programEndDate('2026-12-15', 'custom', null, 1)).toBe('2026-12-15');
  });
});

describe('PLAN_CATALOG', () => {
  it('ofrece mensual, bimestral y trimestral con sus meses y días de congelamiento', () => {
    expect(PLAN_CATALOG.monthly).toMatchObject({ months: 1, freezeDays: 7 });
    expect(PLAN_CATALOG.bimonthly).toMatchObject({ months: 2, freezeDays: 10 });
    expect(PLAN_CATALOG.quarterly).toMatchObject({ months: 3, freezeDays: 14 });
  });
});
