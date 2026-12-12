// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { makeTestEmail, makeTestPassword } from '../../../e2e-supabase/support/accounts';

describe('cuentas temporales', () => {
  it('arma correos únicos por rol en un dominio reservado para pruebas', () => {
    const a = makeTestEmail('trainer');
    const b = makeTestEmail('trainer');
    expect(a).toMatch(/^e2e-trainer-[a-z0-9-]+@example\.test$/);
    expect(a).not.toBe(b);
    expect(makeTestEmail('client')).toMatch(/^e2e-client-/);
  });

  it('genera contraseñas largas y distintas en cada llamada', () => {
    const a = makeTestPassword();
    const b = makeTestPassword();
    expect(a.length).toBeGreaterThanOrEqual(24);
    expect(a).not.toBe(b);
  });
});
