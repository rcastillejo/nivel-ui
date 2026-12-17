import { describe, it, expect, vi, afterEach } from 'vitest';
import { BrowserPushDevice } from '@/core/services/BrowserPushDevice';
import { urlBase64ToUint8Array } from '@/core/utils/pushSupport';

const KEY = 'BAQIDBAU';
const OTHER = 'BAQIDBAV';

function browserSubscription(endpoint: string, key: string | null) {
  return {
    options: { applicationServerKey: key ? urlBase64ToUint8Array(key).buffer : null },
    toJSON: () => ({ endpoint, keys: { p256dh: 'p', auth: 'a' } }),
    unsubscribe: vi.fn(async () => true),
  };
}

function installServiceWorker(existing: ReturnType<typeof browserSubscription> | null) {
  const created = browserSubscription('https://push.example/nueva', KEY);
  const pushManager = {
    getSubscription: vi.fn(async () => existing),
    subscribe: vi.fn(async () => created),
  };
  const registration = { pushManager };
  vi.stubGlobal('PushManager', function PushManager() {});
  vi.stubGlobal('Notification', { permission: 'granted' });
  Object.defineProperty(window.navigator, 'serviceWorker', {
    configurable: true,
    value: {
      register: vi.fn(async () => registration),
      ready: Promise.resolve(registration),
      getRegistration: vi.fn(async () => registration),
    },
  });
  return pushManager;
}

afterEach(() => {
  vi.unstubAllGlobals();
  // @ts-expect-error se quita el doble del navegador
  delete window.navigator.serviceWorker;
});

describe('BrowserPushDevice.subscribe', () => {
  it('sin suscripción previa, crea una nueva', async () => {
    const pushManager = installServiceWorker(null);
    const sub = await new BrowserPushDevice().subscribe(KEY);
    expect(pushManager.subscribe).toHaveBeenCalledTimes(1);
    expect(sub.endpoint).toBe('https://push.example/nueva');
  });

  it('con la misma clave, reutiliza la suscripción del celular', async () => {
    const existing = browserSubscription('https://push.example/actual', KEY);
    const pushManager = installServiceWorker(existing);
    const sub = await new BrowserPushDevice().subscribe(KEY);
    expect(pushManager.subscribe).not.toHaveBeenCalled();
    expect(existing.unsubscribe).not.toHaveBeenCalled();
    expect(sub.endpoint).toBe('https://push.example/actual');
  });

  it('con otra clave, da de baja la vieja y crea una nueva', async () => {
    const existing = browserSubscription('https://push.example/vieja', OTHER);
    const pushManager = installServiceWorker(existing);
    const sub = await new BrowserPushDevice().subscribe(KEY);
    expect(existing.unsubscribe).toHaveBeenCalledTimes(1);
    expect(pushManager.subscribe).toHaveBeenCalledTimes(1);
    expect(sub.endpoint).toBe('https://push.example/nueva');
  });

  it('si el navegador no dice la clave, da de baja y crea una nueva', async () => {
    const existing = browserSubscription('https://push.example/vieja', null);
    const pushManager = installServiceWorker(existing);
    await new BrowserPushDevice().subscribe(KEY);
    expect(existing.unsubscribe).toHaveBeenCalledTimes(1);
    expect(pushManager.subscribe).toHaveBeenCalledTimes(1);
  });
});

describe('BrowserPushDevice.subscriptionKeyMatches', () => {
  it('es true sin suscripción', async () => {
    installServiceWorker(null);
    expect(await new BrowserPushDevice().subscriptionKeyMatches(KEY)).toBe(true);
  });

  it('es false con una suscripción de otra clave', async () => {
    installServiceWorker(browserSubscription('https://push.example/vieja', OTHER));
    expect(await new BrowserPushDevice().subscriptionKeyMatches(KEY)).toBe(false);
  });

  it('es true si el navegador no dice la clave (no se apaga el botón por duda)', async () => {
    installServiceWorker(browserSubscription('https://push.example/vieja', null));
    expect(await new BrowserPushDevice().subscriptionKeyMatches(KEY)).toBe(true);
  });
});
