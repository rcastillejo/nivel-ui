import { describe, it, expect } from 'vitest';
import { parseISO } from 'date-fns';
import { Booking, Program } from '@/core/types';
import { BookingPlanRequiredError } from '@/core/types/errors';
import { checkPlanForDate, currentOrNextFreeze, effectiveStatus, freezeAt, freezeDaysLeft, freezeError, freezeExtensionDays, frozenDaysUsed, pickPlanForBooking, planToday, statusOnDate } from '@/core/utils/planEligibility';

// Misma regla que las funciones SQL de la migración 20261213000000_programs_require_plan
const TODAY = '2026-12-12';

function plan(overrides: Partial<Program> = {}): Program {
  return {
    id: 'p1',
    name: 'Plan',
    description: '',
    trainerId: 't1',
    clientIds: ['c1'],
    startDate: null,
    endDate: null,
    totalSessions: 12,
    usedSessions: 0,
    status: 'pending',
    planType: 'monthly',
    durationMonths: 1,
    durationDays: null,
    autoDates: true,
    ...overrides,
  };
}

function fixed(start: string, end: string, overrides: Partial<Program> = {}): Program {
  return plan({
    status: 'active',
    startDate: parseISO(start),
    endDate: parseISO(end),
    planType: 'custom',
    durationMonths: null,
    durationDays: null,
    autoDates: false,
    ...overrides,
  });
}

function booking(day: string, overrides: Partial<Booking> = {}): Booking {
  return {
    id: `b-${day}`,
    clientId: 'c1',
    trainerId: 't1',
    trainerName: 'Entrenador Test',
    date: parseISO(day),
    time: '10:00',
    duration: 60,
    zone: 'gym',
    status: 'confirmed',
    // 10:00 en Lima
    startsAt: new Date(`${day}T15:00:00.000Z`),
    clientTimezone: 'America/Lima',
    programId: 'p1',
    ...overrides,
  };
}

describe('checkPlanForDate', () => {
  it('con fechas fijas acepta del inicio al fin, ambos incluidos', () => {
    const p = fixed('2026-12-12', '2027-01-10');
    expect(checkPlanForDate(p, [], '2026-12-12', TODAY)).toEqual({ ok: true });
    expect(checkPlanForDate(p, [], '2027-01-10', TODAY)).toEqual({ ok: true });
  });

  it('fuera del periodo fijo devuelve out_of_range con el periodo', () => {
    const p = fixed('2026-12-12', '2027-01-10');
    expect(checkPlanForDate(p, [], '2027-01-11', TODAY)).toEqual({
      ok: false,
      reason: 'out_of_range',
      window: { start: '2026-12-12', end: '2027-01-10' },
    });
  });

  it('sin sesiones libres devuelve no_sessions', () => {
    const p = fixed('2026-12-12', '2027-01-10', { totalSessions: 4, usedSessions: 4 });
    expect(checkPlanForDate(p, [], '2026-12-15', TODAY)).toEqual({ ok: false, reason: 'no_sessions' });
  });

  it('con inicio por ocurrir el periodo empieza en la cita más temprana y todas deben caber', () => {
    const p = plan({ planType: 'custom', durationMonths: null, durationDays: 20, status: 'active',
      startDate: parseISO('2026-12-17'), endDate: parseISO('2027-01-05'), usedSessions: 2 });
    const bookings = [booking('2026-12-17'), booking('2027-01-01')];

    expect(checkPlanForDate(p, bookings, '2026-12-13', TODAY)).toEqual({ ok: true });
    expect(checkPlanForDate(p, bookings, '2026-12-12', TODAY)).toEqual({
      ok: false,
      reason: 'out_of_range',
      window: { start: '2026-12-12', end: '2026-12-31' },
    });
  });

  it('al reprogramar no cuenta la cita que se mueve', () => {
    const p = plan({ status: 'active', startDate: parseISO('2026-12-14'), endDate: parseISO('2027-01-13'), usedSessions: 1 });
    const moving = booking('2026-12-14');
    expect(checkPlanForDate(p, [moving], '2027-02-01', TODAY, moving.id)).toEqual({ ok: true });
  });

  it('ignora citas canceladas o de otros planes', () => {
    const p = plan({ planType: 'custom', durationMonths: null, durationDays: 10, status: 'active',
      startDate: parseISO('2026-12-20'), endDate: parseISO('2026-12-29'), usedSessions: 1 });
    const bookings = [
      booking('2026-12-20'),
      booking('2026-12-14', { id: 'x1', status: 'cancelled' }),
      booking('2026-12-13', { id: 'x2', programId: 'other' }),
    ];
    expect(checkPlanForDate(p, bookings, '2026-12-22', TODAY)).toEqual({ ok: true });
  });
});

