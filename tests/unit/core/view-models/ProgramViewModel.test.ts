import { describe, it, expect, vi, beforeEach } from 'vitest';
import { runInAction } from 'mobx';
import { ProgramViewModel } from '@/core/view-models/ProgramViewModel';
import { ProgramModel } from '@/core/models/ProgramModel';
import { Program } from '@/core/types';
import {
  ProgramNotFoundError,
  ProgramExpiredError,
  ActiveProgramAlreadyExistsError,
  ProgramValidationError,
  InvalidSessionCountError,
  NextProgramAlreadyExistsError,
  PendingProgramNotStartedError,
  ProgramFreezeError
} from '@/core/types/errors';

// Mock del ProgramModel
const mockProgramModel = {
  createProgram: vi.fn(),
  getActiveProgram: vi.fn(),
  renewProgram: vi.fn(),
  expireProgram: vi.fn(),
  updateUsedSessions: vi.fn(),
  getProgramsByTrainer: vi.fn(),
  getProgramsByClient: vi.fn(),
  getPendingSessions: vi.fn(),
  getCurrentProgram: vi.fn(),
  getLatestExpiredProgram: vi.fn(),
  getClientIdsWithoutOngoingPlan: vi.fn(),
  getNextProgram: vi.fn(),
  endProgramEarly: vi.fn(),
  countFutureBookings: vi.fn(),
  countCompletedSessions: vi.fn(),
  computeEndDate: vi.fn(),
  freezeProgram: vi.fn(),
  freezeDaysLeft: vi.fn(),
  countBookingsInRange: vi.fn(),
  today: vi.fn(),
  currentOrNextFreeze: vi.fn()
};

const EMPTY_FORM = {
  name: '',
  description: '',
  trainerId: '',
  clientIds: [],
  planType: 'monthly',
  sessionsOption: '12',
  totalSessions: 12,
  isDuo: false,
  companionName: '',
  startDate: ''
};

