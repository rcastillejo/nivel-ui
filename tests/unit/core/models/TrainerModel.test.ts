import { describe, it, expect, vi, beforeEach } from 'vitest';
import { TrainerModel } from '@/core/models/TrainerModel';
import { IDataService } from '@/core/repositories';
import { TrainerSchedule, AVAILABLE_TIME_SLOTS } from '@/core/types';
import { TrainerValidationError } from '@/core/types/errors';
import { DEFAULT_BUSINESS_HOURS, businessDaySlots, scheduleFrom } from '@/core/utils/businessHours';

const mockTrainerRepository = {
  getAll: vi.fn(),
  getById: vi.fn(),
  getByAuthUserId: vi.fn(),
  save: vi.fn(),
  saveSchedule: vi.fn(),
  getSchedule: vi.fn()
};

const mockBookingRepository = {
  getAll: vi.fn(),
  getById: vi.fn(),
  getByDate: vi.fn(),
  getByTrainer: vi.fn(),
  getByClient: vi.fn(),
  create: vi.fn(),
  save: vi.fn(),
  update: vi.fn(),
  createWithProgram: vi.fn(),
  cancelWithProgram: vi.fn(),
  cancelIfConfirmed: vi.fn(),
  rescheduleWithProgram: vi.fn(),
  delete: vi.fn()
};

const mockDataService: IDataService = {
  clients: {
    getAll: vi.fn(),
    getById: vi.fn(),
    getByEmail: vi.fn(),
    save: vi.fn(),
    delete: vi.fn()
  },
  trainers: mockTrainerRepository,
  bookings: mockBookingRepository,
  programs: {
    getAll: vi.fn(),
    getById: vi.fn(),
    getByTrainer: vi.fn(),
    getByClient: vi.fn(),
    create: vi.fn(),
    save: vi.fn(),
    consumeSession: vi.fn(),
    restoreSession: vi.fn(),
    recomputeDates: vi.fn(),
    freeze: vi.fn(),
    delete: vi.fn()
  },
  businessHours: { getSchedule: vi.fn(), isAdmin: vi.fn(), save: vi.fn(), countBookingsOutside: vi.fn(), listChanges: vi.fn() },
  settings: { getRequirePlan: vi.fn(), setRequirePlan: vi.fn(), getOnboardingGuideEnabled: vi.fn(), setOnboardingGuideEnabled: vi.fn() },
  initialize: vi.fn(),
  clear: vi.fn()
};