describe('effectiveStatus', () => {
  it('un plan activo vence al pasar su fin', () => {
    expect(effectiveStatus(fixed('2026-11-01', '2026-12-11'), [], TODAY)).toBe('expired');
    expect(effectiveStatus(fixed('2026-11-12', '2026-12-12'), [], TODAY)).toBe('active');
  });

  it('vence al agotar sesiones solo si no le quedan citas desde hoy', () => {
    const p = fixed('2026-12-01', '2026-12-31', { totalSessions: 2, usedSessions: 2 });
    expect(effectiveStatus(p, [booking('2026-12-12')], TODAY)).toBe('active');
    expect(effectiveStatus(p, [booking('2026-12-11')], TODAY)).toBe('expired');
  });

  it('no cambia los planes que no están activos', () => {
    expect(effectiveStatus(plan(), [], TODAY)).toBe('pending');
    expect(effectiveStatus(fixed('2026-11-01', '2026-11-30', { status: 'inactive' }), [], TODAY)).toBe('inactive');
  });
});

describe('pickPlanForBooking', () => {
  it('sin bloqueo usa el plan vigente aunque la fecha quede fuera, como hasta hoy', () => {
    const p = fixed('2026-12-12', '2026-12-20');
    expect(pickPlanForBooking([p], [], 'c1', '2027-01-15', TODAY, false)).toBe('p1');
  });

  it('sin bloqueo, si el vigente no sirve para la fecha usa el siguiente (hito 3)', () => {
    const current = fixed('2026-12-12', '2026-12-20');
    const next = plan({ id: 'p2' });
    expect(pickPlanForBooking([current, next], [], 'c1', '2026-12-15', TODAY, false)).toBe('p1');
    expect(pickPlanForBooking([current, next], [], 'c1', '2027-01-15', TODAY, false)).toBe('p2');
  });

  it('sin bloqueo, un vigente sin sesiones pasa al siguiente (hito 3)', () => {
    const current = fixed('2026-12-12', '2026-12-20', { totalSessions: 1, usedSessions: 1 });
    const next = plan({ id: 'p2' });
    expect(pickPlanForBooking([current, next], [booking('2026-12-14')], 'c1', '2026-12-15', TODAY, false)).toBe('p2');
  });

  it('sin bloqueo y sin sesiones reserva sin plan', () => {
    const p = fixed('2026-12-12', '2026-12-20', { totalSessions: 1, usedSessions: 1 });
    expect(pickPlanForBooking([p], [booking('2026-12-14')], 'c1', '2026-12-15', TODAY, false)).toBeNull();
  });

  it('sin bloqueo un plan vencido no descuenta', () => {
    const p = fixed('2026-11-01', '2026-12-11');
    expect(pickPlanForBooking([p], [], 'c1', '2026-12-15', TODAY, false)).toBeNull();
  });

  it('prefiere el vigente; si la fecha no le cabe usa el pendiente', () => {
    const current = fixed('2026-12-12', '2026-12-20');
    const next = plan({ id: 'p2' });
    expect(pickPlanForBooking([next, current], [], 'c1', '2026-12-15', TODAY, true)).toBe('p1');
    expect(pickPlanForBooking([next, current], [], 'c1', '2026-12-25', TODAY, true)).toBe('p2');
  });

  it('solo considera los planes del cliente', () => {
    const other = fixed('2026-12-12', '2026-12-20', { clientIds: ['c9'] });
    expect(() => pickPlanForBooking([other], [], 'c1', '2026-12-15', TODAY, true)).toThrow(BookingPlanRequiredError);
  });

  it('con bloqueo y sin plan falla con no_plan', () => {
    const inactive = fixed('2026-12-01', '2026-12-31', { status: 'inactive' });
    const error = catchError(() => pickPlanForBooking([inactive], [], 'c1', '2026-12-15', TODAY, true));
    expect(error.reason).toBe('no_plan');
    expect(error.message).toBe('Necesitas un plan vigente para reservar. Consulta con tu entrenador.');
  });

  it('con bloqueo y el plan agotado falla con no_sessions', () => {
    const used = fixed('2026-12-01', '2026-12-31', { totalSessions: 2, usedSessions: 2 });
    const error = catchError(() => pickPlanForBooking([used], [], 'c1', '2026-12-15', TODAY, true));
    expect(error.reason).toBe('no_sessions');
    expect(error.message).toBe('Ya usaste todas las sesiones de tu plan. Consulta con tu entrenador para renovarlo.');
  });

  it('con bloqueo y la fecha fuera del periodo falla con out_of_range y las fechas del plan', () => {
    const p = fixed('2026-12-12', '2027-01-10');
    const error = catchError(() => pickPlanForBooking([p], [], 'c1', '2027-01-11', TODAY, true));
    expect(error.reason).toBe('out_of_range');
    expect(error.window).toEqual({ start: '2026-12-12', end: '2027-01-10' });
    expect(error.message).toBe('Tu plan está vigente del 12 dic 2026 al 10 ene 2027. Elige una fecha dentro de ese periodo.');
  });
});

