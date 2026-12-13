import { describe, it, expect, vi, beforeEach } from 'vitest';
import { BusinessHoursViewModel } from '@/core/view-models/BusinessHoursViewModel';
import { BusinessHoursModel } from '@/core/models/BusinessHoursModel';
import { BusinessHoursSaveError } from '@/core/types/errors';
import { BusinessHoursChange, WeeklyBusinessHours } from '@/core/types';
import { DEFAULT_BUSINESS_HOURS } from '@/core/utils/businessHours';

// Pantalla del horario del gimnasio para el administrador (PRD horario-atencion-gym, hito 3)

const SUNDAY_OPEN: WeeklyBusinessHours = DEFAULT_BUSINESS_HOURS.map(d =>
  d.weekday === 0 ? { weekday: 0, isOpen: true, opensAt: '08:00', lastStartAt: '12:00' } : { ...d },
);

const CHANGE: BusinessHoursChange = {
  id: 'c1',
  changedAt: '2026-12-10T15:00:00Z',
  effectiveFrom: '2026-12-20',
  changedByName: 'Diego',
  hours: SUNDAY_OPEN,
};

function mockModel() {
  return {
    today: vi.fn().mockReturnValue('2026-12-13'),
    isAdmin: vi.fn().mockResolvedValue(true),
    getOverview: vi.fn().mockResolvedValue({
      current: { effectiveFrom: '2000-01-01', hours: DEFAULT_BUSINESS_HOURS },
      upcoming: [{ effectiveFrom: '2026-12-20', hours: SUNDAY_OPEN }],
    }),
    listChanges: vi.fn().mockResolvedValue([CHANGE]),
    countBookingsOutside: vi.fn().mockResolvedValue(3),
    save: vi.fn().mockResolvedValue(undefined),
  };
}

