import { describe, it, expect, vi, beforeEach } from 'vitest';
import { format, parseISO } from 'date-fns';
import { ProgramModel } from '@/core/models/ProgramModel';
import { IDataService } from '@/core/repositories';
import { Booking, Program } from '@/core/types';
import {
  ProgramNotFoundError,
  ProgramExpiredError,
  ActiveProgramAlreadyExistsError,
  NextProgramAlreadyExistsError,
  PendingProgramNotStartedError,
  ProgramValidationError,
  InvalidSessionCountError,
  ProgramFreezeError
} from '@/core/types/errors';

// Mock del data service
const mockProgramRepository = {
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
};

const mockDataService: IDataService = {
  clients: {
    getAll: vi.fn(),
    getById: vi.fn(),
    getByEmail: vi.fn(),
    save: vi.fn(),
    delete: vi.fn()
  },
  trainers: {
    getAll: vi.fn(),
    getById: vi.fn(),
    getByAuthUserId: vi.fn(),
    save: vi.fn(),
    saveSchedule: vi.fn(),
    getSchedule: vi.fn()
  },
  bookings: {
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
  },
  programs: mockProgramRepository,
  businessHours: { getSchedule: vi.fn(), isAdmin: vi.fn(), save: vi.fn(), countBookingsOutside: vi.fn(), listChanges: vi.fn() },
  settings: { getRequirePlan: vi.fn(), setRequirePlan: vi.fn(), getOnboardingGuideEnabled: vi.fn(), setOnboardingGuideEnabled: vi.fn() },
  initialize: vi.fn(),
  clear: vi.fn()
};

