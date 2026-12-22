import { describe, it, expect, vi, beforeEach } from 'vitest';
import { UsualBookingViewModel } from '@/core/view-models/UsualBookingViewModel';
import { UsualBookingModel } from '@/core/models/UsualBookingModel';
import { IBookingCommands } from '@/core/repositories';
import { Booking, UsualSlot, UsualSlotOption } from '@/core/types';
import { BookingCapacityError } from '@/core/types/errors';

const mockModel = {
  getUsualSlot: vi.fn(),
  getNextOptions: vi.fn(),
};

const mockCommands = {
  create: vi.fn(),
  cancel: vi.fn(),
  reschedule: vi.fn(),
  register: vi.fn(),
};

const now = new Date(2026, 11, 22, 7, 0);
const slot: UsualSlot = { trainerId: 't1', trainerName: 'Entrenador Diego Lamas', time: '07:30', zone: 'gym' };
const options: UsualSlotOption[] = [
  { date: new Date(2026, 11, 22), dateKey: '2026-12-22' },
  { date: new Date(2026, 11, 23), dateKey: '2026-12-23' },
];

const created: Booking = {
  id: 'b1',
  clientId: 'c1',
  trainerId: 't1',
  trainerName: 'Entrenador Diego Lamas',
  date: new Date(2026, 11, 23),
  time: '07:30',
  duration: 60,
  zone: 'gym',
  status: 'confirmed',
};

describe('UsualBookingViewModel', () => {
  let vm: UsualBookingViewModel;

  beforeEach(() => {
    vi.clearAllMocks();
    mockModel.getUsualSlot.mockResolvedValue(slot);
    mockModel.getNextOptions.mockResolvedValue(options);
    vm = new UsualBookingViewModel(
      mockModel as unknown as UsualBookingModel,
      mockCommands as IBookingCommands,
      () => 'America/Lima',
      () => now
    );
  });

  it('empieza sin sugerencia y sin mostrarse', () => {
    expect(vm.slot).toBeNull();
    expect(vm.options).toEqual([]);
    expect(vm.isVisible).toBe(false);
  });

  it('carga la hora de siempre y hasta 3 días', async () => {
    await vm.load('c1');

    expect(mockModel.getUsualSlot).toHaveBeenCalledWith('c1', now);
    expect(mockModel.getNextOptions).toHaveBeenCalledWith(slot, 'c1', now, 3);
    expect(vm.slot).toEqual(slot);
    expect(vm.options).toEqual(options);
    expect(vm.isVisible).toBe(true);
    expect(vm.trainerShortName).toBe('Diego Lamas');
  });

  it('no carga nada sin cliente', async () => {
    await vm.load('');
    expect(mockModel.getUsualSlot).not.toHaveBeenCalled();
    expect(vm.isVisible).toBe(false);
  });

  it('no se muestra si el cliente no tiene historial', async () => {
    mockModel.getUsualSlot.mockResolvedValue(null);
    await vm.load('c1');
    expect(mockModel.getNextOptions).not.toHaveBeenCalled();
    expect(vm.isVisible).toBe(false);
  });

  it('se muestra sin días si no hay cupo, para avisar que use el calendario', async () => {
    mockModel.getNextOptions.mockResolvedValue([]);
    await vm.load('c1');
    expect(vm.isVisible).toBe(true);
    expect(vm.options).toEqual([]);
  });

  it('si falla la carga no se muestra (el flujo completo sigue disponible)', async () => {
    mockModel.getUsualSlot.mockRejectedValue(new Error('red'));
    await vm.load('c1');
    expect(vm.isVisible).toBe(false);
    expect(vm.isLoading).toBe(false);
  });

  it('reserva en un toque con la hora, entrenador y zona de siempre', async () => {
    mockCommands.create.mockResolvedValue(created);
    await vm.load('c1');

    const ok = await vm.book(options[1]);

    expect(ok).toBe(true);
    expect(mockCommands.create).toHaveBeenCalledWith({
      trainerId: 't1',
      date: '2026-12-23',
      time: '07:30',
      zone: 'gym',
      timeZone: 'America/Lima',
    });
    expect(vm.confirmed).toEqual(created);
    expect(vm.error).toBeNull();
    // Recarga los días para no volver a ofrecer el que ya reservó
    expect(mockModel.getNextOptions).toHaveBeenCalledTimes(2);
  });

  it('al confirmar deja de mostrar "Reservando" y quita el día reservado mientras refresca', async () => {
    await vm.load('c1');
    mockCommands.create.mockResolvedValue(created);
    let resolveReload!: (value: UsualSlotOption[]) => void;
    mockModel.getNextOptions.mockReturnValue(new Promise<UsualSlotOption[]>(r => { resolveReload = r; }));

    const pending = vm.book(options[0]);
    await vi.waitFor(() => expect(vm.confirmed).toEqual(created));

    expect(vm.isBooking).toBe(false);
    expect(vm.bookingKey).toBeNull();
    expect(vm.options.map(o => o.dateKey)).toEqual(['2026-12-23']);

    resolveReload([options[1]]);
    await expect(pending).resolves.toBe(true);
    expect(vm.options).toEqual([options[1]]);
  });

  it('ignora un segundo toque mientras la reserva está en curso', async () => {
    let resolve: (b: Booking) => void = () => {};
    mockCommands.create.mockReturnValue(new Promise<Booking>(r => { resolve = r; }));
    await vm.load('c1');

    const first = vm.book(options[0]);
    expect(vm.bookingKey).toBe('2026-12-22');
    expect(vm.isBooking).toBe(true);
    const second = await vm.book(options[1]);

    expect(second).toBe(false);
    resolve(created);
    await first;
    expect(mockCommands.create).toHaveBeenCalledTimes(1);
    expect(vm.bookingKey).toBeNull();
  });

  it('muestra el mensaje del servidor si no se pudo reservar', async () => {
    mockCommands.create.mockRejectedValue(new BookingCapacityError('gym', 6, 6));
    await vm.load('c1');

    const ok = await vm.book(options[0]);

    expect(ok).toBe(false);
    expect(vm.error).toBe('El Gym está lleno (6/6)');
    expect(vm.confirmed).toBeNull();
  });

  it('no reserva sin sugerencia cargada', async () => {
    expect(await vm.book(options[0])).toBe(false);
    expect(mockCommands.create).not.toHaveBeenCalled();
  });

  it('cierra la confirmación y el error', async () => {
    mockCommands.create.mockResolvedValue(created);
    await vm.load('c1');
    await vm.book(options[0]);

    vm.dismiss();

    expect(vm.confirmed).toBeNull();
    expect(vm.error).toBeNull();
  });

  it('nombra los días como en el chat: hoy, mañana o el día corto', () => {
    expect(vm.dayLabel(options[0])).toBe('Hoy');
    expect(vm.dayLabel(options[1])).toBe('Mañana');
    expect(vm.dayLabel({ date: new Date(2026, 11, 24), dateKey: '2026-12-24' })).toBe('jue 24');
  });
});
