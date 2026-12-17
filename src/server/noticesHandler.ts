import { bearerToken, type HandlerUser } from './bookingsHandler';

export interface NoticesHandlerDeps {
  /** Valida el JWT y devuelve su id y rol, o null si no es válido. */
  authenticate(accessToken: string): Promise<HandlerUser | null>;
  /** Inicia el envío de los avisos pendientes sin esperarlo. */
  dispatch(): void;
  /** Clave pública VAPID, o null si al servidor le falta alguna clave para enviar. */
  publicKey: string | null;
}

export interface NoticesRequest {
  method: string;
  authorization: string | null;
}

export type NoticesResponseBody =
  | { accepted: true }
  | { publicKey: string | null }
  | { error: { name: string; message: string } };

export interface NoticesResponse {
  status: number;
  body: NoticesResponseBody;
}

function errorResponse(status: number, name: string, message: string): NoticesResponse {
  return { status, body: { error: { name, message } } };
}

/**
 * POST pide el envío de los avisos pendientes (avisos hito 3). La app lo llama después de que el
 * entrenador cancela o congela; cualquier cuenta con sesión puede pedirlo, porque solo envía lo
 * que ya está pendiente y cada aviso se reserva una vez.
 *
 * GET entrega la clave pública VAPID (claves hito 3): así la app no la compila y cambiar las
 * claves no obliga a redesplegar. Solo con sesión, y null si el servidor no puede enviar.
 */
export async function handleNoticesRequest(
  request: NoticesRequest,
  deps: NoticesHandlerDeps,
): Promise<NoticesResponse> {
  if (request.method !== 'POST' && request.method !== 'GET') {
    return errorResponse(405, 'MethodNotAllowed', 'Método no permitido');
  }

  const token = bearerToken(request.authorization);
  if (!token) {
    return errorResponse(401, 'AuthenticationError', 'Sesión requerida');
  }

  let user: HandlerUser | null;
  try {
    user = await deps.authenticate(token);
  } catch {
    return errorResponse(500, 'ServerError', 'No se pudo procesar la solicitud');
  }
  if (!user) {
    return errorResponse(401, 'AuthenticationError', 'Sesión inválida');
  }

  if (request.method === 'GET') {
    return { status: 200, body: { publicKey: deps.publicKey } };
  }

  deps.dispatch();
  return { status: 202, body: { accepted: true } };
}