describe('ProgramModel', () => {
  let programModel: ProgramModel;

  beforeEach(() => {
    programModel = new ProgramModel(mockDataService);
    vi.clearAllMocks();
  });

  describe('createProgram (registro por catálogo)', () => {
    const basePlan = {
      trainerId: 'trainer1',
      clientIds: ['client1'],
      planType: 'monthly' as const,
      totalSessions: 12
    };

    const pendingProgram = (overrides: Partial<Program> = {}): Program => ({
      id: 'program1',
      name: 'Plan',
      description: '',
      trainerId: 'trainer1',
      clientIds: ['client1'],
      startDate: null,
      endDate: null,
      totalSessions: 12,
      usedSessions: 0,
      status: 'pending',
      ...overrides
    });

    beforeEach(() => {
      mockProgramRepository.getByClient.mockResolvedValue([]);
      mockProgramRepository.create.mockImplementation(async (p: Omit<Program, 'id'>) => ({ ...p, id: 'db-generated-uuid' }));
    });

    it('registra un plan mensual pendiente, sin fechas, con los datos del catálogo', async () => {
      const result = await programModel.createProgram(basePlan);

      expect(mockProgramRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({
          trainerId: 'trainer1',
          clientIds: ['client1'],
          totalSessions: 12,
          usedSessions: 0,
          status: 'pending',
          startDate: null,
          endDate: null,
          planType: 'monthly',
          durationMonths: 1,
          durationDays: null,
          freezeDaysAllowed: 7,
          autoDates: true,
          purchasedAt: expect.any(Date)
        })
      );
      expect(mockProgramRepository.create).not.toHaveBeenCalledWith(
        expect.objectContaining({ id: expect.anything() })
      );
      expect(result.id).toBe('db-generated-uuid');
    });

    it('sin nombre usa "Mensual · 12 sesiones" y la descripción queda vacía', async () => {
      await programModel.createProgram(basePlan);

      expect(mockProgramRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'Mensual · 12 sesiones', description: '' })
      );
    });

    it('respeta el nombre y la descripción que escribe el entrenador', async () => {
      await programModel.createProgram({ ...basePlan, name: '  Tonificación  ', description: ' Glúteos ' });

      expect(mockProgramRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'Tonificación', description: 'Glúteos' })
      );
    });

    it('bimensual dura 2 meses con 10 días de congelamiento; trimestral 3 meses con 14', async () => {
      await programModel.createProgram({ ...basePlan, planType: 'bimonthly', totalSessions: 16 });
      expect(mockProgramRepository.create).toHaveBeenLastCalledWith(
        expect.objectContaining({ name: 'Bimensual · 16 sesiones', durationMonths: 2, freezeDaysAllowed: 10 })
      );

      await programModel.createProgram({ ...basePlan, planType: 'quarterly', totalSessions: 8 });
      expect(mockProgramRepository.create).toHaveBeenLastCalledWith(
        expect.objectContaining({ name: 'Trimestral · 8 sesiones', durationMonths: 3, freezeDaysAllowed: 14 })
      );
    });

    it('el plan Especial dura 30 días, tiene 7 días de congelamiento y las sesiones que escribe el entrenador', async () => {
      await programModel.createProgram({ ...basePlan, planType: 'custom', totalSessions: 10 });

      expect(mockProgramRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'Especial · 10 sesiones',
          planType: 'custom',
          totalSessions: 10,
          durationMonths: null,
          durationDays: 30,
          freezeDaysAllowed: 7,
          status: 'pending',
          autoDates: true
        })
      );
    });

    it('los planes del catálogo solo se registran con 8, 12 o 16 sesiones', async () => {
      await expect(
        programModel.createProgram({ ...basePlan, planType: 'monthly', totalSessions: 10 })
      ).rejects.toThrow('Elige 8, 12 o 16 sesiones');
      await expect(
        programModel.createProgram({ ...basePlan, planType: 'quarterly', totalSessions: 20 })
      ).rejects.toThrow(ProgramValidationError);
      expect(mockProgramRepository.create).not.toHaveBeenCalled();
    });

    it('el plan Especial acepta cualquier número entero de sesiones desde 1', async () => {
      await programModel.createProgram({ ...basePlan, planType: 'custom', totalSessions: 1 });
      await programModel.createProgram({ ...basePlan, planType: 'custom', totalSessions: 20 });
      expect(mockProgramRepository.create).toHaveBeenCalledTimes(2);
      await expect(
        programModel.createProgram({ ...basePlan, planType: 'custom', totalSessions: 0 })
      ).rejects.toThrow('El plan debe tener al menos 1 sesión');
    });

    it('rechaza un tipo de plan que no está en el catálogo', async () => {
      await expect(
        programModel.createProgram({ ...basePlan, planType: 'duo' as never })
      ).rejects.toThrow(ProgramValidationError);
    });

    it('rechaza menos de 1 sesión o un número no entero', async () => {
      await expect(programModel.createProgram({ ...basePlan, totalSessions: 0 })).rejects.toThrow(
        'El plan debe tener al menos 1 sesión'
      );
      await expect(programModel.createProgram({ ...basePlan, totalSessions: 2.5 })).rejects.toThrow(
        ProgramValidationError
      );
    });

    it('exige entrenador y al menos un cliente', async () => {
      await expect(programModel.createProgram({ ...basePlan, trainerId: '' })).rejects.toThrow(
        'El entrenador es requerido'
      );
      await expect(programModel.createProgram({ ...basePlan, clientIds: [] })).rejects.toThrow(
        'Al menos un cliente es requerido'
      );
    });

    it('rechaza con PendingProgramNotStartedError si su único plan está pendiente y aún no empieza', async () => {
      mockProgramRepository.getByClient.mockResolvedValue([pendingProgram({ status: 'pending' })]);

      await expect(programModel.createProgram(basePlan)).rejects.toThrow(PendingProgramNotStartedError);
      expect(mockProgramRepository.create).not.toHaveBeenCalled();
    });

    it.each(['active', 'frozen'] as const)(
      'rechaza con NextProgramAlreadyExistsError si ya hay un plan %s y otro pendiente (como máximo un siguiente)',
      async (status) => {
        mockProgramRepository.getByClient.mockResolvedValue([
          pendingProgram({ id: 'p-current', status }),
          pendingProgram({ id: 'p-next', status: 'pending' })
        ]);

        await expect(programModel.createProgram(basePlan)).rejects.toThrow(NextProgramAlreadyExistsError);
        expect(mockProgramRepository.create).not.toHaveBeenCalled();
      }
    );

    it.each(['active', 'frozen'] as const)(
      'con un plan %s en curso registra el siguiente como pendiente (hito 3)',
      async (status) => {
        mockProgramRepository.getByClient.mockResolvedValue([pendingProgram({ status })]);

        await programModel.createProgram(basePlan);

        expect(mockProgramRepository.create).toHaveBeenCalledWith(
          expect.objectContaining({ status: 'pending', startDate: null, endDate: null })
        );
      }
    );

    it('permite registrar si los planes anteriores del cliente ya vencieron o están inactivos', async () => {
      mockProgramRepository.getByClient.mockResolvedValue([
        pendingProgram({ id: 'old1', status: 'expired' }),
        pendingProgram({ id: 'old2', status: 'inactive' })
      ]);

      await expect(programModel.createProgram(basePlan)).resolves.toMatchObject({ status: 'pending' });
    });

    it('el aviso del plan sin empezar nombra al cliente (no su id) y no habla de un plan en curso', async () => {
      mockProgramRepository.getByClient.mockResolvedValue([pendingProgram({ status: 'pending' })]);
      vi.mocked(mockDataService.clients.getById).mockResolvedValue({
        id: 'client1',
        name: 'Juan Pérez',
        email: 'juan@example.com',
        phone: '555-0000',
        status: 'active',
        createdAt: new Date()
      });

      const error = await programModel.createProgram(basePlan).catch((e: Error) => e);

      expect((error as Error).message).toContain("El cliente 'Juan Pérez' ya tiene un plan registrado que aún no empieza");
      expect((error as Error).message).not.toContain('siguiente plan');
    });

    it('el aviso del siguiente plan nombra al cliente cuando ya hay un plan en curso', async () => {
      mockProgramRepository.getByClient.mockResolvedValue([
        pendingProgram({ id: 'p-current', status: 'active' }),
        pendingProgram({ id: 'p-next', status: 'pending' })
      ]);
      vi.mocked(mockDataService.clients.getById).mockResolvedValue({
        id: 'client1',
        name: 'Juan Pérez',
        email: 'juan@example.com',
        phone: '555-0000',
        status: 'active',
        createdAt: new Date()
      });

      await expect(programModel.createProgram(basePlan)).rejects.toThrow(
        "El cliente 'Juan Pérez' ya tiene registrado su siguiente plan"
      );
    });
  });

  describe('computeEndDate (vista previa del fin)', () => {
    it('mensual: 30 días, del 15 de enero al 13 de febrero', () => {
      const end = programModel.computeEndDate(new Date(2027, 0, 15, 12), 'monthly');
      expect(format(end!, 'yyyy-MM-dd')).toBe('2027-02-13');
    });

    it('mensual desde el 31 de enero termina el 1 de marzo, igual que en la base de datos', () => {
      const end = programModel.computeEndDate(new Date(2027, 0, 31, 12), 'monthly');
      expect(format(end!, 'yyyy-MM-dd')).toBe('2027-03-01');
    });

    it('trimestral dura 90 días', () => {
      const end = programModel.computeEndDate(new Date(2027, 0, 15, 12), 'quarterly');
      expect(format(end!, 'yyyy-MM-dd')).toBe('2027-04-14');
    });

    it('el plan Especial dura 30 días', () => {
      const end = programModel.computeEndDate(new Date(2027, 0, 15, 12), 'custom');
      expect(format(end!, 'yyyy-MM-dd')).toBe('2027-02-13');
    });
  });

  describe('getCurrentProgram', () => {
    const program = (id: string, status: Program['status']): Program => ({
      id,
      name: id,
      description: '',
      trainerId: 'trainer1',
      clientIds: ['client1'],
      startDate: null,
      endDate: null,
      totalSessions: 12,
      usedSessions: 0,
      status,
      // Desde el hito 4 un plan congelado lo está por un periodo que incluye hoy
      ...(status === 'frozen' && { freezes: [{ start: '2000-01-01', end: '2999-12-31' }] })
    });

    it('devuelve el plan pendiente cuando es el único en curso', async () => {
      mockProgramRepository.getByClient.mockResolvedValue([program('old', 'expired'), program('p', 'pending')]);
      await expect(programModel.getCurrentProgram('client1')).resolves.toMatchObject({ id: 'p' });
    });

    it('prefiere el vigente, luego el congelado, luego el pendiente', async () => {
      mockProgramRepository.getByClient.mockResolvedValue([
        program('p', 'pending'),
        program('f', 'frozen'),
        program('a', 'active')
      ]);
      await expect(programModel.getCurrentProgram('client1')).resolves.toMatchObject({ id: 'a' });

      mockProgramRepository.getByClient.mockResolvedValue([program('p', 'pending'), program('f', 'frozen')]);
      await expect(programModel.getCurrentProgram('client1')).resolves.toMatchObject({ id: 'f' });
    });

    it('devuelve null si el cliente no tiene planes en curso', async () => {
      mockProgramRepository.getByClient.mockResolvedValue([program('old', 'expired')]);
      await expect(programModel.getCurrentProgram('client1')).resolves.toBeNull();
    });
  });
  describe('getActiveProgram', () => {
    it('should return active program for client', async () => {
      const activeProgram: Program = {
        id: 'program1',
        name: 'Active Program',
        description: 'Currently active',
        trainerId: 'trainer1',
        clientIds: ['client1'],
        startDate: new Date(),
        endDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        totalSessions: 10,
        usedSessions: 5,
        status: 'active'
      };

      const expiredProgram: Program = {
        ...activeProgram,
        id: 'program2',
        status: 'expired'
      };

      mockProgramRepository.getByClient.mockResolvedValue([expiredProgram, activeProgram]);

      const result = await programModel.getActiveProgram('client1');

      expect(result).toEqual(activeProgram);
    });

    it('should return null when no active program exists', async () => {
      mockProgramRepository.getByClient.mockResolvedValue([]);

      const result = await programModel.getActiveProgram('client1');

      expect(result).toBeNull();
    });
  });

  describe('renewProgram', () => {
    const previousProgram: Program = {
      id: 'program1',
      name: 'Mensual · 12 sesiones',
      description: 'Plan actual',
      trainerId: 'trainer1',
      clientIds: ['client1'],
      startDate: new Date(Date.now() - 20 * 24 * 60 * 60 * 1000),
      endDate: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000),
      totalSessions: 12,
      usedSessions: 8,
      status: 'active'
    };
    const nextPlan = { planType: 'bimonthly' as const, totalSessions: 16 };

    it('registra el siguiente plan por catálogo, pendiente y enlazado, sin vencer el actual', async () => {
      mockProgramRepository.getById.mockResolvedValue(previousProgram);
      mockProgramRepository.getByClient.mockResolvedValue([previousProgram]);
      mockProgramRepository.create.mockImplementation(async (data: Omit<Program, 'id'>) => ({ ...data, id: 'program2' }));

      const result = await programModel.renewProgram('program1', nextPlan);

      expect(mockProgramRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'Bimensual · 16 sesiones',
          trainerId: 'trainer1',
          clientIds: ['client1'],
          totalSessions: 16,
          usedSessions: 0,
          status: 'pending',
          startDate: null,
          endDate: null,
          planType: 'bimonthly',
          durationMonths: 2,
          autoDates: true,
          previousProgramId: 'program1'
        })
      );
      expect(result.id).toBe('program2');
      expect(mockProgramRepository.save).not.toHaveBeenCalled();
    });

    it('un plan Especial siguiente dura 30 días', async () => {
      mockProgramRepository.getById.mockResolvedValue(previousProgram);
      mockProgramRepository.getByClient.mockResolvedValue([previousProgram]);
      mockProgramRepository.create.mockImplementation(async (data: Omit<Program, 'id'>) => ({ ...data, id: 'program2' }));

      await programModel.renewProgram('program1', { planType: 'custom', totalSessions: 10 });

      expect(mockProgramRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ planType: 'custom', durationDays: 30, freezeDaysAllowed: 7, previousProgramId: 'program1' })
      );
    });

    it('should throw ProgramNotFoundError when program does not exist', async () => {
      mockProgramRepository.getById.mockResolvedValue(null);

      await expect(programModel.renewProgram('nonexistent', nextPlan)).rejects.toThrow(ProgramNotFoundError);
    });

    it('should throw ProgramExpiredError when program is already expired', async () => {
      mockProgramRepository.getById.mockResolvedValue({ ...previousProgram, status: 'expired' });

      await expect(programModel.renewProgram('program1', nextPlan)).rejects.toThrow(ProgramExpiredError);
      expect(mockProgramRepository.create).not.toHaveBeenCalled();
    });

    it('rechaza si el cliente ya tiene un plan siguiente registrado', async () => {
      const alreadyNext: Program = {
        ...previousProgram,
        id: 'program2',
        startDate: null,
        endDate: null,
        usedSessions: 0,
        status: 'pending'
      };
      mockProgramRepository.getById.mockResolvedValue(previousProgram);
      mockProgramRepository.getByClient.mockResolvedValue([previousProgram, alreadyNext]);

      await expect(programModel.renewProgram('program1', nextPlan)).rejects.toThrow(NextProgramAlreadyExistsError);
      expect(mockProgramRepository.create).not.toHaveBeenCalled();
    });
  });

  describe('expireProgram', () => {
    it('should expire a program successfully', async () => {
      const program: Program = {
        id: 'program1',
        name: 'Program to Expire',
        description: 'Will be expired',
        trainerId: 'trainer1',
        clientIds: ['client1'],
        startDate: new Date(),
        endDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        totalSessions: 10,
        usedSessions: 5,
        status: 'active'
      };

      mockProgramRepository.getById.mockResolvedValue(program);
      mockProgramRepository.save.mockResolvedValue(undefined);

      await programModel.expireProgram('program1');

      expect(mockProgramRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'program1',
          status: 'expired'
        })
      );
    });

    it('should throw ProgramNotFoundError when program does not exist', async () => {
      mockProgramRepository.getById.mockResolvedValue(null);

      await expect(programModel.expireProgram('nonexistent')).rejects.toThrow(ProgramNotFoundError);
    });
  });

  describe('updateUsedSessions', () => {
    const program: Program = {
      id: 'program1',
      name: 'Program',
      description: 'Test',
      trainerId: 'trainer1',
      clientIds: ['client1'],
      startDate: new Date(),
      endDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      totalSessions: 10,
      usedSessions: 5,
      status: 'active'
    };

    it('should update used sessions successfully', async () => {
      mockProgramRepository.getById.mockResolvedValue(program);
      mockProgramRepository.save.mockResolvedValue(undefined);

      const result = await programModel.updateUsedSessions('program1', 7);

      expect(result).toMatchObject({
        ...program,
        usedSessions: 7
      });
      expect(mockProgramRepository.save).toHaveBeenCalled();
    });

    it('should throw InvalidSessionCountError when used sessions exceed total', async () => {
      mockProgramRepository.getById.mockResolvedValue(program);

      await expect(programModel.updateUsedSessions('program1', 11)).rejects.toThrow(
        InvalidSessionCountError
      );
    });

    it('should throw ProgramNotFoundError when program does not exist', async () => {
      mockProgramRepository.getById.mockResolvedValue(null);

      await expect(programModel.updateUsedSessions('nonexistent', 5)).rejects.toThrow(ProgramNotFoundError);
    });
  });

  describe('getPendingSessions', () => {
    it('should return pending sessions correctly', () => {
      const program: Program = {
        id: 'program1',
        name: 'Program',
        description: 'Test',
        trainerId: 'trainer1',
        clientIds: ['client1'],
        startDate: new Date(),
        endDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        totalSessions: 10,
        usedSessions: 3,
        status: 'active'
      };

      const result = programModel.getPendingSessions(program);

      expect(result).toBe(7);
    });

    it('should return 0 when all sessions are used', () => {
      const program: Program = {
        id: 'program1',
        name: 'Program',
        description: 'Test',
        trainerId: 'trainer1',
        clientIds: ['client1'],
        startDate: new Date(),
        endDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        totalSessions: 10,
        usedSessions: 10,
        status: 'active'
      };

      const result = programModel.getPendingSessions(program);

      expect(result).toBe(0);
    });
  });

  describe('getProgramsByTrainer', () => {
    it('should return all programs by trainer', async () => {
      const programs: Program[] = [
        {
          id: 'program1',
          name: 'Program 1',
          description: 'First program',
          trainerId: 'trainer1',
          clientIds: ['client1'],
          startDate: new Date(),
          endDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
          totalSessions: 10,
          usedSessions: 0,
          status: 'active'
        }
      ];

      mockProgramRepository.getByTrainer.mockResolvedValue(programs);

      const result = await programModel.getProgramsByTrainer('trainer1');

      expect(result).toEqual(programs);
      expect(mockProgramRepository.getByTrainer).toHaveBeenCalledWith('trainer1');
    });
  });

  describe('getProgramsByClient', () => {
    it('should return all programs by client', async () => {
      const programs: Program[] = [
        {
          id: 'program1',
          name: 'Program 1',
          description: 'First program',
          trainerId: 'trainer1',
          clientIds: ['client1'],
          startDate: new Date(),
          endDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
          totalSessions: 10,
          usedSessions: 0,
          status: 'active'
        }
      ];

      mockProgramRepository.getByClient.mockResolvedValue(programs);

      const result = await programModel.getProgramsByClient('client1');

      expect(result).toEqual(programs);
      expect(mockProgramRepository.getByClient).toHaveBeenCalledWith('client1');
    });
  });

  describe('restoreSession', () => {
    const program: Program = {
      id: 'program1',
      name: 'Program',
      description: 'Test',
      trainerId: 'trainer1',
      clientIds: ['client1'],
      startDate: new Date(),
      endDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      totalSessions: 10,
      usedSessions: 5,
      status: 'active'
    };

    it('should restore atomically through the repository and return the updated program', async () => {
      mockProgramRepository.restoreSession.mockResolvedValue({ ...program, usedSessions: 4 });

      const result = await programModel.restoreSession('program1');

      expect(result).toMatchObject({ ...program, usedSessions: 4 });
      expect(mockProgramRepository.restoreSession).toHaveBeenCalledWith('program1');
    });

    it('should not read and write the program in two steps (no lost updates)', async () => {
      mockProgramRepository.restoreSession.mockResolvedValue({ ...program, usedSessions: 4 });

      await programModel.restoreSession('program1');

      expect(mockProgramRepository.getById).not.toHaveBeenCalled();
      expect(mockProgramRepository.save).not.toHaveBeenCalled();
    });

    it('should return null without error when the repository has nothing to restore', async () => {
      mockProgramRepository.restoreSession.mockResolvedValue(null);

      await expect(programModel.restoreSession('program1')).resolves.toBeNull();
    });
  });

  describe('consumeSession', () => {
    const program: Program = {
      id: 'program1',
      name: 'Program',
      description: 'Test',
      trainerId: 'trainer1',
      clientIds: ['client1'],
      startDate: new Date(),
      endDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      totalSessions: 10,
      usedSessions: 5,
      status: 'active'
    };

    it('should consume atomically through the repository and return the updated program', async () => {
      mockProgramRepository.consumeSession.mockResolvedValue({ ...program, usedSessions: 6 });

      const result = await programModel.consumeSession('program1');

      expect(result).toMatchObject({ ...program, usedSessions: 6 });
      expect(mockProgramRepository.consumeSession).toHaveBeenCalledWith('program1');
    });

    it('should not read and write the program in two steps (no lost updates)', async () => {
      mockProgramRepository.consumeSession.mockResolvedValue({ ...program, usedSessions: 6 });

      await programModel.consumeSession('program1');

      expect(mockProgramRepository.getById).not.toHaveBeenCalled();
      expect(mockProgramRepository.save).not.toHaveBeenCalled();
    });

    it('should return null when sessions are exhausted', async () => {
      mockProgramRepository.consumeSession.mockResolvedValue(null);
      mockProgramRepository.getById.mockResolvedValue({ ...program, usedSessions: 10, totalSessions: 10 });

      const result = await programModel.consumeSession('program1');

      expect(result).toBeNull();
      expect(mockProgramRepository.save).not.toHaveBeenCalled();
    });

    it('should throw ProgramNotFoundError when program does not exist', async () => {
      mockProgramRepository.consumeSession.mockResolvedValue(null);
      mockProgramRepository.getById.mockResolvedValue(null);

      await expect(programModel.consumeSession('nonexistent')).rejects.toThrow(ProgramNotFoundError);
    });
  });

  describe('consumeSessionForClient', () => {
    const activeProgram: Program = {
      id: 'program1',
      name: 'Program',
      description: 'Test',
      trainerId: 'trainer1',
      clientIds: ['client1'],
      startDate: new Date(),
      endDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      totalSessions: 10,
      usedSessions: 5,
      status: 'active'
    };

    it('should consume a session when client has an active program with available sessions', async () => {
      mockProgramRepository.getByClient.mockResolvedValue([activeProgram]);
      mockProgramRepository.consumeSession.mockResolvedValue({ ...activeProgram, usedSessions: 6 });

      const result = await programModel.consumeSessionForClient('client1');

      expect(result).toMatchObject({ ...activeProgram, usedSessions: 6 });
      expect(mockProgramRepository.consumeSession).toHaveBeenCalledWith('program1');
    });

    it('should return null when client has no active program', async () => {
      mockProgramRepository.getByClient.mockResolvedValue([]);

      const result = await programModel.consumeSessionForClient('client1');

      expect(result).toBeNull();
      expect(mockProgramRepository.save).not.toHaveBeenCalled();
    });

    it('should return null when client program has no sessions left', async () => {
      const exhaustedProgram: Program = { ...activeProgram, usedSessions: 10, totalSessions: 10 };
      mockProgramRepository.getByClient.mockResolvedValue([exhaustedProgram]);
      mockProgramRepository.consumeSession.mockResolvedValue(null);
      mockProgramRepository.getById.mockResolvedValue(exhaustedProgram);

      const result = await programModel.consumeSessionForClient('client1');

      expect(result).toBeNull();
      expect(mockProgramRepository.save).not.toHaveBeenCalled();
    });
  });
});

