import { describe, it, expect } from 'vitest';
import { PLAN_CATALOG, PLAN_SESSION_OPTIONS, SPECIAL_PLAN } from '@/core/types';
import { programEndDate } from '@/core/utils/planDates';

// Misma regla que la función SQL public.program_end_date (migración 20261217000000)
describe('programEndDate', () => {
  it('un plan mensual dura 30 días contando el día de inicio', () => {
    expect(programEndDate('2026-12-15', 'monthly', 1, null)).toBe('2027-01-13');
  });

  it('bimensual y trimestral duran 60 y 90 días', () => {
    expect(programEndDate('2026-12-15', 'bimonthly', 2, null)).toBe('2027-02-12');
    expect(programEndDate('2026-12-15', 'quarterly', 3, null)).toBe('2027-03-14');
  });

  it('no depende del largo del mes: desde el 31 de enero, 30 días terminan el 1 de marzo', () => {
    expect(programEndDate('2027-01-31', 'monthly', 1, null)).toBe('2027-03-01');
  });

  it('un plan Especial dura los días guardados contando el día de inicio', () => {
    expect(programEndDate('2026-12-15', 'custom', null, 30)).toBe('2027-01-13');
    expect(programEndDate('2026-12-15', 'custom', null, 1)).toBe('2026-12-15');
  });
});

describe('PLAN_CATALOG', () => {
  it('ofrece Mensual, Bimensual y Trimestral con sus meses y días de congelamiento', () => {
    expect(PLAN_CATALOG.monthly).toMatchObject({ label: 'Mensual', months: 1, freezeDays: 7 });
    expect(PLAN_CATALOG.bimonthly).toMatchObject({ label: 'Bimensual', months: 2, freezeDays: 10 });
    expect(PLAN_CATALOG.quarterly).toMatchObject({ label: 'Trimestral', months: 3, freezeDays: 14 });
  });
});

describe('SPECIAL_PLAN y PLAN_SESSION_OPTIONS', () => {
  it('el plan Especial dura 30 días y tiene 7 días de congelamiento, como el mensual', () => {
    expect(SPECIAL_PLAN).toEqual({ label: 'Especial', days: 30, freezeDays: 7 });
  });

  it('los planes del catálogo se venden con 8, 12 o 16 sesiones', () => {
    expect(PLAN_SESSION_OPTIONS).toEqual([8, 12, 16]);
  });
});
