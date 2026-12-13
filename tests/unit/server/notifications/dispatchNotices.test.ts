import { describe, it, expect, vi, beforeEach } from 'vitest';
import { dispatchAllNotices, dispatchClientNotices, dispatchTrainerNotices } from '@/server/notifications/dispatchNotices';
import type { NoticeStore, PendingClientNotice, PendingTrainerNotice, PushSender } from '@/server/notifications/types';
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

function makeStore(
  pending: PendingTrainerNotice[],
  devices: Record<string, PushTarget[]>,
  clientPending: PendingClientNotice[] = [],
) {
  const store = {
    pendingTrainerNotices: vi.fn(async () => pending),
    pendingClientNotices: vi.fn(async () => clientPending),
    claim: vi.fn<NoticeStore['claim']>(async () => true),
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

function clientCancel(overrides: Partial<PendingClientNotice> = {}): PendingClientNotice {
  return {
    eventId: 'c1',
    bookingId: 'b1',
    kind: 'cancelled',
    recipientId: 'u-ana',
    trainerName: 'Diego',
    startsAt: new Date('2026-12-15T12:00:00Z'),
    zone: 'gym',
    eventAt: new Date('2026-12-13T10:00:00Z'),
    ...overrides,
  };
}

describe('dispatchClientNotices', () => {
  let send: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    send = vi.fn(async () => ({ status: 201 }));
  });

  it('varias cancelaciones del mismo cliente: un solo push y todas cerradas con el mismo resultado', async () => {
    const store = makeStore([], { 'u-ana': [phone1] }, [
      clientCancel({ eventId: 'c1' }),
      clientCancel({ eventId: 'c2', startsAt: new Date('2026-12-17T12:00:00Z') }),
      clientCancel({ eventId: 'c3', startsAt: new Date('2026-12-19T12:00:00Z') }),
    ]);

    const result = await dispatchClientNotices({ store, send });

    expect(store.claim.mock.calls).toEqual([
      ['c1', 'u-ana', 'push'],
      ['c2', 'u-ana', 'push'],
      ['c3', 'u-ana', 'push'],
    ]);
    expect(send).toHaveBeenCalledTimes(1);
    expect(JSON.parse(send.mock.calls[0][1])).toEqual({
      title: 'Citas canceladas',
      body: 'Diego canceló 3 de tus citas, la primera el mar 15 dic, 07:00.',
      url: '/client/citas',
    });
    expect(store.finish.mock.calls).toEqual([
      ['c1', 'u-ana', 'push', 'sent', 1, null],
      ['c2', 'u-ana', 'push', 'sent', 1, null],
      ['c3', 'u-ana', 'push', 'sent', 1, null],
    ]);
    expect(result).toEqual({ sent: 3, failed: 0, skipped: 0 });
  });

  it('cada cliente recibe solo sus avisos', async () => {
    const store = makeStore([], { 'u-ana': [phone1], 'u-luis': [phone2] }, [
      clientCancel({ eventId: 'c1' }),
      clientCancel({ eventId: 'c2', recipientId: 'u-luis', zone: 'gabinete' }),
    ]);

    await dispatchClientNotices({ store, send });

    expect(send.mock.calls.map((c) => [c[0], JSON.parse(c[1]).body])).toEqual([
      [phone1, 'Diego canceló tu cita del mar 15 dic, 07:00 en el gym.'],
      [phone2, 'Diego canceló tu cita del mar 15 dic, 07:00 en el gabinete.'],
    ]);
  });

  it('un cambio que otro proceso ya reservó no se reenvía ni entra en el texto', async () => {
    const store = makeStore([], { 'u-ana': [phone1] }, [
      clientCancel({ eventId: 'c1' }),
      clientCancel({ eventId: 'c2', startsAt: new Date('2026-12-17T12:00:00Z') }),
    ]);
    store.claim.mockImplementation(async (eventId: string) => eventId !== 'c1');

    const result = await dispatchClientNotices({ store, send });

    expect(JSON.parse(send.mock.calls[0][1]).body).toBe('Diego canceló tu cita del jue 17 dic, 07:00 en el gym.');
    expect(store.finish.mock.calls).toEqual([['c2', 'u-ana', 'push', 'sent', 1, null]]);
    expect(result).toEqual({ sent: 1, failed: 0, skipped: 1 });
  });

  it('si otro proceso reservó todos, no envía nada', async () => {
    const store = makeStore([], { 'u-ana': [phone1] }, [clientCancel()]);
    store.claim.mockResolvedValue(false);

    const result = await dispatchClientNotices({ store, send });

    expect(send).not.toHaveBeenCalled();
    expect(result).toEqual({ sent: 0, failed: 0, skipped: 1 });
  });

  it('sin celulares los avisos quedan fallidos para el correo de respaldo', async () => {
    const store = makeStore([], {}, [clientCancel({ eventId: 'c1' }), clientCancel({ eventId: 'c2' })]);

    const result = await dispatchClientNotices({ store, send });

    expect(send).not.toHaveBeenCalled();
    expect(store.finish.mock.calls).toEqual([
      ['c1', 'u-ana', 'push', 'failed', 0, 'sin_celulares'],
      ['c2', 'u-ana', 'push', 'failed', 0, 'sin_celulares'],
    ]);
    expect(result).toEqual({ sent: 0, failed: 2, skipped: 0 });
  });

  it('un celular vencido (404/410) se apaga y el aviso llega a los demás', async () => {
    const store = makeStore([], { 'u-ana': [phone1, phone2] }, [clientCancel()]);
    send.mockResolvedValueOnce({ status: 410 });

    const result = await dispatchClientNotices({ store, send });

    expect(store.disableDevice).toHaveBeenCalledWith(phone1.endpoint);
    expect(store.finish).toHaveBeenCalledWith('c1', 'u-ana', 'push', 'sent', 1, null);
    expect(result).toEqual({ sent: 1, failed: 0, skipped: 0 });
  });

  it('si ningún celular recibe el push, cierra como fallido con los códigos', async () => {
    const store = makeStore([], { 'u-ana': [phone1] }, [clientCancel()]);
    send.mockResolvedValueOnce({ status: 404 });

    await dispatchClientNotices({ store, send });

    expect(store.finish).toHaveBeenCalledWith('c1', 'u-ana', 'push', 'failed', 0, 'push: 404');
  });

  it('si no se pueden leer los pendientes no lanza', async () => {
    const store = makeStore([], {});
    store.pendingClientNotices.mockRejectedValueOnce(new Error('caída'));

    await expect(dispatchClientNotices({ store, send })).resolves.toEqual({ sent: 0, failed: 0, skipped: 0 });
  });
});

describe('dispatchAllNotices', () => {
  it('envía los avisos de entrenadores y de clientes y suma los resultados', async () => {
    const send = vi.fn<PushSender>(async () => ({ status: 201 }));
    const store = makeStore([notice()], { 'u-diego': [phone1], 'u-ana': [phone2] }, [clientCancel()]);

    const result = await dispatchAllNotices({ store, send });

    expect(send.mock.calls.map((c) => c[0])).toEqual([phone1, phone2]);
    expect(result).toEqual({ sent: 2, failed: 0, skipped: 0 });
  });

  it('si fallan los avisos del entrenador, igual envía los del cliente', async () => {
    const send = vi.fn<PushSender>(async () => ({ status: 201 }));
    const store = makeStore([], { 'u-ana': [phone2] }, [clientCancel()]);
    store.pendingTrainerNotices.mockRejectedValueOnce(new Error('caída'));

    const result = await dispatchAllNotices({ store, send });

    expect(send).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ sent: 1, failed: 0, skipped: 0 });
  });
});
