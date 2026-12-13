// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { buildContentSecurityPolicy } from '../../../src/lib/contentSecurityPolicy';

function directive(csp: string, name: string): string {
  return csp.split('; ').find((part) => part.startsWith(`${name} `)) ?? '';
}

describe('buildContentSecurityPolicy', () => {
  it('en producción con Supabase hospedado deja connect-src como antes', () => {
    const csp = buildContentSecurityPolicy({
      supabaseUrl: 'https://abcd.supabase.co',
      isProduction: true,
    });
    expect(directive(csp, 'connect-src')).toBe(
      "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://*.sentry.io",
    );
    expect(csp).not.toContain('vercel.live');
  });

  it('permite el Supabase local de las pruebas E2E y de supabase start', () => {
    const connect = directive(
      buildContentSecurityPolicy({ supabaseUrl: 'http://127.0.0.1:54321', isProduction: false }),
      'connect-src',
    );
    expect(connect).toContain('http://127.0.0.1:54321');
    expect(connect).toContain('ws://127.0.0.1:54321');
  });

  it('no abre connect-src a un host remoto que no sea de Supabase', () => {
    const connect = directive(
      buildContentSecurityPolicy({ supabaseUrl: 'https://evil.example', isProduction: false }),
      'connect-src',
    );
    expect(connect).not.toContain('evil.example');
  });

  it('ignora una URL inválida o ausente', () => {
    expect(() => buildContentSecurityPolicy({ supabaseUrl: 'no-es-url', isProduction: false })).not.toThrow();
    expect(() => buildContentSecurityPolicy({ supabaseUrl: undefined, isProduction: false })).not.toThrow();
  });

  it('fuera de producción mantiene el widget de vercel.live', () => {
    const csp = buildContentSecurityPolicy({ supabaseUrl: undefined, isProduction: false });
    expect(directive(csp, 'script-src')).toContain('https://vercel.live');
    expect(directive(csp, 'connect-src')).toContain('https://*.vercel.live');
  });

  it('deja registrar el service worker y leer el manifest solo desde la app', () => {
    const csp = buildContentSecurityPolicy({ supabaseUrl: 'https://abcd.supabase.co', isProduction: true });
    expect(directive(csp, 'worker-src')).toBe("worker-src 'self'");
    expect(directive(csp, 'manifest-src')).toBe("manifest-src 'self'");
  });
});
