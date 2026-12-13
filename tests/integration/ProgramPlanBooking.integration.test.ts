/**
 * Integración: planes por catálogo al reservar, cancelar y reprogramar en modo local.
 *
 * LocalBookingCommands → BookingCommandsModel → LocalStorageDataService real (sin mocks),
 * con la misma regla que las funciones SQL book_with_program, cancel_booking_with_program
 * y recompute_program_dates (migración 20261212100000):
 * - el plan empieza el día de la primera sesión reservada y vence según su duración;
 * - sin plan o sin sesiones la reserva queda sin programa;
 * - un plan vigente se usa antes que uno pendiente;
 * - cancelar devuelve la sesión y, si era la única, el plan vuelve a "pendiente".
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { addDays, format } from 'date-fns';
import { LocalStorageDataService } from '@/core/repositories/localStorage';
import { BookingModel } from '@/core/models/BookingModel';
import { ProgramModel } from '@/core/models/ProgramModel';
import { BookingCommandsModel } from '@/core/models/BookingCommandsModel';
import { LocalBookingCommands } from '@/core/services/LocalBookingCommands';
import { Program, ZoneType } from '@/core/types';
import { programEndDate } from '@/core/utils/planDates';

const CLIENT = 'client-plan';
const timeZone = 'America/Lima';

// n-ésimo día laborable a partir de mañana (los entrenadores no atienden fines de semana)
function weekday(n: number): string {
  let d = new Date();
  let found = 0;
  while (found < n) {
    d = addDays(d, 1);
    if (d.getDay() !== 0 && d.getDay() !== 6) found++;
  }
  return format(d, 'yyyy-MM-dd');
}

const ymd = (date: Date | null): string | null => (date ? format(date, 'yyyy-MM-dd') : null);
const today = (): Date => new Date(new Date().setHours(0, 0, 0, 0));

let service: LocalStorageDataService;
let commands: LocalBookingCommands;

const book = (date: string, time = '09:00') =>
  commands.create({ trainerId: 'trainer1', date, time, zone: 'gym' as ZoneType, timeZone });

const plan = async (id: string): Promise<Program> => (await service.programs.getById(id))!;

const createPlan = (overrides: Partial<Omit<Program, 'id'>> = {}) =>
  service.programs.create({
    name: 'Mensual · 12 sesiones',
    description: '',
    trainerId: 'trainer1',
    clientIds: [CLIENT],
    startDate: null,
    endDate: null,
    totalSessions: 12,
    usedSessions: 0,
    status: 'pending',
    planType: 'monthly',
    durationMonths: 1,
    durationDays: null,
    freezeDaysAllowed: 7,
    purchasedAt: new Date(),
    autoDates: true,
    ...overrides,
  });

const fixedDates = {
  status: 'active' as const,
  planType: 'custom' as const,
  durationMonths: null,
  durationDays: null,
  autoDates: false,
  startDate: new Date(2026, 0, 1),
  endDate: new Date(2099, 0, 1),
};

beforeEach(async () => {
  localStorage.clear();
  service = new LocalStorageDataService();
  await service.initialize();
  const commandsModel = new BookingCommandsModel(new BookingModel(service), new ProgramModel(service));
  commands = new LocalBookingCommands(commandsModel, () => CLIENT);
});

describe('Planes por catálogo en modo local', () => {
  it('la primera reserva activa el plan pendiente: empieza ese día y vence al cumplir el mes', async () => {
    const pending = await createPlan();
    const day = weekday(2);

    const booking = await book(day);

    const p = await plan(pending.id);
    expect(booking.programId).toBe(pending.id);
    expect(p.status).toBe('active');
    expect(ymd(p.startDate)).toBe(day);
    expect(ymd(p.endDate)).toBe(programEndDate(day, 'monthly', 1, null));
    expect(p.usedSessions).toBe(1);
  });

  it('un plan registrado desde el formulario por catálogo queda pendiente y la primera reserva lo activa', async () => {
    const registered = await new ProgramModel(service).createProgram({
      trainerId: 'trainer1',
      clientIds: [CLIENT],
      planType: 'quarterly',
      totalSessions: 16
    });
    expect(registered).toMatchObject({ status: 'pending', startDate: null, endDate: null });
    const day = weekday(2);

    await book(day);

    const p = await plan(registered.id);
    expect(p.status).toBe('active');
    expect(ymd(p.startDate)).toBe(day);
    expect(ymd(p.endDate)).toBe(programEndDate(day, 'quarterly', 3, null));
    expect(p.usedSessions).toBe(1);
  });

  it('si luego reserva un día anterior, el inicio se adelanta a esa sesión', async () => {
    const pending = await createPlan();
    await book(weekday(3));

    await book(weekday(1));

    expect(ymd((await plan(pending.id)).startDate)).toBe(weekday(1));
    expect((await plan(pending.id)).usedSessions).toBe(2);
  });

  it('sin plan la reserva se guarda sin programa', async () => {
    const booking = await book(weekday(1));

    expect(booking.programId ?? null).toBeNull();
    expect((await service.bookings.getById(booking.id))?.programId ?? null).toBeNull();
  });

  it('un plan sin sesiones disponibles no se toca', async () => {
    const full = await createPlan({ usedSessions: 12 });

    const booking = await book(weekday(1));

    expect(booking.programId ?? null).toBeNull();
    expect(await plan(full.id)).toMatchObject({ usedSessions: 12, status: 'pending', startDate: null });
  });

  it('usa el plan vigente antes que el pendiente', async () => {
    const pending = await createPlan();
    const active = await createPlan({ ...fixedDates, name: 'Vigente', usedSessions: 3 });

    const booking = await book(weekday(1));

    expect(booking.programId).toBe(active.id);
    expect((await plan(active.id)).usedSessions).toBe(4);
    expect(await plan(pending.id)).toMatchObject({ usedSessions: 0, status: 'pending' });
  });

  it('cancelar la única sesión la devuelve y el plan vuelve a "pendiente" sin fechas', async () => {
    const pending = await createPlan();
    const booking = await book(weekday(2));

    await commands.cancel(booking.id);

    expect(await plan(pending.id)).toMatchObject({ usedSessions: 0, status: 'pending', startDate: null, endDate: null });
  });

  it('cancelar la primera sesión mueve el inicio a la siguiente reservada', async () => {
    const pending = await createPlan();
    const first = await book(weekday(1));
    await book(weekday(3));

    await commands.cancel(first.id);

    const p = await plan(pending.id);
    expect(ymd(p.startDate)).toBe(weekday(3));
    expect(p.usedSessions).toBe(1);
  });

  it('reprogramar la primera sesión recalcula el inicio y el vencimiento', async () => {
    const pending = await createPlan();
    const booking = await book(weekday(1));

    await commands.reschedule({ bookingId: booking.id, trainerId: 'trainer1', date: weekday(4), time: '10:00', zone: 'gym', timeZone });

    const p = await plan(pending.id);
    expect(ymd(p.startDate)).toBe(weekday(4));
    expect(ymd(p.endDate)).toBe(programEndDate(weekday(4), 'monthly', 1, null));
    expect(p.usedSessions).toBe(1);
  });

  it('un plan con fechas fijas conserva sus fechas', async () => {
    const fixed = await createPlan(fixedDates);

    const booking = await book(weekday(1));
    await commands.cancel(booking.id);

    expect(await plan(fixed.id)).toMatchObject({ startDate: fixedDates.startDate, endDate: fixedDates.endDate, status: 'active' });
  });

  it('un plan que ya empezó conserva su inicio aunque se cancele una sesión futura', async () => {
    const started = await createPlan({
      status: 'active',
      startDate: addDays(today(), -3),
      endDate: addDays(today(), 27),
      usedSessions: 2,
    });
    const booking = await book(weekday(1));

    await commands.cancel(booking.id);

    const p = await plan(started.id);
    expect(ymd(p.startDate)).toBe(ymd(addDays(today(), -3)));
    expect(p).toMatchObject({ status: 'active', usedSessions: 2 });
  });

  it('cancelar con el plan ya vencido igual devuelve la sesión', async () => {
    const expiring = await createPlan({ ...fixedDates, usedSessions: 5 });
    const booking = await book(weekday(1));
    await service.programs.save({ ...(await plan(expiring.id)), status: 'expired' });

    await commands.cancel(booking.id);

    expect((await plan(expiring.id)).usedSessions).toBe(5);
  });
});

/**
 * Hito 2: con el bloqueo activo (requirePlan) solo se reserva y reprograma con un plan usable,
 * misma regla que book_with_program y reschedule_booking_with_program
 * (migración 20261213000000). Con el bloqueo apagado el plan vencido ya no descuenta.
 */
