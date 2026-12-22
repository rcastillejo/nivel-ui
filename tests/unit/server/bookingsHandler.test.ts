import { describe, it, expect, vi, beforeEach } from 'vitest';
import { handleBookingsRequest, BookingsHandlerDeps } from '@/server/bookingsHandler';
import { BookingCommandsModel } from '@/core/models/BookingCommandsModel';
import { Booking } from '@/core/types';
import {
  BookingAlreadyCancelledError,
  BookingCancellationNoticeError,
  BookingCapacityError,
  BookingDuplicateError,
  BookingNotFoundError,
  BookingOutsideBusinessHoursError,
  BookingPlanRequiredError,
  BookingRescheduleNoticeError,
  BookingValidationError,
  InvalidTimeZoneError,
} from '@/core/types/errors';

const commands = {
  createBooking: vi.fn(),
  registerBooking: vi.fn(),
  cancelBooking: vi.fn(),
  rescheduleBooking: vi.fn(),
};

const fixedNow = new Date('2026-11-10T12:00:00.000Z');

const booking: Booking = {
  id: 'b1',
  clientId: 'client1',
  trainerId: 'trainer1',
  trainerName: 'Entrenador John',
  date: new Date(2026, 10, 15),
  time: '09:00',
  duration: 60,
  zone: 'gym',
  status: 'confirmed',
  startsAt: new Date('2026-11-15T14:00:00.000Z'),
  clientTimezone: 'America/Lima',
  programId: null,
};

const createBody = { action: 'create', trainerId: 'trainer1', date: '2026-11-15', time: '09:00', zone: 'gym', timeZone: 'America/Lima' };

