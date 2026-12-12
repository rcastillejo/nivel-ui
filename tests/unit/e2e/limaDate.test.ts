// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { nextBookableLimaDate } from '../../../e2e-supabase/support/limaDate';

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
