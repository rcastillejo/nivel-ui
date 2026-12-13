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

  it('ofrece Mensual, Bimensual, Trimestral o Especial; el catálogo solo con 8, 12 o 16 sesiones', () => {
    mockVMs();
    render(<RenewProgramModal program={makeProgram()} onClose={vi.fn()} onSuccess={vi.fn()} />);

    const plans = Array.from((screen.getByTestId('renew-select-plan-type') as HTMLSelectElement).options).map(o => o.textContent);
    const sessions = Array.from((screen.getByTestId('renew-select-sessions') as HTMLSelectElement).options).map(o => o.textContent);
    expect(plans).toEqual(['Mensual', 'Bimensual', 'Trimestral', 'Especial']);
    expect(sessions).toEqual(['8 sesiones', '12 sesiones', '16 sesiones']);
    expect(screen.queryByTestId('renew-input-duration-days')).toBeNull();
  });

  it('un plan Especial propone Especial con su número de sesiones', () => {
    mockVMs();
    render(<RenewProgramModal program={makeProgram({ planType: 'custom', totalSessions: 10 })} onClose={vi.fn()} onSuccess={vi.fn()} />);

    expect(screen.getByTestId('renew-select-plan-type')).toHaveValue('custom');
    expect(screen.queryByTestId('renew-select-sessions')).toBeNull();
    expect(screen.getByTestId('renew-input-total-sessions')).toHaveValue(10);
  });

  it('un programa anterior al catálogo se renueva como Especial con sus sesiones', () => {
    mockVMs();
    render(<RenewProgramModal program={makeProgram({ planType: undefined, totalSessions: 10 })} onClose={vi.fn()} onSuccess={vi.fn()} />);

    expect(screen.getByTestId('renew-select-plan-type')).toHaveValue('custom');
    expect(screen.getByTestId('renew-input-total-sessions')).toHaveValue(10);
  });

  it('al pasar de Especial a un plan del catálogo con sesiones fuera de 8, 12 o 16 propone 12', async () => {
    const vm = mockVMs();
    const user = userEvent.setup();
    render(<RenewProgramModal program={makeProgram({ planType: 'custom', totalSessions: 10 })} onClose={vi.fn()} onSuccess={vi.fn()} />);

    await user.selectOptions(screen.getByTestId('renew-select-plan-type'), 'monthly');
    expect(screen.getByTestId('renew-select-sessions')).toHaveValue('12');
    await user.click(screen.getByTestId('renew-modal-submit'));

    expect(vm.renewProgram).toHaveBeenCalledWith('prog1', { planType: 'monthly', totalSessions: 12 });
  });

  it('registra el siguiente plan con lo elegido en el catálogo', async () => {
    const vm = mockVMs();
    const onSuccess = vi.fn();
    const user = userEvent.setup();
    render(<RenewProgramModal program={makeProgram()} onClose={vi.fn()} onSuccess={onSuccess} />);

    await user.selectOptions(screen.getByTestId('renew-select-plan-type'), 'quarterly');
    await user.selectOptions(screen.getByTestId('renew-select-sessions'), '8');
    await user.click(screen.getByTestId('renew-modal-submit'));

    expect(vm.renewProgram).toHaveBeenCalledWith('prog1', { planType: 'quarterly', totalSessions: 8 });
    expect(onSuccess).toHaveBeenCalled();
  });

  it('con plan Especial se escribe el número de sesiones y no deja registrar sin él', async () => {
    const vm = mockVMs();
    const user = userEvent.setup();
    render(<RenewProgramModal program={makeProgram()} onClose={vi.fn()} onSuccess={vi.fn()} />);

    await user.selectOptions(screen.getByTestId('renew-select-plan-type'), 'custom');
    await user.clear(screen.getByTestId('renew-input-total-sessions'));
    expect(screen.getByTestId('renew-modal-submit')).toBeDisabled();

    await user.type(screen.getByTestId('renew-input-total-sessions'), '20');
    await user.click(screen.getByTestId('renew-modal-submit'));

    expect(vm.renewProgram).toHaveBeenCalledWith('prog1', { planType: 'custom', totalSessions: 20 });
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

  it('la fecha de inicio es opcional; vacía, no se envía', async () => {
    const vm = mockVMs();
    const user = userEvent.setup();
    render(<RenewProgramModal program={makeProgram()} onClose={vi.fn()} onSuccess={vi.fn()} />);

    const input = screen.getByTestId('renew-input-start-date');
    expect(input).toHaveAttribute('type', 'date');
    expect(input).toHaveAttribute('min', '2027-01-01');
    expect(screen.getByTestId('renew-start-date-hint')).toHaveTextContent('Vacía: empieza con la primera reserva');

    await user.click(screen.getByTestId('renew-modal-submit'));

    expect(vm.renewProgram).toHaveBeenCalledWith('prog1', { planType: 'monthly', totalSessions: 12 });
  });

  it('con fecha de inicio la envía y avisa cuándo empieza el siguiente plan (hito 10)', async () => {
    const vm = mockVMs();
    const user = userEvent.setup();
    render(<RenewProgramModal program={makeProgram()} onClose={vi.fn()} onSuccess={vi.fn()} />);

    await user.type(screen.getByTestId('renew-input-start-date'), '2027-01-02');

    expect(screen.getByTestId('renew-modal-start-note')).toHaveTextContent('El siguiente plan empieza el 2 ene 2027');
    await user.click(screen.getByTestId('renew-modal-submit'));
    expect(vm.renewProgram).toHaveBeenCalledWith('prog1', { planType: 'monthly', totalSessions: 12, startDate: '2027-01-02' });
  });
});
