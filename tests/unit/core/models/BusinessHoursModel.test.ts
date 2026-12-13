import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { BusinessHoursModel } from '@/core/models/BusinessHoursModel';
import { IDataService } from '@/core/repositories';
import { BusinessHoursSaveError } from '@/core/types/errors';
import { DEFAULT_BUSINESS_HOURS, scheduleFrom } from '@/core/utils/businessHours';

// Horario de atención editado por el administrador (PRD horario-atencion-gym, hito 3)
const repo = {
  getSchedule: vi.fn(),
  isAdmin: vi.fn(),
  save: vi.fn(),
  countBookingsOutside: vi.fn(),
  listChanges: vi.fn(),
};
const dataService = { businessHours: repo } as unknown as IDataService;

const SATURDAY_CLOSED = DEFAULT_BUSINESS_HOURS.map(d =>
  d.weekday === 6 ? { weekday: 6, isOpen: false, opensAt: null, lastStartAt: null } : { ...d },
);

describe('BusinessHoursModel', () => {
  let model: BusinessHoursModel;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    // 2026-12-14 04:00 UTC es aún el 13 de diciembre en Lima
    vi.setSystemTime(new Date('2026-12-14T04:00:00Z'));
    model = new BusinessHoursModel(dataService);
    repo.getSchedule.mockResolvedValue(scheduleFrom(DEFAULT_BUSINESS_HOURS));
    repo.save.mockResolvedValue(undefined);
    repo.countBookingsOutside.mockResolvedValue(2);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('el día de hoy es el de Lima', () => {
    expect(model.today()).toBe('2026-12-13');
  });

  it('pregunta si el usuario administra el gimnasio', async () => {
    repo.isAdmin.mockResolvedValue(true);

    await expect(model.isAdmin()).resolves.toBe(true);
  });

  it('separa el horario que rige hoy del próximo cambio ya programado', async () => {
    repo.getSchedule.mockResolvedValue([
      { effectiveFrom: '2000-01-01', hours: DEFAULT_BUSINESS_HOURS },
      { effectiveFrom: '2026-12-20', hours: SATURDAY_CLOSED },
    ]);

    const overview = await model.getOverview();

    expect(overview.current).toEqual({ effectiveFrom: '2000-01-01', hours: DEFAULT_BUSINESS_HOURS });
    expect(overview.upcoming).toEqual([{ effectiveFrom: '2026-12-20', hours: SATURDAY_CLOSED }]);
  });

  it('un cambio que empezó hoy ya es el horario vigente', async () => {
    repo.getSchedule.mockResolvedValue([
      { effectiveFrom: '2000-01-01', hours: DEFAULT_BUSINESS_HOURS },
      { effectiveFrom: '2026-12-13', hours: SATURDAY_CLOSED },
    ]);

    const overview = await model.getOverview();

    expect(overview.current.effectiveFrom).toBe('2026-12-13');
    expect(overview.upcoming).toEqual([]);
  });

  it('cuenta cuántas reservas confirmadas quedarían fuera antes de guardar', async () => {
    await expect(model.countBookingsOutside('2026-12-20', SATURDAY_CLOSED)).resolves.toBe(2);
    expect(repo.countBookingsOutside).toHaveBeenCalledWith('2026-12-20', SATURDAY_CLOSED);
  });

  it('guarda el horario desde hoy o una fecha futura', async () => {
    await model.save('2026-12-13', SATURDAY_CLOSED);
    await model.save('2026-12-20', SATURDAY_CLOSED);

    expect(repo.save).toHaveBeenNthCalledWith(1, '2026-12-13', SATURDAY_CLOSED);
    expect(repo.save).toHaveBeenNthCalledWith(2, '2026-12-20', SATURDAY_CLOSED);
  });

  it('no guarda ni cuenta con una fecha pasada', async () => {
    for (const action of [() => model.save('2026-12-12', SATURDAY_CLOSED), () => model.countBookingsOutside('2026-12-12', SATURDAY_CLOSED)]) {
      const error = await action().catch(e => e);
      expect(error).toBeInstanceOf(BusinessHoursSaveError);
      expect(error.reason).toBe('past_date');
    }
    expect(repo.save).not.toHaveBeenCalled();
    expect(repo.countBookingsOutside).not.toHaveBeenCalled();
  });

  it('no guarda sin fecha de inicio', async () => {
    const error = await model.save('', SATURDAY_CLOSED).catch(e => e);

    expect(error).toBeInstanceOf(BusinessHoursSaveError);
    expect(error.reason).toBe('past_date');
    expect(error.message).toBe('Elige desde qué fecha rige el horario nuevo');
  });

  it('no guarda un horario con datos incorrectos y dice qué día revisar', async () => {
    const inverted = DEFAULT_BUSINESS_HOURS.map(d => (d.weekday === 3 ? { ...d, opensAt: '20:00', lastStartAt: '06:00' } : { ...d }));

    const error = await model.save('2026-12-20', inverted).catch(e => e);

    expect(error).toBeInstanceOf(BusinessHoursSaveError);
    expect(error.reason).toBe('invalid');
    expect(error.message).toBe('Miércoles: la apertura debe ser antes o igual al último inicio');
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('limpia las horas de un día cerrado antes de guardar', async () => {
    const closedWithHours = DEFAULT_BUSINESS_HOURS.map(d => (d.weekday === 6 ? { ...d, isOpen: false } : { ...d }));

    await model.save('2026-12-20', closedWithHours);

    expect(repo.save).toHaveBeenCalledWith('2026-12-20', SATURDAY_CLOSED);
  });

  it('entrega el historial de cambios', async () => {
    const changes = [{ id: 'c1', changedAt: '2026-12-13T15:00:00Z', effectiveFrom: '2026-12-20', changedByName: 'Diego', hours: SATURDAY_CLOSED }];
    repo.listChanges.mockResolvedValue(changes);

    await expect(model.listChanges()).resolves.toBe(changes);
  });
});
