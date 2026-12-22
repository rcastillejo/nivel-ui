import { describe, it, expect, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { SupabaseNoticeStore } from '@/server/notifications/supabaseNoticeStore';

type Result = { data: unknown; error: { code?: string; message: string } | null };

/** Doble de la consulta encadenada de supabase-js: registra cada paso y resuelve con `result`. */
function queryChain(result: Result) {
  const calls: Array<[string, unknown[]]> = [];
  const chain: Record<string, unknown> = {};
  for (const method of ['select', 'update', 'eq', 'is']) {
    chain[method] = (...args: unknown[]) => {
      calls.push([method, args]);
      return chain;
    };
  }
  chain.then = (resolve: (value: Result) => unknown) => Promise.resolve(result).then(resolve);
  return { chain, calls };
}

function client(rpcResult: Result, tableResult: Result = { data: [], error: null }) {
  const query = queryChain(tableResult);
  const fake = {
    rpc: vi.fn().mockResolvedValue(rpcResult),
    from: vi.fn(() => query.chain),
  };
  return { fake: fake as unknown as SupabaseClient, rpc: fake.rpc, from: fake.from, calls: query.calls };
}

describe('SupabaseNoticeStore', () => {
  it('lee los avisos pendientes y convierte las fechas', async () => {
    const { fake, rpc } = client({
      data: [
        {
          event_id: 'e1',
          booking_id: 'b1',
          kind: 'rescheduled',
          recipient_id: 'u1',
          recipient_role: 'previous_trainer',
          client_name: 'Ana',
          starts_at: '2026-12-15T12:00:00+00:00',
          previous_starts_at: '2026-12-14T12:00:00+00:00',
          zone: 'gym',
          previous_zone: 'gabinete',
          event_at: '2026-12-13T10:00:00+00:00',
        },
      ],
      error: null,
    });

    const notices = await new SupabaseNoticeStore(fake).pendingTrainerNotices(20);

    expect(rpc).toHaveBeenCalledWith('pending_trainer_notices', { p_limit: 20 });
    expect(notices).toEqual([
      {
        eventId: 'e1',
        bookingId: 'b1',
        kind: 'rescheduled',
        recipientId: 'u1',
        recipientRole: 'previous_trainer',
        clientName: 'Ana',
        startsAt: new Date('2026-12-15T12:00:00Z'),
        previousStartsAt: new Date('2026-12-14T12:00:00Z'),
        zone: 'gym',
        previousZone: 'gabinete',
        eventAt: new Date('2026-12-13T10:00:00Z'),
      },
    ]);
  });

  it('incluye quién registró la cita cuando no fue el cliente', async () => {
    const { fake } = client({
      data: [
        {
          event_id: 'e2',
          booking_id: 'b2',
          kind: 'created',
          recipient_id: 'u-diego',
          recipient_role: 'trainer',
          client_name: 'Ana',
          starts_at: '2026-12-15T12:00:00+00:00',
          previous_starts_at: null,
          zone: 'gym',
          previous_zone: null,
          event_at: '2026-12-13T10:00:00+00:00',
          actor_name: 'Jean',
        },
      ],
      error: null,
    });

    const [notice] = await new SupabaseNoticeStore(fake).pendingTrainerNotices(20);

    expect(notice.registeredBy).toBe('Jean');
  });

  it('lee los avisos pendientes del cliente y convierte las fechas', async () => {
    const { fake, rpc } = client({
      data: [
        {
          event_id: 'e1',
          booking_id: 'b1',
          kind: 'cancelled',
          recipient_id: 'u-ana',
          trainer_name: 'Diego',
          starts_at: '2026-12-15T12:00:00+00:00',
          zone: 'gabinete',
          event_at: '2026-12-13T10:00:00+00:00',
        },
      ],
      error: null,
    });

    const notices = await new SupabaseNoticeStore(fake).pendingClientNotices(30);

    expect(rpc).toHaveBeenCalledWith('pending_client_notices', { p_limit: 30 });
    expect(notices).toEqual([
      {
        eventId: 'e1',
        bookingId: 'b1',
        kind: 'cancelled',
        recipientId: 'u-ana',
        trainerName: 'Diego',
        startsAt: new Date('2026-12-15T12:00:00Z'),
        zone: 'gabinete',
        eventAt: new Date('2026-12-13T10:00:00Z'),
      },
    ]);
  });

  it('propaga el error de la base al leer pendientes del cliente', async () => {
    const { fake } = client({ data: null, error: { message: 'permission denied' } });
    await expect(new SupabaseNoticeStore(fake).pendingClientNotices(5)).rejects.toThrow('permission denied');
  });

  it('propaga el error de la base al leer pendientes', async () => {
    const { fake } = client({ data: null, error: { message: 'permission denied' } });
    await expect(new SupabaseNoticeStore(fake).pendingTrainerNotices(5)).rejects.toThrow('permission denied');
  });

  it('reserva y cierra avisos con las funciones de la base', async () => {
    const { fake, rpc } = client({ data: true, error: null });
    const store = new SupabaseNoticeStore(fake);

    await expect(store.claim('e1', 'u1', 'push')).resolves.toBe(true);
    expect(rpc).toHaveBeenCalledWith('claim_notice', { p_event_id: 'e1', p_recipient_id: 'u1', p_channel: 'push' });

    await store.finish('e1', 'u1', 'push', 'skipped', 0, 'sin_celulares');
    expect(rpc).toHaveBeenCalledWith('finish_notice', {
      p_event_id: 'e1',
      p_recipient_id: 'u1',
      p_channel: 'push',
      p_status: 'skipped',
      p_devices: 0,
      p_detail: 'sin_celulares',
    });
  });

  it('lee solo los celulares activos de la persona', async () => {
    const { fake, from, calls } = client(
      { data: null, error: null },
      { data: [{ endpoint: 'https://push.example/1', p256dh: 'k', auth: 'a' }], error: null },
    );

    const devices = await new SupabaseNoticeStore(fake).activeDevices('u1');

    expect(from).toHaveBeenCalledWith('push_subscriptions');
    expect(calls).toEqual([
      ['select', ['endpoint, p256dh, auth']],
      ['eq', ['user_id', 'u1']],
      ['is', ['disabled_at', null]],
    ]);
    expect(devices).toEqual([{ endpoint: 'https://push.example/1', p256dh: 'k', auth: 'a' }]);
  });

  it('apaga un celular vencido por su endpoint', async () => {
    const { fake, calls } = client({ data: null, error: null }, { data: null, error: null });

    await new SupabaseNoticeStore(fake, () => new Date('2026-12-13T10:00:00Z')).disableDevice('https://push.example/1');

    expect(calls).toEqual([
      ['update', [{ disabled_at: '2026-12-13T10:00:00.000Z' }]],
      ['eq', ['endpoint', 'https://push.example/1']],
    ]);
  });
});
