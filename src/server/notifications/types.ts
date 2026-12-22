import type { PushTarget } from '../push/webPush';

export type BookingEventKind = 'created' | 'cancelled' | 'rescheduled';

/** Un aviso pendiente para un entrenador, tal como lo devuelve pending_trainer_notices. */
export interface PendingTrainerNotice {
  eventId: string;
  bookingId: string;
  kind: BookingEventKind;
  recipientId: string;
  /** trainer: entrenador de la cita; previous_trainer: el que la tenía antes de moverla. */
  recipientRole: 'trainer' | 'previous_trainer';
  clientName: string | null;
  startsAt: Date;
  previousStartsAt: Date | null;
  zone: string;
  previousZone: string | null;
  eventAt: Date;
  /** Primer nombre de quien registró la cita, cuando no fue el cliente (otro entrenador). */
  registeredBy?: string | null;
}

/** Aviso pendiente para un cliente: el gym canceló su cita (pending_client_notices). */
export interface PendingClientNotice {
  eventId: string;
  bookingId: string;
  kind: 'cancelled';
  recipientId: string;
  /** Primer nombre del entrenador de la cita; null si no tiene. */
  trainerName: string | null;
  startsAt: Date;
  zone: string;
  eventAt: Date;
}

export interface NoticeMessage {
  title: string;
  body: string;
  /** Ruta de la app que abre el aviso (siempre relativa). */
  url: string;
}

export type NoticeChannel = 'push' | 'email';

/** Acceso del servidor a los avisos y a los celulares (clave de servicio). */
export interface NoticeStore {
  pendingTrainerNotices(limit: number): Promise<PendingTrainerNotice[]>;
  pendingClientNotices(limit: number): Promise<PendingClientNotice[]>;
  /** Reserva el aviso; false si ya lo reservó otro envío. */
  claim(eventId: string, recipientId: string, channel: NoticeChannel): Promise<boolean>;
  finish(
    eventId: string,
    recipientId: string,
    channel: NoticeChannel,
    status: 'sent' | 'failed' | 'skipped',
    devices: number,
    detail: string | null,
  ): Promise<void>;
  activeDevices(userId: string): Promise<PushTarget[]>;
  disableDevice(endpoint: string): Promise<void>;
}

/** Envía un push a un celular y devuelve el código HTTP del servicio de push. */
export type PushSender = (target: PushTarget, payload: string) => Promise<{ status: number }>;
