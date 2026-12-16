import { describe, it, expect } from 'vitest';
import {
  applicationServerKeyMatches,
  isPushSupported,
  needsHomeScreenInstall,
  subscriptionFromJson,
  urlBase64ToUint8Array,
} from '@/core/utils/pushSupport';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1';
const IPAD_DESKTOP = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15';
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36';

describe('isPushSupported', () => {
  it('es true con service worker, PushManager y Notification', () => {
    expect(isPushSupported({ hasServiceWorker: true, hasPushManager: true, hasNotification: true })).toBe(true);
  });

  it.each([
    [{ hasServiceWorker: false, hasPushManager: true, hasNotification: true }],
    [{ hasServiceWorker: true, hasPushManager: false, hasNotification: true }],
    [{ hasServiceWorker: true, hasPushManager: true, hasNotification: false }],
  ])('es false si falta una pieza (%o)', (env) => {
    expect(isPushSupported(env)).toBe(false);
  });
});

describe('needsHomeScreenInstall', () => {
  it('pide instalar en iPhone si la app se abrió en Safari', () => {
    expect(needsHomeScreenInstall({ userAgent: IPHONE, maxTouchPoints: 5, standalone: false })).toBe(true);
  });

  it('no pide instalar en iPhone si ya se abrió desde la pantalla de inicio', () => {
    expect(needsHomeScreenInstall({ userAgent: IPHONE, maxTouchPoints: 5, standalone: true })).toBe(false);
  });

  it('reconoce el iPad que se presenta como Mac', () => {
    expect(needsHomeScreenInstall({ userAgent: IPAD_DESKTOP, maxTouchPoints: 5, standalone: false })).toBe(true);
  });

  it('no pide instalar en una Mac de escritorio', () => {
    expect(needsHomeScreenInstall({ userAgent: IPAD_DESKTOP, maxTouchPoints: 0, standalone: false })).toBe(false);
  });

  it('no pide instalar en Android', () => {
    expect(needsHomeScreenInstall({ userAgent: ANDROID, maxTouchPoints: 5, standalone: false })).toBe(false);
  });
});

describe('urlBase64ToUint8Array', () => {
  it('convierte base64url sin relleno a bytes', () => {
    // "hola" en base64url es aG9sYQ (sin "==")
    expect(Array.from(urlBase64ToUint8Array('aG9sYQ'))).toEqual([104, 111, 108, 97]);
  });

  it('acepta los caracteres - y _ de base64url', () => {
    expect(Array.from(urlBase64ToUint8Array('-_8'))).toEqual([251, 255]);
  });
});

describe('subscriptionFromJson', () => {
  it('toma el endpoint y las dos claves', () => {
    expect(
      subscriptionFromJson(
        { endpoint: 'https://push.example/abc', keys: { p256dh: 'clave', auth: 'secreto' } },
        'iPhone',
      ),
    ).toEqual({ endpoint: 'https://push.example/abc', p256dh: 'clave', auth: 'secreto', userAgent: 'iPhone' });
  });

  it('recorta el agente del navegador a 300 caracteres', () => {
    const sub = subscriptionFromJson(
      { endpoint: 'https://push.example/abc', keys: { p256dh: 'clave', auth: 'secreto' } },
      'x'.repeat(500),
    );
    expect(sub.userAgent).toHaveLength(300);
  });

  it('falla si falta una clave', () => {
    expect(() => subscriptionFromJson({ endpoint: 'https://push.example/abc', keys: { p256dh: 'clave' } }, null)).toThrow(
      'No se pudieron activar los avisos en este celular',
    );
  });

  it('falla si falta el endpoint', () => {
    expect(() => subscriptionFromJson({ keys: { p256dh: 'clave', auth: 'secreto' } }, null)).toThrow(
      'No se pudieron activar los avisos en este celular',
    );
  });
});

describe('applicationServerKeyMatches', () => {
  const KEY = 'BAQIDBAU';

  it('es true si la suscripción usa la misma clave', () => {
    expect(applicationServerKeyMatches(urlBase64ToUint8Array(KEY).buffer, KEY)).toBe(true);
  });

  it('es false si la suscripción usa otra clave', () => {
    expect(applicationServerKeyMatches(urlBase64ToUint8Array('BAQIDBAV').buffer, KEY)).toBe(false);
  });

  it('es false si las claves tienen distinto largo', () => {
    expect(applicationServerKeyMatches(urlBase64ToUint8Array('BAQIDBAUBAQI').buffer, KEY)).toBe(false);
  });

  it('es null si el navegador no dice con qué clave se creó', () => {
    expect(applicationServerKeyMatches(null, KEY)).toBeNull();
    expect(applicationServerKeyMatches(undefined, KEY)).toBeNull();
  });
});
