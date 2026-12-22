import { describe, it, expect } from 'vitest';
import { toAuthenticationError } from '@/core/services/authErrorMessages';
import { AuthenticationError } from '@/core/types/errors';

// Primer acceso sin fricción (PRD adopcion-app-vs-chat, hito 3): los errores de Supabase Auth
// llegan en inglés y con códigos; el cliente debe leer qué pasó y qué hacer, en español.

const FALLBACK = 'No pudimos iniciar sesión. Inténtalo de nuevo.';

describe('toAuthenticationError', () => {
  it('devuelve un AuthenticationError', () => {
    const err = toAuthenticationError({ message: 'x', code: 'invalid_credentials', status: 400 }, FALLBACK);
    expect(err).toBeInstanceOf(AuthenticationError);
  });

  it('traduce credenciales inválidas', () => {
    const err = toAuthenticationError({ message: 'Invalid login credentials', code: 'invalid_credentials', status: 400 }, FALLBACK);
    expect(err.message).toBe('El correo o la contraseña no son correctos.');
  });

  it('reconoce credenciales inválidas por el texto cuando no trae código', () => {
    const err = toAuthenticationError({ message: 'Invalid login credentials', status: 400 }, FALLBACK);
    expect(err.message).toBe('El correo o la contraseña no son correctos.');
  });

  it('traduce correo sin confirmar', () => {
    const err = toAuthenticationError({ message: 'Email not confirmed', code: 'email_not_confirmed', status: 400 }, FALLBACK);
    expect(err.message).toBe('Confirma tu correo antes de entrar. Revisa tu bandeja de entrada.');
  });

  it('traduce el límite de envío de correo y ofrece Google', () => {
    const err = toAuthenticationError({ message: 'email rate limit exceeded', code: 'over_email_send_rate_limit', status: 429 }, FALLBACK);
    expect(err.message).toBe('No pudimos enviarte el correo en este momento. Entra con Google o inténtalo más tarde.');
  });

  it('traduce demasiados intentos', () => {
    const err = toAuthenticationError({ message: 'Request rate limit reached', code: 'over_request_rate_limit', status: 429 }, FALLBACK);
    expect(err.message).toBe('Demasiados intentos. Espera un momento y vuelve a intentarlo.');
  });

  it('trata cualquier 429 sin código conocido como demasiados intentos', () => {
    const err = toAuthenticationError({ message: 'Too many requests', status: 429 }, FALLBACK);
    expect(err.message).toBe('Demasiados intentos. Espera un momento y vuelve a intentarlo.');
  });

  it('traduce la falta de conexión', () => {
    const err = toAuthenticationError({ message: 'Failed to fetch', name: 'AuthRetryableFetchError', status: 0 }, FALLBACK);
    expect(err.message).toBe('No hay conexión. Revisa tu internet y vuelve a intentarlo.');
  });

  it('usa el mensaje de respaldo para cualquier otro error, sin mostrar el texto en inglés', () => {
    const err = toAuthenticationError({ message: 'Database error querying schema', status: 500 }, FALLBACK);
    expect(err.message).toBe(FALLBACK);
  });

  it('guarda el código de Supabase para diagnóstico', () => {
    const err = toAuthenticationError({ message: 'x', code: 'invalid_credentials', status: 400 }, FALLBACK);
    expect(err.code).toBe('invalid_credentials');
  });
});
