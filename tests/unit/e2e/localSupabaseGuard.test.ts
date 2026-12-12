// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { readLocalSupabaseEnv } from '../../../e2e-supabase/support/localSupabaseGuard';

const OK = {
  NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon-local',
  SUPABASE_SERVICE_ROLE_KEY: 'service-local',
};

describe('readLocalSupabaseEnv', () => {
  it('devuelve URL y claves del Supabase local', () => {
    expect(readLocalSupabaseEnv(OK)).toEqual({
      url: 'http://127.0.0.1:54321',
      anonKey: 'anon-local',
      serviceRoleKey: 'service-local',
    });
  });

  it('acepta localhost', () => {
    expect(readLocalSupabaseEnv({ ...OK, NEXT_PUBLIC_SUPABASE_URL: 'http://localhost:54321' }).url)
      .toBe('http://localhost:54321');
  });

  it('se niega a correr contra un Supabase que no es local', () => {
    expect(() =>
      readLocalSupabaseEnv({ ...OK, NEXT_PUBLIC_SUPABASE_URL: 'https://abcd.supabase.co' }),
    ).toThrow(/solo.*Supabase local/i);
  });

  it('no se deja engañar por un host que empieza como local', () => {
    expect(() =>
      readLocalSupabaseEnv({ ...OK, NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1.evil.example' }),
    ).toThrow(/solo.*Supabase local/i);
  });

  it('rechaza una URL inválida', () => {
    expect(() => readLocalSupabaseEnv({ ...OK, NEXT_PUBLIC_SUPABASE_URL: 'no-es-url' })).toThrow();
  });

  it.each(Object.keys(OK))('falla a la vista si falta %s', (name) => {
    const env: Record<string, string | undefined> = { ...OK, [name]: undefined };
    expect(() => readLocalSupabaseEnv(env)).toThrow(new RegExp(name));
  });
});