describe('ProgramModel: estado a la fecha (hito 2)', () => {
  // 15:00 UTC del 12 dic 2026 es el 12 dic en Lima
  const NOW = new Date('2026-12-12T15:00:00Z');
  let model: ProgramModel;

  const plan = (id: string, overrides: Partial<Program> = {}): Program => ({
    id,
    name: id,
    description: '',
    trainerId: 'trainer1',
    clientIds: ['client1'],
    startDate: new Date(2026, 10, 1),
    endDate: new Date(2026, 11, 11),
    totalSessions: 12,
    usedSessions: 4,
    status: 'active',
    ...overrides
  });

  beforeEach(() => {
    vi.clearAllMocks();
    model = new ProgramModel(mockDataService, () => NOW);
  });

  it('un plan vigente cuyo fin ya pasó se lista como vencido', async () => {
    mockProgramRepository.getByTrainer.mockResolvedValue([
      plan('pasado'),
      plan('hoy', { endDate: new Date(2026, 11, 12) })
    ]);

    const programs = await model.getProgramsByTrainer('trainer1');

    expect(programs.map(p => [p.id, p.status])).toEqual([['pasado', 'expired'], ['hoy', 'active']]);
  });

  it('el plan vencido por fecha no cuenta como plan en curso ni vigente', async () => {
    mockProgramRepository.getByClient.mockResolvedValue([plan('pasado')]);

    await expect(model.getCurrentProgram('client1')).resolves.toBeNull();
    await expect(model.getActiveProgram('client1')).resolves.toBeNull();
    await expect(model.getProgramsByClient('client1')).resolves.toMatchObject([{ id: 'pasado', status: 'expired' }]);
  });

  it('se puede registrar un plan nuevo cuando el anterior ya pasó su fin', async () => {
    mockProgramRepository.getByClient.mockResolvedValue([plan('pasado')]);
    mockProgramRepository.create.mockImplementation(async (p: Omit<Program, 'id'>) => ({ ...p, id: 'nuevo' }));

    await expect(
      model.createProgram({ trainerId: 'trainer1', clientIds: ['client1'], planType: 'monthly', totalSessions: 12 })
    ).resolves.toMatchObject({ id: 'nuevo', status: 'pending' });
  });

  it('el último plan vencido es el de fin más reciente', async () => {
    mockProgramRepository.getByClient.mockResolvedValue([
      plan('viejo', { status: 'expired', endDate: new Date(2026, 8, 30) }),
      plan('reciente'),
      plan('sin-fecha', { status: 'expired', endDate: null })
    ]);

    await expect(model.getLatestExpiredProgram('client1')).resolves.toMatchObject({ id: 'reciente', status: 'expired' });
  });

  it('sin planes vencidos no hay último plan vencido', async () => {
    mockProgramRepository.getByClient.mockResolvedValue([plan('pendiente', { status: 'pending', endDate: null })]);

    await expect(model.getLatestExpiredProgram('client1')).resolves.toBeNull();
  });

  it('lista los clientes sin plan en curso, mirando los planes de todos los entrenadores', async () => {
    mockProgramRepository.getAll.mockResolvedValue([
      plan('vigente', { clientIds: ['ana'], endDate: new Date(2026, 11, 31) }),
      plan('de-otro-entrenador', { clientIds: ['beto'], trainerId: 'trainer2', status: 'pending', endDate: null }),
      plan('duo-congelado', {
        clientIds: ['caro', 'dani'],
        status: 'frozen',
        freezes: [{ start: '2026-12-10', end: '2026-12-16' }]
      }),
      plan('vencido-por-fecha', { clientIds: ['eva'] }),
      plan('vencido', { clientIds: ['fer'], status: 'expired' })
    ]);

    await expect(
      model.getClientIdsWithoutOngoingPlan(['ana', 'beto', 'caro', 'dani', 'eva', 'fer', 'gus'])
    ).resolves.toEqual(['eva', 'fer', 'gus']);
  });
});

