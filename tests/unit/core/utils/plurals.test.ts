import { describe, it, expect } from 'vitest';
import { hoursLabel, sessionsLabel } from '@/core/utils/plurals';

describe('sessionsLabel', () => {
  it('usa el singular con una sesión', () => {
    expect(sessionsLabel(1)).toBe('1 sesión');
  });

  it.each([0, 2, 3, 12])('usa el plural sin tilde con %i sesiones', (n) => {
    expect(sessionsLabel(n)).toBe(`${n} sesiones`);
  });

  it('nunca produce "sesiónes"', () => {
    for (let n = 0; n <= 20; n++) expect(sessionsLabel(n)).not.toContain('sesiónes');
  });
});

describe('hoursLabel', () => {
  // Las franjas que marca el entrenador son de 30 minutos: dos franjas son una hora
  it.each([
    [0, '0 horas'],
    [1, '0,5 horas'],
    [2, '1 hora'],
    [3, '1,5 horas'],
    [4, '2 horas'],
    [5, '2,5 horas'],
    [24, '12 horas'],
  ])('%i franjas de 30 minutos son %s', (slots, expected) => {
    expect(hoursLabel(slots)).toBe(expected);
  });
});