describe('ProgramViewModel', () => {
  let programViewModel: ProgramViewModel;

  beforeEach(() => {
    programViewModel = new ProgramViewModel(mockProgramModel as unknown as ProgramModel);
    vi.clearAllMocks();
  });

  describe('Form Data Management', () => {
    it('should update form data with setFormData', () => {
      programViewModel.setFormData('name', 'New Program');
      expect(programViewModel.formData.name).toBe('New Program');

      programViewModel.setFormData('totalSessions', 15);
      expect(programViewModel.formData.totalSessions).toBe(15);
    });

    it('empieza con Mensual y 12 sesiones, sin fecha de inicio (la primera reserva) ni fin que escribir', () => {
      expect(programViewModel.formData).toEqual(EMPTY_FORM);
      expect(programViewModel.formData.startDate).toBe('');
      expect(programViewModel.formData).not.toHaveProperty('endDate');
    });

    it('should update form data with specific setters', () => {
      programViewModel.setFormName('Program Name');
      expect(programViewModel.formData.name).toBe('Program Name');

      programViewModel.setFormDescription('Program Description');
      expect(programViewModel.formData.description).toBe('Program Description');

      programViewModel.setFormTrainerId('trainer1');
      expect(programViewModel.formData.trainerId).toBe('trainer1');

      const clientIds = ['client1', 'client2'];
      programViewModel.setFormClientIds(clientIds);
      expect(programViewModel.formData.clientIds).toEqual(clientIds);

      programViewModel.setFormPlanType('quarterly');
      expect(programViewModel.formData.planType).toBe('quarterly');

      programViewModel.setFormTotalSessions(20);
      expect(programViewModel.formData.totalSessions).toBe(20);
    });

    it('el desplegable de sesiones fija 8, 12 o 16', () => {
      programViewModel.setFormSessionsOption('16');
      expect(programViewModel.formData.sessionsOption).toBe('16');
      expect(programViewModel.formData.totalSessions).toBe(16);
    });

    it('al volver del plan Especial a uno del catálogo con sesiones fuera de 8, 12 o 16, vuelve a 12', () => {
      programViewModel.setFormPlanType('custom');
      programViewModel.setFormTotalSessions(20);

      programViewModel.setFormPlanType('monthly');

      expect(programViewModel.formData.sessionsOption).toBe('12');
      expect(programViewModel.formData.totalSessions).toBe(12);
    });

    it('al volver del plan Especial con 8, 12 o 16 sesiones las conserva en el desplegable', () => {
      programViewModel.setFormPlanType('custom');
      programViewModel.setFormTotalSessions(16);

      programViewModel.setFormPlanType('quarterly');

      expect(programViewModel.formData.sessionsOption).toBe('16');
      expect(programViewModel.formData.totalSessions).toBe(16);
    });

    it('should reset form to initial state', () => {
      programViewModel.setFormName('Program');
      programViewModel.setFormDescription('Description');
      programViewModel.setFormTrainerId('trainer1');
      programViewModel.setFormClientIds(['client1']);
      programViewModel.setFormPlanType('custom');
      programViewModel.setFormTotalSessions(10);

      programViewModel.resetForm();

      expect(programViewModel.formData).toEqual({ ...EMPTY_FORM, trainerId: 'trainer1' });
    });
  });

  describe('Computed Values', () => {
    it('se puede registrar con entrenador, cliente y el plan por defecto (nombre y descripción opcionales)', () => {
      programViewModel.setFormTrainerId('trainer1');
      programViewModel.setFormClientIds(['client1']);

      expect(programViewModel.canCreateProgram).toBe(true);
    });

    it('should return false for canCreateProgram when clients are missing', () => {
      programViewModel.setFormTrainerId('trainer1');
      programViewModel.setFormClientIds([]);

      expect(programViewModel.canCreateProgram).toBe(false);
    });

    it('el plan Especial se registra con el número de sesiones escrito, sin pedir días', () => {
      programViewModel.setFormTrainerId('trainer1');
      programViewModel.setFormClientIds(['client1']);
      programViewModel.setFormPlanType('custom');
      programViewModel.setFormTotalSessions(0);

      expect(programViewModel.canCreateProgram).toBe(false);

      programViewModel.setFormTotalSessions(10);
      expect(programViewModel.canCreateProgram).toBe(true);
    });

    it('un plan del catálogo no se registra con sesiones fuera de 8, 12 o 16', () => {
      programViewModel.setFormTrainerId('trainer1');
      programViewModel.setFormClientIds(['client1']);
      programViewModel.setFormTotalSessions(10);

      expect(programViewModel.canCreateProgram).toBe(false);
    });

    it('sugiere el nombre del plan según los desplegables', () => {
      expect(programViewModel.suggestedName).toBe('Mensual · 12 sesiones');

      programViewModel.setFormPlanType('bimonthly');
      programViewModel.setFormSessionsOption('8');
      expect(programViewModel.suggestedName).toBe('Bimensual · 8 sesiones');

      programViewModel.setFormPlanType('custom');
      programViewModel.setFormTotalSessions(10);
      expect(programViewModel.suggestedName).toBe('Especial · 10 sesiones');
    });

    it('la vista previa del fin supone que la primera sesión es hoy', () => {
      const preview = new Date(2027, 1, 14);
      mockProgramModel.computeEndDate.mockReturnValue(preview);

      expect(programViewModel.endDatePreview).toBe(preview);
      expect(mockProgramModel.computeEndDate).toHaveBeenCalledWith(expect.any(Date), 'monthly');

      programViewModel.setFormPlanType('custom');
      void programViewModel.endDatePreview;
      expect(mockProgramModel.computeEndDate).toHaveBeenLastCalledWith(expect.any(Date), 'custom');
    });

    it('should calculate activeProgramPendingSessions correctly', () => {
      const activeProgram: Program = {
        id: 'program1',
        name: 'Active Program',
        description: 'Current',
        trainerId: 'trainer1',
        clientIds: ['client1'],
        startDate: new Date(),
        endDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        totalSessions: 10,
        usedSessions: 3,
        status: 'active'
      };

      runInAction(() => {
        programViewModel.activeProgram = activeProgram;
      });

      expect(programViewModel.activeProgramPendingSessions).toBe(7);
    });

    it('should return null for activeProgramPendingSessions when no active program', () => {
      expect(programViewModel.activeProgramPendingSessions).toBeNull();
    });

    it('should calculate activeProgramProgress correctly', () => {
      const activeProgram: Program = {
        id: 'program1',
        name: 'Active Program',
        description: 'Current',
        trainerId: 'trainer1',
        clientIds: ['client1'],
        startDate: new Date(),
        endDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        totalSessions: 10,
        usedSessions: 5,
        status: 'active'
      };

      runInAction(() => {
        programViewModel.activeProgram = activeProgram;
      });

      expect(programViewModel.activeProgramProgress).toBe(50);
    });

    it('should return null for activeProgramProgress when no active program', () => {
      expect(programViewModel.activeProgramProgress).toBeNull();
    });

    it('should correctly identify if has active program', () => {
      const activeProgram: Program = {
        id: 'program1',
        name: 'Active Program',
        description: 'Current',
        trainerId: 'trainer1',
        clientIds: ['client1'],
        startDate: new Date(),
        endDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        totalSessions: 10,
        usedSessions: 0,
        status: 'active'
      };

      runInAction(() => {
        programViewModel.activeProgram = activeProgram;
      });

      expect(programViewModel.hasActiveProgram).toBe(true);
    });

    it('should return false hasActiveProgram when program is expired', () => {
      const expiredProgram: Program = {
        id: 'program1',
        name: 'Expired Program',
        description: 'Old',
        trainerId: 'trainer1',
        clientIds: ['client1'],
        startDate: new Date(),
        endDate: new Date(),
        totalSessions: 10,
        usedSessions: 10,
        status: 'expired'
      };

      runInAction(() => {
        programViewModel.activeProgram = expiredProgram;
      });

      expect(programViewModel.hasActiveProgram).toBe(false);
    });
  });

  describe('createProgram', () => {
    const newProgram: Program = {
      id: 'program1',
      name: 'Mensual · 12 sesiones',
      description: '',
      trainerId: 'trainer1',
      clientIds: ['client1'],
      startDate: null,
      endDate: null,
      totalSessions: 12,
      usedSessions: 0,
      status: 'pending',
      planType: 'monthly'
    };

    const fillForm = () => {
      programViewModel.setFormTrainerId('trainer1');
      programViewModel.setFormClientIds(['client1']);
    };

    it('should create program successfully', async () => {
      fillForm();
      mockProgramModel.createProgram.mockResolvedValue(newProgram);

      const result = await programViewModel.createProgram();

      expect(result).toBe(true);
      expect(mockProgramModel.createProgram).toHaveBeenCalledWith({
        name: '',
        description: '',
        trainerId: 'trainer1',
        clientIds: ['client1'],
        planType: 'monthly',
        totalSessions: 12
      });
      expect(programViewModel.programs).toContainEqual(newProgram);
      expect(programViewModel.error).toBeNull();
      expect(programViewModel.showSuccessModal).toBe(true);
      expect(programViewModel.createdProgram).toEqual(newProgram);
      expect(programViewModel.formData).toEqual({ ...EMPTY_FORM, trainerId: 'trainer1' });
      expect(programViewModel.canCreateProgram).toBe(false);
    });

    it('registra un plan Especial con las sesiones escritas', async () => {
      fillForm();
      programViewModel.setFormPlanType('custom');
      programViewModel.setFormTotalSessions(10);
      mockProgramModel.createProgram.mockResolvedValue(newProgram);

      await programViewModel.createProgram();

      expect(mockProgramModel.createProgram).toHaveBeenCalledWith(
        expect.objectContaining({ planType: 'custom', totalSessions: 10 })
      );
    });

    it('should handle validation errors', async () => {
      fillForm();
      const validationError = new ProgramValidationError('totalSessions', 'El plan debe tener al menos 1 sesión');
      mockProgramModel.createProgram.mockRejectedValue(validationError);

      const result = await programViewModel.createProgram();

      expect(result).toBe(false);
      expect(programViewModel.createError).toBe('El plan debe tener al menos 1 sesión');
      expect(programViewModel.error).toBeNull();
    });

    it('should handle active program already exists error', async () => {
      fillForm();
      const error = new ActiveProgramAlreadyExistsError('client1');
      mockProgramModel.createProgram.mockRejectedValue(error);

      const result = await programViewModel.createProgram();

      expect(result).toBe(false);
      expect(programViewModel.createError).toContain('cliente');
    });

    it('permite registrar dos planes seguidos sin recargar ni limpiar el formulario', async () => {
      fillForm();
      mockProgramModel.createProgram.mockResolvedValue(newProgram);
      await programViewModel.createProgram();

      programViewModel.setFormClientIds(['client2']);

      expect(programViewModel.formData.trainerId).toBe('trainer1');
      expect(programViewModel.canCreateProgram).toBe(true);
      await expect(programViewModel.createProgram()).resolves.toBe(true);
      expect(mockProgramModel.createProgram).toHaveBeenCalledTimes(2);
    });

    it('un rechazo tras un éxito cierra el aviso de éxito y muestra un solo error', async () => {
      fillForm();
      mockProgramModel.createProgram.mockResolvedValueOnce(newProgram);
      await programViewModel.createProgram();
      expect(programViewModel.showSuccessModal).toBe(true);

      programViewModel.setFormClientIds(['client1']);
      mockProgramModel.createProgram.mockRejectedValueOnce(new PendingProgramNotStartedError('client1', 'Juan'));
      const result = await programViewModel.createProgram();

      expect(result).toBe(false);
      expect(programViewModel.showSuccessModal).toBe(false);
      expect(programViewModel.createdProgram).toBeNull();
      expect(programViewModel.createError).toContain('aún no empieza');
      expect(programViewModel.error).toBeNull();
    });

    it('un éxito tras un rechazo limpia el error del formulario', async () => {
      fillForm();
      mockProgramModel.createProgram.mockRejectedValueOnce(new PendingProgramNotStartedError('client1', 'Juan'));
      await programViewModel.createProgram();
      expect(programViewModel.createError).not.toBeNull();

      programViewModel.setFormClientIds(['client2']);
      mockProgramModel.createProgram.mockResolvedValueOnce(newProgram);
      await programViewModel.createProgram();

      expect(programViewModel.createError).toBeNull();
      expect(programViewModel.showSuccessModal).toBe(true);
    });

    it('no muestra mensajes de infraestructura: un error que no es de dominio da un mensaje genérico', async () => {
      fillForm();
      mockProgramModel.createProgram.mockRejectedValue(new Error('duplicate key value violates unique constraint "programs_pkey"'));

      await programViewModel.createProgram();

      expect(programViewModel.createError).toBe('No se pudo registrar el plan. Inténtalo de nuevo');
      expect(programViewModel.createError).not.toContain('constraint');
    });

    it('clearCreateError limpia solo el error del formulario', async () => {
      fillForm();
      mockProgramModel.createProgram.mockRejectedValue(new PendingProgramNotStartedError('client1', 'Juan'));
      await programViewModel.createProgram();
      runInAction(() => {
        programViewModel.error = 'otro error';
      });

      programViewModel.clearCreateError();

      expect(programViewModel.createError).toBeNull();
      expect(programViewModel.error).toBe('otro error');
    });

    it('should return false when form is incomplete', async () => {
      programViewModel.setFormTrainerId('trainer1');

      const result = await programViewModel.createProgram();

      expect(result).toBe(false);
      expect(programViewModel.createError).toBe('Faltan datos para crear el programa');
      expect(mockProgramModel.createProgram).not.toHaveBeenCalled();
    });
  });

  describe('renewProgram', () => {
    const current: Program = {
      id: 'program1',
      name: 'Mensual · 12 sesiones',
      description: '',
      trainerId: 'trainer1',
      clientIds: ['client1'],
      startDate: new Date(),
      endDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      totalSessions: 12,
      usedSessions: 6,
      status: 'active'
    };
    const next: Program = {
      ...current,
      id: 'program2',
      name: 'Bimensual · 16 sesiones',
      startDate: null,
      endDate: null,
      totalSessions: 16,
      usedSessions: 0,
      status: 'pending',
      previousProgramId: 'program1'
    };
    const nextPlan = { planType: 'bimonthly' as const, totalSessions: 16 };

    it('registra el siguiente plan y el actual sigue en la lista sin cambios (hito 3)', async () => {
      runInAction(() => {
        programViewModel.programs = [current];
      });
      mockProgramModel.renewProgram.mockResolvedValue(next);

      const result = await programViewModel.renewProgram('program1', nextPlan);

      expect(result).toBe(true);
      expect(mockProgramModel.renewProgram).toHaveBeenCalledWith('program1', nextPlan);
      expect(programViewModel.error).toBeNull();
      expect(programViewModel.programs).toContainEqual(next);
      expect(programViewModel.programs.find(p => p.id === 'program1')?.status).toBe('active');
    });

    it('should handle program not found error', async () => {
      mockProgramModel.renewProgram.mockRejectedValue(new ProgramNotFoundError('program1'));

      const result = await programViewModel.renewProgram('program1', nextPlan);

      expect(result).toBe(false);
      expect(programViewModel.error).toContain('no fue encontrado');
    });

    it('should handle expired program error', async () => {
      mockProgramModel.renewProgram.mockRejectedValue(new ProgramExpiredError('program1'));

      const result = await programViewModel.renewProgram('program1', nextPlan);

      expect(result).toBe(false);
      expect(programViewModel.error).toContain('expirado');
    });

    it('muestra el aviso si ya tiene un plan siguiente', async () => {
      mockProgramModel.renewProgram.mockRejectedValue(new NextProgramAlreadyExistsError('client1', 'Ana'));

      const result = await programViewModel.renewProgram('program1', nextPlan);

      expect(result).toBe(false);
      expect(programViewModel.error).toContain('ya tiene registrado su siguiente plan');
    });
  });

  describe('terminar un plan antes de tiempo (hito 3)', () => {
    const active: Program = {
      id: 'program1',
      name: 'Mensual · 12 sesiones',
      description: '',
      trainerId: 'trainer1',
      clientIds: ['client1'],
      startDate: new Date(2026, 11, 1),
      endDate: new Date(2026, 11, 31),
      totalSessions: 12,
      usedSessions: 6,
      status: 'active'
    };

    it('reemplaza el plan en la lista por el terminado', async () => {
      const ended: Program = { ...active, status: 'expired', endDate: new Date(2026, 11, 12), endedEarlyOn: new Date(2026, 11, 12) };
      runInAction(() => {
        programViewModel.programs = [active];
        programViewModel.activeProgram = active;
      });
      mockProgramModel.endProgramEarly.mockResolvedValue(ended);

      const result = await programViewModel.endProgramEarly('program1');

      expect(result).toBe(true);
      expect(programViewModel.programs).toEqual([ended]);
      expect(programViewModel.activeProgram).toBeNull();
      expect(programViewModel.error).toBeNull();
    });

    it('si falla, muestra el motivo', async () => {
      mockProgramModel.endProgramEarly.mockRejectedValue(
        new ProgramValidationError('status', 'Solo se puede terminar un plan vigente o congelado')
      );

      const result = await programViewModel.endProgramEarly('program1');

      expect(result).toBe(false);
      expect(programViewModel.error).toBe('Solo se puede terminar un plan vigente o congelado');
    });

    it('cuenta las citas futuras del plan; si falla, cero', async () => {
      mockProgramModel.countFutureBookings.mockResolvedValueOnce(3);
      await expect(programViewModel.countFutureBookings('program1')).resolves.toBe(3);

      mockProgramModel.countFutureBookings.mockRejectedValueOnce(new Error('sin red'));
      await expect(programViewModel.countFutureBookings('program1')).resolves.toBe(0);
    });

    it('al cargar el plan del cliente también carga su siguiente plan', async () => {
      const next: Program = { ...active, id: 'program2', status: 'pending', startDate: null, endDate: null, usedSessions: 0 };
      mockProgramModel.getCurrentProgram.mockResolvedValue(active);
      mockProgramModel.getNextProgram.mockResolvedValue(next);

      await programViewModel.loadActiveProgram('client1');

      expect(programViewModel.activeProgram).toEqual(active);
      expect(programViewModel.nextProgram).toEqual(next);
    });

    it('sin plan siguiente, nextProgram queda vacío', async () => {
      mockProgramModel.getCurrentProgram.mockResolvedValue(active);
      mockProgramModel.getNextProgram.mockResolvedValue(null);

      await programViewModel.loadActiveProgram('client1');

      expect(programViewModel.nextProgram).toBeNull();
    });
  });

  describe('congelar un plan (hito 4)', () => {
    const active: Program = {
      id: 'program1',
      name: 'Mensual · 12 sesiones',
      description: '',
      trainerId: 'trainer1',
      clientIds: ['client1'],
      startDate: new Date(2026, 11, 1),
      endDate: new Date(2026, 11, 31),
      totalSessions: 12,
      usedSessions: 6,
      status: 'active',
      freezeDaysAllowed: 7
    };

    it('reemplaza el plan en la lista por el congelado y devuelve las citas canceladas', async () => {
      const frozen: Program = { ...active, status: 'frozen', endDate: new Date(2027, 0, 3), freezes: [{ start: '2026-12-12', end: '2026-12-14' }] };
      runInAction(() => {
        programViewModel.programs = [active];
      });
      mockProgramModel.freezeProgram.mockResolvedValue({ program: frozen, cancelled: 2 });

      const result = await programViewModel.freezeProgram('program1', '2026-12-12', 3);

      expect(mockProgramModel.freezeProgram).toHaveBeenCalledWith('program1', '2026-12-12', 3);
      expect(result).toBe(2);
      expect(programViewModel.programs).toEqual([frozen]);
      expect(programViewModel.error).toBeNull();
    });

    it('pasa la extensión aprobada al modelo (hito 11)', async () => {
      runInAction(() => {
        programViewModel.programs = [active];
      });
      mockProgramModel.freezeProgram.mockResolvedValue({ program: active, cancelled: 0 });

      await programViewModel.freezeProgram('program1', '2026-12-12', 20, { note: 'Indicación médica' });

      expect(mockProgramModel.freezeProgram).toHaveBeenCalledWith('program1', '2026-12-12', 20, { note: 'Indicación médica' });
    });

    it('sin nota en la extensión muestra el motivo (hito 11)', async () => {
      mockProgramModel.freezeProgram.mockRejectedValue(new ProgramFreezeError('note_required'));

      await programViewModel.freezeProgram('program1', '2026-12-12', 20, { note: '' });

      expect(programViewModel.error).toBe('Para pasar de los días incluidos, aprueba la extensión y escribe una nota corta.');
    });

    it('si falla, devuelve null y muestra el motivo', async () => {
      mockProgramModel.freezeProgram.mockRejectedValue(new ProgramFreezeError('overlap'));

      const result = await programViewModel.freezeProgram('program1', '2026-12-12', 3);

      expect(result).toBeNull();
      expect(programViewModel.error).toBe('Ese periodo se cruza con otro congelamiento del plan.');
    });

    it('pide enviar los avisos cuando el congelamiento canceló citas (avisos hito 3)', async () => {
      const notices = { flush: vi.fn() };
      const vm = new ProgramViewModel(mockProgramModel as unknown as ProgramModel, notices);
      mockProgramModel.freezeProgram.mockResolvedValue({ program: active, cancelled: 2 });

      await vm.freezeProgram('program1', '2026-12-12', 3);

      expect(notices.flush).toHaveBeenCalledTimes(1);
    });

    it('no pide avisos si no canceló ninguna cita o si falla (avisos hito 3)', async () => {
      const notices = { flush: vi.fn() };
      const vm = new ProgramViewModel(mockProgramModel as unknown as ProgramModel, notices);
      mockProgramModel.freezeProgram.mockResolvedValueOnce({ program: active, cancelled: 0 });
      await vm.freezeProgram('program1', '2026-12-12', 3);

      mockProgramModel.freezeProgram.mockRejectedValueOnce(new ProgramFreezeError('overlap'));
      await vm.freezeProgram('program1', '2026-12-12', 3);

      expect(notices.flush).not.toHaveBeenCalled();
    });

    it('cuenta las citas del periodo; si falla, cero', async () => {
      mockProgramModel.countBookingsInRange.mockResolvedValueOnce(2);
      await expect(programViewModel.countBookingsInRange('program1', '2026-12-12', 3)).resolves.toBe(2);

      mockProgramModel.countBookingsInRange.mockRejectedValueOnce(new Error('sin red'));
      await expect(programViewModel.countBookingsInRange('program1', '2026-12-12', 3)).resolves.toBe(0);
    });

    it('los días que quedan vienen del modelo', () => {
      mockProgramModel.freezeDaysLeft.mockReturnValue(4);
      expect(programViewModel.freezeDaysLeft(active)).toBe(4);
    });

    it('hoy y el periodo a mostrar vienen del modelo', () => {
      const period = { start: '2026-12-12', end: '2026-12-14' };
      mockProgramModel.today.mockReturnValue('2026-12-12');
      mockProgramModel.currentOrNextFreeze.mockReturnValue(period);

      expect(programViewModel.today).toBe('2026-12-12');
      expect(programViewModel.currentOrNextFreeze(active)).toEqual(period);
      expect(mockProgramModel.currentOrNextFreeze).toHaveBeenCalledWith(active);
    });
  });

  describe('expireProgram', () => {
    it('should expire program successfully', async () => {
      const program: Program = {
        id: 'program1',
        name: 'Program to Expire',
        description: 'Test',
        trainerId: 'trainer1',
        clientIds: ['client1'],
        startDate: new Date(),
        endDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        totalSessions: 10,
        usedSessions: 5,
        status: 'active'
      };

      runInAction(() => {
        programViewModel.programs = [program];
        programViewModel.activeProgram = program;
      });

      mockProgramModel.expireProgram.mockResolvedValue(undefined);

      const result = await programViewModel.expireProgram('program1');

      expect(result).toBe(true);
      expect(programViewModel.error).toBeNull();
      expect(programViewModel.activeProgram).toBeNull();
      const expiredProgram = programViewModel.programs.find(p => p.id === 'program1');
      expect(expiredProgram?.status).toBe('expired');
    });

    it('should handle program not found error', async () => {
      mockProgramModel.expireProgram.mockRejectedValue(new ProgramNotFoundError('program1'));

      const result = await programViewModel.expireProgram('program1');

      expect(result).toBe(false);
      expect(programViewModel.error).toContain('no fue encontrado');
    });
  });

  describe('updateUsedSessions', () => {
    it('should update used sessions successfully', async () => {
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

      const updatedProgram: Program = {
        ...program,
        usedSessions: 7
      };

      runInAction(() => {
        programViewModel.programs = [program];
        programViewModel.activeProgram = program;
      });

      mockProgramModel.updateUsedSessions.mockResolvedValue(updatedProgram);

      const result = await programViewModel.updateUsedSessions('program1', 7);

      expect(result).toBe(true);
      expect(programViewModel.error).toBeNull();
      expect(programViewModel.activeProgram?.usedSessions).toBe(7);
      const updated = programViewModel.programs.find(p => p.id === 'program1');
      expect(updated?.usedSessions).toBe(7);
    });

    it('should handle invalid session count error', async () => {
      mockProgramModel.updateUsedSessions.mockRejectedValue(
        new InvalidSessionCountError(15, 10)
      );

      const result = await programViewModel.updateUsedSessions('program1', 15);

      expect(result).toBe(false);
      expect(programViewModel.error).toContain('no pueden exceder');
    });
  });

  describe('loadPrograms', () => {
    it('should load programs by trainer', async () => {
      const programs: Program[] = [
        {
          id: 'program1',
          name: 'Program 1',
          description: 'Test 1',
          trainerId: 'trainer1',
          clientIds: ['client1'],
          startDate: new Date(),
          endDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
          totalSessions: 10,
          usedSessions: 0,
          status: 'active'
        }
      ];

      mockProgramModel.getProgramsByTrainer.mockResolvedValue(programs);

      await programViewModel.loadPrograms('trainer1');

      expect(programViewModel.programs).toEqual(programs);
      expect(programViewModel.error).toBeNull();
    });
  });

  describe('loadProgramsByClient', () => {
    it('should load programs by client and set active program', async () => {
      const activeProgram: Program = {
        id: 'program1',
        name: 'Active Program',
        description: 'Current',
        trainerId: 'trainer1',
        clientIds: ['client1'],
        startDate: new Date(),
        endDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        totalSessions: 10,
        usedSessions: 0,
        status: 'active'
      };

      const expiredProgram: Program = {
        ...activeProgram,
        id: 'program2',
        status: 'expired'
      };

      const programs = [expiredProgram, activeProgram];

      mockProgramModel.getProgramsByClient.mockResolvedValue(programs);

      await programViewModel.loadProgramsByClient('client1');

      expect(programViewModel.programs).toEqual(programs);
      expect(programViewModel.activeProgram).toEqual(activeProgram);
      expect(programViewModel.error).toBeNull();
    });
  });

  describe('loadActiveProgram', () => {
    it('carga el plan en curso del cliente, también si está pendiente de inicio', async () => {
      const pendingProgram: Program = {
        id: 'program1',
        name: 'Mensual · 12 sesiones',
        description: '',
        trainerId: 'trainer1',
        clientIds: ['client1'],
        startDate: null,
        endDate: null,
        totalSessions: 12,
        usedSessions: 0,
        status: 'pending'
      };

      mockProgramModel.getCurrentProgram.mockResolvedValue(pendingProgram);

      await programViewModel.loadActiveProgram('client1');

      expect(mockProgramModel.getCurrentProgram).toHaveBeenCalledWith('client1');
      expect(programViewModel.activeProgram).toEqual(pendingProgram);
      expect(programViewModel.hasCurrentProgram).toBe(true);
      expect(programViewModel.hasActiveProgram).toBe(false);
      expect(programViewModel.error).toBeNull();
    });

    it('should set activeProgram to null when no active program exists', async () => {
      mockProgramModel.getCurrentProgram.mockResolvedValue(null);

      await programViewModel.loadActiveProgram('client1');

      expect(programViewModel.activeProgram).toBeNull();
      expect(programViewModel.hasCurrentProgram).toBe(false);
      expect(programViewModel.error).toBeNull();
    });

    it('si la carga falla sin detalle, el mensaje habla de "tu plan" (hito 7)', async () => {
      mockProgramModel.getCurrentProgram.mockRejectedValue('falla');

      await programViewModel.loadActiveProgram('client1');

      expect(programViewModel.error).toBe('Error cargando tu plan');
    });

    it('sin id de cliente no consulta ni borra el plan ya cargado', async () => {
      const duo = { id: 'p-duo', isDuo: true, status: 'active' } as unknown as Program;
      mockProgramModel.getCurrentProgram.mockResolvedValue(duo);
      await programViewModel.loadActiveProgram('client1');
      mockProgramModel.getCurrentProgram.mockClear();

      await programViewModel.loadActiveProgram('');

      expect(mockProgramModel.getCurrentProgram).not.toHaveBeenCalled();
      expect(programViewModel.activeProgram).toEqual(duo);
    });

    it('si dos cargas se cruzan, gana la última que se pidió aunque llegue antes', async () => {
      const older = { id: 'viejo', isDuo: false, status: 'active' } as unknown as Program;
      const newer = { id: 'nuevo', isDuo: true, status: 'active' } as unknown as Program;
      let releaseOlder: (p: Program) => void = () => {};
      mockProgramModel.getCurrentProgram
        .mockImplementationOnce(() => new Promise<Program>((resolve) => { releaseOlder = resolve; }))
        .mockResolvedValueOnce(newer);
      mockProgramModel.getNextProgram.mockResolvedValue(null);

      const first = programViewModel.loadActiveProgram('client1');
      await programViewModel.loadActiveProgram('client1');
      releaseOlder(older);
      await first;

      expect(programViewModel.activeProgram).toEqual(newer);
    });
  });

  describe('Error Management', () => {
    it('should clear error', () => {
      runInAction(() => {
        programViewModel.error = 'Some error';
      });

      programViewModel.clearError();

      expect(programViewModel.error).toBeNull();
    });
  });

  describe('Modal Management', () => {
    it('should open success modal with created program', () => {
      const program: Program = {
        id: 'program1',
        name: 'New Program',
        description: 'Test',
        trainerId: 'trainer1',
        clientIds: ['client1'],
        startDate: new Date(),
        endDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        totalSessions: 10,
        usedSessions: 0,
        status: 'active'
      };

      programViewModel.openSuccessModal(program);

      expect(programViewModel.showSuccessModal).toBe(true);
      expect(programViewModel.createdProgram).toEqual(program);
    });

    it('should close success modal', () => {
      const program: Program = {
        id: 'program1',
        name: 'New Program',
        description: 'Test',
        trainerId: 'trainer1',
        clientIds: ['client1'],
        startDate: new Date(),
        endDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        totalSessions: 10,
        usedSessions: 0,
        status: 'active'
      };

      programViewModel.openSuccessModal(program);
      programViewModel.closeSuccessModal();

      expect(programViewModel.showSuccessModal).toBe(false);
      expect(programViewModel.createdProgram).toBeNull();
    });
  });

  describe('Loading State', () => {
    it('should manage loading state during async operations', async () => {
      const program: Program = {
        id: 'program1',
        name: 'Program',
        description: 'Test',
        trainerId: 'trainer1',
        clientIds: ['client1'],
        startDate: new Date(Date.now() + 24 * 60 * 60 * 1000),
        endDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        totalSessions: 12,
        usedSessions: 0,
        status: 'active'
      };

      programViewModel.setFormName(program.name);
      programViewModel.setFormDescription(program.description);
      programViewModel.setFormTrainerId(program.trainerId);
      programViewModel.setFormClientIds(program.clientIds);
      programViewModel.setFormTotalSessions(program.totalSessions);

      mockProgramModel.createProgram.mockImplementation(
        () => new Promise(resolve => setTimeout(() => resolve(program), 100))
      );

      const promise = programViewModel.createProgram();

      expect(programViewModel.isLoading).toBe(true);

      await promise;

      expect(programViewModel.isLoading).toBe(false);
    });
  });
});

