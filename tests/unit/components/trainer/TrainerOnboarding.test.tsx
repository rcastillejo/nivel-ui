import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Program, PushStatus, TrainerSchedule } from '@/core/types';
import { OnboardingViewModel } from '@/core/view-models/OnboardingViewModel';
import { OnboardingModel } from '@/core/models/OnboardingModel';
import { TRAINER_NOT_LINKED_ERROR } from '@/core/view-models/TrainerViewModel';

// Guía de primeros pasos del entrenador y del administrador (PRD guia-primeros-pasos, hito 2)

vi.mock('@/core/providers/AuthProvider', () => ({ useAuthViewModel: vi.fn() }));
vi.mock('@/core/providers/ViewModelProvider', () => ({
  useOnboardingViewModel: vi.fn(),
  useTrainerViewModel: vi.fn(),
  useProgramViewModel: vi.fn(),
  useBusinessHoursViewModel: vi.fn(),
  useGymSettingsViewModel: vi.fn(),
  useNotificationsViewModel: vi.fn(),
}));

import { useAuthViewModel } from '@/core/providers/AuthProvider';
import {
  useOnboardingViewModel,
  useTrainerViewModel,
  useProgramViewModel,
  useBusinessHoursViewModel,
  useGymSettingsViewModel,
  useNotificationsViewModel,
} from '@/core/providers/ViewModelProvider';
import { TrainerOnboarding } from '@/components/trainer/TrainerOnboarding';

interface Setup {
  userId?: string | null;
  linked?: boolean;
  loadError?: string | null;
  available?: boolean;
  programs?: number;
  isAdmin?: boolean;
  notifications?: PushStatus;
  guideEnabled?: boolean | null;
}

function schedule(available: boolean): TrainerSchedule {
  return {
    trainerId: 'entrenador-1',
    trainerName: 'Diego',
    weeklySchedule: [{ day: 'Lunes', slots: [{ time: '07:00', available }] }],
  };
}

function setup(options: Setup = {}) {
  const userId = options.userId === undefined ? 'auth-1' : options.userId;
  const linked = options.linked ?? true;
  const store = { load: vi.fn(() => ({ dismissed: false, seen: [] })), save: vi.fn() };
  const onboarding = new OnboardingViewModel(new OnboardingModel(), store);

  const trainer = {
    selectedTrainerId: linked ? 'entrenador-1' : null,
    currentSchedule: options.available === undefined ? null : schedule(options.available),
    error: linked ? null : (options.loadError ?? TRAINER_NOT_LINKED_ERROR),
    loadCurrentTrainer: vi.fn(async () => {}),
  };
  const program = {
    programs: Array.from({ length: options.programs ?? 0 }, (_, i) => ({ id: `p${i}`, trainerId: 'entrenador-1' }) as Program),
    loadPrograms: vi.fn(async () => {}),
  };
  const businessHours = { isAdmin: options.isAdmin ?? false };
  const notifications = { status: options.notifications ?? 'off', enable: vi.fn(async () => {}) };
  const settings = {
    onboardingGuideEnabled: options.guideEnabled === undefined ? true : options.guideEnabled,
    loadOnboardingGuide: vi.fn(async () => {}),
  };
  const onNavigate = vi.fn();

  vi.mocked(useAuthViewModel).mockReturnValue({ currentUser: userId ? { id: userId, email: 'd@x.com', role: 'trainer' } : null } as never);
  vi.mocked(useOnboardingViewModel).mockReturnValue(onboarding);
  vi.mocked(useTrainerViewModel).mockReturnValue(trainer as never);
  vi.mocked(useProgramViewModel).mockReturnValue(program as never);
  vi.mocked(useBusinessHoursViewModel).mockReturnValue(businessHours as never);
  vi.mocked(useNotificationsViewModel).mockReturnValue(notifications as never);
  vi.mocked(useGymSettingsViewModel).mockReturnValue(settings as never);

  render(<TrainerOnboarding onNavigate={onNavigate} />);
  return { onboarding, trainer, program, notifications, settings, onNavigate };
}

const guide = () => screen.findByRole('region', { name: 'Primeros pasos' });

describe('TrainerOnboarding', () => {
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

  it('pide el ajuste de la guía al gimnasio', async () => {
    const { settings } = setup();
    await waitFor(() => expect(settings.loadOnboardingGuide).toHaveBeenCalled());
  });

  it('carga al entrenador de la cuenta y luego sus planes', async () => {
    const { trainer, program } = setup();
    await waitFor(() => expect(program.loadPrograms).toHaveBeenCalledWith('entrenador-1'));
    expect(trainer.loadCurrentTrainer).toHaveBeenCalledWith('auth-1');
  });

  it('un entrenador nuevo ve la guía abierta con su disponibilidad pendiente', async () => {
    setup({ available: false });
    await guide();
    expect(screen.getByTestId('onboarding-step-availability')).toHaveTextContent('Pendiente');
    expect(screen.getByTestId('onboarding-step-programs')).toHaveTextContent('Pendiente');
    expect(screen.getByRole('button', { name: 'Primeros pasos · 4 pendientes' })).toBeInTheDocument();
  });

  it('con una hora disponible y un plan, esos pasos están hechos', async () => {
    setup({ available: true, programs: 1 });
    await screen.findByRole('button', { name: 'Primeros pasos · 2 pendientes' });
  });

  it('una cuenta sin vínculo solo ve que debe pedir al administrador que la habilite', async () => {
    const { program } = setup({ linked: false });
    await guide();
    expect(screen.getByTestId('onboarding-step-trainer-link')).toHaveTextContent(/administrador/);
    expect(screen.queryByTestId('onboarding-step-availability')).not.toBeInTheDocument();
    expect(program.loadPrograms).not.toHaveBeenCalled();
  });

  it('si la carga falla por otra razón no muestra pasos inventados', async () => {
    const { trainer } = setup({ linked: false, loadError: 'Error de red' });
    await waitFor(() => expect(trainer.loadCurrentTrainer).toHaveBeenCalled());
    expect(screen.getByRole('button', { name: 'Primeros pasos' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Primeros pasos' })).not.toBeInTheDocument();
  });

  it('cada paso lleva a su pestaña del panel', async () => {
    const user = userEvent.setup();
    const { onNavigate } = setup({ isAdmin: true });
    await guide();

    await user.click(screen.getByRole('button', { name: 'Marcar disponibilidad' }));
    expect(onNavigate).toHaveBeenLastCalledWith('schedule');
    await user.click(screen.getByRole('button', { name: 'Ir a Planes' }));
    expect(onNavigate).toHaveBeenLastCalledWith('programs');
    await user.click(screen.getByRole('button', { name: 'Ver mis citas' }));
    expect(onNavigate).toHaveBeenLastCalledWith('appointments');
    await user.click(screen.getByRole('button', { name: 'Revisar horario' }));
    expect(onNavigate).toHaveBeenLastCalledWith('hours');
    await user.click(screen.getByRole('button', { name: 'Revisar ajustes' }));
    expect(onNavigate).toHaveBeenLastCalledWith('settings');
  });

  it('activa los avisos desde la guía', async () => {
    const user = userEvent.setup();
    const { notifications } = setup();
    await guide();
    await user.click(screen.getByRole('button', { name: 'Activar avisos' }));
    expect(notifications.enable).toHaveBeenCalled();
  });
});
