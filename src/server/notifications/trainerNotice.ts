import { GYM_TIME_ZONE } from '../../core/utils/businessHours';
import type { NoticeMessage, PendingTrainerNotice } from './types';

const WEEKDAYS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const MAX_NAME = 30;
const TRAINER_URL = '/trainer';

/** "lun 15 dic, 07:00" en hora de Lima, el mismo formato de hora que usa la agenda. */
export function formatLimaDateTime(instant: Date): string {
  const parts: Record<string, number> = {};
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: GYM_TIME_ZONE,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
  });
  for (const part of formatter.formatToParts(instant)) {
    if (part.type !== 'literal') parts[part.type] = Number(part.value);
  }
  const weekday = new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).getUTCDay();
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${WEEKDAYS[weekday]} ${parts.day} ${MONTHS[parts.month - 1]}, ${pad(parts.hour)}:${pad(parts.minute)}`;
}

export function zoneLabel(zone: string | null): string {
  return zone === 'gabinete' ? 'en el gabinete' : 'en el gym';
}

/** Nombre sin saltos de línea y corto; sin nombre, `fallback`. */
export function shortName(name: string | null, fallback: string): string {
  const clean = (name ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME).trim();
  return clean || fallback;
}

/** Primer nombre del cliente; sin nombre, "Un cliente". */
function clientLabel(name: string | null): string {
  return shortName(name, 'Un cliente');
}

export interface TrainerNoticeOptions {
  /** La cita llegó al entrenador desde otro entrenador. */
  trainerChanged?: boolean;
}

/** Texto del aviso al entrenador. No incluye datos del plan ni otros datos personales. */
export function trainerNoticeMessage(notice: PendingTrainerNotice, options: TrainerNoticeOptions = {}): NoticeMessage {
  const who = clientLabel(notice.clientName);
  const when = formatLimaDateTime(notice.startsAt);
  const where = zoneLabel(notice.zone);
  const before = notice.previousStartsAt ? formatLimaDateTime(notice.previousStartsAt) : when;

  switch (notice.kind) {
    case 'created':
      if (notice.registeredBy) {
        const by = shortName(notice.registeredBy, 'Otro entrenador');
        return { title: 'Nueva reserva', body: `${by} registró la cita de ${who} el ${when} ${where}.`, url: TRAINER_URL };
      }
      return { title: 'Nueva reserva', body: `${who} reservó el ${when} ${where}.`, url: TRAINER_URL };
    case 'cancelled':
      return { title: 'Cita cancelada', body: `${who} canceló su cita del ${when} ${where}.`, url: TRAINER_URL };
    case 'rescheduled':
      if (notice.recipientRole === 'previous_trainer') {
        return {
          title: 'Cita movida',
          body: `${who} pasó su cita del ${before} ${zoneLabel(notice.previousZone ?? notice.zone)} a otro entrenador.`,
          url: TRAINER_URL,
        };
      }
      if (options.trainerChanged) {
        return {
          title: 'Nueva reserva',
          body: `${who} pasó a tu horario su cita del ${when} ${where}.`,
          url: TRAINER_URL,
        };
      }
      return { title: 'Cita movida', body: `${who} movió su cita del ${before} al ${when} ${where}.`, url: TRAINER_URL };
  }
}
