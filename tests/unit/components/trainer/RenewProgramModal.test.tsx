import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Program } from '@/core/types';

vi.mock('@/core/providers/ViewModelProvider', () => ({
  useProgramViewModel: vi.fn(),
  useClientViewModel: vi.fn(),
}));

import { useProgramViewModel, useClientViewModel } from '@/core/providers/ViewModelProvider';
import RenewProgramModal from '@/components/trainer/RenewProgramModal';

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
    ...overrides,
  };
}

function mockVMs(overrides: Record<string, unknown> = {}) {
  const programVM = {
    isLoading: false,
    error: null,
    renewProgram: vi.fn().mockResolvedValue(true),
    ...overrides,
  } as unknown as ReturnType<typeof useProgramViewModel>;
  vi.mocked(useProgramViewModel).mockReturnValue(programVM);
  vi.mocked(useClientViewModel).mockReturnValue({
    getClientNames: vi.fn(() => 'Ana'),
  } as unknown as ReturnType<typeof useClientViewModel>);
  return programVM;
}

describe('RenewProgramModal: registrar el siguiente plan por catálogo (hito 3)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('se titula "Registrar siguiente plan" y explica que empieza cuando termine el actual', () => {
    mockVMs();
    render(<RenewProgramModal program={makeProgram()} onClose={vi.fn()} onSuccess={vi.fn()} />);

    expect(screen.getByRole('heading')).toHaveTextContent('Registrar siguiente plan');
    expect(screen.getByTestId('renew-modal-start-note')).toHaveTextContent(
      'El siguiente plan empieza cuando termine el actual'
    );
  });

  it('propone el mismo tipo de plan y sesiones del actual', () => {
    mockVMs();
    render(<RenewProgramModal program={makeProgram({ planType: 'bimonthly', totalSessions: 16 })} onClose={vi.fn()} onSuccess={vi.fn()} />);

    expect(screen.getByTestId('renew-select-plan-type')).toHaveValue('bimonthly');
    expect(screen.getByTestId('renew-select-sessions')).toHaveValue('16');
  });

  it('con sesiones fuera del catálogo propone "Otro" con su número', () => {
    mockVMs();
    render(<RenewProgramModal program={makeProgram({ totalSessions: 10 })} onClose={vi.fn()} onSuccess={vi.fn()} />);

    expect(screen.getByTestId('renew-select-sessions')).toHaveValue('other');
    expect(screen.getByTestId('renew-input-total-sessions')).toHaveValue(10);
  });

  it('registra el siguiente plan con lo elegido en el catálogo', async () => {
    const vm = mockVMs();
    const onSuccess = vi.fn();
    const user = userEvent.setup();
    render(<RenewProgramModal program={makeProgram()} onClose={vi.fn()} onSuccess={onSuccess} />);

    await user.selectOptions(screen.getByTestId('renew-select-plan-type'), 'quarterly');
    await user.selectOptions(screen.getByTestId('renew-select-sessions'), '8');
    await user.click(screen.getByTestId('renew-modal-submit'));

    expect(vm.renewProgram).toHaveBeenCalledWith('prog1', { planType: 'quarterly', totalSessions: 8, durationDays: null });
    expect(onSuccess).toHaveBeenCalled();
  });

  it('con plan "Otro" pide los días y no deja registrar sin ellos', async () => {
    const vm = mockVMs();
    const user = userEvent.setup();
    render(<RenewProgramModal program={makeProgram()} onClose={vi.fn()} onSuccess={vi.fn()} />);

    await user.selectOptions(screen.getByTestId('renew-select-plan-type'), 'custom');
    expect(screen.getByTestId('renew-modal-submit')).toBeDisabled();

    await user.type(screen.getByTestId('renew-input-duration-days'), '45');
    await user.click(screen.getByTestId('renew-modal-submit'));

    expect(vm.renewProgram).toHaveBeenCalledWith('prog1', { planType: 'custom', totalSessions: 12, durationDays: 45 });
  });

  it('con sesiones "Otro" usa el número escrito', async () => {
    const vm = mockVMs();
    const user = userEvent.setup();
    render(<RenewProgramModal program={makeProgram()} onClose={vi.fn()} onSuccess={vi.fn()} />);

    await user.selectOptions(screen.getByTestId('renew-select-sessions'), 'other');
    await user.clear(screen.getByTestId('renew-input-total-sessions'));
    await user.type(screen.getByTestId('renew-input-total-sessions'), '20');
    await user.click(screen.getByTestId('renew-modal-submit'));

    expect(vm.renewProgram).toHaveBeenCalledWith('prog1', { planType: 'monthly', totalSessions: 20, durationDays: null });
  });

  it('si falla, muestra el aviso y no cierra', async () => {
    const vm = mockVMs({
      error: "El cliente 'Ana' ya tiene registrado su siguiente plan. Empezará cuando termine el actual",
      renewProgram: vi.fn().mockResolvedValue(false),
    });
    const onSuccess = vi.fn();
    const user = userEvent.setup();
    render(<RenewProgramModal program={makeProgram()} onClose={vi.fn()} onSuccess={onSuccess} />);

    await user.click(screen.getByTestId('renew-modal-submit'));

    expect(vm.renewProgram).toHaveBeenCalled();
    expect(onSuccess).not.toHaveBeenCalled();
    expect(screen.getByTestId('renew-modal-error')).toHaveTextContent('ya tiene registrado su siguiente plan');
  });
});