describe('ProgramViewModel: plan vencido y clientes sin plan (hito 2)', () => {
  let vm: ProgramViewModel;
  const expired = {
    id: 'old', name: 'Mensual · 12 sesiones', description: '', trainerId: 't1', clientIds: ['c1'],
    startDate: new Date(2026, 10, 1), endDate: new Date(2026, 11, 1), totalSessions: 12, usedSessions: 12,
    status: 'expired' as const
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vm = new ProgramViewModel(mockProgramModel as unknown as ProgramModel);
  });

  it('sin plan en curso carga el último plan vencido', async () => {
    mockProgramModel.getCurrentProgram.mockResolvedValue(null);
    mockProgramModel.getLatestExpiredProgram.mockResolvedValue(expired);

    await vm.loadActiveProgram('c1');

    expect(vm.activeProgram).toBeNull();
    expect(vm.expiredProgram).toEqual(expired);
  });

  it('con plan en curso no muestra ningún plan vencido', async () => {
    mockProgramModel.getCurrentProgram.mockResolvedValue({ ...expired, id: 'new', status: 'pending' });

    await vm.loadActiveProgram('c1');

    expect(vm.expiredProgram).toBeNull();
    expect(mockProgramModel.getLatestExpiredProgram).not.toHaveBeenCalled();
  });

  it('carga los clientes sin plan en curso', async () => {
    mockProgramModel.getClientIdsWithoutOngoingPlan.mockResolvedValue(['c2']);

    await vm.loadClientsWithoutPlan(['c1', 'c2']);

    expect(mockProgramModel.getClientIdsWithoutOngoingPlan).toHaveBeenCalledWith(['c1', 'c2']);
    expect(vm.clientsWithoutPlan).toEqual(['c2']);
  });

  it('si falla la carga de clientes sin plan, deja la lista vacía y muestra el error', async () => {
    mockProgramModel.getClientIdsWithoutOngoingPlan.mockRejectedValue(new Error('sin conexión'));

    await vm.loadClientsWithoutPlan(['c1']);

    expect(vm.clientsWithoutPlan).toEqual([]);
    expect(vm.error).toBe('sin conexión');
  });
});