describe('TrainerModel', () => {
  let trainerModel: TrainerModel;

  beforeEach(() => {
    trainerModel = new TrainerModel(mockDataService);
    vi.clearAllMocks();
    vi.mocked(mockDataService.businessHours.getSchedule).mockResolvedValue(scheduleFrom(DEFAULT_BUSINESS_HOURS));
  });

  describe('generateDefaultSchedule', () => {
    it('retorna la semana completa, de lunes a domingo (horario hito 2)', () => {
      const schedule = trainerModel.generateDefaultSchedule('trainer1', 'Diego Lamas');
      const days = schedule.weeklySchedule.map(d => d.day);

      expect(days).toEqual(['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo']);
    });

    it('todos los slots están disponibles por defecto', () => {
      const schedule = trainerModel.generateDefaultSchedule('trainer1', 'Diego Lamas');

      for (const day of schedule.weeklySchedule) {
        expect(day.slots.every(s => s.available)).toBe(true);
      }
    });

    it('cada día tiene las horas del horario de atención, cada 30 minutos; un día cerrado no tiene horas', () => {
      const schedule = trainerModel.generateDefaultSchedule('trainer1', 'Diego Lamas', DEFAULT_BUSINESS_HOURS);

      expect(schedule.weeklySchedule[0].slots.map(s => s.time)).toEqual(businessDaySlots(DEFAULT_BUSINESS_HOURS, 1));
      expect(schedule.weeklySchedule[5].slots.map(s => s.time)).toEqual(businessDaySlots(DEFAULT_BUSINESS_HOURS, 6));
      expect(schedule.weeklySchedule[6].slots).toEqual([]);
    });

    it('asigna trainerId y trainerName correctamente', () => {
      const schedule = trainerModel.generateDefaultSchedule('trainer1', 'Diego Lamas');

      expect(schedule.trainerId).toBe('trainer1');
      expect(schedule.trainerName).toBe('Diego Lamas');
    });
  });

  describe('isTimeSlotValid', () => {
    it('retorna true para un slot válido', () => {
      expect(trainerModel.isTimeSlotValid('09:00')).toBe(true);
      expect(trainerModel.isTimeSlotValid('06:00')).toBe(true);
      expect(trainerModel.isTimeSlotValid('21:30')).toBe(true);
    });

    it('retorna false para un slot inválido', () => {
      expect(trainerModel.isTimeSlotValid('09:15')).toBe(false);
      expect(trainerModel.isTimeSlotValid('25:00')).toBe(false);
      expect(trainerModel.isTimeSlotValid('')).toBe(false);
      expect(trainerModel.isTimeSlotValid('22:00')).toBe(false);
    });

    it('valida todos los slots de AVAILABLE_TIME_SLOTS', () => {
      for (const slot of AVAILABLE_TIME_SLOTS) {
        expect(trainerModel.isTimeSlotValid(slot)).toBe(true);
      }
    });
  });

  describe('saveSchedule', () => {
    const validSchedule: TrainerSchedule = {
      trainerId: 'trainer1',
      trainerName: 'Diego Lamas',
      weeklySchedule: [
        {
          day: 'Lunes',
          slots: [{ time: '09:00', available: true }]
        }
      ]
    };

    it('persiste el horario en el repositorio', async () => {
      mockTrainerRepository.saveSchedule.mockResolvedValue(undefined);

      await trainerModel.saveSchedule('trainer1', validSchedule);

      expect(mockTrainerRepository.saveSchedule).toHaveBeenCalledOnce();
      expect(mockTrainerRepository.saveSchedule).toHaveBeenCalledWith(validSchedule, scheduleFrom(DEFAULT_BUSINESS_HOURS));
    });

    it('lanza TrainerValidationError si trainerId está vacío', async () => {
      const invalid = { ...validSchedule, trainerId: '' };

      await expect(trainerModel.saveSchedule('', invalid))
        .rejects.toThrow(TrainerValidationError);
      expect(mockTrainerRepository.saveSchedule).not.toHaveBeenCalled();
    });

    it('lanza TrainerValidationError si trainerName está vacío', async () => {
      const invalid = { ...validSchedule, trainerName: '   ' };

      await expect(trainerModel.saveSchedule('trainer1', invalid))
        .rejects.toThrow(TrainerValidationError);
      expect(mockTrainerRepository.saveSchedule).not.toHaveBeenCalled();
    });

    it('lanza TrainerValidationError si weeklySchedule está vacío', async () => {
      const invalid = { ...validSchedule, weeklySchedule: [] };

      await expect(trainerModel.saveSchedule('trainer1', invalid))
        .rejects.toThrow(TrainerValidationError);
      expect(mockTrainerRepository.saveSchedule).not.toHaveBeenCalled();
    });

    it('lanza TrainerValidationError si un slot tiene tiempo inválido', async () => {
      const invalid: TrainerSchedule = {
        ...validSchedule,
        weeklySchedule: [
          { day: 'Lunes', slots: [{ time: '09:15', available: true }] }
        ]
      };

      await expect(trainerModel.saveSchedule('trainer1', invalid))
        .rejects.toThrow(TrainerValidationError);
      expect(mockTrainerRepository.saveSchedule).not.toHaveBeenCalled();
    });

    describe('según el horario de atención (horario hito 2)', () => {
      const week = (overrides: Record<number, { time: string; available: boolean }[]>): TrainerSchedule => ({
        trainerId: 'trainer1',
        trainerName: 'Diego Lamas',
        weeklySchedule: ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'].map((day, i) => ({
          day,
          slots: overrides[i] ?? [],
        })),
      });

      it('guarda horas dentro del horario, también la apertura y el último inicio', async () => {
        const schedule = week({ 0: [{ time: '06:00', available: true }, { time: '20:00', available: true }], 5: [{ time: '13:00', available: true }] });

        await trainerModel.saveSchedule('trainer1', schedule);

        expect(mockTrainerRepository.saveSchedule).toHaveBeenCalledWith(schedule, scheduleFrom(DEFAULT_BUSINESS_HOURS));
      });

      it('rechaza una hora disponible fuera del horario y dice cuál es', async () => {
        const error = await trainerModel.saveSchedule('trainer1', week({ 5: [{ time: '13:30', available: true }] })).catch(e => e);

        expect(error).toBeInstanceOf(TrainerValidationError);
        expect(error.message).toBe('El Sábado a las 13:30 está fuera del horario de atención del gimnasio');
        expect(mockTrainerRepository.saveSchedule).not.toHaveBeenCalled();
      });

      it('rechaza horas disponibles en un día cerrado', async () => {
        const error = await trainerModel.saveSchedule('trainer1', week({ 6: [{ time: '09:00', available: true }] })).catch(e => e);

        expect(error.message).toBe('El Domingo a las 09:00 está fuera del horario de atención del gimnasio');
        expect(mockTrainerRepository.saveSchedule).not.toHaveBeenCalled();
      });

      it('le pasa al repositorio el horario con sus fechas de vigencia, para cada semana (horario hito 3)', async () => {
        await trainerModel.saveSchedule('trainer1', week({ 0: [{ time: '09:00', available: true }] }));

        expect(mockTrainerRepository.saveSchedule).toHaveBeenCalledWith(expect.anything(), scheduleFrom(DEFAULT_BUSINESS_HOURS));
      });

      it('deja guardar como no disponible una hora fuera del horario', async () => {
        await trainerModel.saveSchedule('trainer1', week({ 0: [{ time: '21:00', available: false }] }));

        expect(mockTrainerRepository.saveSchedule).toHaveBeenCalledOnce();
      });

      it('no guarda si el horario de atención no se puede leer', async () => {
        vi.mocked(mockDataService.businessHours.getSchedule).mockRejectedValue(new Error('No se pudo leer el horario de atención'));

        await expect(trainerModel.saveSchedule('trainer1', week({ 0: [{ time: '09:00', available: true }] })))
          .rejects.toThrow('No se pudo leer el horario de atención');
        expect(mockTrainerRepository.saveSchedule).not.toHaveBeenCalled();
      });
    });
  });

  describe('getBusinessHours (horario hito 2)', () => {
    it('entrega el horario de atención para armar la grilla', async () => {
      expect(await trainerModel.getBusinessHours()).toEqual(DEFAULT_BUSINESS_HOURS);
    });

    it('usa el horario que rige hoy en Lima, no uno que empieza después (horario hito 3)', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-12-14T04:00:00Z')); // aún 13 de diciembre en Lima
      try {
        const later = DEFAULT_BUSINESS_HOURS.map(d => (d.weekday === 6 ? { ...d, lastStartAt: '12:00' } : { ...d }));
        vi.mocked(mockDataService.businessHours.getSchedule).mockResolvedValue([
          { effectiveFrom: '2000-01-01', hours: DEFAULT_BUSINESS_HOURS },
          { effectiveFrom: '2026-12-14', hours: later },
        ]);

        expect(await trainerModel.getBusinessHours()).toBe(DEFAULT_BUSINESS_HOURS);
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe('getSchedule', () => {
    it('retorna el horario del repositorio', async () => {
      const mockSchedule: TrainerSchedule = {
        trainerId: 'trainer1',
        trainerName: 'Diego Lamas',
        weeklySchedule: []
      };
      mockTrainerRepository.getSchedule.mockResolvedValue(mockSchedule);

      const result = await trainerModel.getSchedule('trainer1');

      expect(result).toEqual(mockSchedule);
      expect(mockTrainerRepository.getSchedule).toHaveBeenCalledWith('trainer1');
    });

    it('retorna null si no hay horario guardado', async () => {
      mockTrainerRepository.getSchedule.mockResolvedValue(null);

      const result = await trainerModel.getSchedule('trainer1');

      expect(result).toBeNull();
    });
  });

  describe('getTrainerByAuthUser', () => {
    it('retorna el entrenador vinculado al usuario autenticado', async () => {
      const mockTrainer = {
        id: 'trainer1',
        userId: 'auth-user-1',
        name: 'Diego Lamas',
        availableSlots: ['09:00']
      };
      mockTrainerRepository.getByAuthUserId.mockResolvedValue(mockTrainer);

      const result = await trainerModel.getTrainerByAuthUser('auth-user-1');

      expect(result).toEqual(mockTrainer);
      expect(mockTrainerRepository.getByAuthUserId).toHaveBeenCalledWith('auth-user-1');
    });

    it('retorna null si no hay entrenador vinculado al usuario', async () => {
      mockTrainerRepository.getByAuthUserId.mockResolvedValue(null);

      const result = await trainerModel.getTrainerByAuthUser('unknown-user');

      expect(result).toBeNull();
    });
  });

  describe('cancelBooking', () => {
    it('actualiza el estado del booking a cancelled', async () => {
      const mockBooking = {
        id: 'booking1',
        clientId: 'client1',
        trainerId: 'trainer1',
        trainerName: 'Diego Lamas',
        date: new Date(),
        time: '09:00',
        duration: 60,
        zone: 'gym' as const,
        status: 'confirmed' as const
      };
      mockBookingRepository.getById.mockResolvedValue(mockBooking);
      mockBookingRepository.update.mockResolvedValue(undefined);

      await trainerModel.cancelBooking('booking1');

      expect(mockBookingRepository.update).toHaveBeenCalledWith('booking1', { status: 'cancelled' });
    });

    it('lanza TrainerValidationError si la reserva no existe', async () => {
      mockBookingRepository.getById.mockResolvedValue(null);

      await expect(trainerModel.cancelBooking('nonexistent'))
        .rejects.toThrow(TrainerValidationError);
      expect(mockBookingRepository.update).not.toHaveBeenCalled();
    });
  });
});