describe('Reservar solo con plan vigente en modo local', () => {
  let strict: LocalBookingCommands;

  beforeEach(() => {
    const strictModel = new BookingCommandsModel(new BookingModel(service), new ProgramModel(service), { requirePlan: true });
    strict = new LocalBookingCommands(strictModel, () => CLIENT);
  });

  const bookStrict = (date: string, time = '09:00') =>
    strict.create({ trainerId: 'trainer1', date, time, zone: 'gym' as ZoneType, timeZone });

  it('sin plan no se reserva y el cliente recibe el motivo', async () => {
    await expect(bookStrict(weekday(1))).rejects.toThrow('Necesitas un plan vigente para reservar. Consulta con tu entrenador.');
    expect(await service.bookings.getByClient(CLIENT)).toHaveLength(0);
  });

  it('con un plan pendiente se reserva y el plan se activa', async () => {
    const pending = await createPlan();

    const booking = await bookStrict(weekday(1));

    expect(booking.programId).toBe(pending.id);
    expect((await plan(pending.id)).status).toBe('active');
  });

  it('sin sesiones libres no se reserva', async () => {
    await createPlan({ ...fixedDates, totalSessions: 2, usedSessions: 1 });
    await bookStrict(weekday(1));

    await expect(bookStrict(weekday(2))).rejects.toThrow('Ya usaste todas las sesiones de tu plan');
  });

  it('fuera de las fechas del plan no se reserva ni se reprograma', async () => {
    const end = weekday(3);
    const fixed = await createPlan({ ...fixedDates, startDate: today(), endDate: new Date(`${end}T00:00:00`) });
    const booking = await bookStrict(weekday(1));
    expect(booking.programId).toBe(fixed.id);

    await expect(bookStrict(weekday(4))).rejects.toThrow('Elige una fecha dentro de ese periodo');
    await expect(
      strict.reschedule({ bookingId: booking.id, trainerId: 'trainer1', date: weekday(4), time: '09:00', zone: 'gym', timeZone })
    ).rejects.toThrow('Elige una fecha dentro de ese periodo');

    const moved = await strict.reschedule({ bookingId: booking.id, trainerId: 'trainer1', date: weekday(2), time: '09:00', zone: 'gym', timeZone });
    expect(format(moved.date, 'yyyy-MM-dd')).toBe(weekday(2));
    expect((await plan(fixed.id)).usedSessions).toBe(1);
  });

  it('sin el bloqueo, un plan que pasó su fin vence y la reserva queda sin plan', async () => {
    // Dos días atrás: el reloj de la máquina puede ir un día por delante de Lima, que decide el vencimiento
    const old = await createPlan({ ...fixedDates, startDate: addDays(today(), -40), endDate: addDays(today(), -2) });

    const booking = await book(weekday(1));

    expect(booking.programId).toBeNull();
    expect(await plan(old.id)).toMatchObject({ status: 'expired', usedSessions: 0 });
  });

  it('cancelar la última sesión de un plan agotado lo vuelve a vigente', async () => {
    const fixed = await createPlan({ ...fixedDates, totalSessions: 1 });
    const booking = await bookStrict(weekday(1));
    await service.programs.save({ ...(await plan(fixed.id)), status: 'expired' });

    await strict.cancel(booking.id);

    expect(await plan(fixed.id)).toMatchObject({ status: 'active', usedSessions: 0 });
  });
});