describe('ProgramViewModel: plan dúo en el formulario (hito 5)', () => {
  let vm: ProgramViewModel;

  beforeEach(() => {
    vm = new ProgramViewModel(mockProgramModel as unknown as ProgramModel);
    vi.clearAllMocks();
  });

  const fillDuo = () => {
    vm.setFormTrainerId('trainer1');
    vm.setFormClientIds(['client1']);
    vm.setFormIsDuo(true);
  };

  it('el dúo se ofrece solo con Mensual o Trimestral', () => {
    expect(vm.canBeDuo).toBe(true);
    vm.setFormPlanType('quarterly');
    expect(vm.canBeDuo).toBe(true);
    vm.setFormPlanType('bimonthly');
    expect(vm.canBeDuo).toBe(false);
    vm.setFormPlanType('custom');
    expect(vm.canBeDuo).toBe(false);
  });

  it('cambiar a Bimensual o Especial quita el dúo y el acompañante', () => {
    fillDuo();
    vm.setFormCompanionName('Ana');

    vm.setFormPlanType('bimonthly');

    expect(vm.formData.isDuo).toBe(false);
    expect(vm.formData.companionName).toBe('');
  });

  it('desmarcar el dúo borra el nombre del acompañante', () => {
    fillDuo();
    vm.setFormCompanionName('Ana');

    vm.setFormIsDuo(false);

    expect(vm.formData.companionName).toBe('');
  });

  it('no marca el dúo con un plan que no lo admite', () => {
    vm.setFormPlanType('bimonthly');
    vm.setFormIsDuo(true);
    expect(vm.formData.isDuo).toBe(false);
  });

  it('el dúo pide exactamente un cliente: el representante', () => {
    fillDuo();
    expect(vm.canCreateProgram).toBe(true);

    vm.setFormClientIds(['client1', 'client2']);
    expect(vm.canCreateProgram).toBe(false);
  });

  it('el acompañante es opcional', () => {
    fillDuo();
    expect(vm.formData.companionName).toBe('');
    expect(vm.canCreateProgram).toBe(true);
  });

  it('el nombre sugerido dice que es dúo', () => {
    fillDuo();
    expect(vm.suggestedName).toBe('Mensual dúo · 12 sesiones');
  });

  it('registra el plan dúo con el nombre del acompañante', async () => {
    fillDuo();
    vm.setFormCompanionName('  Ana Pérez  ');
    mockProgramModel.createProgram.mockResolvedValue({ id: 'p1' } as Program);

    await vm.createProgram();

    expect(mockProgramModel.createProgram).toHaveBeenCalledWith({
      name: '',
      description: '',
      trainerId: 'trainer1',
      clientIds: ['client1'],
      planType: 'monthly',
      totalSessions: 12,
      isDuo: true,
      companionName: 'Ana Pérez'
    });
  });

  it('un dúo sin acompañante no envía nombre', async () => {
    fillDuo();
    mockProgramModel.createProgram.mockResolvedValue({ id: 'p1' } as Program);

    await vm.createProgram();

    const sent = mockProgramModel.createProgram.mock.calls[0][0];
    expect(sent.isDuo).toBe(true);
    expect(sent).not.toHaveProperty('companionName');
  });

  it('limpiar el formulario quita el dúo', () => {
    fillDuo();
    vm.setFormCompanionName('Ana');

    vm.resetForm();

    expect(vm.formData.isDuo).toBe(false);
    expect(vm.formData.companionName).toBe('');
  });
});

