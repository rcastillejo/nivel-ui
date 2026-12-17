import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { PushStatus, Program } from '@/core/types';
import { OnboardingViewModel } from '@/core/view-models/OnboardingViewModel';
import { OnboardingModel } from '@/core/models/OnboardingModel';

// Guía de primeros pasos del cliente: datos reales y acciones (PRD guia-primeros-pasos, hito 1)

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));

vi.mock('@/core/providers/AuthProvider', () => ({ useAuthViewModel: vi.fn() }));
vi.mock('@/core/providers/ViewModelProvider', () => ({
  useOnboardingViewModel: vi.fn(),
  useProgramViewModel: vi.fn(),
  useClientAppointmentsViewModel: vi.fn(),
  useGymSettingsViewModel: vi.fn(),
  useNotificationsViewModel: vi.fn(),
  useBookingViewModel: vi.fn(),
}));

import { useAuthViewModel } from '@/core/providers/AuthProvider';
import {
  useOnboardingViewModel,
  useProgramViewModel,
  useClientAppointmentsViewModel,
  useGymSettingsViewModel,
  useNotificationsViewModel,
  useBookingViewModel,
} from '@/core/providers/ViewModelProvider';
import { ClientOnboarding } from '@/components/client/ClientOnboarding';

interface Setup {
  userId?: string | null;
  plan?: Program['status'] | 'expired-only' | null;
  bookings?: number;
  requirePlan?: boolean | null;
  notifications?: PushStatus;
  guideEnabled?: boolean | null;
}

function setup(options: Setup = {}) {
  const userId = options.userId === undefined ? 'cliente-1' : options.userId;
  const store = { load: vi.fn(() => ({ dismissed: false, seen: [] })), save: vi.fn() };
  const onboarding = new OnboardingViewModel(new OnboardingModel(), store);

  const planStatus = options.plan ?? null;
  const program = {
    activeProgram: planStatus && planStatus !== 'expired-only' ? ({ status: planStatus } as Program) : null,
    expiredProgram: planStatus === 'expired-only' ? ({ status: 'expired' } as Program) : null,
    get hasCurrentProgram() {
      return this.activeProgram !== null;
    },
    loadActiveProgram: vi.fn(async () => {}),
  };
  const appointments = {
    upcoming: Array.from({ length: options.bookings ?? 0 }, (_, i) => ({ id: `b${i}` })),
    past: [],
    load: vi.fn(async () => {}),
  };
  const settings = {
    requirePlan: options.requirePlan ?? false,
    onboardingGuideEnabled: options.guideEnabled === undefined ? true : options.guideEnabled,
    load: vi.fn(async () => {}),
    loadOnboardingGuide: vi.fn(async () => {}),
  };
  const notifications = { status: options.notifications ?? 'off', enable: vi.fn(async () => {}) };
  const booking = { showSuccessModal: false };

  vi.mocked(useAuthViewModel).mockReturnValue({ currentUser: userId ? { id: userId, email: 'c@x.com', role: 'client' } : null } as never);
  vi.mocked(useOnboardingViewModel).mockReturnValue(onboarding);
  vi.mocked(useProgramViewModel).mockReturnValue(program as never);
  vi.mocked(useClientAppointmentsViewModel).mockReturnValue(appointments as never);
  vi.mocked(useGymSettingsViewModel).mockReturnValue(settings as never);
  vi.mocked(useNotificationsViewModel).mockReturnValue(notifications as never);
  vi.mocked(useBookingViewModel).mockReturnValue(booking as never);

  render(<ClientOnboarding />);
  return { onboarding, program, appointments, settings, notifications, store };
}

describe('ClientOnboarding', () => {
  beforeEach(() => vi.clearAllMocks());

  it('sin sesión no muestra nada', () => {
    setup({ userId: null });
    expect(screen.queryByRole('button', { name: /Primeros pasos/ })).not.toBeInTheDocument();
  });

  it('con la guía apagada por el administrador no muestra nada', () => {
    setup({ guideEnabled: false });
    expect(screen.queryByRole('button', { name: /Primeros pasos/ })).not.toBeInTheDocument();
  });

  it('mientras no sabe si está encendida no la muestra', () => {
    setup({ guideEnabled: null });
    expect(screen.queryByRole('button', { name: /Primeros pasos/ })).not.toBeInTheDocument();
  });

  it('carga el plan, las citas y el ajuste de exigir plan del cliente', async () => {
    const { program, appointments, settings } = setup();
    await waitFor(() => expect(settings.load).toHaveBeenCalled());
    expect(program.loadActiveProgram).toHaveBeenCalledWith('cliente-1');
    expect(appointments.load).toHaveBeenCalledWith('cliente-1');
  });

  it('un cliente nuevo ve la guía abierta con el paso del plan pendiente', async () => {
    setup();
    expect(await screen.findByRole('region', { name: 'Primeros pasos' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Primeros pasos · 4 pendientes' })).toBeInTheDocument();
    expect(screen.getByText(/Pide a tu entrenador/)).toBeInTheDocument();
  });

  it('con plan y una cita, esos pasos quedan hechos', async () => {
    setup({ plan: 'active', bookings: 1 });
    expect(await screen.findByRole('button', { name: 'Primeros pasos · 2 pendientes' })).toBeInTheDocument();
  });

  it('con un plan que aún no empieza, el paso del plan está hecho', async () => {
    setup({ plan: 'pending', bookings: 1, notifications: 'on' });
    expect(await screen.findByRole('button', { name: 'Primeros pasos · 1 pendiente' })).toBeInTheDocument();
  });

  it('si el gimnasio exige plan y no lo tiene, la reserva espera al plan', async () => {
    setup({ requirePlan: true, plan: 'expired-only' });
    expect(await screen.findByText(/primero tu plan/i)).toBeInTheDocument();
  });

  it('activa los avisos desde la guía', async () => {
    const { notifications } = setup({ plan: 'active', bookings: 1 });
    await userEvent.click(await screen.findByRole('button', { name: 'Activar avisos' }));
    expect(notifications.enable).toHaveBeenCalled();
  });

  it('ir a Mis citas abre la página; el paso lo marca la propia vista de citas (único punto)', async () => {
    const { store } = setup();
    await userEvent.click(await screen.findByRole('button', { name: 'Ir a Mis citas' }));
    expect(push).toHaveBeenCalledWith('/client/citas');
    expect(store.save).not.toHaveBeenCalled();
  });

  it('reservar lleva a la sección de reserva', async () => {
    const section = document.createElement('div');
    section.id = 'reservar';
    section.tabIndex = -1;
    section.scrollIntoView = vi.fn();
    document.body.appendChild(section);

    setup();
    await userEvent.click(await screen.findByRole('button', { name: 'Reservar' }));

    expect(section.scrollIntoView).toHaveBeenCalled();
    expect(section).toHaveFocus();
    section.remove();
  });
});
