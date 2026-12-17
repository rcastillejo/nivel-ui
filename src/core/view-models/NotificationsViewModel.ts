import { makeAutoObservable, runInAction } from 'mobx';
import { IPushDevice, IPushSubscriptionRepository, IVapidKeySource } from '../repositories';
import { PushStatus } from '../types';

const ENABLE_ERROR = 'No se pudieron activar los avisos. Inténtalo de nuevo.';
const DISABLE_ERROR = 'No se pudieron apagar los avisos. Inténtalo de nuevo.';
const PERMISSION_PENDING = 'Para recibir avisos, permite las notificaciones cuando el celular lo pregunte';

/**
 * Avisos push en este celular (PRD avisos-reservas, hito 1): saber si se pueden activar,
 * activarlos en el toque de la persona y apagarlos. Cada celular se activa por separado.
 */
export class NotificationsViewModel {
  status: PushStatus = 'hidden';
  isBusy = false;
  error: string | null = null;
  /** Clave pública VAPID; se pide al servidor la primera vez y se guarda cuando llega. */
  private vapidPublicKey: string | null = null;

  constructor(
    private readonly repo: IPushSubscriptionRepository,
    private readonly device: IPushDevice,
    private readonly keySource: IVapidKeySource,
  ) {
    makeAutoObservable<NotificationsViewModel, 'keySource' | 'repo' | 'device'>(this, {
      keySource: false,
      repo: false,
      device: false,
    });
  }

  /** Estado inicial del celular. Si ya tenía avisos, lo vuelve a guardar a nombre de quien entró. */
  async load(): Promise<void> {
    await this.ensureKey();
    const status = this.baseStatus();
    if (status !== 'off') {
      this.setStatus(status);
      return;
    }
    const current = await this.device.currentSubscription().catch(() => null);
    // Si cambió la clave de avisos, la suscripción vieja ya no recibe nada: hay que reactivar
    const keyMatches =
      current && this.vapidPublicKey
        ? await this.device.subscriptionKeyMatches(this.vapidPublicKey).catch(() => true)
        : true;
    if (current && keyMatches && this.device.permission() === 'granted') {
      await this.repo.save(current).catch(() => undefined);
      this.setStatus('on');
      return;
    }
    this.setStatus('off');
  }

  async enable(): Promise<void> {
    if (this.isBusy) return;
    this.isBusy = true;
    this.error = null;
    try {
      const key = await this.ensureKey();
      if (!key) {
        this.setStatus('hidden');
        return;
      }
      const permission =
        this.device.permission() === 'granted' ? 'granted' : await this.device.requestPermission();
      if (permission === 'denied') {
        this.setStatus('blocked');
        return;
      }
      if (permission !== 'granted') {
        this.fail('off', PERMISSION_PENDING);
        return;
      }
      await this.forgetStaleSubscription(key);
      const subscription = await this.device.subscribe(key);
      try {
        await this.repo.save(subscription);
      } catch (err) {
        await this.device.unsubscribe().catch(() => undefined);
        throw err;
      }
      this.setStatus('on');
    } catch {
      this.fail('off', ENABLE_ERROR);
    } finally {
      runInAction(() => {
        this.isBusy = false;
      });
    }
  }

  async disable(): Promise<void> {
    if (this.isBusy) return;
    this.isBusy = true;
    this.error = null;
    try {
      const current = await this.device.currentSubscription();
      if (current) await this.repo.remove(current.endpoint);
      await this.device.unsubscribe();
      this.setStatus('off');
    } catch {
      this.fail('on', DISABLE_ERROR);
    } finally {
      runInAction(() => {
        this.isBusy = false;
      });
    }
  }

  /** Al cerrar sesión: este celular deja de recibir los avisos de esa cuenta. Nunca falla. */
  async forgetDevice(): Promise<void> {
    if (this.device.isSupported()) {
      try {
        const current = await this.device.currentSubscription();
        if (current) await this.repo.remove(current.endpoint).catch(() => undefined);
        await this.device.unsubscribe();
      } catch {
        // Cerrar sesión no depende de esto
      }
    }
    this.setStatus('hidden');
  }

  /** Tras cambiar la clave, borra del servidor la suscripción vieja de este celular. Nunca falla. */
  private async forgetStaleSubscription(key: string): Promise<void> {
    try {
      if (await this.device.subscriptionKeyMatches(key)) return;
      const current = await this.device.currentSubscription();
      if (current) await this.repo.remove(current.endpoint);
    } catch {
      // subscribe la reemplaza igual; si el borrado falla, la fila vieja deja de recibir avisos
    }
  }

  /** Pide la clave si todavía no llegó; si no llega, se vuelve a pedir la próxima vez. */
  private async ensureKey(): Promise<string | null> {
    if (this.vapidPublicKey) return this.vapidPublicKey;
    const key = await this.keySource.getPublicKey().catch(() => null);
    runInAction(() => {
      this.vapidPublicKey = key;
    });
    return key;
  }

  private baseStatus(): PushStatus {
    if (!this.vapidPublicKey) return 'hidden';
    if (this.device.needsInstall()) return 'needs-install';
    if (!this.device.isSupported()) return 'unsupported';
    if (this.device.permission() === 'denied') return 'blocked';
    return 'off';
  }

  private setStatus(status: PushStatus): void {
    runInAction(() => {
      this.status = status;
    });
  }

  private fail(status: PushStatus, message: string): void {
    runInAction(() => {
      this.status = status;
      this.error = message;
    });
  }
}
