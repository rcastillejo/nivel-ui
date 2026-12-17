import { describe, it, expect } from 'vitest';
import { sessionsLabel } from '@/core/utils/plurals';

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
