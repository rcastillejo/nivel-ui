import { describe, it, expect, vi } from 'vitest';
import { SupabaseClient } from '@supabase/supabase-js';
import { EdgeFunctionVapidKeySource, StaticVapidKeySource } from '@/core/services/EdgeFunctionVapidKeySource';

function makeClient(invoke: ReturnType<typeof vi.fn>) {
  return { functions: { invoke } } as unknown as SupabaseClient;
}

describe('EdgeFunctionVapidKeySource', () => {
  it('pide la clave pública a la función notices con GET', async () => {
    const invoke = vi.fn().mockResolvedValue({ data: { publicKey: 'BClave' }, error: null });

    const key = await new EdgeFunctionVapidKeySource(makeClient(invoke)).getPublicKey();

    expect(key).toBe('BClave');
    expect(invoke).toHaveBeenCalledWith('notices', { method: 'GET' });
  });

  it('devuelve null si el servidor no tiene claves', async () => {
    const invoke = vi.fn().mockResolvedValue({ data: { publicKey: null }, error: null });
    expect(await new EdgeFunctionVapidKeySource(makeClient(invoke)).getPublicKey()).toBeNull();
  });

  it('devuelve null si la función responde con error', async () => {
    const invoke = vi.fn().mockResolvedValue({ data: null, error: new Error('401') });
    expect(await new EdgeFunctionVapidKeySource(makeClient(invoke)).getPublicKey()).toBeNull();
  });

  it('devuelve null si la red falla', async () => {
    const invoke = vi.fn().mockRejectedValue(new Error('sin red'));
    expect(await new EdgeFunctionVapidKeySource(makeClient(invoke)).getPublicKey()).toBeNull();
  });

  it('devuelve null si invoke lanza de inmediato', async () => {
    const invoke = vi.fn(() => {
      throw new Error('cliente roto');
    });
    expect(await new EdgeFunctionVapidKeySource(makeClient(invoke)).getPublicKey()).toBeNull();
  });

  it.each([
    ['un número', { publicKey: 42 }],
    ['un texto vacío', { publicKey: '   ' }],
    ['sin el campo', { accepted: true }],
    ['un texto suelto', 'BClave'],
  ])('devuelve null si la respuesta trae %s', async (_caso, data) => {
    const invoke = vi.fn().mockResolvedValue({ data, error: null });
    expect(await new EdgeFunctionVapidKeySource(makeClient(invoke)).getPublicKey()).toBeNull();
  });
});

describe('StaticVapidKeySource', () => {
  it('devuelve la clave que recibió', async () => {
    expect(await new StaticVapidKeySource('BLocal').getPublicKey()).toBe('BLocal');
    expect(await new StaticVapidKeySource(null).getPublicKey()).toBeNull();
  });
});
