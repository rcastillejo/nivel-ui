import { describe, it, expect, vi, beforeEach } from 'vitest';
import { dispatchTrainerNotices } from '@/server/notifications/dispatchNotices';
import type { NoticeStore, PendingTrainerNotice } from '@/server/notifications/types';
import type { PushTarget } from '@/server/push/webPush';

function notice(overrides: Partial<PendingTrainerNotice> = {}): PendingTrainerNotice {
  return {
    eventId: 'e1',
    bookingId: 'b1',
    kind: 'created',
    recipientId: 'u-diego',
    recipientRole: 'trainer',
    clientName: 'Ana',
    startsAt: new Date('2026-12-15T12:00:00Z'),
    previousStartsAt: null,
    zone: 'gym',
    previousZone: null,
    eventAt: new Date('2026-12-13T10:00:00Z'),
    ...overrides,
  };
}

const phone1: PushTarget = { endpoint: 'https://push.example/1', p256dh: 'k1', auth: 'a1' };
const phone2: PushTarget = { endpoint: 'https://push.example/2', p256dh: 'k2', auth: 'a2' };

function makeStore(pending: PendingTrainerNotice[], devices: Record<string, PushTarget[]>) {
  const store = {
    pendingTrainerNotices: vi.fn(async () => pending),
    claim: vi.fn(async () => true),
    finish: vi.fn(async () => undefined),
    activeDevices: vi.fn(async (userId: string) => devices[userId] ?? []),
    disableDevice: vi.fn(async () => undefined),
  } satisfies NoticeStore;
  return store;
}

describe('dispatchTrainerNotices', () => {
  let send: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    send = vi.fn(async () => ({ status: 201 }));
  });

  it('envía el aviso a todos los celulares del entrenador y lo cierra como enviado', async () => {
    const store = makeStore([notice()], { 'u-diego': [phone1, phone2] });

    const result = await dispatchTrainerNotices({ store, send });

    expect(store.claim).toHaveBeenCalledWith('e1', 'u-diego', 'push');
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls.map((c) => c[0])).toEqual([phone1, phone2]);
    expect(JSON.parse(send.mock.calls[0][1])).toEqual({
      title: 'Nueva reserva',
      body: 'Ana reservó el mar 15 dic, 07:00 en el gym.',
      url: '/trainer',
    });
    expect(store.finish).toHaveBeenCalledWith('e1', 'u-diego', 'push', 'sent', 2, null);
    expect(result).toEqual({ sent: 1, failed: 0, skipped: 0 });
  });

  it('no envía un aviso que otro proceso ya reservó', async () => {
    const store = makeStore([notice()], { 'u-diego': [phone1] });
    store.claim.mockResolvedValueOnce(false);

    const result = await dispatchTrainerNotices({ store, send });

    expect(send).not.toHaveBeenCalled();
    expect(store.finish).not.toHaveBeenCalled();
    expect(result).toEqual({ sent: 0, failed: 0, skipped: 1 });
  });

  it('sin celulares activos el aviso queda fallido para el correo de respaldo', async () => {
    const store = makeStore([notice()], {});

    const result = await dispatchTrainerNotices({ store, send });

    expect(send).not.toHaveBeenCalled();
    expect(store.finish).toHaveBeenCalledWith('e1', 'u-diego', 'push', 'failed', 0, 'sin_celulares');
    expect(result).toEqual({ sent: 0, failed: 1, skipped: 0 });
  });

  it('apaga el celular que el servicio da por vencido y cuenta solo los que recibieron', async () => {
    const store = makeStore([notice()], { 'u-diego': [phone1, phone2] });
    send.mockResolvedValueOnce({ status: 410 }).mockResolvedValueOnce({ status: 201 });

    await dispatchTrainerNotices({ store, send });

    expect(store.disableDevice).toHaveBeenCalledWith(phone1.endpoint);
    expect(store.finish).toHaveBeenCalledWith('e1', 'u-diego', 'push', 'sent', 1, null);
  });

  it('si todos los celulares fallan, el aviso queda fallido con los códigos', async () => {
    const store = makeStore([notice()], { 'u-diego': [phone1, phone2] });
    send.mockResolvedValueOnce({ status: 404 }).mockRejectedValueOnce(new Error('red caída'));

    const result = await dispatchTrainerNotices({ store, send });

    expect(store.disableDevice).toHaveBeenCalledWith(phone1.endpoint);
    expect(store.disableDevice).toHaveBeenCalledTimes(1);
    expect(store.finish).toHaveBeenCalledWith('e1', 'u-diego', 'push', 'failed', 0, 'push: 404, error');
    expect(result).toEqual({ sent: 0, failed: 1, skipped: 0 });
  });

  it('un error con un aviso no frena los demás', async () => {
    const store = makeStore(
      [notice(), notice({ eventId: 'e2', recipientId: 'u-jp' })],
      { 'u-diego': [phone1], 'u-jp': [phone2] },
    );
    store.activeDevices.mockRejectedValueOnce(new Error('base caída'));

    const result = await dispatchTrainerNotices({ store, send });

    expect(store.finish).toHaveBeenCalledWith('e1', 'u-diego', 'push', 'failed', 0, 'error');
    expect(store.finish).toHaveBeenCalledWith('e2', 'u-jp', 'push', 'sent', 1, null);
    expect(result).toEqual({ sent: 1, failed: 1, skipped: 0 });
  });

  it('al entrenador nuevo de una cita movida le avisa como reserva', async () => {
    const moved = {
      kind: 'rescheduled' as const,
      previousStartsAt: new Date('2026-12-14T12:00:00Z'),
      previousZone: 'gym',
    };
    const store = makeStore(
      [
        notice({ ...moved, recipientRole: 'previous_trainer' }),
        notice({ ...moved, recipientId: 'u-jp', recipientRole: 'trainer' }),
      ],
      { 'u-diego': [phone1], 'u-jp': [phone2] },
    );

    await dispatchTrainerNotices({ store, send });

    expect(JSON.parse(send.mock.calls[0][1]).body).toBe(
      'Ana pasó su cita del lun 14 dic, 07:00 en el gym a otro entrenador.',
    );
    expect(JSON.parse(send.mock.calls[1][1]).body).toBe(
      'Ana pasó a tu horario su cita del mar 15 dic, 07:00 en el gym.',
    );
  });

  it('pide como máximo el límite de avisos pendientes', async () => {
    const store = makeStore([], {});
    await dispatchTrainerNotices({ store, send, limit: 10 });
    expect(store.pendingTrainerNotices).toHaveBeenCalledWith(10);
  });
});
