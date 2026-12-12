// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { nextBookableLimaDate, limaWeeksAhead, planTableDate } from '../../../e2e-supabase/support/limaDate';

describe('nextBookableLimaDate', () => {
  it('devuelve el día siguiente en Lima cuando es de lunes a sábado', () => {
    // Martes 15 dic 2026, 10:00 en Lima (15:00 UTC) → miércoles 16
    const target = nextBookableLimaDate(new Date('2026-12-15T15:00:00Z'));
    expect(target).toEqual({ isoDate: '2026-12-16', year: 2026, monthIndex: 11, day: 16 });
  });

  it('usa la fecha de Lima aunque en UTC ya sea el día siguiente', () => {
    // Martes 15 dic 2026, 22:00 en Lima = miércoles 16 03:00 UTC → miércoles 16
    const target = nextBookableLimaDate(new Date('2026-12-16T03:00:00Z'));
    expect(target.isoDate).toBe('2026-12-16');
  });

  it('salta el domingo', () => {
    // Sábado 19 dic 2026 en Lima → el domingo 20 se salta → lunes 21
    const target = nextBookableLimaDate(new Date('2026-12-19T15:00:00Z'));
    expect(target.isoDate).toBe('2026-12-21');
  });

  it('cruza de mes y de año', () => {
    // Jueves 31 dic 2026 en Lima → viernes 1 ene 2027
    const target = nextBookableLimaDate(new Date('2026-12-31T15:00:00Z'));
    expect(target).toEqual({ isoDate: '2027-01-01', year: 2027, monthIndex: 0, day: 1 });
  });
});

describe('limaWeeksAhead', () => {
  it('es 0 cuando la fecha cae en la semana actual (lunes a domingo) de Lima', () => {
    // Martes 15 dic 2026 en Lima; miércoles 16 es la misma semana
    expect(limaWeeksAhead('2026-12-16', new Date('2026-12-15T15:00:00Z'))).toBe(0);
  });

  it('es 1 cuando la fecha cae el lunes siguiente', () => {
    // Sábado 19 dic 2026 en Lima; lunes 21 es la semana siguiente
    expect(limaWeeksAhead('2026-12-21', new Date('2026-12-19T15:00:00Z'))).toBe(1);
  });

  it('usa la semana de Lima aunque en UTC ya sea lunes', () => {
    // Domingo 20 dic 2026 22:00 en Lima = lunes 21 03:00 UTC; lunes 21 es la semana siguiente
    expect(limaWeeksAhead('2026-12-21', new Date('2026-12-21T03:00:00Z'))).toBe(1);
  });
});

describe('planTableDate', () => {
  it('escribe la fecha como la tabla de clientes de Planes (d/M/yyyy, sin ceros)', () => {
    expect(planTableDate('2026-12-14')).toBe('14/12/2026');
    expect(planTableDate('2027-01-05')).toBe('5/1/2027');
  });
});
