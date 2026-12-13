import type { VapidKeys } from '../push/webPush';

/**
 * Claves VAPID desde los secretos de la función. Sin las tres (o con un subject inválido)
 * devuelve null y los avisos quedan apagados sin afectar las reservas.
 */
export function vapidKeysFromEnv(get: (name: string) => string | undefined): VapidKeys | null {
  const publicKey = get('VAPID_PUBLIC_KEY')?.trim();
  const privateKey = get('VAPID_PRIVATE_KEY')?.trim();
  const subject = get('VAPID_SUBJECT')?.trim();
  if (!publicKey || !privateKey || !subject) return null;
  if (!subject.startsWith('mailto:') && !subject.startsWith('https://')) return null;
  return { publicKey, privateKey, subject };
}

export interface BackgroundRuntime {
  waitUntil(promise: Promise<unknown>): void;
}

/**
 * Corre la tarea después de responder. Nunca lanza: un aviso fallido no debe
 * cambiar la respuesta de una reserva ya hecha.
 */
export function runAfterResponse(
  task: () => Promise<unknown>,
  runtime: BackgroundRuntime | undefined,
  log: (message: string) => void = (message) => console.warn(message),
): void {
  const guarded = (async () => {
    try {
      await task();
    } catch (error) {
      log(`avisos: ${error instanceof Error ? error.message : 'error'}`);
    }
  })();
  runtime?.waitUntil(guarded);
}
