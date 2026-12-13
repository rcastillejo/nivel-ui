import { trainerNoticeMessage } from './trainerNotice';
import type { NoticeStore, PendingTrainerNotice, PushSender } from './types';

export interface DispatchDeps {
  store: NoticeStore;
  send: PushSender;
  /** Avisos pendientes por corrida. */
  limit?: number;
}

export interface DispatchResult {
  sent: number;
  failed: number;
  skipped: number;
}

/** El servicio de push da el celular por vencido: no vuelve a recibir avisos. */
const GONE = new Set([404, 410]);

/**
 * Envía por push los avisos pendientes a los entrenadores. Cada aviso se reserva antes de enviar
 * (una vez por cambio, persona y canal) y se cierra como enviado si llegó a algún celular.
 * Nunca lanza por un aviso: los errores quedan en el registro.
 */
export async function dispatchTrainerNotices(deps: DispatchDeps): Promise<DispatchResult> {
  const { store } = deps;
  const pending = await store.pendingTrainerNotices(deps.limit ?? 50);
  // La misma cita movida a otro entrenador: el nuevo la recibe como reserva
  const trainerChanged = new Set(
    pending.filter((n) => n.recipientRole === 'previous_trainer').map((n) => n.eventId),
  );
  const result: DispatchResult = { sent: 0, failed: 0, skipped: 0 };

  for (const notice of pending) {
    if (!(await claimSafely(store, notice))) {
      result.skipped++;
      continue;
    }
    const status = await deliver(deps, notice, trainerChanged.has(notice.eventId));
    result[status]++;
  }
  return result;
}

async function claimSafely(store: NoticeStore, notice: PendingTrainerNotice): Promise<boolean> {
  try {
    return await store.claim(notice.eventId, notice.recipientId, 'push');
  } catch {
    return false;
  }
}

async function deliver(
  deps: DispatchDeps,
  notice: PendingTrainerNotice,
  trainerChanged: boolean,
): Promise<'sent' | 'failed'> {
  const { store, send } = deps;
  const close = (status: 'sent' | 'failed', devices: number, detail: string | null) =>
    store.finish(notice.eventId, notice.recipientId, 'push', status, devices, detail).catch(() => undefined);

  try {
    const devices = await store.activeDevices(notice.recipientId);
    if (devices.length === 0) {
      await close('failed', 0, 'sin_celulares');
      return 'failed';
    }

    const payload = JSON.stringify(trainerNoticeMessage(notice, { trainerChanged }));
    let delivered = 0;
    const failures: string[] = [];
    for (const device of devices) {
      try {
        const { status } = await send(device, payload);
        if (status >= 200 && status < 300) {
          delivered++;
          continue;
        }
        failures.push(String(status));
        if (GONE.has(status)) await store.disableDevice(device.endpoint).catch(() => undefined);
      } catch {
        failures.push('error');
      }
    }

    if (delivered > 0) {
      await close('sent', delivered, null);
      return 'sent';
    }
    await close('failed', 0, `push: ${failures.join(', ')}`);
    return 'failed';
  } catch {
    await close('failed', 0, 'error');
    return 'failed';
  }
}
