import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Program } from '@/core/types';

vi.mock('@/core/providers/ViewModelProvider', () => ({
  useProgramViewModel: vi.fn(),
  useClientViewModel: vi.fn(),
}));

import { useProgramViewModel, useClientViewModel } from '@/core/providers/ViewModelProvider';
import FreezeProgramModal from '@/components/trainer/FreezeProgramModal';

function makeProgram(overrides: Partial<Program> = {}): Program {
  return {
    id: 'prog1',
    name: 'Mensual · 12 sesiones',
    description: '',
    trainerId: 'trainer1',
    clientIds: ['client1'],
    startDate: new Date(2026, 11, 1),
    endDate: new Date(2026, 11, 31),
    totalSessions: 12,
    usedSessions: 5,
    status: 'active',
    planType: 'monthly',
    freezeDaysAllowed: 7,
    ...overrides,
  };
}

function mockVMs(overrides: Record<string, unknown> = {}) {
  const programVM = {
    isLoading: false,
    error: null,
    today: '2026-12-12',
    freezeDaysLeft: vi.fn(() => 7),
    countBookingsInRange: vi.fn().mockResolvedValue(0),
    freezeProgram: vi.fn().mockResolvedValue(0),
    ...overrides,
  } as unknown as ReturnType<typeof useProgramViewModel>;
  vi.mocked(useProgramViewModel).mockReturnValue(programVM);
  vi.mocked(useClientViewModel).mockReturnValue({
    getClientNames: vi.fn(() => 'Ana'),
  } as unknown as ReturnType<typeof useClientViewModel>);
  return programVM;
}

function renderModal(program = makeProgram(), onSuccess = vi.fn(), onClose = vi.fn()) {
  render(<FreezeProgramModal program={program} onClose={onClose} onSuccess={onSuccess} />);
  return { onSuccess, onClose };
}

describe('FreezeProgramModal: congelar un plan (hito 4)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('propone empezar hoy con todos los días que quedan, sin permitir antes de hoy ni más días', () => {
    mockVMs();
    renderModal();

    expect(screen.getByRole('heading')).toHaveTextContent('Congelar plan');
    expect(screen.getByTestId('freeze-input-start')).toHaveValue('2026-12-12');
    expect(screen.getByTestId('freeze-input-start')).toHaveAttribute('min', '2026-12-12');
    expect(screen.getByTestId('freeze-input-days')).toHaveValue(7);
    expect(screen.getByTestId('freeze-input-days')).toHaveAttribute('max', '7');
    expect(screen.getByTestId('freeze-modal-days-left')).toHaveTextContent('Le quedan 7 días de congelamiento');
  });

  it('muestra el periodo congelado y el nuevo fin del plan', () => {
    mockVMs();
    renderModal();

    expect(screen.getByTestId('freeze-modal-period')).toHaveTextContent('Congelado del 12 dic 2026 al 18 dic 2026');
    expect(screen.getByTestId('freeze-modal-new-end')).toHaveTextContent('El plan terminará el 7 ene 2027');
  });

  it('con menos días recalcula el periodo y el fin', async () => {
    const vm = mockVMs();
    const user = userEvent.setup();
    renderModal();

    await user.clear(screen.getByTestId('freeze-input-days'));
    await user.type(screen.getByTestId('freeze-input-days'), '3');

    expect(screen.getByTestId('freeze-modal-period')).toHaveTextContent('Congelado del 12 dic 2026 al 14 dic 2026');
    expect(screen.getByTestId('freeze-modal-new-end')).toHaveTextContent('El plan terminará el 3 ene 2027');
    await waitFor(() => expect(vm.countBookingsInRange).toHaveBeenLastCalledWith('prog1', '2026-12-12', 3));
  });

  it('avisa cuántas citas del periodo se cancelan y que sus sesiones vuelven al plan', async () => {
    const vm = mockVMs({ countBookingsInRange: vi.fn().mockResolvedValue(2) });
    renderModal();

    expect(await screen.findByTestId('freeze-modal-bookings')).toHaveTextContent(
      'Se cancelarán 2 citas de esos días y sus sesiones vuelven al plan.'
    );
    expect(vm.countBookingsInRange).toHaveBeenCalledWith('prog1', '2026-12-12', 7);
  });

  it('con una sola cita lo dice en singular', async () => {
    mockVMs({ countBookingsInRange: vi.fn().mockResolvedValue(1) });
    renderModal();

    expect(await screen.findByTestId('freeze-modal-bookings')).toHaveTextContent(
      'Se cancelará 1 cita de esos días y su sesión vuelve al plan.'
    );
  });

  it('sin citas en el periodo no menciona citas', async () => {
    const vm = mockVMs();
    renderModal();

    await waitFor(() => expect(vm.countBookingsInRange).toHaveBeenCalled());
    expect(screen.queryByTestId('freeze-modal-bookings')).toBeNull();
  });

  it('no deja congelar más días de los que quedan', async () => {
    mockVMs();
    const user = userEvent.setup();
    renderModal();

    await user.clear(screen.getByTestId('freeze-input-days'));
    await user.type(screen.getByTestId('freeze-input-days'), '8');

    expect(screen.getByTestId('freeze-modal-submit')).toBeDisabled();
  });

  it('no deja empezar antes de hoy', () => {
    mockVMs();
    renderModal();

    fireEvent.change(screen.getByTestId('freeze-input-start'), { target: { value: '2026-12-11' } });

    expect(screen.getByTestId('freeze-modal-submit')).toBeDisabled();
  });

  it('congela con el inicio y los días elegidos y avisa cuántas citas se cancelaron', async () => {
    const vm = mockVMs({ freezeProgram: vi.fn().mockResolvedValue(2) });
    const user = userEvent.setup();
    const { onSuccess } = renderModal();

    fireEvent.change(screen.getByTestId('freeze-input-start'), { target: { value: '2026-12-15' } });
    await user.clear(screen.getByTestId('freeze-input-days'));
    await user.type(screen.getByTestId('freeze-input-days'), '5');
    await user.click(screen.getByTestId('freeze-modal-submit'));

    expect(vm.freezeProgram).toHaveBeenCalledWith('prog1', '2026-12-15', 5);
    expect(onSuccess).toHaveBeenCalledWith(2);
  });

  it('si falla, muestra el motivo y no cierra', async () => {
    const vm = mockVMs({
      error: 'Ese periodo se cruza con otro congelamiento del plan.',
      freezeProgram: vi.fn().mockResolvedValue(null),
    });
    const user = userEvent.setup();
    const { onSuccess } = renderModal();

    await user.click(screen.getByTestId('freeze-modal-submit'));

    expect(vm.freezeProgram).toHaveBeenCalled();
    expect(onSuccess).not.toHaveBeenCalled();
    expect(screen.getByTestId('freeze-modal-error')).toHaveTextContent('se cruza con otro congelamiento');
  });
});
