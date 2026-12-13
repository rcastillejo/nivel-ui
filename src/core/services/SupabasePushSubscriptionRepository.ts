import type { SupabaseClient } from '@supabase/supabase-js';
import { IPushSubscriptionRepository } from '../repositories';
import { DevicePushSubscription } from '../types';
import { AuthenticationError, PushSubscriptionError } from '../types/errors';

const NOT_AUTHENTICATED = 'push:not_authenticated';

/** Guarda y quita celulares con las funciones de la base (la tabla no se toca directo). */
export class SupabasePushSubscriptionRepository implements IPushSubscriptionRepository {
  constructor(private readonly client: SupabaseClient) {}

  async save(subscription: DevicePushSubscription): Promise<void> {
    const { error } = await this.client.rpc('save_push_subscription', {
      p_endpoint: subscription.endpoint,
      p_p256dh: subscription.p256dh,
      p_auth: subscription.auth,
      p_user_agent: subscription.userAgent,
    });
    if (!error) return;
    if (error.message === NOT_AUTHENTICATED) throw new AuthenticationError('Inicia sesión para activar los avisos');
    throw new PushSubscriptionError();
  }

  async remove(endpoint: string): Promise<void> {
    const { error } = await this.client.rpc('delete_push_subscription', { p_endpoint: endpoint });
    if (error) throw new PushSubscriptionError('No se pudieron apagar los avisos en este celular');
  }
}
