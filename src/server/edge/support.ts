/**
 * Piezas comunes de las Edge Functions (bookings, notices): variables de entorno, cliente con
 * la clave de servicio y respuestas JSON con CORS. No importar nada de React/Next aquí.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export type EnvGetter = (name: string) => string | undefined;

export const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

function requiredEnv(get: EnvGetter, name: string): string {
  const value = get(name);
  if (!value) {
    throw new Error(`Falta la variable de entorno ${name}`);
  }
  return value;
}

function serviceKey(get: EnvGetter): string {
  const direct = get('SUPABASE_SERVICE_ROLE_KEY');
  if (direct) return direct;

  const secretKeys = get('SUPABASE_SECRET_KEYS');
  if (secretKeys) {
    const parsed: unknown = JSON.parse(secretKeys);
    if (typeof parsed === 'object' && parsed !== null) {
      const value = (parsed as Record<string, unknown>)['default'];
      if (typeof value === 'string') return value;
    }
  }
  throw new Error('Falta la clave de servicio de Supabase (SUPABASE_SERVICE_ROLE_KEY o SUPABASE_SECRET_KEYS)');
}

/** Cliente de Supabase con la clave de servicio, sin sesión guardada. */
export function createAdminClient(get: EnvGetter): SupabaseClient {
  return createClient(requiredEnv(get, 'SUPABASE_URL'), serviceKey(get), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  });
}
