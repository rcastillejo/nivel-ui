import { IPushSubscriptionRepository } from '../repositories';
import { DevicePushSubscription } from '../types';

const STORAGE_KEY = 'nivel_push_subscriptions';

/** Modo sin Supabase: guarda los celulares en este navegador (no se envían avisos). */
export class LocalPushSubscriptionRepository implements IPushSubscriptionRepository {
  list(): DevicePushSubscription[] {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]') as DevicePushSubscription[];
    } catch {
      return [];
    }
  }

  async save(subscription: DevicePushSubscription): Promise<void> {
    const all = this.list();
    const index = all.findIndex(s => s.endpoint === subscription.endpoint);
    if (index >= 0) all[index] = subscription;
    else all.push(subscription);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
  }

  async remove(endpoint: string): Promise<void> {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(this.list().filter(s => s.endpoint !== endpoint)));
  }
}