describe('ProgramViewModel: vistas Plan → Sesiones → Clientes (hito 6)', () => {
  let vm: ProgramViewModel;

  const plan = (id: string, overrides: Partial<Program> = {}): Program => ({
    id,
    name: 'Plan',
    description: '',
    trainerId: 't1',
    clientIds: [`c-${id}`],
    startDate: null,
    endDate: null,
    totalSessions: 8,
    usedSessions: 1,
    status: 'active',
    planType: 'monthly',
    ...overrides
  });

  beforeEach(() => {
    vm = new ProgramViewModel(mockProgramModel as unknown as ProgramModel);
    vi.clearAllMocks();
    runInAction(() => {
      vm.programs = [
        plan('a'),
        plan('b', { totalSessions: 12 }),
        plan('c'),
        plan('d', { isDuo: true, companionName: 'Ana' })
      ];
    });
  });

  it('empieza en la lista de planes con los clientes de cada uno', () => {
    expect(vm.browsePlan).toBeNull();
    expect(vm.browseSessions).toBeNull();
    expect(vm.planSummary.find(s => s.category === 'monthly')?.clientCount).toBe(3);
    expect(vm.planSummary.find(s => s.category === 'duo-monthly')?.clientCount).toBe(1);
  });

  it('al abrir un plan muestra sus grupos de sesiones', () => {
    vm.openPlan('monthly');

    expect(vm.browsePlan).toBe('monthly');
    expect(vm.browseSessionGroups).toEqual([
      { totalSessions: 8, clientCount: 2 },
      { totalSessions: 12, clientCount: 1 }
    ]);
  });

  it('al abrir un grupo de sesiones muestra sus clientes', () => {
    vm.openPlan('monthly');
    vm.openSessions(8);

    expect(vm.browseSessions).toBe(8);
    expect(vm.browseClientRows.map(r => r.programId)).toEqual(['a', 'c']);
  });

  it('volver a las sesiones deja el plan abierto', () => {
    vm.openPlan('monthly');
    vm.openSessions(8);

    vm.backToSessions();

    expect(vm.browsePlan).toBe('monthly');
    expect(vm.browseSessions).toBeNull();
    expect(vm.browseClientRows).toEqual([]);
  });

  it('volver a los planes cierra el plan y las sesiones', () => {
    vm.openPlan('monthly');
    vm.openSessions(8);

    vm.backToPlans();

    expect(vm.browsePlan).toBeNull();
    expect(vm.browseSessions).toBeNull();
    expect(vm.browseSessionGroups).toEqual([]);
  });

  it('empieza mostrando los planes en curso', () => {
    expect(vm.browseScope).toBe('ongoing');
  });

  it('al pasar al historial cuenta solo planes vencidos o terminados y vuelve a la lista de planes', () => {
    runInAction(() => {
      vm.programs = [...vm.programs, plan('old', { status: 'expired' })];
    });
    vm.openPlan('monthly');
    vm.openSessions(8);

    vm.setBrowseScope('history');

    expect(vm.browseScope).toBe('history');
    expect(vm.browsePlan).toBeNull();
    expect(vm.browseSessions).toBeNull();
    expect(vm.planSummary.find(s => s.category === 'monthly')?.clientCount).toBe(1);
    vm.openPlan('monthly');
    vm.openSessions(8);
    expect(vm.browseClientRows.map(r => r.programId)).toEqual(['old']);
  });

  it('abrir otro plan empieza en sus sesiones', () => {
    vm.openPlan('monthly');
    vm.openSessions(8);

    vm.openPlan('duo-monthly');

    expect(vm.browseSessions).toBeNull();
  });

  it('al recargar los planes la navegación se mantiene y se recalcula', async () => {
    vm.openPlan('monthly');
    vm.openSessions(8);
    mockProgramModel.getProgramsByTrainer.mockResolvedValue([plan('a'), plan('z')]);

    await vm.loadPrograms('t1');

    expect(vm.browsePlan).toBe('monthly');
    expect(vm.browseClientRows.map(r => r.programId)).toEqual(['a', 'z']);
  });
});

