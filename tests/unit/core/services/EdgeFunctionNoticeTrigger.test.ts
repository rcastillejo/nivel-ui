import { describe, it, expect, vi } from 'vitest';
import { SupabaseClient } from '@supabase/supabase-js';
import { EdgeFunctionNoticeTrigger, NoopNoticeTrigger } from '@/core/services/EdgeFunctionNoticeTrigger';

function makeClient(invoke: ReturnType<typeof vi.fn>) {
  return { functions: { invoke } } as unknown as SupabaseClient;
}

describe('EdgeFunctionNoticeTrigger', () => {
  it('pide a la función notices que envíe los avisos pendientes', () => {
    const invoke = vi.fn().mockResolvedValue({ data: { accepted: true }, error: null });

    new EdgeFunctionNoticeTrigger(makeClient(invoke)).flush();

    expect(invoke).toHaveBeenCalledWith('notices', { method: 'POST' });
  });

  it('no lanza si la función responde con error', async () => {
    const invoke = vi.fn().mockResolvedValue({ data: null, error: new Error('500') });

    expect(() => new EdgeFunctionNoticeTrigger(makeClient(invoke)).flush()).not.toThrow();
    await Promise.resolve();
  });

  it('no lanza ni deja una promesa rechazada si la red falla', async () => {
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    const invoke = vi.fn().mockRejectedValue(new Error('sin red'));

    expect(() => new EdgeFunctionNoticeTrigger(makeClient(invoke)).flush()).not.toThrow();
    await new Promise(resolve => setTimeout(resolve, 0));

    process.off('unhandledRejection', unhandled);
    expect(unhandled).not.toHaveBeenCalled();
  });

  it('no lanza si invoke lanza de inmediato', () => {
    const invoke = vi.fn(() => {
      throw new Error('cliente roto');
    });

    expect(() => new EdgeFunctionNoticeTrigger(makeClient(invoke)).flush()).not.toThrow();
  });
});

describe('NoopNoticeTrigger', () => {
  it('no hace nada (modo local, sin servidor)', () => {
    expect(() => new NoopNoticeTrigger().flush()).not.toThrow();
  });
});
