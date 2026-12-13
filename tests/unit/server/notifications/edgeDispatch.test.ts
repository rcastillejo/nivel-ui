import { describe, expect, it, vi } from 'vitest';
import { vapidKeysFromEnv, runAfterResponse } from '@/server/notifications/edgeDispatch';

const FULL: Record<string, string> = {
  VAPID_PUBLIC_KEY: 'pub',
  VAPID_PRIVATE_KEY: 'priv',
  VAPID_SUBJECT: 'mailto:avisos@nivel.gym',
};

describe('vapidKeysFromEnv', () => {
  it('devuelve las claves cuando están las tres', () => {
    expect(vapidKeysFromEnv((n) => FULL[n])).toEqual({
      publicKey: 'pub',
      privateKey: 'priv',
      subject: 'mailto:avisos@nivel.gym',
    });
  });

  it.each(Object.keys(FULL))('devuelve null si falta %s (los avisos quedan apagados)', (missing) => {
    const env = (n: string) => (n === missing ? undefined : FULL[n]);
    expect(vapidKeysFromEnv(env)).toBeNull();
  });

  it('rechaza un subject que no sea mailto: ni https:', () => {
    expect(vapidKeysFromEnv((n) => (n === 'VAPID_SUBJECT' ? 'avisos@nivel.gym' : FULL[n]))).toBeNull();
  });
});

describe('runAfterResponse', () => {
  it('entrega la tarea a EdgeRuntime.waitUntil cuando existe', async () => {
    const waitUntil = vi.fn();
    const task = vi.fn().mockResolvedValue(undefined);
    runAfterResponse(task, { waitUntil });
    expect(waitUntil).toHaveBeenCalledOnce();
    await waitUntil.mock.calls[0][0];
    expect(task).toHaveBeenCalledOnce();
  });

  it('no deja escapar un error de la tarea', async () => {
    const waitUntil = vi.fn();
    const log = vi.fn();
    runAfterResponse(() => Promise.reject(new Error('boom')), { waitUntil }, log);
    await expect(waitUntil.mock.calls[0][0]).resolves.toBeUndefined();
    expect(log).toHaveBeenCalledWith('avisos: boom');
  });

  it('sin runtime corre la tarea igual, sin esperar', async () => {
    const task = vi.fn().mockResolvedValue(undefined);
    runAfterResponse(task, undefined);
    await Promise.resolve();
    expect(task).toHaveBeenCalledOnce();
  });
});
