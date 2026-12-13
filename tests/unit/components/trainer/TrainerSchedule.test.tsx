import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { TrainerSchedule as Schedule, WeeklyBusinessHours } from '@/core/types';
import { DEFAULT_BUSINESS_HOURS } from '@/core/utils/businessHours';

vi.mock('@/core/providers/ViewModelProvider', () => ({
  useTrainerViewModel: vi.fn(),
}));

vi.mock('@/core/providers/AuthProvider', () => ({
  useAuthViewModel: vi.fn(),
}));

import { useTrainerViewModel } from '@/core/providers/ViewModelProvider';
import { useAuthViewModel } from '@/core/providers/AuthProvider';
import TrainerSchedule from '@/components/trainer/TrainerSchedule';

// Grilla de disponibilidad del entrenador según el horario de atención (horario hito 2)

const WITH_SUNDAY: WeeklyBusinessHours = DEFAULT_BUSINESS_HOURS.map(day =>
  day.weekday === 0 ? { weekday: 0, isOpen: true, opensAt: '08:00', lastStartAt: '10:00' } : day,
);

function mockVM(options: { businessHours: WeeklyBusinessHours | null; currentSchedule?: Schedule | null; error?: string | null }) {
  const vm = {
    businessHours: options.businessHours,
    currentSchedule: options.currentSchedule ?? null,
    selectedTrainer: { id: 'trainer1', name: 'Diego Lamas' },
    selectedTrainerId: 'trainer1',
    error: options.error ?? null,
    loadCurrentTrainer: vi.fn(),
    saveSchedule: vi.fn().mockResolvedValue(true),
  };
  vi.mocked(useTrainerViewModel).mockReturnValue(vm as unknown as ReturnType<typeof useTrainerViewModel>);
  vi.mocked(useAuthViewModel).mockReturnValue({
    currentUser: { id: 'auth-1', email: 'diego@nivel.gym', role: 'trainer' },
  } as ReturnType<typeof useAuthViewModel>);
  return vm;
}

describe('TrainerSchedule: grilla según el horario de atención (horario hito 2)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('muestra solo los días que atiende el gimnasio', () => {
    mockVM({ businessHours: DEFAULT_BUSINESS_HOURS });
    render(<TrainerSchedule />);

    for (const day of ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado']) {
      expect(screen.getByRole('columnheader', { name: new RegExp(`^${day}`) })).toBeInTheDocument();
    }
    expect(screen.queryByRole('columnheader', { name: /^Domingo/ })).toBeNull();
  });

  it('ofrece horas cada 30 minutos, de la apertura al último inicio de cada día', () => {
    mockVM({ businessHours: DEFAULT_BUSINESS_HOURS });
    render(<TrainerSchedule />);

    expect(screen.getByRole('button', { name: 'Lunes 06:00' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Lunes 06:30' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Lunes 20:00' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Lunes 20:30' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Sábado 13:00' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sábado 13:30' })).toBeNull();
  });

  it('muestra el domingo cuando el gimnasio abre ese día', () => {
    mockVM({ businessHours: WITH_SUNDAY });
    render(<TrainerSchedule />);

    expect(screen.getByRole('columnheader', { name: /^Domingo/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Domingo 08:00' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Domingo 10:30' })).toBeNull();
  });

  it('marca las horas que el entrenador ya tenía disponibles', () => {
    const currentSchedule: Schedule = {
      trainerId: 'trainer1',
      trainerName: 'Diego Lamas',
      weeklySchedule: [
        { day: 'Lunes', slots: [{ time: '07:00', available: true }, { time: '08:00', available: false }] },
      ],
    };
    mockVM({ businessHours: DEFAULT_BUSINESS_HOURS, currentSchedule });
    render(<TrainerSchedule />);

    expect(screen.getByRole('button', { name: 'Lunes 07:00' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Lunes 08:00' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('guarda la semana completa (lunes a domingo) con lo marcado', async () => {
    const vm = mockVM({ businessHours: DEFAULT_BUSINESS_HOURS });
    render(<TrainerSchedule />);

    fireEvent.click(screen.getByRole('button', { name: 'Lunes 06:30' }));
    fireEvent.click(screen.getByRole('button', { name: 'Sábado 13:00' }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar Horario' }));
    // El aviso de confirmación tiene su propio botón "Guardar Horario"
    const [, confirm] = screen.getAllByRole('button', { name: 'Guardar Horario' });
    fireEvent.click(confirm);

    await waitFor(() => expect(vm.saveSchedule).toHaveBeenCalledOnce());
    const saved = vm.saveSchedule.mock.calls[0][0] as Schedule;
    expect(saved.weeklySchedule.map(d => d.day)).toEqual([
      'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo',
    ]);
    expect(saved.weeklySchedule[0].slots.filter(s => s.available).map(s => s.time)).toEqual(['06:30']);
    expect(saved.weeklySchedule[5].slots.filter(s => s.available).map(s => s.time)).toEqual(['13:00']);
    expect(saved.weeklySchedule[6].slots).toEqual([]);
  });

  it('mientras el horario de atención no carga, avisa y no deja guardar', () => {
    mockVM({ businessHours: null });
    render(<TrainerSchedule />);

    expect(screen.getByText('Cargando el horario de atención del gimnasio...')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Lunes / })).toBeNull();
    expect(screen.getByRole('button', { name: 'Guardar Horario' })).toBeDisabled();
  });

  it('si el horario no se puede leer, muestra el error en lugar de quedarse cargando', () => {
    mockVM({ businessHours: null, error: 'No se pudo leer el horario de atención: sin red' });
    render(<TrainerSchedule />);

    expect(screen.getByText('No se pudo leer el horario de atención: sin red')).toBeInTheDocument();
    expect(screen.queryByText('Cargando el horario de atención del gimnasio...')).toBeNull();
  });
});
