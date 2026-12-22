import { AuthenticationError } from '../types/errors';

/** Lo que necesitamos de un error de Supabase Auth (AuthError y sus subclases). */
export interface AuthErrorLike {
  message: string;
  code?: string;
  status?: number;
  name?: string;
}

const MESSAGES = {
  invalidCredentials: 'El correo o la contraseña no son correctos.',
  emailNotConfirmed: 'Confirma tu correo antes de entrar. Revisa tu bandeja de entrada.',
  emailRateLimit: 'No pudimos enviarte el correo en este momento. Entra con Google o inténtalo más tarde.',
  tooManyRequests: 'Demasiados intentos. Espera un momento y vuelve a intentarlo.',
  offline: 'No hay conexión. Revisa tu internet y vuelve a intentarlo.',
} as const;

function pickMessage(error: AuthErrorLike): string | null {
  switch (error.code) {
    case 'invalid_credentials':
      return MESSAGES.invalidCredentials;
    case 'email_not_confirmed':
      return MESSAGES.emailNotConfirmed;
    case 'over_email_send_rate_limit':
      return MESSAGES.emailRateLimit;
    case 'over_request_rate_limit':
      return MESSAGES.tooManyRequests;
  }
  if (error.status === 429) return MESSAGES.tooManyRequests;
  if (error.name === 'AuthRetryableFetchError' || /failed to fetch|network/i.test(error.message)) {
    return MESSAGES.offline;
  }
  // Versiones antiguas de Supabase no envían código para la clave errada
  if (/invalid login credentials/i.test(error.message)) return MESSAGES.invalidCredentials;
  return null;
}

/**
 * Convierte un error de Supabase Auth en un AuthenticationError con un mensaje en español que dice
 * qué pasó y qué hacer. Lo que no se reconoce usa `fallback`: el texto en inglés nunca llega al cliente.
 */
export function toAuthenticationError(error: AuthErrorLike, fallback: string): AuthenticationError {
  return new AuthenticationError(pickMessage(error) ?? fallback, error.code);
}
