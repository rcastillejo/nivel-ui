/**
 * Punto de entrada de la Edge Function `notices` (avisos hito 3, runtime Deno de Supabase).
 * La app la llama después de que el entrenador cancela una cita o congela un plan, para enviar
 * los avisos pendientes sin esperar a la siguiente reserva. Responde 202 enseguida y envía
 * después de responder. Con GET entrega la clave pública VAPID a la app. Se empaqueta con esbuild (npm run build:functions).
 */
import { dispatchAllNotices } from '../notifications/dispatchNotices';
import { runAfterResponse, vapidKeysFromEnv, type BackgroundRuntime } from '../notifications/edgeDispatch';
import { SupabaseNoticeStore } from '../notifications/supabaseNoticeStore';
import { handleNoticesRequest } from '../noticesHandler';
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
const authenticate = createSupabaseAuthenticator(admin);

// Solo con los secretos VAPID_*; sin ellos responde igual y no envía nada.
const vapidKeys = vapidKeysFromEnv((name) => Deno.env.get(name));
const noticeStore = new SupabaseNoticeStore(admin);
const sendPush = vapidKeys ? createPushSender(vapidKeys, (url, init) => fetch(url, init)) : null;

function backgroundRuntime(): BackgroundRuntime | undefined {
  return typeof EdgeRuntime === 'undefined' ? undefined : EdgeRuntime;
}

function dispatch(): void {
  if (!sendPush) return;
  runAfterResponse(() => dispatchAllNotices({ store: noticeStore, send: sendPush }), backgroundRuntime());
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const response = await handleNoticesRequest(
    { method: request.method, authorization: request.headers.get('Authorization') },
    { authenticate, dispatch, publicKey: vapidKeys?.publicKey ?? null },
  );
  return json(response.status, response.body);
});
