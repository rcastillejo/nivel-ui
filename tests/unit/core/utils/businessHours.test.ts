import { describe, it, expect } from 'vitest';
import {
  DEFAULT_BUSINESS_HOURS,
  GYM_TIME_ZONE,
  businessHoursCheck,
  isWithinBusinessHours,
} from '@/core/utils/businessHours';
import { WeeklyBusinessHours } from '@/core/types';

// 2026-11-16 es lunes; 2026-11-21 sábado; 2026-11-22 domingo
const MONDAY = '2026-11-16';
const SATURDAY = '2026-11-21';
const SUNDAY = '2026-11-22';

describe('horario de atención', () => {
  it('usa la hora de Lima como reloj del gimnasio', () => {
    expect(GYM_TIME_ZONE).toBe('America/Lima');
  });

  it('carga el horario actual: lunes a viernes 06:00–20:00, sábado 06:00–13:00 y domingo cerrado', () => {
    expect(DEFAULT_BUSINESS_HOURS).toHaveLength(7);
    expect(DEFAULT_BUSINESS_HOURS[0]).toEqual({ weekday: 0, isOpen: false, opensAt: null, lastStartAt: null });
    for (const weekday of [1, 2, 3, 4, 5]) {
      expect(DEFAULT_BUSINESS_HOURS[weekday]).toEqual({ weekday, isOpen: true, opensAt: '06:00', lastStartAt: '20:00' });
    }
    expect(DEFAULT_BUSINESS_HOURS[6]).toEqual({ weekday: 6, isOpen: true, opensAt: '06:00', lastStartAt: '13:00' });
  });

  describe('isWithinBusinessHours', () => {
    it('acepta la apertura y el último inicio, ambos incluidos', () => {
      expect(isWithinBusinessHours(DEFAULT_BUSINESS_HOURS, MONDAY, '06:00')).toBe(true);
      expect(isWithinBusinessHours(DEFAULT_BUSINESS_HOURS, MONDAY, '20:00')).toBe(true);
      expect(isWithinBusinessHours(DEFAULT_BUSINESS_HOURS, SATURDAY, '13:00')).toBe(true);
    });

    it('rechaza antes de abrir y después del último inicio', () => {
      expect(isWithinBusinessHours(DEFAULT_BUSINESS_HOURS, MONDAY, '05:30')).toBe(false);
      expect(isWithinBusinessHours(DEFAULT_BUSINESS_HOURS, MONDAY, '20:30')).toBe(false);
      expect(isWithinBusinessHours(DEFAULT_BUSINESS_HOURS, SATURDAY, '13:30')).toBe(false);
    });

    it('rechaza cualquier hora de un día cerrado', () => {
      expect(isWithinBusinessHours(DEFAULT_BUSINESS_HOURS, SUNDAY, '10:00')).toBe(false);
    });

    it('acepta el domingo si se abre', () => {
      const withSunday: WeeklyBusinessHours = DEFAULT_BUSINESS_HOURS.map(day =>
        day.weekday === 0 ? { weekday: 0, isOpen: true, opensAt: '08:00', lastStartAt: '12:00' } : day
      );
      expect(isWithinBusinessHours(withSunday, SUNDAY, '08:00')).toBe(true);
      expect(isWithinBusinessHours(withSunday, SUNDAY, '12:30')).toBe(false);
    });

    it('toma el día de la semana de la fecha escrita, sin depender de la zona del servidor', () => {
      // Medianoche: un cálculo con zona podría caer en el día anterior
      expect(isWithinBusinessHours(DEFAULT_BUSINESS_HOURS, SUNDAY, '06:00')).toBe(false);
      expect(isWithinBusinessHours(DEFAULT_BUSINESS_HOURS, MONDAY, '06:00')).toBe(true);
    });

    it('rechaza un día que falta en el horario', () => {
      expect(isWithinBusinessHours(DEFAULT_BUSINESS_HOURS.slice(0, 6), SATURDAY, '10:00')).toBe(false);
    });
  });

  describe('businessHoursCheck', () => {
    it('distingue el día cerrado de la hora fuera de horario', () => {
      expect(businessHoursCheck(DEFAULT_BUSINESS_HOURS, SUNDAY, '10:00')).toBe('closed_day');
      expect(businessHoursCheck(DEFAULT_BUSINESS_HOURS, MONDAY, '21:00')).toBe('outside_hours');
      expect(businessHoursCheck(DEFAULT_BUSINESS_HOURS, MONDAY, '10:00')).toBe('open');
    });
  });
});
