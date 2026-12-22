import { describe, it, expect } from 'vitest';
import { formatLimaDateTime, trainerNoticeMessage } from '@/server/notifications/trainerNotice';
import type { PendingTrainerNotice } from '@/server/notifications/types';

// Martes 15 de diciembre de 2026, 07:00 en Lima (UTC-5)
const MON_7 = new Date('2026-12-15T12:00:00Z');
// Miércoles 16 de diciembre de 2026, 18:30 en Lima
const TUE_1830 = new Date('2026-12-16T23:30:00Z');

function notice(overrides: Partial<PendingTrainerNotice> = {}): PendingTrainerNotice {
  return {
    eventId: 'e1',
    bookingId: 'b1',
    kind: 'created',
    recipientId: 'u-diego',
    recipientRole: 'trainer',
    clientName: 'Ana',
    startsAt: MON_7,
    previousStartsAt: null,
    zone: 'gym',
    previousZone: null,
    eventAt: new Date('2026-12-13T10:00:00Z'),
    ...overrides,
  };
}

describe('formatLimaDateTime', () => {
  it('muestra día, fecha y hora de Lima', () => {
    expect(formatLimaDateTime(MON_7)).toBe('mar 15 dic, 07:00');
    expect(formatLimaDateTime(TUE_1830)).toBe('mié 16 dic, 18:30');
  });

  it('usa el día de Lima aunque en UTC ya sea el día siguiente', () => {
    // 2027-01-01 03:00 UTC = jueves 31 dic 22:00 en Lima
    expect(formatLimaDateTime(new Date('2027-01-01T03:00:00Z'))).toBe('jue 31 dic, 22:00');
  });
});

describe('trainerNoticeMessage', () => {
  it('reserva nueva', () => {
    expect(trainerNoticeMessage(notice())).toEqual({
      title: 'Nueva reserva',
      body: 'Ana reservó el mar 15 dic, 07:00 en el gym.',
      url: '/trainer',
    });
  });

  it('reserva registrada por otro entrenador en tu horario', () => {
    expect(trainerNoticeMessage(notice({ registeredBy: 'Jean' }))).toEqual({
      title: 'Nueva reserva',
      body: 'Jean registró la cita de Ana el mar 15 dic, 07:00 en el gym.',
      url: '/trainer',
    });
  });

  it('el nombre de quien registró se limpia como el del cliente', () => {
    const message = trainerNoticeMessage(notice({ registeredBy: '  Jean\nPierre  ' }));
    expect(message.body).toBe('Jean Pierre registró la cita de Ana el mar 15 dic, 07:00 en el gym.');
  });

  it('cancelación en el gabinete', () => {
    expect(trainerNoticeMessage(notice({ kind: 'cancelled', zone: 'gabinete' }))).toEqual({
      title: 'Cita cancelada',
      body: 'Ana canceló su cita del mar 15 dic, 07:00 en el gabinete.',
      url: '/trainer',
    });
  });

  it('cambio de hora con el mismo entrenador', () => {
    expect(
      trainerNoticeMessage(
        notice({ kind: 'rescheduled', startsAt: TUE_1830, previousStartsAt: MON_7, previousZone: 'gym' }),
      ),
    ).toEqual({
      title: 'Cita movida',
      body: 'Ana movió su cita del mar 15 dic, 07:00 al mié 16 dic, 18:30 en el gym.',
      url: '/trainer',
    });
  });

  it('al entrenador nuevo, la cita que llega de otro entrenador se avisa como reserva', () => {
    expect(
      trainerNoticeMessage(
        notice({ kind: 'rescheduled', startsAt: TUE_1830, previousStartsAt: MON_7, previousZone: 'gym' }),
        { trainerChanged: true },
      ),
    ).toEqual({
      title: 'Nueva reserva',
      body: 'Ana pasó a tu horario su cita del mié 16 dic, 18:30 en el gym.',
      url: '/trainer',
    });
  });

  it('al entrenador anterior se le avisa que la cita pasó a otro entrenador', () => {
    expect(
      trainerNoticeMessage(
        notice({
          kind: 'rescheduled',
          recipientRole: 'previous_trainer',
          startsAt: TUE_1830,
          previousStartsAt: MON_7,
          zone: 'gabinete',
          previousZone: 'gym',
        }),
      ),
    ).toEqual({
      title: 'Cita movida',
      body: 'Ana pasó su cita del mar 15 dic, 07:00 en el gym a otro entrenador.',
      url: '/trainer',
    });
  });

  it('sin nombre en el perfil dice "Un cliente"', () => {
    expect(trainerNoticeMessage(notice({ clientName: null })).body).toBe(
      'Un cliente reservó el mar 15 dic, 07:00 en el gym.',
    );
  });

  it('no deja pasar un nombre largo ni saltos de línea', () => {
    const body = trainerNoticeMessage(notice({ clientName: 'A'.repeat(80) + '\nB' })).body;
    expect(body.startsWith('A'.repeat(30) + ' reservó')).toBe(true);
    expect(body).not.toContain('\n');
  });
});
