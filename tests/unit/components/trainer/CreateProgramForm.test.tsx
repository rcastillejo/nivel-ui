import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

vi.mock('@/core/providers/ViewModelProvider', () => ({
  useProgramViewModel: vi.fn(),
  useClientViewModel: vi.fn(),
  useTrainerViewModel: vi.fn(),
}));

vi.mock('@/core/providers/AuthProvider', () => ({
  useAuthViewModel: vi.fn(),
}));

import { useProgramViewModel, useClientViewModel, useTrainerViewModel } from '@/core/providers/ViewModelProvider';
import { useAuthViewModel } from '@/core/providers/AuthProvider';
import CreateProgramForm from '@/components/trainer/CreateProgramForm';

function mockProgramVM(overrides: Partial<ReturnType<typeof useProgramViewModel>> = {}) {
  const vm = {
    formData: {
      name: '',
      description: '',
      trainerId: '',
      clientIds: [],
      planType: 'monthly',
      sessionsOption: '12',
      totalSessions: 12,
      isDuo: false,
      companionName: '',
      startDate: '',
    },
    suggestedName: 'Mensual · 12 sesiones',
    canBeDuo: true,
    endDatePreview: new Date(2027, 1, 14),
    isLoading: false,
    error: null,
    createError: null,
    showSuccessModal: false,
    createdProgram: null,
    canCreateProgram: false,
    setFormTrainerId: vi.fn(),
    setFormName: vi.fn(),
    setFormDescription: vi.fn(),
    setFormClientIds: vi.fn(),
    setFormPlanType: vi.fn(),
    setFormSessionsOption: vi.fn(),
    setFormTotalSessions: vi.fn(),
    setFormIsDuo: vi.fn(),
    setFormCompanionName: vi.fn(),
    setFormStartDate: vi.fn(),
    hasManualStart: false,
    resetForm: vi.fn(),
    clearError: vi.fn(),
    clearCreateError: vi.fn(),
    createProgram: vi.fn(),
    ...overrides,
  } as unknown as ReturnType<typeof useProgramViewModel>;
  vi.mocked(useProgramViewModel).mockReturnValue(vm);
  return vm;
}

function mockClientVM() {
  const vm = {
    clients: [],
    getClientNames: vi.fn(),
  } as unknown as ReturnType<typeof useClientViewModel>;
  vi.mocked(useClientViewModel).mockReturnValue(vm);
  return vm;
}

// programs.trainer_id is a FK to public.trainers(id), never the Supabase auth
// user id, so selectedTrainerId (the resolved trainers.id row) must be a
// distinct value from the auth user id in these tests — otherwise a
// regression to stamping the raw auth id would go undetected.
function mockTrainerVM(selectedTrainerId: string) {
  const vm = {
    selectedTrainerId,
    loadCurrentTrainer: vi.fn(),
  } as unknown as ReturnType<typeof useTrainerViewModel>;
  vi.mocked(useTrainerViewModel).mockReturnValue(vm);
  return vm;
}

function mockAuthenticatedTrainer(id: string) {
  vi.mocked(useAuthViewModel).mockReturnValue({
    currentUser: { id, email: 'trainer@nivel.gym', role: 'trainer' },
  } as ReturnType<typeof useAuthViewModel>);
}

// ---------------------------------------------------------------------------
// Regression test for issue #164/#167: the "create program" form must resolve
// the real trainers.id row (via TrainerViewModel.loadCurrentTrainer) and stamp
// that — not the raw Supabase auth user id — onto every new program, since
// programs.trainer_id is a FK to public.trainers(id). Auth user id and
// trainer row id are independently-generated random UUIDs in these tests, so
// a regression to either a fixed literal or the raw auth id fails immediately.
// ---------------------------------------------------------------------------