describe('BusinessHoursViewModel', () => {
  let model: ReturnType<typeof mockModel>;
  let vm: BusinessHoursViewModel;

  beforeEach(() => {
    model = mockModel();
    vm = new BusinessHoursViewModel(model as unknown as BusinessHoursModel);
  });

  describe('permiso de administrador', () => {
    it('sabe si la cuenta es administradora', async () => {
      expect(vm.isAdmin).toBe(false);
      await vm.checkAdmin();
      expect(vm.isAdmin).toBe(true);
    });

    it('si no se puede comprobar, no muestra la pantalla', async () => {
      model.isAdmin.mockRejectedValue(new Error('sin red'));
      await vm.checkAdmin();
      expect(vm.isAdmin).toBe(false);
    });
  });

  describe('carga', () => {
    it('carga el horario vigente, los cambios programados y el historial; el borrador parte del vigente y rige desde hoy', async () => {
      await vm.load();

      expect(vm.isLoading).toBe(false);
      expect(vm.error).toBeNull();
      expect(vm.current?.hours).toEqual(DEFAULT_BUSINESS_HOURS);
      expect(vm.upcoming).toHaveLength(1);
      expect(vm.changes).toEqual([CHANGE]);
      expect(vm.effectiveFrom).toBe('2026-12-13');
      expect(vm.minDate).toBe('2026-12-13');
      expect(vm.draft).toEqual(DEFAULT_BUSINESS_HOURS);
      expect(vm.draft).not.toBe(DEFAULT_BUSINESS_HOURS);
    });

    it('muestra un error si no carga', async () => {
      model.getOverview.mockRejectedValue(new Error('No se pudo leer el horario de atención'));
      await vm.load();
      expect(vm.error).toBe('No se pudo leer el horario de atención');
      expect(vm.isLoading).toBe(false);
    });

    it('si solo falla el historial, el horario se puede editar igual', async () => {
      model.listChanges.mockRejectedValue(new Error('sin red'));
      await vm.load();
      expect(vm.error).toBeNull();
      expect(vm.current).not.toBeNull();
      expect(vm.changesError).toBe('No se pudo cargar el historial de cambios');
    });
  });

  describe('edición', () => {
    beforeEach(async () => {
      await vm.load();
    });

    it('abre un día cerrado con horas por defecto y cierra un día abierto', () => {
      vm.setOpen(0, true);
      expect(vm.dayOf(0)).toEqual({ weekday: 0, isOpen: true, opensAt: '06:00', lastStartAt: '20:00' });
      vm.setOpen(6, false);
      expect(vm.dayOf(6).isOpen).toBe(false);
    });

    it('cambia las horas de un día', () => {
      vm.setOpensAt(1, '07:00');
      vm.setLastStartAt(1, '19:30');
      expect(vm.dayOf(1)).toMatchObject({ opensAt: '07:00', lastStartAt: '19:30' });
    });

    it('avisa del problema del horario y no deja revisar', async () => {
      vm.setOpensAt(3, '21:00');
      expect(vm.problem).toBe('Miércoles: la apertura debe ser antes o igual al último inicio');
      expect(vm.canReview).toBe(false);
      await vm.review();
      expect(model.countBookingsOutside).not.toHaveBeenCalled();
    });

    it('avisa si la fecha es pasada o vacía', () => {
      vm.setEffectiveFrom('2026-12-12');
      expect(vm.problem).toBe('El horario nuevo debe regir desde hoy o una fecha futura');
      vm.setEffectiveFrom('');
      expect(vm.problem).toBe('Elige desde qué fecha rige el horario nuevo');
    });

    it('editar después de revisar vuelve a la edición', async () => {
      await vm.review();
      expect(vm.step).toBe('confirm');
      vm.setOpensAt(1, '07:00');
      expect(vm.step).toBe('edit');
      expect(vm.outsideCount).toBeNull();
    });
  });

  describe('revisar y guardar', () => {
    beforeEach(async () => {
      await vm.load();
      vm.setOpen(6, false);
      vm.setEffectiveFrom('2026-12-21');
    });

    it('revisar cuenta las reservas que quedan fuera sin guardar', async () => {
      await vm.review();
      expect(model.countBookingsOutside).toHaveBeenCalledWith('2026-12-21', vm.draft);
      expect(vm.outsideCount).toBe(3);
      expect(vm.step).toBe('confirm');
      expect(model.save).not.toHaveBeenCalled();
    });

    it('cancelar la revisión vuelve a editar sin guardar', async () => {
      await vm.review();
      vm.cancelReview();
      expect(vm.step).toBe('edit');
      expect(model.save).not.toHaveBeenCalled();
    });

    it('confirmar guarda, recarga y deja un mensaje con la fecha', async () => {
      await vm.review();
      await vm.confirmSave();

      expect(model.save).toHaveBeenCalledWith('2026-12-21', vm.draft);
      expect(model.getOverview).toHaveBeenCalledTimes(2);
      expect(model.listChanges).toHaveBeenCalledTimes(2);
      expect(vm.step).toBe('saved');
      expect(vm.savedFrom).toBe('2026-12-21');
      expect(vm.isSaving).toBe(false);
    });

    it('un rechazo al guardar vuelve a la edición con el mensaje', async () => {
      model.save.mockRejectedValue(new BusinessHoursSaveError('not_admin'));
      await vm.review();
      await vm.confirmSave();
      expect(vm.step).toBe('edit');
      expect(vm.saveError).toBe('Solo un administrador del gimnasio puede cambiar el horario de atención');
      expect(vm.isSaving).toBe(false);
    });

    it('un rechazo al revisar queda como error de guardado', async () => {
      model.countBookingsOutside.mockRejectedValue(new BusinessHoursSaveError('past_date'));
      await vm.review();
      expect(vm.step).toBe('edit');
      expect(vm.saveError).toBe('El horario nuevo debe regir desde hoy o una fecha futura');
    });

    it('empezar otro cambio vuelve a editar desde el horario vigente', async () => {
      await vm.review();
      await vm.confirmSave();
      vm.startNew();
      expect(vm.step).toBe('edit');
      expect(vm.effectiveFrom).toBe('2026-12-13');
      expect(vm.draft).toEqual(DEFAULT_BUSINESS_HOURS);
    });
  });
});
