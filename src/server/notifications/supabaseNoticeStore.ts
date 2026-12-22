import type { SupabaseClient } from '@supabase/supabase-js';
import type { PushTarget } from '../push/webPush';
import type {
  BookingEventKind,
  NoticeChannel,
  NoticeStore,
  PendingClientNotice,
  PendingTrainerNotice,
} from './types';

interface PendingNoticeRow {
  event_id: string;
  booking_id: string;
  kind: BookingEventKind;
  recipient_id: string;
  recipient_role: 'trainer' | 'previous_trainer';
  client_name: string | null;
  starts_at: string;
  previous_starts_at: string | null;
  zone: string;
  previous_zone: string | null;
  event_at: string;
  actor_name?: string | null;
}

function toNotice(row: PendingNoticeRow): PendingTrainerNotice {
  return {
    eventId: row.event_id,
    bookingId: row.booking_id,
    kind: row.kind,
    recipientId: row.recipient_id,
    recipientRole: row.recipient_role,
    clientName: row.client_name,
    startsAt: new Date(row.starts_at),
    previousStartsAt: row.previous_starts_at ? new Date(row.previous_starts_at) : null,
    zone: row.zone,
    previousZone: row.previous_zone,
    eventAt: new Date(row.event_at),
    ...(row.actor_name && { registeredBy: row.actor_name }),
  };
}

interface PendingClientNoticeRow {
  event_id: string;
  booking_id: string;
  kind: 'cancelled';
  recipient_id: string;
  trainer_name: string | null;
  starts_at: string;
  zone: string;
  event_at: string;
}

function toClientNotice(row: PendingClientNoticeRow): PendingClientNotice {
  return {
    eventId: row.event_id,
    bookingId: row.booking_id,
    kind: row.kind,
    recipientId: row.recipient_id,
    trainerName: row.trainer_name,
    startsAt: new Date(row.starts_at),
    zone: row.zone,
    eventAt: new Date(row.event_at),
  };
}

/**
 * Avisos y celulares en Supabase. Necesita el cliente con la clave de servicio: las tablas y
 * funciones de avisos no están abiertas a usuarios.
 */
export class SupabaseNoticeStore implements NoticeStore {
  constructor(
    private readonly admin: SupabaseClient,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async pendingTrainerNotices(limit: number): Promise<PendingTrainerNotice[]> {
    const { data, error } = await this.admin.rpc('pending_trainer_notices', { p_limit: limit });
    if (error) throw new Error(error.message);
    return ((data as PendingNoticeRow[] | null) ?? []).map(toNotice);
  }

  async pendingClientNotices(limit: number): Promise<PendingClientNotice[]> {
    const { data, error } = await this.admin.rpc('pending_client_notices', { p_limit: limit });
    if (error) throw new Error(error.message);
    return ((data as PendingClientNoticeRow[] | null) ?? []).map(toClientNotice);
  }

  async claim(eventId: string, recipientId: string, channel: NoticeChannel): Promise<boolean> {
    const { data, error } = await this.admin.rpc('claim_notice', {
      p_event_id: eventId,
      p_recipient_id: recipientId,
      p_channel: channel,
    });
    if (error) throw new Error(error.message);
    return data === true;
  }

  async finish(
    eventId: string,
    recipientId: string,
    channel: NoticeChannel,
    status: 'sent' | 'failed' | 'skipped',
    devices: number,
    detail: string | null,
  ): Promise<void> {
    const { error } = await this.admin.rpc('finish_notice', {
      p_event_id: eventId,
      p_recipient_id: recipientId,
      p_channel: channel,
      p_status: status,
      p_devices: devices,
      p_detail: detail,
    });
    if (error) throw new Error(error.message);
  }

  async activeDevices(userId: string): Promise<PushTarget[]> {
    const { data, error } = await this.admin
      .from('push_subscriptions')
      .select('endpoint, p256dh, auth')
      .eq('user_id', userId)
      .is('disabled_at', null);
    if (error) throw new Error(error.message);
    return (data as PushTarget[] | null) ?? [];
  }

  async disableDevice(endpoint: string): Promise<void> {
    const { error } = await this.admin
      .from('push_subscriptions')
      .update({ disabled_at: this.now().toISOString() })
      .eq('endpoint', endpoint);
    if (error) throw new Error(error.message);
  }
}