describe('Cambio de plan al terminar en modo local (hito 3)', () => {
  it('sin el bloqueo, con el plan actual sin sesiones la reserva usa el siguiente', async () => {
    const current = await createPlan({ ...fixedDates, totalSessions: 1 });
    await book(weekday(1));
    const next = await createPlan();

    const booking = await book(weekday(2));

    expect(booking.programId).toBe(next.id);
    expect(await plan(next.id)).toMatchObject({ status: 'active', usedSessions: 1 });
    expect(await plan(current.id)).toMatchObject({ usedSessions: 1 });
  });

  it('el plan siguiente registrado por el entrenador se usa al reservar después del fin del actual', async () => {
    const model = new ProgramModel(service);
    const current = await createPlan({ ...fixedDates, startDate: addDays(today(), -5), endDate: addDays(today(), 3) });
    const next = await model.renewProgram(current.id, { planType: 'monthly', totalSessions: 8 });
    expect(next).toMatchObject({ status: 'pending', previousProgramId: current.id });

    const booking = await book(weekday(10));

    expect(booking.programId).toBe(next.id);
  });

  it('cancelar una cita de un plan terminado antes de tiempo no lo revive', async () => {
    const model = new ProgramModel(service);
    const current = await createPlan({ ...fixedDates, totalSessions: 2 });
    const first = await book(weekday(1));
    await book(weekday(2));
    await model.endProgramEarly(current.id);

    await commands.cancel(first.id);

    expect(await plan(current.id)).toMatchObject({ status: 'expired', usedSessions: 1 });
    expect((await plan(current.id)).endedEarlyOn).toBeInstanceOf(Date);
  });
});

