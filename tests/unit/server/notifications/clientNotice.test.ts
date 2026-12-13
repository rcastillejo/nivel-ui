import { describe, it, expect } from 'vitest';
import { clientNoticeMessage } from '@/server/notifications/clientNotice';
import type { PendingClientNotice } from '@/server/notifications/types';

function cancelled(overrides: Partial<PendingClientNotice> = {}): PendingClientNotice {
  return {
    eventId: 'e1',
    bookingId: 'b1',
    kind: 'cancelled',
    recipientId: 'u-ana',
    trainerName: 'Diego',
    startsAt: new Date('2026-12-15T12:00:00Z'),
    zone: 'gym',
    eventAt: new Date('2026-12-13T10:00:00Z'),
    ...overrides,
  };
}

describe('clientNoticeMessage', () => {
  it('una cita cancelada por el entrenador: quién, cuándo y dónde, y abre Mis citas', () => {
    expect(clientNoticeMessage([cancelled()])).toEqual({
      title: 'Cita cancelada',
      body: 'Diego canceló tu cita del mar 15 dic, 07:00 en el gym.',
      url: '/client/citas',
    });
  });

  it('nombra el gabinete cuando la cita era ahí', () => {
    expect(clientNoticeMessage([cancelled({ zone: 'gabinete' })]).body).toBe(
      'Diego canceló tu cita del mar 15 dic, 07:00 en el gabinete.',
    );
  });

  it('sin nombre del entrenador habla del gym', () => {
    expect(clientNoticeMessage([cancelled({ trainerName: null })]).body).toBe(
      'El gym canceló tu cita del mar 15 dic, 07:00 en el gym.',
    );
  });

  it('limpia el nombre: sin saltos de línea y corto', () => {
    const body = clientNoticeMessage([cancelled({ trainerName: 'Diego\nTexto largo que no entra en el aviso del cliente' })]).body;
    expect(body).not.toContain('\n');
    expect(body.startsWith('Diego Texto largo que no entra')).toBe(true);
  });

  it('varias citas: un solo aviso con cuántas y la primera por fecha', () => {
    const message = clientNoticeMessage([
      cancelled({ eventId: 'e2', startsAt: new Date('2026-12-17T12:00:00Z') }),
      cancelled({ eventId: 'e1', startsAt: new Date('2026-12-15T12:00:00Z') }),
      cancelled({ eventId: 'e3', startsAt: new Date('2026-12-19T12:00:00Z') }),
    ]);
    expect(message).toEqual({
      title: 'Citas canceladas',
      body: 'Diego canceló 3 de tus citas, la primera el mar 15 dic, 07:00.',
      url: '/client/citas',
    });
  });

  it('varias citas de distintos entrenadores: habla del gym', () => {
    const message = clientNoticeMessage([
      cancelled({ eventId: 'e1' }),
      cancelled({ eventId: 'e2', trainerName: 'Jean', startsAt: new Date('2026-12-16T12:00:00Z') }),
    ]);
    expect(message.body).toBe('El gym canceló 2 de tus citas, la primera el mar 15 dic, 07:00.');
  });
});
