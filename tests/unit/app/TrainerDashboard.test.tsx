import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

// Pestaña "Horario del gimnasio" solo para administradores (PRD horario-atencion-gym, hito 3)

vi.mock('@/components/trainer/TrainerSchedule', () => ({ default: () => <div>grilla del entrenador</div> }));
vi.mock('@/components/trainer/TrainerAppointments', () => ({ default: () => <div>citas</div> }));
vi.mock('@/components/trainer/ProgramListView', () => ({ default: () => <div>planes</div> }));
vi.mock('@/components/trainer/CreateProgramForm', () => ({ default: () => <div>nuevo plan</div> }));
vi.mock('@/components/trainer/BusinessHoursEditor', () => ({ default: () => <div>editor del horario</div> }));
vi.mock('@/components/trainer/GymSettingsPanel', () => ({ default: () => <div>ajustes de reservas</div> }));
vi.mock('@/components/NotificationsToggle', () => ({ NotificationsToggle: () => null }));
// Guía de primeros pasos (hito 2): un botón falso que pide ir a Planes
vi.mock('@/components/trainer/TrainerOnboarding', () => ({
  TrainerOnboarding: ({ onNavigate }: { onNavigate: (view: string) => void }) => (
    <button onClick={() => onNavigate('programs')}>guía: ir a planes</button>
  ),
}));

vi.mock('@/core/providers/AuthProvider', () => ({ useAuthViewModel: vi.fn() }));
vi.mock('@/core/providers/ViewModelProvider', () => ({
  useBusinessHoursViewModel: vi.fn(),
  useOnboardingViewModel: vi.fn(),
}));

import { useAuthViewModel } from '@/core/providers/AuthProvider';
import { useBusinessHoursViewModel, useOnboardingViewModel } from '@/core/providers/ViewModelProvider';
import TrainerDashboard from '@/app/trainer/page';

const onboarding = { markSeen: vi.fn() };

function setup(isAdmin: boolean) {
  const vm = { isAdmin, checkAdmin: vi.fn().mockResolvedValue(undefined) };
  vi.mocked(useBusinessHoursViewModel).mockReturnValue(vm as unknown as ReturnType<typeof useBusinessHoursViewModel>);
  vi.mocked(useAuthViewModel).mockReturnValue({
    currentUser: { id: 'auth-1', email: 'diego@nivel.gym', role: 'trainer' },
    signOut: vi.fn(),
  } as unknown as ReturnType<typeof useAuthViewModel>);
  onboarding.markSeen.mockClear();
  vi.mocked(useOnboardingViewModel).mockReturnValue(onboarding as unknown as ReturnType<typeof useOnboardingViewModel>);
  return vm;
}


describe('Panel del entrenador: pestaña del horario del gimnasio', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('comprueba si la cuenta es administradora', async () => {
    const vm = setup(false);
    render(<TrainerDashboard />);
    await waitFor(() => expect(vm.checkAdmin).toHaveBeenCalledTimes(1));
  });

  it('un entrenador que no es administrador no ve la pestaña', () => {
    setup(false);
    render(<TrainerDashboard />);
    expect(screen.queryByRole('button', { name: 'Horario del gimnasio' })).toBeNull();
  });

  it('el administrador ve la pestaña y abre el editor', () => {
    setup(true);
    render(<TrainerDashboard />);
    fireEvent.click(screen.getByRole('button', { name: 'Horario del gimnasio' }));
    expect(screen.getByText('editor del horario')).toBeInTheDocument();
  });

  // Planes hito 12: exigir plan para reservar, en su propia pestaña para administradores
  it('un entrenador que no es administrador no ve la pestaña de ajustes', () => {
    setup(false);
    render(<TrainerDashboard />);
    expect(screen.queryByRole('button', { name: 'Ajustes de reservas' })).toBeNull();
  });

  it('el administrador abre los ajustes de reservas', () => {
    setup(true);
    render(<TrainerDashboard />);
    fireEvent.click(screen.getByRole('button', { name: 'Ajustes de reservas' }));
    expect(screen.getByText('ajustes de reservas')).toBeInTheDocument();
  });

  // Guía de primeros pasos (PRD guia-primeros-pasos, hito 2)
  it('la guía cambia a la pestaña que pide y lleva el foco a su contenido', () => {
    setup(false);
    render(<TrainerDashboard />);
    fireEvent.click(screen.getByRole('button', { name: 'guía: ir a planes' }));
    expect(screen.getByText('planes')).toBeInTheDocument();
    expect(document.activeElement).toBe(document.getElementById('trainer-panel'));
  });

  it('abrir Mis citas desde su pestaña cuenta como visto en la guía', () => {
    setup(false);
    render(<TrainerDashboard />);
    fireEvent.click(screen.getByRole('button', { name: 'Mis Citas Reservadas' }));
    expect(onboarding.markSeen).toHaveBeenCalledWith('appointments');
  });

  it('abrir el horario y los ajustes cuenta como visto para el administrador', () => {
    setup(true);
    render(<TrainerDashboard />);
    fireEvent.click(screen.getByRole('button', { name: 'Horario del gimnasio' }));
    fireEvent.click(screen.getByRole('button', { name: 'Ajustes de reservas' }));
    expect(onboarding.markSeen).toHaveBeenCalledWith('gym-hours');
    expect(onboarding.markSeen).toHaveBeenCalledWith('booking-settings');
  });

  it('abrir la disponibilidad o los planes no marca nada como visto', () => {
    setup(false);
    render(<TrainerDashboard />);
    fireEvent.click(screen.getByRole('button', { name: 'Planes' }));
    fireEvent.click(screen.getByRole('button', { name: 'Registra tu disponibilidad' }));
    expect(onboarding.markSeen).not.toHaveBeenCalled();
  });
});