describe('Freezing en modo local (hito 4)', () => {
  // Plan que ya empezó (el inicio quedó en el pasado) y aún no vence
  const started = () =>
    createPlan({ ...fixedDates, freezeDaysAllowed: 7, startDate: addDays(today(), -5), endDate: addDays(today(), 25) });

  it('congelar extiende el fin, cancela las citas del periodo y devuelve sus sesiones', async () => {
    const model = new ProgramModel(service);
    const current = await started();
    const inside = await book(weekday(4));
    const outside = await book(weekday(12));
    const before = await plan(current.id);

    const { program, cancelled } = await model.freezeProgram(current.id, weekday(3), 5);

    expect(cancelled).toBe(1);
    expect(program).toMatchObject({ usedSessions: 1, freezes: [{ start: weekday(3), end: format(addDays(new Date(`${weekday(3)}T12:00:00`), 4), 'yyyy-MM-dd') }] });
    expect(ymd(program.endDate)).toBe(format(addDays(before.endDate!, 5), 'yyyy-MM-dd'));
    expect(await plan(current.id)).toEqual(program);
    expect((await service.bookings.getById(inside.id))?.status).toBe('cancelled');
    expect((await service.bookings.getById(outside.id))?.status).toBe('confirmed');
  });

  it('no se reserva en un día congelado; después del periodo sí, con el mismo plan', async () => {
    const model = new ProgramModel(service);
    const current = await started();
    await model.freezeProgram(current.id, weekday(3), 3);
    const next = await createPlan();

    await expect(book(weekday(3))).rejects.toMatchObject({ name: 'BookingPlanRequiredError', reason: 'frozen' });
    expect(await plan(next.id)).toMatchObject({ status: 'pending' });

    const after = await book(weekday(8));
    expect(after.programId).toBe(current.id);
  });

  it('las reglas del local son las de la base: no se solapan periodos', async () => {
    const model = new ProgramModel(service);
    const current = await started();
    await model.freezeProgram(current.id, weekday(3), 2);

    await expect(service.programs.freeze(current.id, weekday(3), 1)).rejects.toMatchObject({
      name: 'ProgramFreezeError',
      reason: 'overlap',
    });
  });
});

