import { describe, it, expect, vi } from 'vitest';
import { handleNoticesRequest, type NoticesHandlerDeps } from '@/server/noticesHandler';

function deps(overrides: Partial<NoticesHandlerDeps> = {}) {
  return {
    authenticate: vi.fn<NoticesHandlerDeps['authenticate']>(async () => ({ id: 'u-diego', role: 'trainer' })),
    dispatch: vi.fn<NoticesHandlerDeps['dispatch']>(),
    publicKey: 'BClavePublica' as string | null,
    ...overrides,
  };
}

describe('handleNoticesRequest', () => {
  it.each(['PUT', 'DELETE', 'PATCH'])('rechaza %s', async (method) => {
    const d = deps();
    const response = await handleNoticesRequest({ method, authorization: 'Bearer t' }, d);
    expect(response.status).toBe(405);
    expect(d.dispatch).not.toHaveBeenCalled();
  });

  it('GET con sesión entrega la clave pública de avisos sin enviar nada', async () => {
    const d = deps({ authenticate: vi.fn(async () => ({ id: 'u-ana', role: 'client' as const })) });
    const response = await handleNoticesRequest({ method: 'GET', authorization: 'Bearer t' }, d);
    expect(response).toEqual({ status: 200, body: { publicKey: 'BClavePublica' } });
    expect(d.authenticate).toHaveBeenCalledWith('t');
    expect(d.dispatch).not.toHaveBeenCalled();
  });

  it('GET responde null si el servidor no tiene las claves para enviar', async () => {
    const d = deps({ publicKey: null });
    const response = await handleNoticesRequest({ method: 'GET', authorization: 'Bearer t' }, d);
    expect(response).toEqual({ status: 200, body: { publicKey: null } });
  });

  it('GET sin sesión responde 401 y no entrega la clave', async () => {
    const d = deps();
    const response = await handleNoticesRequest({ method: 'GET', authorization: null }, d);
    expect(response.status).toBe(401);
    expect(JSON.stringify(response.body)).not.toContain('BClavePublica');
  });

  it('GET con sesión inválida responde 401', async () => {
    const d = deps({ authenticate: vi.fn(async () => null) });
    const response = await handleNoticesRequest({ method: 'GET', authorization: 'Bearer malo' }, d);
    expect(response.status).toBe(401);
  });

  it('sin sesión responde 401 y no envía', async () => {
    const d = deps();
    const response = await handleNoticesRequest({ method: 'POST', authorization: null }, d);
    expect(response).toEqual({
      status: 401,
      body: { error: { name: 'AuthenticationError', message: 'Sesión requerida' } },
    });
    expect(d.authenticate).not.toHaveBeenCalled();
    expect(d.dispatch).not.toHaveBeenCalled();
  });

  it('con sesión inválida responde 401 y no envía', async () => {
    const d = deps({ authenticate: vi.fn(async () => null) });
    const response = await handleNoticesRequest({ method: 'POST', authorization: 'Bearer malo' }, d);
    expect(response.status).toBe(401);
    expect(d.authenticate).toHaveBeenCalledWith('malo');
    expect(d.dispatch).not.toHaveBeenCalled();
  });

  it('con sesión del entrenador inicia el envío y responde 202 sin esperar', async () => {
    const d = deps();
    const response = await handleNoticesRequest({ method: 'POST', authorization: 'Bearer t' }, d);
    expect(response).toEqual({ status: 202, body: { accepted: true } });
    expect(d.dispatch).toHaveBeenCalledTimes(1);
  });

  it('un cliente con sesión también puede pedir el envío', async () => {
    const d = deps({ authenticate: vi.fn(async () => ({ id: 'u-ana', role: 'client' as const })) });
    const response = await handleNoticesRequest({ method: 'POST', authorization: 'Bearer t' }, d);
    expect(response.status).toBe(202);
    expect(d.dispatch).toHaveBeenCalledTimes(1);
  });

  it('si no se puede revisar la sesión responde 500 sin detalles', async () => {
    const d = deps({ authenticate: vi.fn(async () => Promise.reject(new Error('db caída: secreto'))) });
    const response = await handleNoticesRequest({ method: 'POST', authorization: 'Bearer t' }, d);
    expect(response).toEqual({
      status: 500,
      body: { error: { name: 'ServerError', message: 'No se pudo procesar la solicitud' } },
    });
    expect(d.dispatch).not.toHaveBeenCalled();
  });
});
