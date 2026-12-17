import { IPushDevice, PushPermission } from '../repositories';
import { DevicePushSubscription } from '../types';
import { PushSubscriptionError } from '../types/errors';
import { applicationServerKeyMatches, isPushSupported, needsHomeScreenInstall, subscriptionFromJson, urlBase64ToUint8Array } from '../utils/pushSupport';

const SERVICE_WORKER_URL = '/sw.js';

/** Avisos push del navegador: permiso de Notification y suscripción del service worker. */
export class BrowserPushDevice implements IPushDevice {
  isSupported(): boolean {
    if (typeof window === 'undefined') return false;
    return isPushSupported({
      hasServiceWorker: 'serviceWorker' in navigator,
      hasPushManager: 'PushManager' in window,
      hasNotification: 'Notification' in window,
    });
  }

  needsInstall(): boolean {
    if (typeof window === 'undefined') return false;
    const standalone =
      window.matchMedia?.('(display-mode: standalone)').matches === true ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true;
    return needsHomeScreenInstall({ userAgent: navigator.userAgent, maxTouchPoints: navigator.maxTouchPoints, standalone });
  }

  permission(): PushPermission {
    if (typeof Notification === 'undefined') return 'default';
    return Notification.permission;
  }

  async requestPermission(): Promise<PushPermission> {
    return Notification.requestPermission();
  }

  async currentSubscription(): Promise<DevicePushSubscription | null> {
    const registration = await this.registration();
    const subscription = await registration?.pushManager.getSubscription();
    return subscription ? subscriptionFromJson(subscription.toJSON(), navigator.userAgent) : null;
  }

  async subscriptionKeyMatches(applicationServerKey: string): Promise<boolean> {
    const registration = await this.registration();
    const subscription = await registration?.pushManager.getSubscription();
    if (!subscription) return true;
    return applicationServerKeyMatches(subscription.options?.applicationServerKey, applicationServerKey) !== false;
  }

  async subscribe(applicationServerKey: string): Promise<DevicePushSubscription> {
    const registration = await navigator.serviceWorker.register(SERVICE_WORKER_URL, { scope: '/' });
    await navigator.serviceWorker.ready;
    const existing = await registration.pushManager.getSubscription();
    if (existing) {
      // Con otra clave (o sin saber cuál) el navegador rechaza subscribe: se da de baja primero
      if (applicationServerKeyMatches(existing.options?.applicationServerKey, applicationServerKey) === true) {
        return subscriptionFromJson(existing.toJSON(), navigator.userAgent);
      }
      await existing.unsubscribe();
    }
    const subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(applicationServerKey),
    });
    if (!subscription) throw new PushSubscriptionError();
    return subscriptionFromJson(subscription.toJSON(), navigator.userAgent);
  }

  async unsubscribe(): Promise<void> {
    const registration = await this.registration();
    const subscription = await registration?.pushManager.getSubscription();
    await subscription?.unsubscribe();
  }

  private async registration(): Promise<ServiceWorkerRegistration | undefined> {
    if (!this.isSupported()) return undefined;
    return navigator.serviceWorker.getRegistration('/');
  }
}