describe('ProgramViewModel: fecha de inicio manual (hito 10)', () => {
  let vm: ProgramViewModel;
  const created = { id: 'p1', status: 'pending' } as unknown as Program;

  beforeEach(() => {
    vi.clearAllMocks();
    vm = new ProgramViewModel(mockProgramModel as unknown as ProgramModel);
    vm.setFormTrainerId('trainer1');
    vm.setFormClientIds(['client1']);
    mockProgramModel.createProgram.mockResolvedValue(created);
  });

  it('envía la fecha de inicio escrita y limpia el formulario', async () => {
    vm.setFormStartDate('2026-12-20');

    await vm.createProgram();

    expect(mockProgramModel.createProgram).toHaveBeenCalledWith(
      expect.objectContaining({ planType: 'monthly', totalSessions: 12, startDate: '2026-12-20' })
    );
    expect(vm.formData.startDate).toBe('');
  });

  it('sin fecha de inicio no la envía: empieza con la primera reserva', async () => {
    await vm.createProgram();

    expect(mockProgramModel.createProgram.mock.calls[0][0]).not.toHaveProperty('startDate');
  });

  it('la vista previa del fin parte de la fecha de inicio si la hay', () => {
    vm.setFormStartDate('2026-12-20');
    void vm.endDatePreview;

    const [start, planType] = mockProgramModel.computeEndDate.mock.calls[0];
    expect([start.getFullYear(), start.getMonth(), start.getDate(), planType]).toEqual([2026, 11, 20, 'monthly']);
  });

  it('sin fecha de inicio no hay fin conocido salvo la vista previa desde hoy', () => {
    expect(vm.hasManualStart).toBe(false);
    vm.setFormStartDate('2026-12-20');
    expect(vm.hasManualStart).toBe(true);
    vm.setFormStartDate('');
    expect(vm.hasManualStart).toBe(false);
  });
});

