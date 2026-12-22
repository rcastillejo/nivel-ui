import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Booking, Program } from '@/core/types';

vi.mock('@/core/providers/ViewModelProvider', () => ({
  useClientViewModel: vi.fn(),
  useTrainerViewModel: vi.fn(),
  useProgramViewModel: vi.fn(),
}));

vi.mock('@/components/trainer/RegisterAttendanceForm', () => ({
  RegisterAttendanceForm: () => <div data-testid="register-attendance-stub" />,
}));

vi.mock('@/core/providers/AuthProvider', () => ({
  useAuthViewModel: vi.fn(),
}));

import { useClientViewModel, useTrainerViewModel, useProgramViewModel } from '@/core/providers/ViewModelProvider';
import { useAuthViewModel } from '@/core/providers/AuthProvider';
import TrainerAppointments from '@/components/trainer/TrainerAppointments';

function makeBooking(overrides: Partial<Booking>): Booking {
  return {
    id: 'b1',
    clientId: 'client1',
    trainerId: 'trainer-ricardo',
    trainerName: 'Entrenador Ricardo',
    date: new Date(),
    time: '10:00',
    duration: 60,
    zone: 'gym',
    status: 'confirmed',
    ...overrides,
  } as Booking;
}

function mockViewModels(trainerAppointments: Booking[], allBookings: Booking[], programs: Partial<Program>[] = []) {
  const programVM = {
    programs,
    loadPrograms: vi.fn(),
  } as unknown as ReturnType<typeof useProgramViewModel>;
  vi.mocked(useProgramViewModel).mockReturnValue(programVM);

  const trainerVM = {
    bookings: allBookings,
    trainerAppointments,
    isLoading: false,
    selectedTrainerId: 'trainer-ricardo',
    loadAllBookings: vi.fn(),
    loadCurrentTrainer: vi.fn(),
  } as unknown as ReturnType<typeof useTrainerViewModel>;
  vi.mocked(useTrainerViewModel).mockReturnValue(trainerVM);

  vi.mocked(useClientViewModel).mockReturnValue({
    clients: [{ id: 'client1' }],
    isLoading: false,
    loadClients: vi.fn(),
    getClientName: vi.fn(() => 'Cliente Prueba'),
  } as unknown as ReturnType<typeof useClientViewModel>);

  vi.mocked(useAuthViewModel).mockReturnValue({
    currentUser: { id: 'auth-ricardo', email: 'ricardo@nivel.gym', role: 'trainer' },
  } as ReturnType<typeof useAuthViewModel>);

  return trainerVM;
}

describe('TrainerAppointments', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('resuelve el entrenador conectado con la sesión antes de mostrar citas', () => {
    const trainerVM = mockViewModels([], []);

    render(<TrainerAppointments />);

    expect(trainerVM.loadCurrentTrainer).toHaveBeenCalledWith('auth-ricardo');
  });

  it('muestra solo las citas del entrenador conectado, no las de otros entrenadores', () => {
    const mine = makeBooking({ id: 'mia', time: '10:00' });
    const fromDiego = makeBooking({ id: 'de-diego', trainerId: 'trainer-diego', time: '07:00' });
    mockViewModels([mine], [fromDiego, mine]);

    render(<TrainerAppointments />);

    expect(screen.getAllByText('10:00').length).toBeGreaterThan(0);
    expect(screen.queryByText('07:00')).toBeNull();
  });
});

describe('TrainerAppointments: citas dúo (hito 5)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('carga los planes del entrenador conectado para mostrar los acompañantes', () => {
    mockViewModels([], []);

    render(<TrainerAppointments />);

    expect(vi.mocked(useProgramViewModel).mock.results[0].value.loadPrograms).toHaveBeenCalledWith('trainer-ricardo');
  });

  it('marca la cita dúo con el nombre del acompañante', () => {
    const duo = makeBooking({ id: 'duo', isDuo: true, programId: 'p-duo' });
    mockViewModels([duo], [duo], [{ id: 'p-duo', isDuo: true, companionName: 'Ana Pérez' }]);

    render(<TrainerAppointments />);

    expect(screen.getByTestId('appointment-duo-duo')).toHaveTextContent('Dúo · con Ana Pérez');
  });

  it('una cita dúo sin acompañante registrado solo dice "Dúo"', () => {
    const duo = makeBooking({ id: 'duo', isDuo: true, programId: 'p-duo' });
    mockViewModels([duo], [duo], [{ id: 'p-duo', isDuo: true }]);

    render(<TrainerAppointments />);

    expect(screen.getByTestId('appointment-duo-duo')).toHaveTextContent(/^Dúo$/);
  });

  it('una cita individual no lleva la marca dúo', () => {
    const solo = makeBooking({ id: 'solo' });
    mockViewModels([solo], [solo]);

    render(<TrainerAppointments />);

    expect(screen.queryByTestId('appointment-duo-solo')).toBeNull();
  });

  it('en el aforo del gym la cita dúo cuenta dos cupos', () => {
    const duo = makeBooking({ id: 'duo', isDuo: true, time: '10:00' });
    const solo = makeBooking({ id: 'solo', clientId: 'client2', time: '10:00' });
    mockViewModels([duo, solo], [duo, solo]);

    render(<TrainerAppointments />);

    expect(screen.getByText('3/10')).toBeInTheDocument();
  });

  it('expone el aforo del gym de cada hora con un data-testid por fecha y hora', () => {
    const day = new Date(2026, 11, 15, 12, 0);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(day);
    try {
      const duo = makeBooking({ id: 'duo', isDuo: true, time: '10:00', date: day });
      mockViewModels([duo], [duo]);

      render(<TrainerAppointments />);

      expect(screen.getByTestId('slot-gym-occupancy-2026-12-15-10:00')).toHaveTextContent('2/10');
    } finally {
      vi.useRealTimers();
    }
  });
});
