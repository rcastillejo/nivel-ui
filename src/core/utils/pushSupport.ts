import { DevicePushSubscription } from '../types';
import { PushSubscriptionError } from '../types/errors';

/** Lo que el navegador ofrece para recibir avisos push. */
export interface PushEnvironment {
  hasServiceWorker: boolean;
  hasPushManager: boolean;
  hasNotification: boolean;
}

export function isPushSupported(env: PushEnvironment): boolean {
  return env.hasServiceWorker && env.hasPushManager && env.hasNotification;
}

export interface InstallEnvironment {
  userAgent: string;
  maxTouchPoints: number;
  /** La app se abrió desde la pantalla de inicio (display-mode standalone o navigator.standalone). */
  standalone: boolean;
}

/**
 * iPhone y iPad solo reciben avisos web si la app se agregó a la pantalla de inicio (iOS 16.4+).
 * El iPad moderno se presenta como Mac: se reconoce por la pantalla táctil.
 */
export function needsHomeScreenInstall(env: InstallEnvironment): boolean {
  if (env.standalone) return false;
  const isIos = /iPhone|iPad|iPod/.test(env.userAgent);
  const isIpadAsMac = /Macintosh/.test(env.userAgent) && env.maxTouchPoints > 1;
  return isIos || isIpadAsMac;
}

/** Clave pública VAPID (base64url) en el formato que pide PushManager.subscribe. */
export function urlBase64ToUint8Array(base64Url: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64Url.length % 4)) % 4);
  const base64 = (base64Url + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

/**
 * ¿La suscripción del celular se creó con esta clave VAPID? `null` si el navegador no
 * informa la clave (PushSubscription.options.applicationServerKey ausente).
 */
export function applicationServerKeyMatches(
  existing: ArrayBuffer | null | undefined,
  applicationServerKey: string,
): boolean | null {
  if (!existing) return null;
  const current = new Uint8Array(existing);
  const expected = urlBase64ToUint8Array(applicationServerKey);
  if (current.length !== expected.length) return false;
  return current.every((byte, i) => byte === expected[i]);
}

const MAX_USER_AGENT = 300;

/** Toma de PushSubscription.toJSON() lo que hay que guardar. */
export function subscriptionFromJson(
  json: { endpoint?: string | null; keys?: Record<string, string> },
  userAgent: string | null,
): DevicePushSubscription {
  const endpoint = json.endpoint;
  const p256dh = json.keys?.p256dh;
  const auth = json.keys?.auth;
  if (!endpoint || !p256dh || !auth) throw new PushSubscriptionError();
  return { endpoint, p256dh, auth, userAgent: userAgent ? userAgent.slice(0, MAX_USER_AGENT) : null };
}