describe('freezing (hito 4)', () => {
  // Congelado del 12 al 14 de diciembre; el fin ya incluye los 3 días
  const frozen = (overrides: Partial<Program> = {}): Program =>
    fixed('2026-12-01', '2027-01-03', {
      status: 'frozen',
      freezeDaysAllowed: 7,
      freezes: [{ start: '2026-12-12', end: '2026-12-14' }],
      ...overrides,
    });

  it('freezeAt devuelve el periodo que contiene el día, o nada', () => {
    expect(freezeAt(frozen(), '2026-12-14')).toEqual({ start: '2026-12-12', end: '2026-12-14' });
    expect(freezeAt(frozen(), '2026-12-15')).toBeUndefined();
    expect(freezeAt(fixed('2026-12-01', '2026-12-31'), '2026-12-12')).toBeUndefined();
  });

  it('un día congelado no es usable y devuelve el periodo', () => {
    expect(checkPlanForDate(frozen(), [], '2026-12-13', TODAY)).toEqual({
      ok: false,
      reason: 'frozen',
      window: { start: '2026-12-12', end: '2026-12-14' },
    });
  });

  it('fuera del periodo el plan congelado se usa como vigente', () => {
    expect(checkPlanForDate(frozen(), [], '2026-12-15', TODAY)).toEqual({ ok: true });
  });

  it('el estado sigue al periodo: congelado dentro, vigente fuera', () => {
    expect(effectiveStatus(frozen({ status: 'active' }), [], TODAY)).toBe('frozen');
    expect(effectiveStatus(frozen(), [], '2026-12-15')).toBe('active');
    expect(statusOnDate(frozen({ status: 'active' }), TODAY)).toBe('frozen');
    expect(statusOnDate(frozen(), '2026-12-15')).toBe('active');
  });

  it('no vence mientras está congelado aunque agotó sus sesiones', () => {
    expect(effectiveStatus(frozen({ totalSessions: 2, usedSessions: 2 }), [], TODAY)).toBe('frozen');
  });

  it('reservar en un día congelado falla con o sin bloqueo y no pasa al plan siguiente', () => {
    const next = plan({ id: 'p2' });
    for (const requirePlan of [true, false]) {
      const error = catchError(() => pickPlanForBooking([frozen(), next], [], 'c1', '2026-12-13', TODAY, requirePlan));
      expect(error.reason).toBe('frozen');
      expect(error.window).toEqual({ start: '2026-12-12', end: '2026-12-14' });
      expect(error.message).toBe(
        'Tu plan está congelado del 12 dic 2026 al 14 dic 2026. Elige una fecha fuera de ese periodo.'
      );
    }
  });

  it('fuera del periodo reserva con el plan congelado antes que con el pendiente', () => {
    const next = plan({ id: 'p2' });
    expect(pickPlanForBooking([next, frozen()], [], 'c1', '2026-12-16', TODAY, true)).toBe('p1');
    expect(pickPlanForBooking([next, frozen()], [], 'c1', '2026-12-16', TODAY, false)).toBe('p1');
  });
});

function catchError(fn: () => unknown): BookingPlanRequiredError {
  try {
    fn();
  } catch (error) {
    if (error instanceof BookingPlanRequiredError) return error;
    throw error;
  }
  throw new Error('no falló');
}

describe('statusOnDate y planToday', () => {
  const base = {
    id: 'p', name: 'p', description: '', trainerId: 't', clientIds: ['c'],
    startDate: new Date(2026, 10, 1), totalSessions: 12, usedSessions: 12,
  };

  it('un plan vigente vence el día después de su fin; agotar sesiones no lo vence aquí', () => {
    expect(statusOnDate({ ...base, status: 'active', endDate: new Date(2026, 11, 11) }, '2026-12-12')).toBe('expired');
    expect(statusOnDate({ ...base, status: 'active', endDate: new Date(2026, 11, 12) }, '2026-12-12')).toBe('active');
  });

  it('los demás estados no cambian', () => {
    expect(statusOnDate({ ...base, status: 'pending', endDate: null }, '2026-12-12')).toBe('pending');
    expect(statusOnDate({ ...base, status: 'inactive', endDate: new Date(2026, 0, 1) }, '2026-12-12')).toBe('inactive');
    expect(statusOnDate({ ...base, status: 'active', endDate: null }, '2026-12-12')).toBe('active');
  });

  it('el día de hoy es el de Lima', () => {
    expect(planToday(new Date('2026-12-13T02:00:00Z'))).toBe('2026-12-12');
    expect(planToday(new Date('2026-12-13T05:00:00Z'))).toBe('2026-12-13');
  });
});