describe('handleBookingsRequest', () => {
  let deps: BookingsHandlerDeps;
  const authenticate = vi.fn();
  const isActiveClient = vi.fn();

  const call = (overrides: { method?: string; authorization?: string | null; body?: unknown } = {}) =>
    handleBookingsRequest(
      {
        method: overrides.method ?? 'POST',
        authorization: overrides.authorization === undefined ? 'Bearer good-token' : overrides.authorization,
        body: overrides.body === undefined ? createBody : overrides.body,
      },
      deps
    );

  beforeEach(() => {
    vi.clearAllMocks();
    authenticate.mockResolvedValue({ id: 'client1', role: 'client' });
    commands.createBooking.mockResolvedValue(booking);
    commands.registerBooking.mockResolvedValue(booking);
    isActiveClient.mockResolvedValue(true);
    commands.cancelBooking.mockResolvedValue({ ...booking, status: 'cancelled' });
    deps = {
      authenticate,
      commands: commands as unknown as BookingCommandsModel,
      isActiveClient,
      now: () => fixedNow,
    };
  });

  describe('authentication and authorization', () => {
    it('rejects non-POST methods with 405', async () => {
      expect((await call({ method: 'GET' })).status).toBe(405);
    });

    it('rejects a missing Authorization header with 401', async () => {
      expect((await call({ authorization: null })).status).toBe(401);
      expect(authenticate).not.toHaveBeenCalled();
    });

    it('rejects a malformed Authorization header with 401', async () => {
      expect((await call({ authorization: 'Basic abc' })).status).toBe(401);
    });

    it('rejects an invalid token with 401', async () => {
      authenticate.mockResolvedValue(null);

      expect((await call()).status).toBe(401);
      expect(commands.createBooking).not.toHaveBeenCalled();
    });

    it('rejects non-client roles with 403', async () => {
      authenticate.mockResolvedValue({ id: 'trainer-user', role: 'trainer' });

      expect((await call()).status).toBe(403);
      expect(commands.createBooking).not.toHaveBeenCalled();
    });
  });

  describe('create', () => {
    it('creates the booking for the authenticated user and returns a DTO', async () => {
      const response = await call();

      expect(response.status).toBe(200);
      expect(commands.createBooking).toHaveBeenCalledWith(
        { clientId: 'client1', trainerId: 'trainer1', date: '2026-11-15', time: '09:00', zone: 'gym', timeZone: 'America/Lima' },
        fixedNow
      );
      expect(response.body).toMatchObject({
        booking: { id: 'b1', date: '2026-11-15', startsAt: '2026-11-15T14:00:00.000Z', clientTimezone: 'America/Lima' },
      });
    });

    it('ignores a clientId smuggled in the body', async () => {
      await call({ body: { ...createBody, clientId: 'victim' } });

      expect(commands.createBooking.mock.calls[0][0].clientId).toBe('client1');
    });

    it('maps duplicate booking errors to 409 keeping the domain message', async () => {
      commands.createBooking.mockRejectedValue(new BookingDuplicateError());

      const response = await call();

      expect(response.status).toBe(409);
      expect(response.body).toEqual({
        error: { name: 'BookingDuplicateError', message: 'Ya tienes una reserva en ese horario' }
      });
    });

    it('maps a missing plan to 409 with the message for the client', async () => {
      commands.createBooking.mockRejectedValue(new BookingPlanRequiredError('no_sessions'));

      const response = await call();

      expect(response.status).toBe(409);
      expect(response.body).toEqual({
        error: {
          name: 'BookingPlanRequiredError',
          message: 'Ya usaste todas las sesiones de tu plan. Consulta con tu entrenador para renovarlo.',
        },
      });
    });

    it('maps capacity errors to 409', async () => {
      commands.createBooking.mockRejectedValue(new BookingCapacityError('gabinete', 1, 1));

      expect((await call()).status).toBe(409);
    });

    it('maps a booking outside business hours to 422 with the message for the client', async () => {
      commands.createBooking.mockRejectedValue(new BookingOutsideBusinessHoursError('closed_day'));

      const response = await call();

      expect(response.status).toBe(422);
      expect(response.body).toEqual({
        error: { name: 'BookingOutsideBusinessHoursError', message: 'El gimnasio no atiende ese día' },
      });
    });

    it('maps validation and time zone errors to 422', async () => {
      commands.createBooking.mockRejectedValue(new BookingValidationError('x'));
      expect((await call()).status).toBe(422);

      commands.createBooking.mockRejectedValue(new InvalidTimeZoneError('Mars/Olympus'));
      expect((await call()).status).toBe(422);
    });
  });

  describe('cancel', () => {
    const cancelBody = { action: 'cancel', bookingId: 'b1' };

    it('cancels using the authenticated user and the server clock', async () => {
      const response = await call({ body: cancelBody });

      expect(response.status).toBe(200);
      expect(commands.cancelBooking).toHaveBeenCalledWith('b1', 'client1', fixedNow);
      expect(response.body).toMatchObject({ booking: { id: 'b1', status: 'cancelled' } });
    });

    it('maps a missing or foreign booking to 404', async () => {
      commands.cancelBooking.mockRejectedValue(new BookingNotFoundError('b1'));

      expect((await call({ body: cancelBody })).status).toBe(404);
    });

    it('maps notice and already-cancelled errors to 409 keeping the domain message', async () => {
      commands.cancelBooking.mockRejectedValue(new BookingCancellationNoticeError('gym', 60));
      const notice = await call({ body: cancelBody });
      expect(notice.status).toBe(409);
      expect(notice.body).toEqual({
        error: { name: 'BookingCancellationNoticeError', message: expect.stringContaining('1 hora') },
      });

      commands.cancelBooking.mockRejectedValue(new BookingAlreadyCancelledError('b1'));
      expect((await call({ body: cancelBody })).status).toBe(409);
    });
  });

  describe('reschedule', () => {
    const rescheduleBody = {
      action: 'reschedule',
      bookingId: 'b1',
      trainerId: 'trainer2',
      date: '2026-11-20',
      time: '09:00',
      zone: 'gabinete',
      timeZone: 'America/Lima',
    };

    beforeEach(() => {
      commands.rescheduleBooking.mockResolvedValue({ ...booking, trainerId: 'trainer2', zone: 'gabinete' });
    });

    it('reschedules using the authenticated user and the server clock', async () => {
      const response = await call({ body: rescheduleBody });

      expect(response.status).toBe(200);
      expect(commands.rescheduleBooking).toHaveBeenCalledWith(
        {
          bookingId: 'b1',
          clientId: 'client1',
          trainerId: 'trainer2',
          date: '2026-11-20',
          time: '09:00',
          zone: 'gabinete',
          timeZone: 'America/Lima',
        },
        fixedNow
      );
      expect(response.body).toMatchObject({ booking: { id: 'b1', trainerId: 'trainer2', zone: 'gabinete' } });
      expect(commands.createBooking).not.toHaveBeenCalled();
      expect(commands.cancelBooking).not.toHaveBeenCalled();
    });

    it('ignores a clientId smuggled in the body', async () => {
      await call({ body: { ...rescheduleBody, clientId: 'victim' } });

      expect(commands.rescheduleBooking.mock.calls[0][0].clientId).toBe('client1');
    });

    it('rejects non-client roles with 403 without rescheduling', async () => {
      authenticate.mockResolvedValue({ id: 'trainer1', role: 'trainer' });

      expect((await call({ body: rescheduleBody })).status).toBe(403);
      expect(commands.rescheduleBooking).not.toHaveBeenCalled();
    });

    it('maps a missing or foreign booking to 404', async () => {
      commands.rescheduleBooking.mockRejectedValue(new BookingNotFoundError('b1'));

      expect((await call({ body: rescheduleBody })).status).toBe(404);
    });

    it('maps the notice error to 409 keeping the domain message about rescheduling', async () => {
      commands.rescheduleBooking.mockRejectedValue(new BookingRescheduleNoticeError('gabinete', 1440));

      const response = await call({ body: rescheduleBody });

      expect(response.status).toBe(409);
      expect(response.body).toEqual({
        error: { name: 'BookingRescheduleNoticeError', message: expect.stringContaining('reprogramar') },
      });
    });

    it.each([
      ['already cancelled', new BookingAlreadyCancelledError('b1')],
      ['duplicate', new BookingDuplicateError()],
      ['capacity', new BookingCapacityError('gabinete', 1, 1)],
    ])('maps %s to 409', async (_label, error) => {
      commands.rescheduleBooking.mockRejectedValue(error);

      expect((await call({ body: rescheduleBody })).status).toBe(409);
    });

    it('maps validation and time zone errors to 422', async () => {
      commands.rescheduleBooking.mockRejectedValue(new BookingValidationError('Elige un horario distinto al actual'));
      expect((await call({ body: rescheduleBody })).status).toBe(422);

      commands.rescheduleBooking.mockRejectedValue(new InvalidTimeZoneError('Mars/Olympus'));
      expect((await call({ body: rescheduleBody })).status).toBe(422);
    });
  });

  describe('register (el entrenador registra la cita de un cliente)', () => {
    const registerBody = { ...createBody, action: 'register', clientId: 'client1' };

    beforeEach(() => {
      authenticate.mockResolvedValue({ id: 'trainer-user', role: 'trainer' });
    });

    it('registers the booking for the client and records the trainer who registered it', async () => {
      const response = await call({ body: registerBody });

      expect(response.status).toBe(200);
      expect(commands.registerBooking).toHaveBeenCalledWith(
        {
          clientId: 'client1',
          trainerId: 'trainer1',
          date: '2026-11-15',
          time: '09:00',
          zone: 'gym',
          timeZone: 'America/Lima',
          registeredBy: 'trainer-user',
        },
        fixedNow
      );
      expect(isActiveClient).toHaveBeenCalledWith('client1');
      expect(response.body).toMatchObject({ booking: { id: 'b1' } });
    });

    it('rejects a client trying to register for someone else with 403', async () => {
      authenticate.mockResolvedValue({ id: 'client1', role: 'client' });

      expect((await call({ body: registerBody })).status).toBe(403);
      expect(commands.registerBooking).not.toHaveBeenCalled();
    });

    it('rejects a clientId that is not an active client with 422', async () => {
      isActiveClient.mockResolvedValue(false);

      const response = await call({ body: registerBody });

      expect(response.status).toBe(422);
      expect(response.body).toMatchObject({ error: { message: 'El cliente no existe o no está activo' } });
      expect(commands.registerBooking).not.toHaveBeenCalled();
    });

    it('rejects a register without clientId with 422', async () => {
      const response = await call({ body: { ...createBody, action: 'register' } });

      expect(response.status).toBe(422);
      expect(commands.registerBooking).not.toHaveBeenCalled();
    });

    it('keeps the booking rules: capacity errors map to 409 with the domain message', async () => {
      commands.registerBooking.mockRejectedValue(new BookingCapacityError('gym', 6, 6));

      const response = await call({ body: registerBody });

      expect(response.status).toBe(409);
      expect(response.body).toMatchObject({ error: { message: 'El Gym está lleno (6/6)' } });
    });

    it.each([
      ['create', createBody],
      ['cancel', { action: 'cancel', bookingId: 'b1' }],
    ])('still rejects %s from a trainer with 403', async (_label, body) => {
      expect((await call({ body })).status).toBe(403);
      expect(commands.createBooking).not.toHaveBeenCalled();
      expect(commands.cancelBooking).not.toHaveBeenCalled();
    });
  });

  describe('input validation', () => {
    it.each([
      ['null body', null],
      ['unknown action', { action: 'delete', bookingId: 'b1' }],
      ['cancel without bookingId', { action: 'cancel' }],
      ['create with missing fields', { action: 'create', trainerId: 'trainer1' }],
      ['create with an invalid zone', { ...createBody, zone: 'pool' }],
      ['non-string field', { ...createBody, time: 900 }],
      ['reschedule without bookingId', { ...createBody, action: 'reschedule' }],
      ['reschedule with missing fields', { action: 'reschedule', bookingId: 'b1', trainerId: 'trainer1' }],
      ['reschedule with an invalid zone', { ...createBody, action: 'reschedule', bookingId: 'b1', zone: 'pool' }],
      ['reschedule with a non-string field', { ...createBody, action: 'reschedule', bookingId: 'b1', time: 900 }],
    ])('rejects %s with 422', async (_label, body) => {
      const response = await call({ body });

      expect(response.status).toBe(422);
      expect(commands.createBooking).not.toHaveBeenCalled();
      expect(commands.cancelBooking).not.toHaveBeenCalled();
      expect(commands.rescheduleBooking).not.toHaveBeenCalled();
    });
  });

  describe('unexpected errors', () => {
    it('returns 500 without leaking internal details', async () => {
      commands.createBooking.mockRejectedValue(new Error('connection to db.internal:5432 refused'));

      const response = await call();

      expect(response.status).toBe(500);
      expect(JSON.stringify(response.body)).not.toContain('db.internal');
    });
  });
});
