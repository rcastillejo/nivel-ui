import { describe, it, expect } from 'vitest';
import {
  DEFAULT_BUSINESS_HOURS,
  GYM_TIME_ZONE,
  businessDaySlots,
  businessHoursCheck,
  isOpenDay,
  hoursOn,
  isWithinBusinessHours,
  scheduleFrom,
  trainerDayWeekday,
  weeklyHoursProblem,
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

  describe('isOpenDay (horario hito 2)', () => {
    it('dice si el gimnasio atiende ese día', () => {
      expect(isOpenDay(DEFAULT_BUSINESS_HOURS, MONDAY)).toBe(true);
      expect(isOpenDay(DEFAULT_BUSINESS_HOURS, SATURDAY)).toBe(true);
      expect(isOpenDay(DEFAULT_BUSINESS_HOURS, SUNDAY)).toBe(false);
    });

    it('trata como cerrado un día que falta en el horario', () => {
      expect(isOpenDay(DEFAULT_BUSINESS_HOURS.slice(0, 6), SATURDAY)).toBe(false);
    });
  });

  describe('businessDaySlots (horario hito 2)', () => {
    it('da las horas de inicio cada 30 minutos, de la apertura al último inicio', () => {
      const saturday = businessDaySlots(DEFAULT_BUSINESS_HOURS, 6);
      expect(saturday[0]).toBe('06:00');
      expect(saturday[1]).toBe('06:30');
      expect(saturday[saturday.length - 1]).toBe('13:00');
      expect(saturday).toHaveLength(15);
      expect(businessDaySlots(DEFAULT_BUSINESS_HOURS, 1)).toHaveLength(29);
    });

    it('no da horas para un día cerrado o que falta', () => {
      expect(businessDaySlots(DEFAULT_BUSINESS_HOURS, 0)).toEqual([]);
      expect(businessDaySlots(DEFAULT_BUSINESS_HOURS.slice(0, 6), 6)).toEqual([]);
    });

    it('acepta una apertura en media hora', () => {
      const late: WeeklyBusinessHours = DEFAULT_BUSINESS_HOURS.map(day =>
        day.weekday === 1 ? { weekday: 1, isOpen: true, opensAt: '07:30', lastStartAt: '08:30' } : day
      );
      expect(businessDaySlots(late, 1)).toEqual(['07:30', '08:00', '08:30']);
    });
  });

  describe('trainerDayWeekday (horario hito 2)', () => {
    it('lleva el día de la semana del entrenador (0 = lunes … 6 = domingo) al del horario (0 = domingo)', () => {
      expect([0, 1, 2, 3, 4, 5, 6].map(trainerDayWeekday)).toEqual([1, 2, 3, 4, 5, 6, 0]);
    });
  });
});

// ---------------------------------------------------------------------------
// Horario con fecha de vigencia (horario hito 3)
// ---------------------------------------------------------------------------

describe('horario con fecha de vigencia (horario hito 3)', () => {
  const SATURDAY_CLOSED: WeeklyBusinessHours = DEFAULT_BUSINESS_HOURS.map(day =>
    day.weekday === 6 ? { weekday: 6, isOpen: false, opensAt: null, lastStartAt: null } : { ...day },
  );

  it('scheduleFrom arma una sola versión vigente desde siempre', () => {
    expect(scheduleFrom(DEFAULT_BUSINESS_HOURS)).toEqual([
      { effectiveFrom: '2000-01-01', hours: DEFAULT_BUSINESS_HOURS },
    ]);
    expect(scheduleFrom(SATURDAY_CLOSED, '2026-12-20')).toEqual([{ effectiveFrom: '2026-12-20', hours: SATURDAY_CLOSED }]);
  });

  it('hoursOn usa la última versión que ya rige en esa fecha', () => {
    const schedule = [
      { effectiveFrom: '2000-01-01', hours: DEFAULT_BUSINESS_HOURS },
      { effectiveFrom: '2026-12-20', hours: SATURDAY_CLOSED },
    ];

    expect(hoursOn(schedule, '2026-12-19')).toBe(DEFAULT_BUSINESS_HOURS);
    expect(hoursOn(schedule, '2026-12-20')).toBe(SATURDAY_CLOSED);
    expect(hoursOn(schedule, '2027-03-01')).toBe(SATURDAY_CLOSED);
  });

  it('hoursOn ordena las versiones aunque lleguen desordenadas', () => {
    const schedule = [
      { effectiveFrom: '2026-12-20', hours: SATURDAY_CLOSED },
      { effectiveFrom: '2000-01-01', hours: DEFAULT_BUSINESS_HOURS },
    ];

    expect(hoursOn(schedule, '2026-12-19')).toBe(DEFAULT_BUSINESS_HOURS);
    expect(hoursOn(schedule, '2026-12-21')).toBe(SATURDAY_CLOSED);
  });

  it('hoursOn usa la versión más antigua para una fecha anterior a todas', () => {
    const schedule = [{ effectiveFrom: '2026-12-20', hours: SATURDAY_CLOSED }];

    expect(hoursOn(schedule, '2026-01-01')).toBe(SATURDAY_CLOSED);
  });

  it('hoursOn sin versiones cae en el horario actual del gimnasio', () => {
    expect(hoursOn([], '2026-12-20')).toEqual(DEFAULT_BUSINESS_HOURS);
  });

  it('acepta un horario semanal completo y correcto', () => {
    expect(weeklyHoursProblem(DEFAULT_BUSINESS_HOURS)).toBeNull();
    expect(weeklyHoursProblem(SATURDAY_CLOSED)).toBeNull();
  });

  it('rechaza un horario al que le falta un día o lo repite', () => {
    expect(weeklyHoursProblem(DEFAULT_BUSINESS_HOURS.slice(0, 6))).toBe('Faltan días en el horario');
    const repeated = DEFAULT_BUSINESS_HOURS.map(day => (day.weekday === 0 ? { ...DEFAULT_BUSINESS_HOURS[1] } : { ...day }));
    expect(weeklyHoursProblem(repeated)).toBe('Faltan días en el horario');
  });

  it('pide apertura y último inicio en un día abierto', () => {
    const missing = DEFAULT_BUSINESS_HOURS.map(day => (day.weekday === 2 ? { ...day, lastStartAt: null } : { ...day }));
    expect(weeklyHoursProblem(missing)).toBe('Martes: indica la hora de apertura y la del último inicio');
  });

  it('rechaza una apertura después del último inicio', () => {
    const inverted = DEFAULT_BUSINESS_HOURS.map(day =>
      day.weekday === 3 ? { ...day, opensAt: '20:00', lastStartAt: '06:00' } : { ...day },
    );
    expect(weeklyHoursProblem(inverted)).toBe('Miércoles: la apertura debe ser antes o igual al último inicio');
  });

  it('solo acepta horas en punto o y media', () => {
    const quarter = DEFAULT_BUSINESS_HOURS.map(day => (day.weekday === 1 ? { ...day, opensAt: '06:15' } : { ...day }));
    expect(weeklyHoursProblem(quarter)).toBe('Lunes: usa horas en punto o y media');
  });
});