describe('periodo congelado a mostrar (hito 4, pantallas)', () => {
  const withFreezes = (freezes: { start: string; end: string }[]): Program =>
    fixed('2026-12-01', '2027-01-10', { status: 'active', freezeDaysAllowed: 10, freezes });

  it('devuelve el periodo que incluye hoy', () => {
    expect(currentOrNextFreeze(withFreezes([{ start: '2026-12-10', end: '2026-12-14' }]), TODAY)).toEqual({
      start: '2026-12-10',
      end: '2026-12-14',
    });
  });

  it('si no hay uno vigente, devuelve el próximo', () => {
    const plan = withFreezes([
      { start: '2026-12-02', end: '2026-12-04' },
      { start: '2026-12-20', end: '2026-12-22' },
    ]);
    expect(currentOrNextFreeze(plan, TODAY)).toEqual({ start: '2026-12-20', end: '2026-12-22' });
  });

  it('sin periodos o con todos ya pasados, no devuelve nada', () => {
    expect(currentOrNextFreeze(withFreezes([]), TODAY)).toBeUndefined();
    expect(currentOrNextFreeze(withFreezes([{ start: '2026-12-02', end: '2026-12-04' }]), TODAY)).toBeUndefined();
    expect(currentOrNextFreeze(fixed('2026-12-01', '2026-12-31'), TODAY)).toBeUndefined();
  });
});

describe('pickPlanForBooking: plan dúo solo en el gym (hito 5)', () => {
  const duo = (overrides: Partial<Program> = {}) => plan({ isDuo: true, companionName: 'Ana', ...overrides });

  it('en el gym el plan dúo cubre la reserva', () => {
    expect(pickPlanForBooking([duo()], [], 'c1', '2026-12-15', TODAY, true, 'gym')).toBe('p1');
  });

  it('sin zona se entiende el gym, como en la base', () => {
    expect(pickPlanForBooking([duo()], [], 'c1', '2026-12-15', TODAY, true)).toBe('p1');
  });

  it('con bloqueo, en el gabinete un plan dúo falla con gym_only', () => {
    const error = (() => {
      try {
        pickPlanForBooking([duo()], [], 'c1', '2026-12-15', TODAY, true, 'gabinete');
      } catch (e) {
        return e;
      }
    })();
    expect(error).toBeInstanceOf(BookingPlanRequiredError);
    expect((error as BookingPlanRequiredError).reason).toBe('gym_only');
    expect((error as Error).message).toBe('Tu plan dúo es solo para entrenamientos en el gym.');
  });

  it('sin bloqueo, en el gabinete la reserva queda sin plan', () => {
    expect(pickPlanForBooking([duo()], [], 'c1', '2026-12-15', TODAY, false, 'gabinete')).toBeNull();
  });

  it('en el gabinete usa el plan personal del cliente aunque tenga también un dúo', () => {
    const personal = plan({ id: 'p2' });
    expect(pickPlanForBooking([duo(), personal], [], 'c1', '2026-12-15', TODAY, true, 'gabinete')).toBe('p2');
  });

  it('un día congelado del plan dúo no bloquea el gabinete: falla por gym_only', () => {
    const frozenDuo = duo({ status: 'active', startDate: parseISO('2026-12-01'), endDate: parseISO('2026-12-31'), freezes: [{ start: '2026-12-14', end: '2026-12-16' }] });
    expect(() => pickPlanForBooking([frozenDuo], [], 'c1', '2026-12-15', TODAY, true, 'gabinete'))
      .toThrow(expect.objectContaining({ reason: 'gym_only' }));
  });
});

