/**
 * Punto de entrada de la Edge Function `bookings` (runtime Deno de Supabase).
 * Se empaqueta con esbuild (npm run build:functions) junto con src/core, de modo
 * que la lógica de negocio es la misma que usa la app. No importar nada de React/Next aquí.
 */
import { createClient } from '@supabase/supabase-js';
import { BookingCommandsModel } from '../../core/models/BookingCommandsModel';
import { BookingModel } from '../../core/models/BookingModel';
import { ProgramModel } from '../../core/models/ProgramModel';
import { SupabaseDataService } from '../../core/services/SupabaseDataService';
import { handleBookingsRequest } from '../bookingsHandler';
import { dispatchTrainerNotices } from '../notifications/dispatchNotices';
import { runAfterResponse, vapidKeysFromEnv, type BackgroundRuntime } from '../notifications/edgeDispatch';
import { SupabaseNoticeStore } from '../notifications/supabaseNoticeStore';
import { createPushSender } from '../push/webPush';
import { createSupabaseAuthenticator } from '../supabaseAuthenticator';

interface DenoRuntime {
  serve(handler: (request: Request) => Response | Promise<Response>): unknown;
  env: { get(name: string): string | undefined };
}
declare const Deno: DenoRuntime;
declare const EdgeRuntime: BackgroundRuntime | undefined;

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function requiredEnv(name: string): string {
  const value = Deno.env.get(name);
  if (!value) {
    throw new Error(`Falta la variable de entorno ${name}`);
  }
  return value;
}

function getServiceKey(): string {
  const direct = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (direct) return direct;

  const secretKeys = Deno.env.get('SUPABASE_SECRET_KEYS');
  if (secretKeys) {
    const parsed: unknown = JSON.parse(secretKeys);
    if (typeof parsed === 'object' && parsed !== null) {
      const value = (parsed as Record<string, unknown>)['default'];
      if (typeof value === 'string') return value;
    }
  }
  throw new Error('Falta la clave de servicio de Supabase (SUPABASE_SERVICE_ROLE_KEY o SUPABASE_SECRET_KEYS)');
}

const admin = createClient(requiredEnv('SUPABASE_URL'), getServiceKey(), {
  auth: { persistSession: false, autoRefreshToken: false },
});
const dataService = new SupabaseDataService(admin);
// Bloqueo del hito 2: reservar y reprogramar solo con plan vigente. Lo decide el ajuste del
// gimnasio (gym_settings, planes hito 12), que el administrador cambia desde la app; se lee en
// cada reserva para que el cambio rija en la siguiente (ver DEVELOPMENT.md).
const commands = new BookingCommandsModel(new BookingModel(dataService), new ProgramModel(dataService), {
  requirePlan: () => dataService.settings.getRequirePlan(),
});
const authenticate = createSupabaseAuthenticator(admin);

// Avisos al entrenador (avisos hito 2). Solo con los secretos VAPID_*; sin ellos no se envía nada.
const vapidKeys = vapidKeysFromEnv((name) => Deno.env.get(name));
const noticeStore = new SupabaseNoticeStore(admin);
const sendPush = vapidKeys ? createPushSender(vapidKeys, (url, init) => fetch(url, init)) : null;

function backgroundRuntime(): BackgroundRuntime | undefined {
  return typeof EdgeRuntime === 'undefined' ? undefined : EdgeRuntime;
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  let body: unknown = null;
  try {
    body = await request.json();
  } catch {
    // Cuerpo ausente o inválido: el handler responde 422
  }

  const response = await handleBookingsRequest(
    { method: request.method, authorization: request.headers.get('Authorization'), body },
    { authenticate, commands, now: () => new Date() }
  );
  if (sendPush && request.method === 'POST' && response.status >= 200 && response.status < 300) {
    runAfterResponse(() => dispatchTrainerNotices({ store: noticeStore, send: sendPush }), backgroundRuntime());
  }
  return json(response.status, response.body);
});