describe('ProgramModel: cambio de plan al terminar (hito 3)', () => {
  // 15:00 UTC del 12 dic 2026 es el 12 dic en Lima
  const NOW = new Date('2026-12-12T15:00:00Z');
  let model: ProgramModel;

  const plan = (id: string, overrides: Partial<Program> = {}): Program => ({
    id,
    name: id,
    description: '',
    trainerId: 'trainer1',
    clientIds: ['client1'],
    startDate: new Date(2026, 10, 20),
    endDate: new Date(2026, 11, 19),
    totalSessions: 12,
    usedSessions: 4,
    status: 'active',
    ...overrides
  });

  const booking = (id: string, day: string, overrides: Partial<Booking> = {}): Booking => ({
    id,
    clientId: 'client1',
    trainerId: 'trainer1',
    trainerName: 'Entrenador',
    date: parseISO(day),
    time: '10:00',
    duration: 60,
    zone: 'gym',
    status: 'confirmed',
    programId: 'p1',
    ...overrides
  } as Booking);

  beforeEach(() => {
    vi.clearAllMocks();
    model = new ProgramModel(mockDataService, () => NOW);
  });

  it('terminar un plan vigente lo vence hoy y anota el día', async () => {
    mockProgramRepository.getById.mockResolvedValue(plan('p1'));

    const ended = await model.endProgramEarly('p1');

    const expected = expect.objectContaining({
      id: 'p1',
      status: 'expired',
      endedEarlyOn: new Date(2026, 11, 12),
      endDate: new Date(2026, 11, 12),
      startDate: new Date(2026, 10, 20)
    });
    expect(mockProgramRepository.save).toHaveBeenCalledWith(expected);
    expect(ended).toEqual(expected);
  });

  it('si el plan aún no empieza, el fin queda en su inicio', async () => {
    mockProgramRepository.getById.mockResolvedValue(
      plan('p1', { startDate: new Date(2026, 11, 15), endDate: new Date(2027, 0, 14) })
    );

    await model.endProgramEarly('p1');

    expect(mockProgramRepository.save).toHaveBeenCalledWith(
      expect.objectContaining({ endDate: new Date(2026, 11, 15), endedEarlyOn: new Date(2026, 11, 12) })
    );
  });

  it('también termina un plan congelado', async () => {
    mockProgramRepository.getById.mockResolvedValue(plan('p1', { status: 'frozen' }));

    await model.endProgramEarly('p1');

    expect(mockProgramRepository.save).toHaveBeenCalledWith(expect.objectContaining({ status: 'expired' }));
  });

  it.each(['pending', 'expired', 'inactive'] as const)('no termina un plan %s', async (status) => {
    mockProgramRepository.getById.mockResolvedValue(plan('p1', { status }));

    await expect(model.endProgramEarly('p1')).rejects.toThrow(ProgramValidationError);
    expect(mockProgramRepository.save).not.toHaveBeenCalled();
  });

  it('terminar un plan que no existe lanza ProgramNotFoundError', async () => {
    mockProgramRepository.getById.mockResolvedValue(null);

    await expect(model.endProgramEarly('p1')).rejects.toThrow(ProgramNotFoundError);
  });

  it('cuenta las citas confirmadas del plan desde hoy', async () => {
    mockProgramRepository.getById.mockResolvedValue(plan('p1', { clientIds: ['client1', 'client2'] }));
    vi.mocked(mockDataService.bookings.getByClient).mockImplementation(async (clientId: string) =>
      clientId === 'client1'
        ? [
            booking('b1', '2026-12-12'),
            booking('b2', '2026-12-15'),
            booking('b3', '2026-12-11'),
            booking('b4', '2026-12-16', { status: 'cancelled' }),
            booking('b5', '2026-12-17', { programId: 'otro' })
          ]
        : [booking('b2', '2026-12-15'), booking('b6', '2026-12-18', { clientId: 'client2' })]
    );

    await expect(model.countFutureBookings('p1')).resolves.toBe(3);
  });

  it('cuenta las sesiones cumplidas: citas confirmadas del plan con día anterior a hoy', async () => {
    mockProgramRepository.getById.mockResolvedValue(plan('p1', { clientIds: ['client1', 'client2'] }));
    vi.mocked(mockDataService.bookings.getByClient).mockImplementation(async (clientId: string) =>
      clientId === 'client1'
        ? [
            booking('b1', '2026-12-12'),
            booking('b3', '2026-12-11'),
            booking('b7', '2026-12-01'),
            booking('b4', '2026-12-05', { status: 'cancelled' }),
            booking('b5', '2026-12-02', { programId: 'otro' }),
            booking('b9', '2026-12-20')
          ]
        : [booking('b3', '2026-12-11'), booking('b8', '2026-12-10', { clientId: 'client2' })]
    );

    // hoy (12 dic) y el futuro no cuentan; canceladas y de otro plan tampoco; el dúo no duplica
    await expect(model.countCompletedSessions('p1')).resolves.toBe(3);
  });

  it('una cita de hoy no es cumplida: sigue contando como futura, nunca en ambos lados', async () => {
    mockProgramRepository.getById.mockResolvedValue(plan('p1'));
    vi.mocked(mockDataService.bookings.getByClient).mockResolvedValue([booking('hoy', '2026-12-12')]);

    await expect(model.countCompletedSessions('p1')).resolves.toBe(0);
    await expect(model.countFutureBookings('p1')).resolves.toBe(1);
  });

  it('contar sesiones cumplidas de un plan que no existe lanza ProgramNotFoundError', async () => {
    mockProgramRepository.getById.mockResolvedValue(null);

    await expect(model.countCompletedSessions('p1')).rejects.toThrow(ProgramNotFoundError);
  });

  it('el plan siguiente es el pendiente de un cliente con un plan en curso', async () => {
    const next = plan('p2', { status: 'pending', startDate: null, endDate: null, usedSessions: 0 });
    mockProgramRepository.getByClient.mockResolvedValue([plan('p1'), next]);

    await expect(model.getNextProgram('client1')).resolves.toEqual(next);
  });

  it('sin plan en curso, el pendiente es el actual y no hay siguiente', async () => {
    mockProgramRepository.getByClient.mockResolvedValue([
      plan('p2', { status: 'pending', startDate: null, endDate: null, usedSessions: 0 })
    ]);

    await expect(model.getNextProgram('client1')).resolves.toBeNull();
  });
});

