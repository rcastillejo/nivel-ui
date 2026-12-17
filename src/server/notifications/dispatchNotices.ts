import { clientNoticeMessage } from './clientNotice';
import { trainerNoticeMessage } from './trainerNotice';
import type { NoticeStore, PendingClientNotice, PendingTrainerNotice, PushSender } from './types';

export interface DispatchDeps {
  store: NoticeStore;
  send: PushSender;
  /** Avisos pendientes por corrida (de cada tipo). */
  limit?: number;
}

export interface DispatchResult {
  sent: number;
  failed: number;
  /** Sin enviar y sin error: otro envío lo reservó, o la persona no tiene celulares activos. */
  skipped: number;
}

/** El servicio de push da el celular por vencido: no vuelve a recibir avisos. */
const GONE = new Set([404, 410]);

const empty = (): DispatchResult => ({ sent: 0, failed: 0, skipped: 0 });

function add(a: DispatchResult, b: DispatchResult): DispatchResult {
  return { sent: a.sent + b.sent, failed: a.failed + b.failed, skipped: a.skipped + b.skipped };
}

/** Resultado de un envío a todos los celulares de una persona. */
interface Delivery {
  status: 'sent' | 'failed' | 'skipped';
  devices: number;
  detail: string | null;
}

/** Manda el mismo push a cada celular activo de la persona; apaga los que el servicio da por vencidos. */
async function sendToDevices(deps: DispatchDeps, userId: string, payload: string): Promise<Delivery> {
  const { store, send } = deps;
  try {
    const devices = await store.activeDevices(userId);
    if (devices.length === 0) return { status: 'skipped', devices: 0, detail: 'sin_celulares' };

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

    if (delivered > 0) return { status: 'sent', devices: delivered, detail: null };
    return { status: 'failed', devices: 0, detail: `push: ${failures.join(', ')}` };
  } catch {
    return { status: 'failed', devices: 0, detail: 'error' };
  }
}

async function claimSafely(store: NoticeStore, eventId: string, recipientId: string): Promise<boolean> {
  try {
    return await store.claim(eventId, recipientId, 'push');
  } catch {
    return false;
  }
}

async function close(store: NoticeStore, eventId: string, recipientId: string, delivery: Delivery): Promise<void> {
  await store
    .finish(eventId, recipientId, 'push', delivery.status, delivery.devices, delivery.detail)
    .catch(() => undefined);
}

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
  const result = empty();

  for (const notice of pending) {
    if (!(await claimSafely(store, notice.eventId, notice.recipientId))) {
      result.skipped++;
      continue;
    }
    const delivery = await deliverTrainer(deps, notice, trainerChanged.has(notice.eventId));
    await close(store, notice.eventId, notice.recipientId, delivery);
    result[delivery.status]++;
  }
  return result;
}

async function deliverTrainer(
  deps: DispatchDeps,
  notice: PendingTrainerNotice,
  trainerChanged: boolean,
): Promise<Delivery> {
  try {
    const payload = JSON.stringify(trainerNoticeMessage(notice, { trainerChanged }));
    return await sendToDevices(deps, notice.recipientId, payload);
  } catch {
    return { status: 'failed', devices: 0, detail: 'error' };
  }
}

/**
 * Envía por push al cliente las citas que el gym le canceló. Las de un mismo cliente van en un
 * solo aviso; cada cita se reserva antes y todas se cierran con el resultado de ese envío.
 * Nunca lanza.
 */
export async function dispatchClientNotices(deps: DispatchDeps): Promise<DispatchResult> {
  const { store } = deps;
  const result = empty();
  let pending: PendingClientNotice[];
  try {
    pending = await store.pendingClientNotices(deps.limit ?? 50);
  } catch {
    return result;
  }

  const byClient = new Map<string, PendingClientNotice[]>();
  for (const notice of pending) {
    byClient.set(notice.recipientId, [...(byClient.get(notice.recipientId) ?? []), notice]);
  }

  for (const [clientId, notices] of byClient) {
    const claimed: PendingClientNotice[] = [];
    for (const notice of notices) {
      if (await claimSafely(store, notice.eventId, clientId)) claimed.push(notice);
      else result.skipped++;
    }
    if (claimed.length === 0) continue;

    const delivery = await sendToDevices(deps, clientId, JSON.stringify(clientNoticeMessage(claimed)));
    for (const notice of claimed) {
      await close(store, notice.eventId, clientId, delivery);
      result[delivery.status]++;
    }
  }
  return result;
}

/** Avisos de entrenadores y de clientes; si una parte falla, la otra se envía igual. */
export async function dispatchAllNotices(deps: DispatchDeps): Promise<DispatchResult> {
  const trainers = await dispatchTrainerNotices(deps).catch(empty);
  const clients = await dispatchClientNotices(deps);
  return add(trainers, clients);
}