describe('CreateProgramForm', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('resolves the trainer row via loadCurrentTrainer using the session auth id', () => {
    const authUserId = crypto.randomUUID();
    const trainerRowId = crypto.randomUUID();
    mockAuthenticatedTrainer(authUserId);
    const trainerVM = mockTrainerVM(trainerRowId);
    mockProgramVM();
    mockClientVM();

    render(<CreateProgramForm />);

    expect(trainerVM.loadCurrentTrainer).toHaveBeenCalledWith(authUserId);
  });

  it('stamps the resolved trainers.id row (not the raw auth user id) onto the form on mount', () => {
    const authUserId = crypto.randomUUID();
    const trainerRowId = crypto.randomUUID();
    mockAuthenticatedTrainer(authUserId);
    mockTrainerVM(trainerRowId);
    const programVM = mockProgramVM();
    mockClientVM();

    render(<CreateProgramForm />);

    expect(programVM.setFormTrainerId).toHaveBeenCalledWith(trainerRowId);
    expect(programVM.setFormTrainerId).not.toHaveBeenCalledWith(authUserId);
    expect(programVM.setFormTrainerId).not.toHaveBeenCalledWith('trainer1');
  });

  it('stamps a different, independently-generated trainer row id on another run', () => {
    const authUserId = crypto.randomUUID();
    const anotherTrainerRowId = crypto.randomUUID();
    mockAuthenticatedTrainer(authUserId);
    mockTrainerVM(anotherTrainerRowId);
    const programVM = mockProgramVM();
    mockClientVM();

    render(<CreateProgramForm />);

    expect(programVM.setFormTrainerId).toHaveBeenCalledWith(anotherTrainerRowId);
  });

  it('re-stamps the same resolved trainer row id after clearing the form', async () => {
    const authUserId = crypto.randomUUID();
    const trainerRowId = crypto.randomUUID();
    mockAuthenticatedTrainer(authUserId);
    mockTrainerVM(trainerRowId);
    const programVM = mockProgramVM();
    mockClientVM();

    const user = userEvent.setup();
    render(<CreateProgramForm />);

    await user.click(screen.getByTestId('btn-clear-form'));

    expect(programVM.resetForm).toHaveBeenCalled();
    // Every setFormTrainerId call — the initial mount and the post-clear
    // reset — must use the same resolved trainer row id, never a literal.
    vi.mocked(programVM.setFormTrainerId).mock.calls.forEach((call) => {
      expect(call[0]).toBe(trainerRowId);
    });
  });

  it('muestra el error del formulario y no el error general de la lista de planes', () => {
    mockAuthenticatedTrainer(crypto.randomUUID());
    mockTrainerVM(crypto.randomUUID());
    mockProgramVM({ createError: 'Ya tiene un plan que aún no empieza', error: 'error de la lista' });
    mockClientVM();

    render(<CreateProgramForm />);

    expect(screen.getByTestId('create-program-error')).toHaveTextContent('Ya tiene un plan que aún no empieza');
    expect(screen.queryByText('error de la lista')).toBeNull();
  });

  describe('registro por catálogo', () => {
    function renderForm(overrides: Partial<ReturnType<typeof useProgramViewModel>> = {}) {
      mockAuthenticatedTrainer(crypto.randomUUID());
      mockTrainerVM(crypto.randomUUID());
      const programVM = mockProgramVM(overrides);
      mockClientVM();
      render(<CreateProgramForm />);
      return programVM;
    }

    it('ofrece Mensual, Bimensual, Trimestral o Especial', () => {
      renderForm();
      const options = Array.from(
        (screen.getByTestId('select-plan-type') as HTMLSelectElement).options
      ).map(o => o.textContent);
      expect(options).toEqual(['Mensual', 'Bimensual', 'Trimestral', 'Especial']);
    });

    it('los planes del catálogo ofrecen solo 8, 12 o 16 sesiones', () => {
      renderForm();
      const options = Array.from(
        (screen.getByTestId('select-sessions') as HTMLSelectElement).options
      ).map(o => o.textContent);
      expect(options).toEqual(['8 sesiones', '12 sesiones', '16 sesiones']);
      expect(screen.queryByTestId('input-total-sessions')).toBeNull();
    });

    it('la fecha de inicio es opcional: vacía, el plan empieza con la primera sesión reservada', () => {
      renderForm();
      const input = screen.getByTestId('input-start-date');
      expect(input).toHaveAttribute('type', 'date');
      expect(input).not.toBeRequired();
      expect(input).toHaveValue('');
      expect(screen.getByTestId('start-date-hint')).toHaveTextContent('Vacía: empieza con la primera reserva');
      expect(screen.queryByTestId('input-end-date')).toBeNull();
      expect(screen.getByTestId('plan-start-note')).toHaveTextContent(
        'El plan empieza con la primera sesión que reserve el cliente'
      );
    });

    it('escribir la fecha de inicio la pasa al formulario', async () => {
      const programVM = renderForm();
      const user = userEvent.setup();

      await user.type(screen.getByTestId('input-start-date'), '2026-12-20');

      expect(programVM.setFormStartDate).toHaveBeenLastCalledWith('2026-12-20');
    });

    it('con fecha de inicio muestra cuándo empieza y cuándo vence', () => {
      renderForm({
        hasManualStart: true,
        formData: { ...mockProgramVM().formData, startDate: '2026-12-20' },
        endDatePreview: new Date(2027, 0, 18),
      } as Partial<ReturnType<typeof useProgramViewModel>>);

      expect(screen.getByTestId('input-start-date')).toHaveValue('2026-12-20');
      expect(screen.getByTestId('plan-start-note')).toHaveTextContent('El plan empieza el 20 dic 2026 y vence el 18 ene 2027');
      expect(screen.queryByTestId('plan-end-preview')).toBeNull();
    });

    it('muestra cuándo vencería si la primera sesión fuera hoy', () => {
      renderForm();
      expect(screen.getByTestId('plan-end-preview')).toHaveTextContent('14 feb 2027');
    });

    it('cambiar los desplegables actualiza el formulario', async () => {
      const programVM = renderForm();
      const user = userEvent.setup();

      await user.selectOptions(screen.getByTestId('select-plan-type'), 'quarterly');
      await user.selectOptions(screen.getByTestId('select-sessions'), '16');

      expect(programVM.setFormPlanType).toHaveBeenCalledWith('quarterly');
      expect(programVM.setFormSessionsOption).toHaveBeenCalledWith('16');
    });

    it('no pide días de duración: todos los planes tienen su duración fija', () => {
      renderForm({
        formData: {
          name: '', description: '', trainerId: '', clientIds: [],
          planType: 'custom', sessionsOption: '12', totalSessions: 12,
        },
      } as never);
      expect(screen.queryByTestId('input-duration-days')).toBeNull();
    });

    it('con el plan Especial se escribe el número de sesiones en lugar del desplegable', async () => {
      const programVM = renderForm({
        formData: {
          name: '', description: '', trainerId: '', clientIds: [],
          planType: 'custom', sessionsOption: '12', totalSessions: 0,
        },
      } as never);
      const user = userEvent.setup();

      expect(screen.queryByTestId('select-sessions')).toBeNull();
      await user.type(screen.getByTestId('input-total-sessions'), '9');

      expect(programVM.setFormTotalSessions).toHaveBeenCalledWith(9);
    });

    it('sugiere el nombre del plan cuando el entrenador no escribe uno', () => {
      renderForm();
      expect(screen.getByTestId('input-program-name')).toHaveAttribute('placeholder', 'Mensual · 12 sesiones');
    });
  });
  describe('plan dúo (hito 5)', () => {
    const duoForm = (extra: Record<string, unknown> = {}) => ({
      formData: {
        name: '', description: '', trainerId: '', clientIds: [],
        planType: 'monthly', sessionsOption: '12', totalSessions: 12,
        isDuo: true, companionName: '', ...extra,
      },
    }) as never;

    function renderForm(overrides: Partial<ReturnType<typeof useProgramViewModel>> = {}) {
      mockAuthenticatedTrainer(crypto.randomUUID());
      mockTrainerVM(crypto.randomUUID());
      const programVM = mockProgramVM(overrides);
      mockClientVM();
      render(<CreateProgramForm />);
      return programVM;
    }

    it('ofrece la casilla "Plan dúo" con Mensual o Trimestral', async () => {
      const programVM = renderForm();
      const user = userEvent.setup();

      const checkbox = screen.getByTestId('checkbox-duo');
      expect(checkbox).toBeEnabled();
      expect(screen.getByText('Plan dúo')).toBeInTheDocument();

      await user.click(checkbox);
      expect(programVM.setFormIsDuo).toHaveBeenCalledWith(true);
    });

    it('la casilla dúo queda deshabilitada con Bimensual o Especial', () => {
      renderForm({ canBeDuo: false } as never);
      expect(screen.getByTestId('checkbox-duo')).toBeDisabled();
    });

    it('el nombre del acompañante aparece solo al marcar el dúo', () => {
      renderForm();
      expect(screen.queryByTestId('input-companion-name')).toBeNull();
    });

    it('con el dúo marcado se escribe el nombre del acompañante (opcional, hasta 80)', async () => {
      const programVM = renderForm(duoForm());
      const user = userEvent.setup();

      const input = screen.getByTestId('input-companion-name');
      expect(input).toHaveAttribute('maxLength', '80');
      expect(input).not.toBeRequired();
      await user.type(input, 'A');

      expect(programVM.setFormCompanionName).toHaveBeenCalledWith('A');
    });

    it('con el dúo se elige un solo cliente: el representante', () => {
      renderForm(duoForm());
      expect(screen.getByTestId('clients-label')).toHaveTextContent('Cliente representante');
      expect(screen.getByTestId('duo-note')).toHaveTextContent('Cada cita cuenta para los dos');
    });
  });

  // Guía de primeros pasos, hito 3: ayuda en pantallas vacías
  describe('lista de clientes vacía', () => {
    it('explica que el cliente aparece después de entrar una vez con su correo', () => {
      mockAuthenticatedTrainer(crypto.randomUUID());
      mockTrainerVM(crypto.randomUUID());
      mockProgramVM();
      mockClientVM();

      render(<CreateProgramForm />);

      const empty = screen.getByTestId('clients-empty');
      expect(empty).toHaveTextContent('Aún no hay clientes para elegir');
      expect(empty).toHaveTextContent('entrar una vez');
      expect(screen.queryByText('No hay clientes activos')).not.toBeInTheDocument();
    });
  });
});