describe('ProgramModel: freezing (hito 4)', () => {
  // 15:00 UTC del 12 dic 2026 es el 12 dic en Lima
  const NOW = new Date('2026-12-12T15:00:00Z');
  let model: ProgramModel;

  const plan = (overrides: Partial<Program> = {}): Program => ({
    id: 'p1',
    name: 'Mensual · 12 sesiones',
    description: '',
    trainerId: 'trainer1',
    clientIds: ['client1'],
    startDate: new Date(2026, 11, 1),
    endDate: new Date(2026, 11, 31),
    totalSessions: 12,
    usedSessions: 4,
    status: 'active',
    planType: 'monthly',
    freezeDaysAllowed: 7,
    autoDates: true,
    ...overrides
  });

  const booking = (id: string, day: string, overrides: Partial<Booking> = {}): Booking => ({
    id,
    clientId: 'client1',
    trainerId: 'trainer1',
    trainerName: 'Entrenador',
    date: parseISO(day),
    time: '10:00',
    duration: 60,
    zone: 'gym',
    status: 'confirmed',
    programId: 'p1',
    ...overrides
  } as Booking);

  const reasonOf = async (promise: Promise<unknown>): Promise<string> => {
    const error = await promise.catch(e => e);
    expect(error).toBeInstanceOf(ProgramFreezeError);
    return (error as ProgramFreezeError).reason;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    model = new ProgramModel(mockDataService, () => NOW);
  });

  it('los días que quedan son los incluidos menos los ya congelados', () => {
    expect(model.freezeDaysLeft(plan())).toBe(7);
    expect(model.freezeDaysLeft(plan({ freezes: [{ start: '2026-12-02', end: '2026-12-04' }] }))).toBe(4);
    expect(model.freezeDaysLeft(plan({ planType: 'custom', freezeDaysAllowed: 0 }))).toBe(0);
  });

  it('congela con el repositorio y devuelve el plan y las citas canceladas', async () => {
    const frozen = plan({ status: 'frozen', endDate: new Date(2027, 0, 5), freezes: [{ start: '2026-12-12', end: '2026-12-16' }] });
    mockProgramRepository.getById.mockResolvedValue(plan());
    mockProgramRepository.freeze.mockResolvedValue({ program: frozen, cancelled: 2 });

    const result = await model.freezeProgram('p1', '2026-12-12', 5);

    expect(mockProgramRepository.freeze).toHaveBeenCalledWith('p1', '2026-12-12', 5);
    expect(result).toEqual({ program: frozen, cancelled: 2 });
  });

  it('un plan que no existe lanza ProgramNotFoundError', async () => {
    mockProgramRepository.getById.mockResolvedValue(null);
    await expect(model.freezeProgram('p1', '2026-12-12', 3)).rejects.toThrow(ProgramNotFoundError);
  });

  it('valida antes de ir a la base, con los mismos motivos', async () => {
    const cases: Array<[Partial<Program>, string, number, string]> = [
      [{ status: 'pending', startDate: null, endDate: null }, '2026-12-12', 3, 'not_started'],
      [{ startDate: new Date(2026, 11, 15) }, '2026-12-15', 3, 'not_started'],
      [{ status: 'expired' }, '2026-12-12', 3, 'not_ongoing'],
      [{ planType: 'custom', freezeDaysAllowed: 0 }, '2026-12-12', 3, 'no_freeze_days'],
      [{}, '2026-12-12', 0, 'too_many_days'],
      [{}, '2026-12-12', 8, 'too_many_days'],
      [{ freezes: [{ start: '2026-12-02', end: '2026-12-06' }] }, '2026-12-12', 3, 'too_many_days'],
      [{}, '2026-12-11', 2, 'start_in_past'],
      [{}, '2027-01-01', 2, 'start_after_end'],
      [{ freezes: [{ start: '2026-12-14', end: '2026-12-15' }] }, '2026-12-12', 3, 'overlap'],
    ];
    for (const [overrides, start, days, reason] of cases) {
      mockProgramRepository.getById.mockResolvedValue(plan(overrides));
      expect(await reasonOf(model.freezeProgram('p1', start, days))).toBe(reason);
    }
    expect(mockProgramRepository.freeze).not.toHaveBeenCalled();
  });

  it('con extensión aprobada pasa de los días incluidos y envía la nota (hito 11)', async () => {
    mockProgramRepository.getById.mockResolvedValue(plan());
    mockProgramRepository.freeze.mockResolvedValue({ program: plan(), cancelled: 0 });

    await model.freezeProgram('p1', '2026-12-12', 20, { note: 'Indicación médica' });

    expect(mockProgramRepository.freeze).toHaveBeenCalledWith('p1', '2026-12-12', 20, { note: 'Indicación médica' });
  });

  it('la extensión sin nota no llega a la base (hito 11)', async () => {
    mockProgramRepository.getById.mockResolvedValue(plan());

    expect(await reasonOf(model.freezeProgram('p1', '2026-12-12', 20, { note: ' ' }))).toBe('note_required');
    expect(mockProgramRepository.freeze).not.toHaveBeenCalled();
  });

  it('los días de extensión ya usados no gastan los incluidos (hito 11)', () => {
    expect(model.freezeDaysLeft(plan({ freezes: [{ start: '2026-12-02', end: '2026-12-21', extensionDays: 13 }] }))).toBe(0);
    expect(model.freezeDaysLeft(plan({ freezes: [{ start: '2026-12-02', end: '2026-12-06', extensionDays: 3 }] }))).toBe(5);
  });

  it('también congela un plan que ya está congelado si le quedan días', async () => {
    mockProgramRepository.getById.mockResolvedValue(
      plan({ status: 'frozen', freezes: [{ start: '2026-12-12', end: '2026-12-13' }] })
    );
    mockProgramRepository.freeze.mockResolvedValue({ program: plan(), cancelled: 0 });

    await model.freezeProgram('p1', '2026-12-20', 5);

    expect(mockProgramRepository.freeze).toHaveBeenCalledWith('p1', '2026-12-20', 5);
  });

  it('cuenta las citas confirmadas del plan dentro del periodo', async () => {
    mockProgramRepository.getById.mockResolvedValue(plan({ clientIds: ['client1', 'client2'] }));
    vi.mocked(mockDataService.bookings.getByClient).mockImplementation(async (clientId: string) =>
      clientId === 'client1'
        ? [
            booking('b1', '2026-12-14'),
            booking('b2', '2026-12-16'),
            booking('b3', '2026-12-17'),
            booking('b4', '2026-12-15', { status: 'cancelled' }),
            booking('b5', '2026-12-15', { programId: 'otro' })
          ]
        : [booking('b6', '2026-12-13', { clientId: 'client2' })]
    );

    await expect(model.countBookingsInRange('p1', '2026-12-13', 4)).resolves.toBe(3);
  });

  it('hoy es la fecha de Lima', () => {
    expect(model.today()).toBe('2026-12-12');
  });

  it('el periodo a mostrar es el vigente o el próximo', () => {
    const current = { start: '2026-12-10', end: '2026-12-14' };
    expect(model.currentOrNextFreeze(plan({ freezes: [current] }))).toEqual(current);
    expect(model.currentOrNextFreeze(plan({ freezes: [{ start: '2026-12-02', end: '2026-12-04' }] }))).toBeNull();
    expect(model.currentOrNextFreeze(plan())).toBeNull();
  });
});