describe('ProgramViewModel: sesiones realizadas (QA #297, hito 2)', () => {
  const activeProgram: Program = {
    id: 'program1',
    name: 'Mensual · 12 sesiones',
    description: '',
    trainerId: 'trainer1',
    clientIds: ['client1'],
    startDate: new Date(),
    endDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    totalSessions: 12,
    usedSessions: 5,
    status: 'active'
  };
  let vm: ProgramViewModel;

  beforeEach(() => {
    vm = new ProgramViewModel(mockProgramModel as unknown as ProgramModel);
    vi.clearAllMocks();
    mockProgramModel.getCurrentProgram.mockResolvedValue(activeProgram);
    mockProgramModel.getNextProgram.mockResolvedValue(null);
    mockProgramModel.getLatestExpiredProgram.mockResolvedValue(null);
  });

  it('carga las sesiones realizadas junto con el plan, sin tocar usedSessions', async () => {
    mockProgramModel.countCompletedSessions.mockResolvedValue(2);

    await vm.loadActiveProgram('client1');

    expect(mockProgramModel.countCompletedSessions).toHaveBeenCalledWith('program1');
    expect(vm.completedSessions).toBe(2);
    expect(vm.activeProgram?.usedSessions).toBe(5);
    expect(vm.activeProgramPendingSessions).toBe(7);
  });

  it('si el conteo falla, el plan igual se carga y las realizadas quedan sin dato', async () => {
    mockProgramModel.countCompletedSessions.mockRejectedValue(new Error('boom'));

    await vm.loadActiveProgram('client1');

    expect(vm.activeProgram?.id).toBe('program1');
    expect(vm.completedSessions).toBeNull();
    expect(vm.error).toBeNull();
  });

  it('sin plan en curso no hay sesiones realizadas', async () => {
    mockProgramModel.getCurrentProgram.mockResolvedValue(null);

    await vm.loadActiveProgram('client1');

    expect(mockProgramModel.countCompletedSessions).not.toHaveBeenCalled();
    expect(vm.completedSessions).toBeNull();
  });
});
