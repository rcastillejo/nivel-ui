import { describe, it, expect } from 'vitest';
import {
  BOOKING_DURATION_MINUTES,
  SLOT_MINUTES,
  bookingsOverlap,
  peakSeats,
} from '@/core/utils/bookingSlots';

describe('bookingSlots', () => {
  it('una reserva dura 60 minutos y la disponibilidad va de a 30', () => {
    expect(BOOKING_DURATION_MINUTES).toBe(60);
    expect(SLOT_MINUTES).toBe(30);
  });

  describe('bookingsOverlap', () => {
    it('la misma hora se solapa', () => {
      expect(bookingsOverlap('09:00', 60, '09:00', 60)).toBe(true);
    });

    it('media hora después, dentro de los 60 minutos, se solapa', () => {
      expect(bookingsOverlap('09:00', 60, '09:30', 60)).toBe(true);
      expect(bookingsOverlap('09:30', 60, '09:00', 60)).toBe(true);
    });

    it('una reserva que empieza cuando la otra termina no se solapa', () => {
      expect(bookingsOverlap('09:00', 60, '10:00', 60)).toBe(false);
      expect(bookingsOverlap('10:00', 60, '09:00', 60)).toBe(false);
    });

    it('usa la duración de cada reserva', () => {
      expect(bookingsOverlap('09:00', 30, '09:30', 60)).toBe(false);
      expect(bookingsOverlap('09:00', 90, '10:00', 60)).toBe(true);
    });
  });

  describe('peakSeats', () => {
    const at = (time: string, duration = 60, seats = 1) => ({ time, duration, seats });

    it('sin reservas el pico es 0', () => {
      expect(peakSeats([], '09:00', 60)).toBe(0);
    });

    it('cuenta las reservas que coinciden en algún momento del intervalo', () => {
      const taken = [at('09:00'), at('09:00'), at('09:30')];
      // De 09:30 a 10:00 coinciden las tres
      expect(peakSeats(taken, '09:00', 60)).toBe(3);
    });

    it('dos reservas que no coinciden entre sí no se suman', () => {
      // 08:30 termina a las 09:30; 09:30 empieza entonces: nunca están a la vez
      const taken = [at('08:30'), at('09:30')];
      expect(peakSeats(taken, '09:00', 60)).toBe(1);
    });

    it('ignora lo que termina antes de empezar o empieza al terminar el intervalo', () => {
      const taken = [at('08:00'), at('10:00')];
      expect(peakSeats(taken, '09:00', 60)).toBe(0);
    });

    it('una reserva dúo cuenta sus cupos', () => {
      const taken = [at('09:00', 60, 2), at('09:30', 60, 1)];
      expect(peakSeats(taken, '09:00', 60)).toBe(3);
    });
  });
});
