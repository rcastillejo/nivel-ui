import { describe, it, expect, vi, beforeEach } from 'vitest';
import { RegisterAttendanceViewModel } from '@/core/view-models/RegisterAttendanceViewModel';
import { BookingModel } from '@/core/models/BookingModel';
import { ClientModel } from '@/core/models/ClientModel';
import { IBookingCommands } from '@/core/repositories';
import { Booking, Client } from '@/core/types';
import { BookingDuplicateError } from '@/core/types/errors';

const mockBookingModel = { getAvailableSlots: vi.fn() };
const mockClientModel = { getAll: vi.fn() };
const mockCommands = {
  create: vi.fn(),
  cancel: vi.fn(),
  reschedule: vi.fn(),
  register: vi.fn(),
};

const now = new Date(2026, 11, 22, 6, 0);

const client = (id: string, name: string, status: Client['status'] = 'active'): Client => ({
  id,
  name,
  email: `${id}@x.pe`,
  phone: '',
  status,
  createdAt: new Date(2026, 0, 1),
});

const registered: Booking = {
  id: 'b1',
  clientId: 'c2',
  trainerId: 't1',
  trainerName: 'Entrenador Diego Lamas',
  date: new Date(2026, 11, 22),
  time: '07:00',
  duration: 60,
  zone: 'gym',
  status: 'confirmed',
};

describe('RegisterAttendanceViewModel', () => {
  let vm: RegisterAttendanceViewModel;

  beforeEach(() => {
    vi.clearAllMocks();
    mockClientModel.getAll.mockResolvedValue([
      client('c1', 'Zoe Ramos'),
      client('c2', 'ana Torres'),
      client('c3', 'Luis Baja', 'inactive'),
    ]);
    mockBookingModel.getAvailableSlots.mockResolvedValue(['07:00', '08:00']);
    mockCommands.register.mockResolvedValue(registered);
    vm = new RegisterAttendanceViewModel(
      mockBookingModel as unknown as BookingModel,
      mockClientModel as unknown as ClientModel,
      mockCommands as IBookingCommands,
      () => 'America/Lima',
      () => now
    );
  });

  it('empieza cerrado', () => {
    expect(vm.isOpen).toBe(false);
    expect(vm.canSubmit).toBe(false);
  });

  it('al abrir carga los clientes activos por nombre y los horarios libres de hoy del entrenador', async () => {
    await vm.open('t1');

    expect(vm.isOpen).toBe(true);
    expect(vm.clients.map(c => c.name)).toEqual(['ana Torres', 'Zoe Ramos']);
    expect(vm.dateKey).toBe('2026-12-22');
    expect(mockBookingModel.getAvailableSlots).toHaveBeenCalledWith('t1', new Date(2026, 11, 22), now);
    expect(vm.slots).toEqual(['07:00', '08:00']);
    expect(vm.zone).toBe('gym');
  });

  it('ofrece 7 días: Hoy, Mañana y luego el día corto', async () => {
    await vm.open('t1');

    expect(vm.dayOptions).toHaveLength(7);
    expect(vm.dayOptions[0]).toEqual({ dateKey: '2026-12-22', label: 'Hoy' });
    expect(vm.dayOptions[1]).toEqual({ dateKey: '2026-12-23', label: 'Mañana' });
    expect(vm.dayOptions[2].label).toBe('jue 24');
  });

  it('al cambiar de día recarga los horarios y quita la hora elegida', async () => {
    await vm.open('t1');
    vm.selectTime('07:00');
    mockBookingModel.getAvailableSlots.mockResolvedValue(['09:00']);

    await vm.selectDay('2026-12-23');

    expect(vm.time).toBeNull();
    expect(mockBookingModel.getAvailableSlots).toHaveBeenLastCalledWith('t1', new Date(2026, 11, 23), now);
    expect(vm.slots).toEqual(['09:00']);
  });

  it('solo deja registrar con cliente y hora', async () => {
    await vm.open('t1');
    expect(vm.canSubmit).toBe(false);

    vm.selectClient('c2');
    expect(vm.canSubmit).toBe(false);

    vm.selectTime('07:00');
    expect(vm.canSubmit).toBe(true);
  });

  it('registra la cita y confirma con el nombre del cliente y la hora', async () => {
    await vm.open('t1');
    vm.selectClient('c2');
    vm.selectTime('07:00');
    vm.selectZone('gabinete');

    expect(await vm.submit()).toBe(true);

    expect(mockCommands.register).toHaveBeenCalledWith({
      clientId: 'c2',
      trainerId: 't1',
      date: '2026-12-22',
      time: '07:00',
      zone: 'gabinete',
      timeZone: 'America/Lima',
    });
    expect(vm.confirmation).toBe('Listo, quedó registrada la cita de ana Torres a las 07:00');
    // Queda listo para registrar otra sin volver a abrir
    expect(vm.clientId).toBe('');
    expect(vm.time).toBeNull();
    expect(vm.isOpen).toBe(true);
  });

  it('explica el choque de horario desde el lado del entrenador, con el nombre del cliente', async () => {
    // El servidor solo devuelve el mensaje, escrito para el cliente
    mockCommands.register.mockRejectedValue(new Error(new BookingDuplicateError().message));
    await vm.open('t1');
    vm.selectClient('c2');
    vm.selectTime('07:00');

    expect(await vm.submit()).toBe(false);

    expect(vm.error).toBe('ana Torres ya tiene una cita a esa hora');
  });

  it('muestra el mensaje del servidor cuando no se puede registrar y conserva lo elegido', async () => {
    mockCommands.register.mockRejectedValue(new Error('El Gym está lleno (6/6)'));
    await vm.open('t1');
    vm.selectClient('c2');
    vm.selectTime('07:00');

    expect(await vm.submit()).toBe(false);

    expect(vm.error).toBe('El Gym está lleno (6/6)');
    expect(vm.confirmation).toBeNull();
    expect(vm.clientId).toBe('c2');
    expect(vm.isSubmitting).toBe(false);
  });

  it('no registra dos veces si se toca de nuevo mientras guarda', async () => {
    let resolve: (b: Booking) => void = () => undefined;
    mockCommands.register.mockReturnValue(new Promise<Booking>(r => { resolve = r; }));
    await vm.open('t1');
    vm.selectClient('c2');
    vm.selectTime('07:00');

    const first = vm.submit();
    expect(await vm.submit()).toBe(false);
    resolve(registered);
    await first;

    expect(mockCommands.register).toHaveBeenCalledTimes(1);
  });

  it('avisa si no se pudieron cargar los clientes', async () => {
    mockClientModel.getAll.mockRejectedValue(new Error('red'));

    await vm.open('t1');

    expect(vm.error).toBe('No se pudieron cargar los clientes. Intenta de nuevo');
  });

  it('al cerrar limpia la confirmación y el error', async () => {
    await vm.open('t1');
    vm.selectClient('c2');
    vm.selectTime('07:00');
    await vm.submit();

    vm.close();

    expect(vm.isOpen).toBe(false);
    expect(vm.confirmation).toBeNull();
    expect(vm.error).toBeNull();
  });
});
