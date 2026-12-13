// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';
import {
  base64UrlDecode,
  base64UrlEncode,
  buildPushRequest,
  createPushSender,
  encryptPayload,
  vapidAuthorization,
} from '@/server/push/webPush';

// RFC 8291, sección 5 y apéndice A: ejemplo completo de cifrado aes128gcm
const RFC = {
  plaintext: 'When I grow up, I want to be a watermelon',
  asPublic: 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
  asPrivate: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
  uaPublic: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  authSecret: 'BTBZMqHH6r4Tts7J_aSIgg',
  salt: 'DGv6ra1nlYgDCS1FRnbzlw',
  message:
    'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27ml' +
    'mlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPT' +
    'pK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
};

// Par de claves VAPID de prueba (el mismo par del RFC sirve: P-256 válido)
const VAPID = { publicKey: RFC.asPublic, privateKey: RFC.asPrivate, subject: 'mailto:avisos@nivel.test' };

function decodeJwtPart(part: string): Record<string, unknown> {
  return JSON.parse(new TextDecoder().decode(base64UrlDecode(part)));
}

describe('base64url', () => {
  it('codifica y decodifica sin relleno', () => {
    const bytes = new Uint8Array([0xfb, 0xff, 0x00, 0x10]);
    expect(base64UrlEncode(bytes)).toBe('-_8AEA');
    expect(Array.from(base64UrlDecode('-_8AEA'))).toEqual([0xfb, 0xff, 0x00, 0x10]);
  });
});

describe('encryptPayload (RFC 8291)', () => {
  it('reproduce el mensaje cifrado del RFC con sus claves y su sal', async () => {
    const body = await encryptPayload(
      new TextEncoder().encode(RFC.plaintext),
      { p256dh: RFC.uaPublic, auth: RFC.authSecret },
      { serverKeys: { publicKey: RFC.asPublic, privateKey: RFC.asPrivate }, salt: base64UrlDecode(RFC.salt) },
    );
    expect(base64UrlEncode(body)).toBe(RFC.message);
  });

  it('usa una sal y claves nuevas en cada envío', async () => {
    const plaintext = new TextEncoder().encode('hola');
    const target = { p256dh: RFC.uaPublic, auth: RFC.authSecret };
    const a = await encryptPayload(plaintext, target);
    const b = await encryptPayload(plaintext, target);
    expect(base64UrlEncode(a.slice(0, 16))).not.toBe(base64UrlEncode(b.slice(0, 16)));
    // Cabecera: sal (16) + tamaño de registro 4096 + largo de la clave (65) + clave pública
    expect(Array.from(a.slice(16, 21))).toEqual([0, 0, 0x10, 0, 65]);
    // 86 de cabecera + 4 de texto + 1 delimitador + 16 de etiqueta GCM
    expect(a.length).toBe(86 + 4 + 1 + 16);
  });

  it('rechaza una clave del celular que no es P-256 sin comprimir', async () => {
    await expect(
      encryptPayload(new Uint8Array([1]), { p256dh: 'AAAA', auth: RFC.authSecret }),
    ).rejects.toThrow();
  });
});

describe('vapidAuthorization (RFC 8292)', () => {
  it('firma un JWT ES256 para el origen del servicio de push, válido 12 horas', async () => {
    const now = new Date('2026-12-13T10:00:00Z');
    const header = await vapidAuthorization('https://fcm.googleapis.com/fcm/send/abc?x=1', VAPID, now);
    const match = /^vapid t=([^,]+), k=(.+)$/.exec(header);
    expect(match).not.toBeNull();
    const [, jwt, k] = match!;
    expect(k).toBe(VAPID.publicKey);

    const [h, p, s] = jwt.split('.');
    expect(decodeJwtPart(h)).toEqual({ typ: 'JWT', alg: 'ES256' });
    expect(decodeJwtPart(p)).toEqual({
      aud: 'https://fcm.googleapis.com',
      exp: Math.floor(now.getTime() / 1000) + 12 * 3600,
      sub: 'mailto:avisos@nivel.test',
    });

    const publicKey = await crypto.subtle.importKey(
      'raw',
      base64UrlDecode(VAPID.publicKey),
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify'],
    );
    const valid = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      publicKey,
      base64UrlDecode(s),
      new TextEncoder().encode(`${h}.${p}`),
    );
    expect(valid).toBe(true);
  });
});

describe('buildPushRequest', () => {
  it('arma la petición POST con contenido cifrado y cabeceras de web push', async () => {
    const request = await buildPushRequest(
      { endpoint: 'https://web.push.apple.com/QGuQyavXutnMH', p256dh: RFC.uaPublic, auth: RFC.authSecret },
      JSON.stringify({ title: 'Nueva reserva', body: 'Ana reservó', url: '/trainer' }),
      VAPID,
      { now: new Date('2026-12-13T10:00:00Z'), ttlSeconds: 3600 },
    );
    expect(request.url).toBe('https://web.push.apple.com/QGuQyavXutnMH');
    expect(request.init.method).toBe('POST');
    expect(request.init.headers).toMatchObject({
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: '3600',
      Urgency: 'high',
    });
    expect(request.init.headers.Authorization).toMatch(/^vapid t=.+, k=/);
    expect(request.init.body.length).toBeGreaterThan(86 + 16);
  });

  it('solo envía a direcciones https', async () => {
    await expect(
      buildPushRequest(
        { endpoint: 'http://push.example/x', p256dh: RFC.uaPublic, auth: RFC.authSecret },
        '{}',
        VAPID,
        { now: new Date() },
      ),
    ).rejects.toThrow();
  });
});

describe('createPushSender', () => {
  it('envía la petición con fetch y devuelve el código del servicio', async () => {
    const fetchFn = vi.fn(async () => new Response(null, { status: 201 }));
    const send = createPushSender(VAPID, fetchFn, () => new Date('2026-12-13T10:00:00Z'));

    const result = await send(
      { endpoint: 'https://push.example/1', p256dh: RFC.uaPublic, auth: RFC.authSecret },
      '{"title":"x"}',
    );

    expect(result).toEqual({ status: 201 });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://push.example/1');
    expect(init.method).toBe('POST');
  });
});