describe('fecha de inicio manual (hito 10)', () => {
  const manual = (start: string, end: string, overrides: Partial<Program> = {}) =>
    fixed(start, end, { status: 'pending', planType: 'monthly', durationMonths: 1, ...overrides });

  it('un plan pendiente con inicio manual que ya llegó está vigente', () => {
    expect(statusOnDate(manual('2026-12-12', '2027-01-10'), TODAY)).toBe('active');
    expect(effectiveStatus(manual('2026-12-01', '2026-12-30'), [], TODAY)).toBe('active');
  });

  it('sigue pendiente mientras su inicio no llega', () => {
    expect(statusOnDate(manual('2026-12-13', '2027-01-11'), TODAY)).toBe('pending');
  });

  it('vence si su fin ya pasó', () => {
    expect(statusOnDate(manual('2026-11-01', '2026-11-30'), TODAY)).toBe('expired');
  });

  it('un pendiente sin fecha manual no cambia', () => {
    expect(statusOnDate(plan({ startDate: parseISO('2026-12-01'), endDate: parseISO('2026-12-30') }), TODAY)).toBe('pending');
  });

  it('se puede congelar en cuanto empieza, aunque la base aún lo tenga pendiente', () => {
    expect(freezeError(manual('2026-12-10', '2027-01-08', { freezeDaysAllowed: 7, freezes: [] }), TODAY, 3, TODAY)).toBeNull();
    expect(freezeError(manual('2026-12-20', '2027-01-18', { freezeDaysAllowed: 7, freezes: [] }), '2026-12-21', 3, TODAY)).toBe('not_started');
  });
});

describe('extensión de freezing por el entrenador (hito 11)', () => {
  // Mensual con 7 días incluidos; misma regla que freeze_program de la migración 20261219000000
  const monthly = (overrides: Partial<Program> = {}): Program =>
    fixed('2026-12-01', '2026-12-30', { freezeDaysAllowed: 7, freezes: [], ...overrides });
  const NOTE = { note: 'Indicación médica' };

  it('los días de extensión no gastan los días incluidos', () => {
    const plan = monthly({ freezes: [{ start: '2026-12-13', end: '2027-01-01', extensionDays: 13, note: 'Viaje' }] });
    expect(frozenDaysUsed(plan)).toBe(7);
    expect(freezeDaysLeft(plan)).toBe(0);
    const partial = monthly({ freezes: [{ start: '2026-12-13', end: '2026-12-15' }] });
    expect(frozenDaysUsed(partial)).toBe(3);
    expect(freezeDaysLeft(partial)).toBe(4);
  });

  it('freezeExtensionDays dice cuántos días pasan de los incluidos', () => {
    expect(freezeExtensionDays(monthly(), 5)).toBe(0);
    expect(freezeExtensionDays(monthly(), 7)).toBe(0);
    expect(freezeExtensionDays(monthly(), 20)).toBe(13);
    expect(freezeExtensionDays(monthly({ freezeDaysAllowed: 0 }), 4)).toBe(4);
  });

  it('sin extensión, pasar de los días incluidos sigue fallando', () => {
    expect(freezeError(monthly(), TODAY, 20, TODAY)).toBe('too_many_days');
  });

  it('con extensión aprobada y nota, se puede pasar de los días incluidos', () => {
    expect(freezeError(monthly(), TODAY, 20, TODAY, NOTE)).toBeNull();
  });

  it('la extensión pide una nota de 1 a 200 caracteres', () => {
    expect(freezeError(monthly(), TODAY, 20, TODAY, { note: '   ' })).toBe('note_required');
    expect(freezeError(monthly(), TODAY, 20, TODAY, { note: 'x'.repeat(201) })).toBe('note_required');
    expect(freezeError(monthly(), TODAY, 20, TODAY, { note: ` ${'x'.repeat(200)} ` })).toBeNull();
  });

  it('dentro de los días incluidos la nota no hace falta', () => {
    expect(freezeError(monthly(), TODAY, 5, TODAY, { note: '' })).toBeNull();
  });

  it('un plan sin días incluidos solo se congela con extensión', () => {
    const none = monthly({ freezeDaysAllowed: 0 });
    expect(freezeError(none, TODAY, 3, TODAY)).toBe('no_freeze_days');
    expect(freezeError(none, TODAY, 3, TODAY, NOTE)).toBeNull();
  });

  it('las demás reglas siguen igual con extensión', () => {
    expect(freezeError(monthly(), '2026-12-11', 20, TODAY, NOTE)).toBe('start_in_past');
    expect(freezeError(monthly(), '2026-12-31', 20, TODAY, NOTE)).toBe('start_after_end');
    const taken = monthly({ freezes: [{ start: '2026-12-20', end: '2026-12-22' }] });
    expect(freezeError(taken, TODAY, 20, TODAY, NOTE)).toBe('overlap');
    expect(freezeError(monthly(), TODAY, 0, TODAY, NOTE)).toBe('too_many_days');
  });
});