describe('Extensión de freezing en modo local (hito 11)', () => {
  const started = () =>
    createPlan({ ...fixedDates, freezeDaysAllowed: 7, startDate: addDays(today(), -5), endDate: addDays(today(), 25) });

  it('sin extensión no pasa de los días incluidos; con extensión guarda los días de más y la nota', async () => {
    const model = new ProgramModel(service);
    const current = await started();

    await expect(model.freezeProgram(current.id, weekday(3), 10)).rejects.toMatchObject({ reason: 'too_many_days' });
    await expect(service.programs.freeze(current.id, weekday(3), 10, { note: ' ' })).rejects.toMatchObject({
      name: 'ProgramFreezeError',
      reason: 'note_required',
    });

    const { program } = await model.freezeProgram(current.id, weekday(3), 10, { note: ' Indicación médica ' });

    expect(program.freezes).toEqual([
      expect.objectContaining({ start: weekday(3), extensionDays: 3, note: 'Indicación médica' }),
    ]);
    expect(model.freezeDaysLeft(program)).toBe(0);
    await expect(book(weekday(4))).rejects.toMatchObject({ name: 'BookingPlanRequiredError', reason: 'frozen' });
  });
});

describe('Plan dúo en modo local (hito 5)', () => {
  const duo = () => createPlan({ name: 'Mensual dúo · 12 sesiones', isDuo: true, companionName: 'Ana' });

  const strictCommands = () =>
    new LocalBookingCommands(
      new BookingCommandsModel(new BookingModel(service), new ProgramModel(service), { requirePlan: true }),
      () => CLIENT
    );

  it('una reserva en el gym con el plan dúo queda marcada como dúo y descuenta una sola sesión', async () => {
    const current = await duo();

    const booking = await book(weekday(2));

    expect(booking).toMatchObject({ programId: current.id, isDuo: true });
    expect((await service.bookings.getById(booking.id))?.isDuo).toBe(true);
    expect(await plan(current.id)).toMatchObject({ status: 'active', usedSessions: 1 });
  });

  it('una reserva con un plan personal no es dúo', async () => {
    await createPlan();

    const booking = await book(weekday(2));

    expect(booking.isDuo).toBeUndefined();
  });

  it('con bloqueo, el plan dúo no sirve para el gabinete', async () => {
    const current = await duo();

    await expect(
      strictCommands().create({ trainerId: 'trainer1', date: weekday(2), time: '09:00', zone: 'gabinete', timeZone })
    ).rejects.toMatchObject({ name: 'BookingPlanRequiredError', reason: 'gym_only' });
    expect(await plan(current.id)).toMatchObject({ status: 'pending', usedSessions: 0 });
  });

  it('sin bloqueo, la reserva en el gabinete queda sin plan', async () => {
    const current = await duo();

    const booking = await commands.create({ trainerId: 'trainer1', date: weekday(2), time: '09:00', zone: 'gabinete', timeZone });

    expect(booking.programId).toBeNull();
    expect(booking.isDuo).toBeUndefined();
    expect(await plan(current.id)).toMatchObject({ usedSessions: 0 });
  });

  it('una cita dúo se reprograma dentro del gym, sigue siendo dúo, y no pasa al gabinete', async () => {
    await duo();
    const booking = await book(weekday(2));

    const moved = await commands.reschedule({ bookingId: booking.id, trainerId: 'trainer1', date: weekday(3), time: '10:00', zone: 'gym', timeZone });
    expect(moved.isDuo).toBe(true);

    await expect(
      commands.reschedule({ bookingId: booking.id, trainerId: 'trainer1', date: weekday(4), time: '10:00', zone: 'gabinete', timeZone })
    ).rejects.toMatchObject({ name: 'BookingPlanRequiredError', reason: 'gym_only' });
    expect((await service.bookings.getById(booking.id))?.zone).toBe('gym');
  });

  it('una reserva dúo ocupa 2 cupos del horario', async () => {
    await duo();
    const booking = await book(weekday(2));

    expect(await new BookingModel(service).getZoneOccupancy('gym', booking.date, booking.time, 'trainer1')).toBe(2);
  });
});
