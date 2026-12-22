import { describe, it, expect, vi, beforeEach } from 'vitest';
import { BookingCommandsModel } from '@/core/models/BookingCommandsModel';
import { BookingModel } from '@/core/models/BookingModel';
import { ProgramModel } from '@/core/models/ProgramModel';
import { Booking, Trainer } from '@/core/types';
import {
  BookingCancellationNoticeError,
  BookingRescheduleNoticeError,
  BookingValidationError,
  InvalidTimeZoneError,
} from '@/core/types/errors';

const mockBookingModel = {
  getTrainerById: vi.fn(),
  createBooking: vi.fn(),
  cancelBooking: vi.fn(),
  rescheduleBooking: vi.fn(),
  attachProgram: vi.fn(),
};

const mockProgramModel = {
  consumeSessionForClient: vi.fn(),
  restoreSession: vi.fn(),
  recomputeDates: vi.fn(),
};

const trainer: Trainer = { id: 'trainer1', userId: 'u1', name: 'John', availableSlots: ['09:00'] };
const now = new Date('2026-11-10T12:00:00.000Z');

describe('BookingCommandsModel', () => {
  let model: BookingCommandsModel;

  beforeEach(() => {
    vi.clearAllMocks();
    model = new BookingCommandsModel(
      mockBookingModel as unknown as BookingModel,
      mockProgramModel as unknown as ProgramModel
    );
  });

  describe('createBooking', () => {
    const input = {
      clientId: 'client1',
      trainerId: 'trainer1',
      date: '2026-11-15',
      time: '09:00',
      zone: 'gym' as const,
      timeZone: 'America/Lima',
    };

    beforeEach(() => {
      mockBookingModel.getTrainerById.mockResolvedValue(trainer);
      mockBookingModel.createBooking.mockImplementation(async (b: Omit<Booking, 'id'>) => ({ ...b, id: 'new-booking' }));
      mockProgramModel.consumeSessionForClient.mockResolvedValue(null);
    });

    it('computes startsAt in UTC from the client time zone and stores the zone used', async () => {
      await model.createBooking(input, now);

      const [created, passedNow] = mockBookingModel.createBooking.mock.calls[0];
      expect(created.startsAt.toISOString()).toBe('2026-11-15T14:00:00.000Z');
      expect(created.clientTimezone).toBe('America/Lima');
      expect(created.trainerName).toBe('Entrenador John');
      expect(created.status).toBe('confirmed');
      expect(created.duration).toBe(60);
      expect(passedNow).toBe(now);
    });

    it('computes startsAt in Lima time even when the client is in another zone, and stores the client zone', async () => {
      await model.createBooking({ ...input, timeZone: 'Europe/Madrid' }, now);

      const [created] = mockBookingModel.createBooking.mock.calls[0];
      // 09:00 en Lima = 14:00 UTC; con la zona de Madrid habría sido 08:00 UTC
      expect(created.startsAt.toISOString()).toBe('2026-11-15T14:00:00.000Z');
      expect(created.clientTimezone).toBe('Europe/Madrid');
    });

    it('does not require a plan by default', async () => {
      await model.createBooking(input, now);

      expect(mockBookingModel.createBooking.mock.calls[0][2]).toEqual({ requirePlan: false });
    });

    it('requires a usable plan when built with requirePlan', async () => {
      const strict = new BookingCommandsModel(
        mockBookingModel as unknown as BookingModel,
        mockProgramModel as unknown as ProgramModel,
        { requirePlan: true }
      );

      await strict.createBooking(input, now);

      expect(mockBookingModel.createBooking.mock.calls[0][2]).toEqual({ requirePlan: true });
    });

    it('takes the client id from the command input, never from elsewhere', async () => {
      await model.createBooking(input, now);

      expect(mockBookingModel.createBooking.mock.calls[0][0].clientId).toBe('client1');
    });

    it('returns the booking with the plan that the atomic operation took the session from', async () => {
      mockBookingModel.createBooking.mockImplementation(async (b: Omit<Booking, 'id'>) => ({ ...b, id: 'new-booking', programId: 'program1' }));

      const booking = await model.createBooking(input, now);

      expect(booking.programId).toBe('program1');
    });

    it('does not take a second session or attach the program afterwards: the booking does both at once', async () => {
      await model.createBooking(input, now);

      expect(mockProgramModel.consumeSessionForClient).not.toHaveBeenCalled();
      expect(mockBookingModel.attachProgram).not.toHaveBeenCalled();
    });

    it('passes the domain error through when the booking fails', async () => {
      mockBookingModel.createBooking.mockRejectedValue(new BookingValidationError('El horario seleccionado no está disponible'));

      await expect(model.createBooking(input, now)).rejects.toThrow('El horario seleccionado no está disponible');
    });

    it('rejects an invalid time zone before touching the database', async () => {
      await expect(model.createBooking({ ...input, timeZone: 'Mars/Olympus' }, now)).rejects.toThrow(InvalidTimeZoneError);
      expect(mockBookingModel.createBooking).not.toHaveBeenCalled();
    });

    it('rejects malformed dates and times', async () => {
      await expect(model.createBooking({ ...input, date: '15/11/2026' }, now)).rejects.toThrow(BookingValidationError);
      await expect(model.createBooking({ ...input, time: '9am' }, now)).rejects.toThrow(BookingValidationError);
      expect(mockBookingModel.createBooking).not.toHaveBeenCalled();
    });

    it('rejects an unknown trainer', async () => {
      mockBookingModel.getTrainerById.mockResolvedValue(null);

      await expect(model.createBooking(input, now)).rejects.toThrow('El entrenador no existe');
    });
  });

  describe('registerBooking', () => {
    const input = {
      clientId: 'client1',
      trainerId: 'trainer1',
      date: '2026-11-15',
      time: '09:00',
      zone: 'gym' as const,
      timeZone: 'America/Lima',
      registeredBy: 'trainer-user',
    };

    beforeEach(() => {
      mockBookingModel.getTrainerById.mockResolvedValue(trainer);
      mockBookingModel.createBooking.mockImplementation(async (b: Omit<Booking, 'id'>) => ({ ...b, id: 'new-booking' }));
    });

    it('creates the booking for the client with the same rules and records who registered it', async () => {
      const result = await model.registerBooking(input, now);

      const [created, passedNow, options] = mockBookingModel.createBooking.mock.calls[0];
      expect(created.clientId).toBe('client1');
      expect(created.createdBy).toBe('trainer-user');
      expect(created.startsAt.toISOString()).toBe('2026-11-15T14:00:00.000Z');
      expect(created.trainerName).toBe('Entrenador John');
      expect(passedNow).toBe(now);
      expect(options).toEqual({ requirePlan: false });
      expect(result.id).toBe('new-booking');
    });

    it('rejects an unknown trainer like a client booking does', async () => {
      mockBookingModel.getTrainerById.mockResolvedValue(null);

      await expect(model.registerBooking(input, now)).rejects.toBeInstanceOf(BookingValidationError);
      expect(mockBookingModel.createBooking).not.toHaveBeenCalled();
    });

    it('does not mark a client booking as registered by someone else', async () => {
      await model.createBooking(
        { clientId: input.clientId, trainerId: input.trainerId, date: input.date, time: input.time, zone: input.zone, timeZone: input.timeZone },
        now
      );

      expect(mockBookingModel.createBooking.mock.calls[0][0].createdBy).toBeUndefined();
    });
  });

  describe('cancelBooking', () => {
    const cancelled: Booking = {
      id: 'b1',
      clientId: 'client1',
      trainerId: 'trainer1',
      trainerName: 'Entrenador John',
      date: new Date(2026, 10, 15),
      time: '09:00',
      duration: 60,
      zone: 'gym',
      status: 'cancelled',
      programId: 'program1',
    };

    it('cancels the booking; the session goes back to the plan in the same operation', async () => {
      mockBookingModel.cancelBooking.mockResolvedValue(cancelled);

      const result = await model.cancelBooking('b1', 'client1', now);

      expect(mockBookingModel.cancelBooking).toHaveBeenCalledWith('b1', 'client1', now);
      expect(mockProgramModel.restoreSession).not.toHaveBeenCalled();
      expect(result).toBe(cancelled);
    });

    it('passes the rejection through untouched', async () => {
      mockBookingModel.cancelBooking.mockRejectedValue(new BookingCancellationNoticeError('gym', 60));

      await expect(model.cancelBooking('b1', 'client1', now)).rejects.toThrow(BookingCancellationNoticeError);
    });
  });

  describe('rescheduleBooking', () => {
    const input = {
      bookingId: 'b1',
      clientId: 'client1',
      trainerId: 'trainer1',
      date: '2026-11-20',
      time: '09:00',
      zone: 'gym' as const,
      timeZone: 'America/Lima',
    };

    const moved: Booking = {
      id: 'b1',
      clientId: 'client1',
      trainerId: 'trainer1',
      trainerName: 'Entrenador John',
      date: new Date(2026, 10, 20),
      time: '09:00',
      duration: 60,
      zone: 'gym',
      status: 'confirmed',
      programId: 'program1',
    };

    beforeEach(() => {
      mockBookingModel.getTrainerById.mockResolvedValue(trainer);
      mockBookingModel.rescheduleBooking.mockResolvedValue(moved);
    });

    it('computes the new startsAt in Lima time even when the client is in another zone', async () => {
      await model.rescheduleBooking({ ...input, timeZone: 'Europe/Madrid' }, now);

      const [, , target] = mockBookingModel.rescheduleBooking.mock.calls[0];
      expect(target.startsAt.toISOString()).toBe('2026-11-20T14:00:00.000Z');
      expect(target.clientTimezone).toBe('Europe/Madrid');
    });

    it('computes the new startsAt in UTC from the client time zone and sends it with the trainer and zone', async () => {
      const result = await model.rescheduleBooking(input, now);

      const [bookingId, clientId, target, passedNow] = mockBookingModel.rescheduleBooking.mock.calls[0];
      expect(bookingId).toBe('b1');
      expect(clientId).toBe('client1');
      expect(target.startsAt.toISOString()).toBe('2026-11-20T14:00:00.000Z');
      expect(target.clientTimezone).toBe('America/Lima');
      expect(target).toMatchObject({ trainerId: 'trainer1', trainerName: 'Entrenador John', time: '09:00', zone: 'gym' });
      expect(passedNow).toBe(now);
      expect(result).toBe(moved);
    });

    it('takes the client id from the command input, never from elsewhere', async () => {
      await model.rescheduleBooking({ ...input, clientId: 'session-client' }, now);

      expect(mockBookingModel.rescheduleBooking.mock.calls[0][1]).toBe('session-client');
    });

    it('never touches the program session: moving a booking neither consumes nor gives back anything', async () => {
      await model.rescheduleBooking(input, now);

      expect(mockProgramModel.consumeSessionForClient).not.toHaveBeenCalled();
      expect(mockProgramModel.restoreSession).not.toHaveBeenCalled();
      expect(mockBookingModel.attachProgram).not.toHaveBeenCalled();
    });

    it('leaves the plan dates to the atomic operation: nothing is recomputed here', async () => {
      await model.rescheduleBooking(input, now);

      expect(mockProgramModel.recomputeDates).not.toHaveBeenCalled();
    });

    it('does not require a plan by default', async () => {
      await model.rescheduleBooking(input, now);

      expect(mockBookingModel.rescheduleBooking.mock.calls[0][4]).toEqual({ requirePlan: false });
    });

    it('requires a usable plan when built with requirePlan', async () => {
      const strict = new BookingCommandsModel(
        mockBookingModel as unknown as BookingModel,
        mockProgramModel as unknown as ProgramModel,
        { requirePlan: true }
      );

      await strict.rescheduleBooking(input, now);

      expect(mockBookingModel.rescheduleBooking.mock.calls[0][4]).toEqual({ requirePlan: true });
    });

    it('rejects an invalid time zone before touching the database', async () => {
      await expect(model.rescheduleBooking({ ...input, timeZone: 'Mars/Olympus' }, now)).rejects.toThrow(InvalidTimeZoneError);
      expect(mockBookingModel.getTrainerById).not.toHaveBeenCalled();
      expect(mockBookingModel.rescheduleBooking).not.toHaveBeenCalled();
    });

    it('rejects malformed dates and times', async () => {
      await expect(model.rescheduleBooking({ ...input, date: '20/11/2026' }, now)).rejects.toThrow(BookingValidationError);
      await expect(model.rescheduleBooking({ ...input, time: '9am' }, now)).rejects.toThrow(BookingValidationError);
      expect(mockBookingModel.rescheduleBooking).not.toHaveBeenCalled();
    });

    it('rejects an unknown trainer', async () => {
      mockBookingModel.getTrainerById.mockResolvedValue(null);

      await expect(model.rescheduleBooking(input, now)).rejects.toThrow('El entrenador no existe');
      expect(mockBookingModel.rescheduleBooking).not.toHaveBeenCalled();
    });

    it('passes domain errors through untouched', async () => {
      mockBookingModel.rescheduleBooking.mockRejectedValue(new BookingRescheduleNoticeError('gym', 60));

      await expect(model.rescheduleBooking(input, now)).rejects.toThrow(BookingRescheduleNoticeError);
    });
  });

  // Hito 12: el ajuste del gimnasio se lee en cada reserva, no al arrancar la función
  describe('requirePlan from the gym settings', () => {
    const createInput = {
      clientId: 'client1',
      trainerId: 'trainer1',
      date: '2026-11-15',
      time: '09:00',
      zone: 'gym' as const,
      timeZone: 'America/Lima',
    };
    const rescheduleInput = { ...createInput, bookingId: 'booking1', date: '2026-11-20' };

    beforeEach(() => {
      mockBookingModel.getTrainerById.mockResolvedValue(trainer);
      mockBookingModel.createBooking.mockImplementation(async (b: Omit<Booking, 'id'>) => ({ ...b, id: 'new-booking' }));
      mockBookingModel.rescheduleBooking.mockResolvedValue({ id: 'booking1' });
    });

    const build = (requirePlan: () => Promise<boolean>) =>
      new BookingCommandsModel(
        mockBookingModel as unknown as BookingModel,
        mockProgramModel as unknown as ProgramModel,
        { requirePlan }
      );

    it('asks the setting on every booking, so a change applies to the next one', async () => {
      const setting = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
      const commands = build(setting);

      await commands.createBooking(createInput, now);
      await commands.createBooking(createInput, now);

      expect(setting).toHaveBeenCalledTimes(2);
      expect(mockBookingModel.createBooking.mock.calls[0][2]).toEqual({ requirePlan: false });
      expect(mockBookingModel.createBooking.mock.calls[1][2]).toEqual({ requirePlan: true });
    });

    it('asks the setting when moving a booking', async () => {
      const commands = build(vi.fn().mockResolvedValue(true));

      await commands.rescheduleBooking(rescheduleInput, now);

      expect(mockBookingModel.rescheduleBooking.mock.calls[0][4]).toEqual({ requirePlan: true });
    });

    it('does not book when the setting cannot be read', async () => {
      const commands = build(vi.fn().mockRejectedValue(new Error('No se pudo leer el ajuste')));

      await expect(commands.createBooking(createInput, now)).rejects.toThrow('No se pudo leer el ajuste');
      await expect(commands.rescheduleBooking(rescheduleInput, now)).rejects.toThrow('No se pudo leer el ajuste');
      expect(mockBookingModel.createBooking).not.toHaveBeenCalled();
      expect(mockBookingModel.rescheduleBooking).not.toHaveBeenCalled();
    });

    it('does not read the setting for an invalid request or a cancellation', async () => {
      const setting = vi.fn().mockResolvedValue(true);
      const commands = build(setting);

      await expect(commands.createBooking({ ...createInput, timeZone: 'Mars/Olympus' }, now)).rejects.toThrow(InvalidTimeZoneError);
      mockBookingModel.cancelBooking.mockResolvedValue({ id: 'booking1' });
      await commands.cancelBooking('booking1', 'client1', now);

      expect(setting).not.toHaveBeenCalled();
    });
  });
});
