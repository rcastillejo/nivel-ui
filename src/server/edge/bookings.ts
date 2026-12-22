/**
 * Punto de entrada de la Edge Function `bookings` (runtime Deno de Supabase).
 * Se empaqueta con esbuild (npm run build:functions) junto con src/core, de modo
 * que la lógica de negocio es la misma que usa la app. No importar nada de React/Next aquí.
 */
import { BookingCommandsModel } from '../../core/models/BookingCommandsModel';
import { BookingModel } from '../../core/models/BookingModel';
import { ProgramModel } from '../../core/models/ProgramModel';
import { SupabaseDataService } from '../../core/services/SupabaseDataService';
import { handleBookingsRequest } from '../bookingsHandler';
import { dispatchAllNotices } from '../notifications/dispatchNotices';
import { runAfterResponse, vapidKeysFromEnv, type BackgroundRuntime } from '../notifications/edgeDispatch';
import { SupabaseNoticeStore } from '../notifications/supabaseNoticeStore';
import { createPushSender } from '../push/webPush';
import { createSupabaseAuthenticator } from '../supabaseAuthenticator';
import { CORS_HEADERS, createAdminClient, json } from './support';

interface DenoRuntime {
  serve(handler: (request: Request) => Response | Promise<Response>): unknown;
  env: { get(name: string): string | undefined };
}
declare const Deno: DenoRuntime;
declare const EdgeRuntime: BackgroundRuntime | undefined;

const admin = createAdminClient((name) => Deno.env.get(name));
const dataService = new SupabaseDataService(admin);
// Bloqueo del hito 2: reservar y reprogramar solo con plan vigente. Lo decide el ajuste del
// gimnasio (gym_settings, planes hito 12), que el administrador cambia desde la app; se lee en
// cada reserva para que el cambio rija en la siguiente (ver DEVELOPMENT.md).
const commands = new BookingCommandsModel(new BookingModel(dataService), new ProgramModel(dataService), {
  requirePlan: () => dataService.settings.getRequirePlan(),
});
const authenticate = createSupabaseAuthenticator(admin);

// El entrenador solo registra citas de cuentas con rol cliente (registro rápido, adopción hito 2b)
async function isActiveClient(clientId: string): Promise<boolean> {
  const { data, error } = await admin
    .from('user_profiles')
    .select('id')
    .eq('id', clientId)
    .eq('role', 'client')
    .maybeSingle();
  return !error && data !== null;
}

// Avisos al entrenador y al cliente (avisos hitos 2 y 3). Solo con los secretos VAPID_*; sin ellos
// no se envía nada.
const vapidKeys = vapidKeysFromEnv((name) => Deno.env.get(name));
const noticeStore = new SupabaseNoticeStore(admin);
const sendPush = vapidKeys ? createPushSender(vapidKeys, (url, init) => fetch(url, init)) : null;

function backgroundRuntime(): BackgroundRuntime | undefined {
  return typeof EdgeRuntime === 'undefined' ? undefined : EdgeRuntime;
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
    { authenticate, commands, isActiveClient, now: () => new Date() }
  );
  if (sendPush && request.method === 'POST' && response.status >= 200 && response.status < 300) {
    runAfterResponse(() => dispatchAllNotices({ store: noticeStore, send: sendPush }), backgroundRuntime());
  }
  return json(response.status, response.body);
});
