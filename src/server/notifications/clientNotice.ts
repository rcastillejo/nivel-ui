import { formatLimaDateTime, shortName, zoneLabel } from './trainerNotice';
import type { NoticeMessage, PendingClientNotice } from './types';

const CLIENT_URL = '/client/citas';
const GYM = 'El gym';

/** Quién canceló: el entrenador si es uno solo y tiene nombre; si no, "El gym". */
function canceller(notices: PendingClientNotice[]): string {
  const names = new Set(notices.map((n) => n.trainerName?.trim() || null));
  if (names.size !== 1) return GYM;
  return shortName([...names][0], GYM);
}

/**
 * Texto del aviso al cliente por citas que el gym le canceló. Varias citas van en un solo aviso.
 * No incluye datos del plan ni otros datos personales.
 */
export function clientNoticeMessage(notices: PendingClientNotice[]): NoticeMessage {
  const ordered = [...notices].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  const first = ordered[0];
  const who = canceller(ordered);
  const when = formatLimaDateTime(first.startsAt);

  if (ordered.length === 1) {
    return {
      title: 'Cita cancelada',
      body: `${who} canceló tu cita del ${when} ${zoneLabel(first.zone)}.`,
      url: CLIENT_URL,
    };
  }
  return {
    title: 'Citas canceladas',
    body: `${who} canceló ${ordered.length} de tus citas, la primera el ${when}.`,
    url: CLIENT_URL,
  };
}
