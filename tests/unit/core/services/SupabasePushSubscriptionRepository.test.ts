import { describe, it, expect, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { SupabasePushSubscriptionRepository } from '@/core/services/SupabasePushSubscriptionRepository';
import { AuthenticationError, PushSubscriptionError } from '@/core/types/errors';

function rpcClient(result: { data: unknown; error: { message: string; code?: string } | null }) {
  return { rpc: vi.fn().mockResolvedValue(result) } as unknown as SupabaseClient & { rpc: ReturnType<typeof vi.fn> };
}

const subscription = { endpoint: 'https://push.example/abc', p256dh: 'clave', auth: 'secreto', userAgent: 'iPhone' };

describe('SupabasePushSubscriptionRepository', () => {
  it('guarda el celular con la función de la base', async () => {
    const client = rpcClient({ data: null, error: null });

    await new SupabasePushSubscriptionRepository(client).save(subscription);

    expect(client.rpc).toHaveBeenCalledWith('save_push_subscription', {
      p_endpoint: 'https://push.example/abc',
      p_p256dh: 'clave',
      p_auth: 'secreto',
      p_user_agent: 'iPhone',
    });
  });

  it('traduce la falta de sesión a AuthenticationError', async () => {
    const client = rpcClient({ data: null, error: { code: 'P0001', message: 'push:not_authenticated' } });

    await expect(new SupabasePushSubscriptionRepository(client).save(subscription)).rejects.toBeInstanceOf(
      AuthenticationError,
    );
  });

  it('traduce los datos inválidos y los demás errores a PushSubscriptionError', async () => {
    for (const error of [
      { code: 'P0001', message: 'push:invalid' },
      { code: '08006', message: 'connection failure' },
    ]) {
      const client = rpcClient({ data: null, error });
      const caught = await new SupabasePushSubscriptionRepository(client).save(subscription).catch(e => e);
      expect(caught).toBeInstanceOf(PushSubscriptionError);
      expect(caught.message).toBe('No se pudieron activar los avisos en este celular');
    }
  });

  it('borra el celular por su endpoint', async () => {
    const client = rpcClient({ data: true, error: null });

    await new SupabasePushSubscriptionRepository(client).remove('https://push.example/abc');

    expect(client.rpc).toHaveBeenCalledWith('delete_push_subscription', { p_endpoint: 'https://push.example/abc' });
  });

  it('avisa si no pudo borrar el celular', async () => {
    const client = rpcClient({ data: null, error: { code: '08006', message: 'connection failure' } });

    await expect(new SupabasePushSubscriptionRepository(client).remove('https://push.example/abc')).rejects.toThrow(
      'No se pudieron apagar los avisos en este celular',
    );
  });
});