describe('ProgramModel: plan dúo (hito 5)', () => {
  let model: ProgramModel;
  const duoPlan = {
    trainerId: 'trainer1',
    clientIds: ['client1'],
    planType: 'monthly' as const,
    totalSessions: 12,
    isDuo: true,
    companionName: '  Ana Pérez  '
  };

  beforeEach(() => {
    model = new ProgramModel(mockDataService);
    vi.clearAllMocks();
    mockProgramRepository.getByClient.mockResolvedValue([]);
    mockProgramRepository.create.mockImplementation(async (p: Omit<Program, 'id'>) => ({ ...p, id: 'new-plan' }));
  });

  it('registra un dúo mensual con el representante y el nombre del acompañante recortado', async () => {
    await model.createProgram(duoPlan);

    expect(mockProgramRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({ clientIds: ['client1'], planType: 'monthly', isDuo: true, companionName: 'Ana Pérez' })
    );
  });

  it('sin nombre usa "Mensual dúo · 12 sesiones"', async () => {
    await model.createProgram(duoPlan);

    expect(mockProgramRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Mensual dúo · 12 sesiones' })
    );
  });

  it('el trimestral también puede ser dúo', async () => {
    await model.createProgram({ ...duoPlan, planType: 'quarterly', totalSessions: 16 });

    expect(mockProgramRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Trimestral dúo · 16 sesiones', isDuo: true })
    );
  });

  it('el acompañante es opcional: vacío no se guarda', async () => {
    await model.createProgram({ ...duoPlan, companionName: '   ' });

    const created = mockProgramRepository.create.mock.calls[0][0];
    expect(created.isDuo).toBe(true);
    expect(created.companionName).toBeUndefined();
  });

  it('el bimensual y el Especial no pueden ser dúo', async () => {
    await expect(model.createProgram({ ...duoPlan, planType: 'bimonthly' })).rejects.toThrow(
      'El plan dúo solo puede ser mensual o trimestral'
    );
    await expect(model.createProgram({ ...duoPlan, planType: 'custom' })).rejects.toThrow(
      ProgramValidationError
    );
    expect(mockProgramRepository.create).not.toHaveBeenCalled();
  });

  it('un dúo es para un solo cliente registrado', async () => {
    await expect(model.createProgram({ ...duoPlan, clientIds: ['client1', 'client2'] })).rejects.toThrow(
      'El plan dúo es para un solo cliente; el acompañante va por nombre'
    );
  });

  it('el nombre del acompañante tiene como máximo 80 caracteres', async () => {
    await expect(model.createProgram({ ...duoPlan, companionName: 'a'.repeat(81) })).rejects.toThrow(
      'El nombre del acompañante puede tener hasta 80 caracteres'
    );
  });

  it('un plan personal ignora el nombre del acompañante', async () => {
    await model.createProgram({ ...duoPlan, isDuo: false });

    const created = mockProgramRepository.create.mock.calls[0][0];
    expect(created.isDuo).toBeUndefined();
    expect(created.companionName).toBeUndefined();
    expect(created.name).toBe('Mensual · 12 sesiones');
  });

  describe('renovar un dúo', () => {
    const current: Program = {
      id: 'duo1',
      name: 'Mensual dúo · 12 sesiones',
      description: '',
      trainerId: 'trainer1',
      clientIds: ['client1'],
      startDate: new Date(2026, 11, 1),
      endDate: new Date(2026, 11, 31),
      totalSessions: 12,
      usedSessions: 10,
      status: 'active',
      planType: 'monthly',
      isDuo: true,
      companionName: 'Ana'
    };

    beforeEach(() => {
      mockProgramRepository.getById.mockResolvedValue(current);
      mockProgramRepository.getByClient.mockResolvedValue([current]);
    });

    it('el siguiente plan sigue siendo dúo con el mismo acompañante', async () => {
      await model.renewProgram('duo1', { planType: 'quarterly', totalSessions: 16 });

      expect(mockProgramRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ isDuo: true, companionName: 'Ana', previousProgramId: 'duo1', name: 'Trimestral dúo · 16 sesiones' })
      );
    });

    it('al renovar se puede pasar a un plan personal', async () => {
      await model.renewProgram('duo1', { planType: 'bimonthly', totalSessions: 16, isDuo: false });

      const created = mockProgramRepository.create.mock.calls[0][0];
      expect(created.isDuo).toBeUndefined();
      expect(created.companionName).toBeUndefined();
    });

    it('al renovar se puede cambiar el nombre del acompañante', async () => {
      await model.renewProgram('duo1', { planType: 'monthly', totalSessions: 12, companionName: 'Luis' });

      expect(mockProgramRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ isDuo: true, companionName: 'Luis' })
      );
    });
  });
});

