import { SupabaseClient } from '@supabase/supabase-js';
import { IVapidKeySource } from '../repositories';

const FUNCTION_NAME = 'notices';

function publicKeyFrom(data: unknown): string | null {
  if (typeof data !== 'object' || data === null || !('publicKey' in data)) return null;
  const key = (data as { publicKey: unknown }).publicKey;
  return typeof key === 'string' && key.trim() ? key.trim() : null;
}

/**
 * Pide la clave pública VAPID a la Edge Function `notices` (claves hito 3). Así cambiar las
 * claves en Supabase no obliga a redesplegar la app. Ante cualquier fallo devuelve null.
 */
export class EdgeFunctionVapidKeySource implements IVapidKeySource {
  constructor(private readonly client: SupabaseClient) {}

  async getPublicKey(): Promise<string | null> {
    try {
      const { data, error } = await this.client.functions.invoke(FUNCTION_NAME, { method: 'GET' });
      if (error) return null;
      return publicKeyFrom(data);
    } catch {
      return null;
    }
  }
}

/** Modo local (sin Supabase): la clave viene de la configuración de la app. */
export class StaticVapidKeySource implements IVapidKeySource {
  constructor(private readonly key: string | null) {}

  async getPublicKey(): Promise<string | null> {
    return this.key;
  }
}