describe('ProgramModel: fecha de inicio manual (hito 10)', () => {
  // 15:00 UTC del 12 dic 2026 es el 12 dic en Lima
  const NOW = new Date('2026-12-12T15:00:00Z');
  let model: ProgramModel;
  const base = { trainerId: 'trainer1', clientIds: ['client1'], planType: 'monthly' as const, totalSessions: 12 };
  const ymd = (d: Date | null | undefined) => (d ? format(d, 'yyyy-MM-dd') : d);

  const plan = (id: string, overrides: Partial<Program> = {}): Program => ({
    id,
    name: id,
    description: '',
    trainerId: 'trainer1',
    clientIds: ['client1'],
    startDate: parseISO('2026-12-01'),
    endDate: parseISO('2026-12-30'),
    totalSessions: 12,
    usedSessions: 4,
    status: 'active',
    planType: 'monthly',
    durationMonths: 1,
    autoDates: true,
    ...overrides
  });

  beforeEach(() => {
    vi.clearAllMocks();
    model = new ProgramModel(mockDataService, () => NOW);
    mockProgramRepository.getByClient.mockResolvedValue([]);
    mockProgramRepository.create.mockImplementation(async (p: Omit<Program, 'id'>) => ({ ...p, id: 'nuevo' }));
  });

  it('con fecha de inicio guarda fechas fijas: inicio indicado y fin a los 30 días', async () => {
    await model.createProgram({ ...base, startDate: '2026-12-20' });

    const created = mockProgramRepository.create.mock.calls[0][0];
    expect(ymd(created.startDate)).toBe('2026-12-20');
    expect(ymd(created.endDate)).toBe('2027-01-18');
    expect(created).toMatchObject({ autoDates: false, status: 'pending' });
  });

  it('el Especial con fecha de inicio dura 30 días y el trimestral 90', async () => {
    await model.createProgram({ ...base, planType: 'custom', totalSessions: 10, startDate: '2026-12-15' });
    await model.createProgram({ ...base, planType: 'quarterly', totalSessions: 16, startDate: '2026-12-15' });

    const [especial, trimestral] = mockProgramRepository.create.mock.calls.map(c => c[0]);
    expect(ymd(especial.endDate)).toBe('2027-01-13');
    expect(ymd(trimestral.endDate)).toBe('2027-03-14');
  });

  it('sin fecha de inicio sigue empezando con la primera reserva', async () => {
    await model.createProgram({ ...base, startDate: '' });

    expect(mockProgramRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({ startDate: null, endDate: null, autoDates: true })
    );
  });

  it('rechaza una fecha de inicio inválida', async () => {
    await expect(model.createProgram({ ...base, startDate: '2026-13-40' })).rejects.toThrow(ProgramValidationError);
    await expect(model.createProgram({ ...base, startDate: 'mañana' })).rejects.toThrow('Fecha de inicio inválida');
  });

  it('con un plan en curso, el inicio debe ser posterior a su fin', async () => {
    mockProgramRepository.getByClient.mockResolvedValue([plan('actual')]);

    await expect(model.createProgram({ ...base, startDate: '2026-12-30' })).rejects.toThrow(
      'La fecha de inicio debe ser posterior al fin del plan actual (30/12/2026)'
    );
    await expect(model.createProgram({ ...base, startDate: '2026-12-31' })).resolves.toMatchObject({ id: 'nuevo' });
  });

  it('al renovar con fecha de inicio el siguiente plan lleva sus fechas', async () => {
    const actual = plan('actual');
    mockProgramRepository.getById.mockResolvedValue(actual);
    mockProgramRepository.getByClient.mockResolvedValue([actual]);

    await model.renewProgram('actual', { planType: 'monthly', totalSessions: 8, startDate: '2027-01-02' });

    const created = mockProgramRepository.create.mock.calls[0][0];
    expect(ymd(created.startDate)).toBe('2027-01-02');
    expect(ymd(created.endDate)).toBe('2027-01-31');
    expect(created).toMatchObject({ autoDates: false, previousProgramId: 'actual' });
  });

  it('el plan con inicio manual se lista vigente cuando llega su inicio', async () => {
    mockProgramRepository.getByClient.mockResolvedValue([
      plan('manual', { status: 'pending', autoDates: false, startDate: parseISO('2026-12-12'), endDate: parseISO('2027-01-10') })
    ]);

    await expect(model.getCurrentProgram('client1')).resolves.toMatchObject({ id: 'manual', status: 'active' });
  });

  it('no pasa a vigente mientras otro plan del cliente siga en curso', async () => {
    mockProgramRepository.getByClient.mockResolvedValue([
      plan('actual', { endDate: parseISO('2026-12-20'), freezes: [{ start: '2026-12-05', end: '2026-12-11' }] }),
      plan('manual', { status: 'pending', autoDates: false, startDate: parseISO('2026-12-12'), endDate: parseISO('2027-01-10') })
    ]);

    const programs = await model.getProgramsByClient('client1');

    expect(programs.map(p => [p.id, p.status])).toEqual([['actual', 'active'], ['manual', 'pending']]);
  });
});
