import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Program } from '@/core/types';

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
import ProgramListView from '@/components/trainer/ProgramListView';
import { planCategoryOf, summarizePlans, sessionGroups, clientRows } from '@/core/utils/planSummary';

function makeProgram(overrides: Partial<Program> = {}): Program {
  return {
    id: 'prog1',
    name: 'Plan Test',
    description: 'desc',
    trainerId: 'irrelevant',
    clientIds: ['client1'],
    startDate: new Date(2026, 0, 1),
    endDate: new Date(2026, 3, 1),
    totalSessions: 10,
    usedSessions: 2,
    status: 'active',
    ...overrides,
  };
}

// La sección muestra la jerarquía Plan → Sesiones → Clientes: por defecto el VM simulado queda
// abierto en el plan y el grupo de sesiones del primer programa, en curso o en historial según su estado.
function browseStateFor(programs: Program[]) {
  const first = programs[0];
  if (!first) return {};
  const scope = first.status === 'inactive' || first.status === 'expired' ? 'history' : 'ongoing';
  const category = planCategoryOf(first);
  return {
    browseScope: scope,
    planSummary: summarizePlans(programs, scope),
    browsePlan: category,
    browseSessions: first.totalSessions,
    browseSessionGroups: sessionGroups(programs, category, scope),
    browseClientRows: clientRows(programs, category, first.totalSessions, scope),
  };
}

// Despliega el detalle (estado, etiquetas y acciones) de cada plan en la tabla de clientes
function expand(...ids: string[]) {
  for (const id of ids) fireEvent.click(screen.getByTestId(`plan-client-row-${id}`));
}

function mockProgramVM(overrides: Partial<ReturnType<typeof useProgramViewModel>> = {}) {
  const vm = {
    programs: [],
    isLoading: false,
    error: null,
    loadPrograms: vi.fn(),
    clientsWithoutPlan: [],
    loadClientsWithoutPlan: vi.fn(),
    renewProgram: vi.fn().mockResolvedValue(true),
    today: '2026-12-12',
    freezeDaysLeft: vi.fn(() => 0),
    currentOrNextFreeze: vi.fn(() => null),
    countBookingsInRange: vi.fn().mockResolvedValue(0),
    freezeProgram: vi.fn().mockResolvedValue(0),
    planSummary: [],
    browsePlan: null,
    browseSessions: null,
    browseSessionGroups: [],
    browseClientRows: [],
    browseScope: 'ongoing',
    setBrowseScope: vi.fn(),
    openPlan: vi.fn(),
    openSessions: vi.fn(),
    backToPlans: vi.fn(),
    backToSessions: vi.fn(),
    ...browseStateFor((overrides as { programs?: Program[] }).programs ?? []),
    ...overrides,
  } as unknown as ReturnType<typeof useProgramViewModel>;
  vi.mocked(useProgramViewModel).mockReturnValue(vm);
  return vm;
}

function mockClientVM(clients: { id: string; name: string }[] = []) {
  const vm = {
    clients,
    loadClients: vi.fn(),
    getClientName: vi.fn((id: string) => clients.find(c => c.id === id)?.name ?? id),
    getClientNames: vi.fn((ids: string[]) => ids.join(', ')),
  } as unknown as ReturnType<typeof useClientViewModel>;
  vi.mocked(useClientViewModel).mockReturnValue(vm);
  return vm;
}

// programs.trainer_id is a FK to public.trainers(id), never the Supabase auth
// user id, so selectedTrainerId (the resolved trainers.id row) must be a
// distinct value from the auth user id in these tests — otherwise a
// regression to fetching with the raw auth id would go undetected.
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
// Regression test for issue #164/#167: a component must never fetch programs
// using a fixed/hardcoded trainer id, nor the raw Supabase auth user id
// (programs.trainer_id is a FK to public.trainers(id), a distinct row). Auth
// user id and resolved trainer row id are independently-generated random
// UUIDs in these tests, so a regression to either a literal or the raw auth
// id fails immediately instead of silently matching a fixture.
// ---------------------------------------------------------------------------

describe('ProgramListView', () => {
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

    render(<ProgramListView />);

    expect(trainerVM.loadCurrentTrainer).toHaveBeenCalledWith(authUserId);
  });

  it('loads programs using the resolved trainers.id row, not the raw auth user id or a hardcoded value', () => {
    const authUserId = crypto.randomUUID();
    const trainerRowId = crypto.randomUUID();
    mockAuthenticatedTrainer(authUserId);
    mockTrainerVM(trainerRowId);
    const programVM = mockProgramVM();
    mockClientVM();

    render(<ProgramListView />);

    expect(programVM.loadPrograms).toHaveBeenCalledWith(trainerRowId);
    expect(programVM.loadPrograms).not.toHaveBeenCalledWith(authUserId);
    expect(programVM.loadPrograms).not.toHaveBeenCalledWith('trainer1');
  });

  it('re-fetches with whatever resolved trainer row id is active on a second, independently-generated run', () => {
    // Independently generated from the id above — proves the component reads
    // the resolved trainer id dynamically rather than caching/hardcoding a
    // value that happened to work once.
    const authUserId = crypto.randomUUID();
    const anotherTrainerRowId = crypto.randomUUID();
    mockAuthenticatedTrainer(authUserId);
    mockTrainerVM(anotherTrainerRowId);
    const programVM = mockProgramVM();
    mockClientVM();

    render(<ProgramListView />);

    expect(programVM.loadPrograms).toHaveBeenCalledWith(anotherTrainerRowId);
  });

  it('reloads programs with the same resolved trainer row id after renewing a program', async () => {
    const authUserId = crypto.randomUUID();
    const trainerRowId = crypto.randomUUID();
    mockAuthenticatedTrainer(authUserId);
    mockTrainerVM(trainerRowId);
    const activeProgram = makeProgram();
    const programVM = mockProgramVM({ programs: [activeProgram] });
    mockClientVM();

    const user = userEvent.setup();
    render(<ProgramListView />);
    expand(activeProgram.id);

    await user.click(screen.getByTestId(`renew-program-btn-${activeProgram.id}`));
    await user.click(screen.getByTestId('renew-modal-submit'));

    // Every loadPrograms call — the initial mount fetch and the post-renew
    // refresh — must use the same resolved trainer row id, never a literal.
    await waitFor(() => {
      expect(programVM.loadPrograms).toHaveBeenCalledTimes(2);
    });
    vi.mocked(programVM.loadPrograms).mock.calls.forEach((call) => {
      expect(call[0]).toBe(trainerRowId);
    });
  });

  describe('planes en curso', () => {
    function renderList(programs: Program[]) {
      mockAuthenticatedTrainer(crypto.randomUUID());
      mockTrainerVM(crypto.randomUUID());
      mockProgramVM({ programs });
      mockClientVM();
      render(<ProgramListView />);
    }

    it('un plan pendiente aparece entre los planes en curso con "Pendiente de inicio"', () => {
      const pending = makeProgram({ id: 'pend', status: 'pending', startDate: null, endDate: null, usedSessions: 0 });
      renderList([pending]);
      expand('pend');

      expect(screen.getByTestId('plan-client-start-pend')).toHaveTextContent('Pendiente');
      expect(screen.getByTestId('plan-client-details-pend')).toHaveTextContent('Pendiente de inicio');
      expect(screen.getByTestId('plan-scope-ongoing')).toHaveAttribute('aria-pressed', 'true');
    });

    it('un plan pendiente todavía no se puede renovar', () => {
      const pending = makeProgram({ id: 'pend', status: 'pending', startDate: null, endDate: null });
      renderList([pending]);
      expand('pend');

      expect(screen.queryByTestId('renew-program-btn-pend')).toBeNull();
    });

    it('un plan vigente muestra inicio y fin y se puede renovar', () => {
      renderList([makeProgram({ id: 'act' })]);
      expand('act');

      expect(screen.getByTestId('plan-client-start-act')).toHaveTextContent('1/1/2026');
      expect(screen.getByTestId('plan-client-end-act')).toHaveTextContent('1/4/2026');
      expect(screen.getByTestId('renew-program-btn-act')).toBeInTheDocument();
    });

    it('los planes vencidos quedan en el historial', () => {
      renderList([makeProgram({ id: 'old', status: 'expired' })]);

      expect(screen.getByTestId('plan-scope-history')).toHaveAttribute('aria-pressed', 'true');
      expect(screen.getByTestId('plan-client-row-old')).toBeInTheDocument();
    });
  });
});

describe('ProgramListView: vencidos y clientes sin plan (hito 2)', () => {
  const clients = [
    { id: 'c1', name: 'Ana' },
    { id: 'c2', name: 'Beto' },
    { id: 'c3', name: 'Caro' },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    mockAuthenticatedTrainer(crypto.randomUUID());
    mockTrainerVM(crypto.randomUUID());
  });

  it('un plan vencido va al historial con la etiqueta "Vencido"', () => {
    mockProgramVM({ programs: [makeProgram({ id: 'old', status: 'expired' })] });
    mockClientVM(clients);

    render(<ProgramListView />);
    expand('old');

    expect(screen.getByTestId('plan-client-details-old')).toHaveTextContent('Vencido');
    expect(screen.queryByTestId('renew-program-btn-old')).toBeNull();
  });

  it('carga los clientes sin plan en curso con todos los clientes del gimnasio', () => {
    const programVM = mockProgramVM();
    mockClientVM(clients);

    render(<ProgramListView />);

    expect(programVM.loadClientsWithoutPlan).toHaveBeenCalledWith(['c1', 'c2', 'c3']);
  });

  it('si aún no hay clientes cargados, los pide', () => {
    mockProgramVM();
    const clientVM = mockClientVM();

    render(<ProgramListView />);

    expect(clientVM.loadClients).toHaveBeenCalled();
  });

  it('muestra "Clientes sin plan en curso (n)" con sus nombres', () => {
    mockProgramVM({ clientsWithoutPlan: ['c2', 'c3'] });
    mockClientVM(clients);

    render(<ProgramListView />);

    const section = screen.getByTestId('clients-without-plan');
    expect(section).toHaveTextContent('Clientes sin plan en curso (2)');
    expect(section).toHaveTextContent('Beto');
    expect(section).toHaveTextContent('Caro');
    expect(section).not.toHaveTextContent('Ana');
  });

  it('si todos tienen plan en curso, no muestra la lista', () => {
    mockProgramVM({ clientsWithoutPlan: [] });
    mockClientVM(clients);

    render(<ProgramListView />);

    expect(screen.queryByTestId('clients-without-plan')).not.toBeInTheDocument();
  });
});

describe('ProgramListView: siguiente plan y terminar un plan (hito 3)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuthenticatedTrainer(crypto.randomUUID());
    mockTrainerVM(crypto.randomUUID());
    mockClientVM();
  });

  it('un plan vigente sin siguiente ofrece "Registrar siguiente plan"', () => {
    mockProgramVM({ programs: [makeProgram({ id: 'act' })] });

    render(<ProgramListView />);
    expand('act');

    expect(screen.getByTestId('renew-program-btn-act')).toHaveTextContent('Registrar siguiente plan');
  });

  it('un plan congelado también ofrece registrar el siguiente y terminarlo', () => {
    mockProgramVM({ programs: [makeProgram({ id: 'frz', status: 'frozen' })] });

    render(<ProgramListView />);
    expand('frz');

    expect(screen.getByTestId('renew-program-btn-frz')).toBeInTheDocument();
    expect(screen.getByTestId('end-program-btn-frz')).toHaveTextContent('Terminar plan');
  });

  it('si el cliente ya tiene su siguiente plan, no ofrece registrar otro y etiqueta el pendiente como "Siguiente"', () => {
    mockProgramVM({
      programs: [
        makeProgram({ id: 'act', clientIds: ['client1'] }),
        makeProgram({ id: 'nxt', status: 'pending', startDate: null, endDate: null, usedSessions: 0, clientIds: ['client1'] }),
      ],
    });

    render(<ProgramListView />);
    expand('act', 'nxt');

    expect(screen.queryByTestId('renew-program-btn-act')).toBeNull();
    expect(screen.getByTestId('next-plan-label-nxt')).toHaveTextContent('Siguiente');
  });

  it('un plan pendiente de un cliente sin plan en curso no lleva la etiqueta "Siguiente"', () => {
    mockProgramVM({
      programs: [makeProgram({ id: 'pend', status: 'pending', startDate: null, endDate: null, usedSessions: 0 })],
    });

    render(<ProgramListView />);
    expand('pend');

    expect(screen.queryByTestId('next-plan-label-pend')).toBeNull();
  });

  it('un plan pendiente no se puede terminar', () => {
    mockProgramVM({
      programs: [makeProgram({ id: 'pend', status: 'pending', startDate: null, endDate: null, usedSessions: 0 })],
    });

    render(<ProgramListView />);
    expand('pend');

    expect(screen.queryByTestId('end-program-btn-pend')).toBeNull();
  });

  it('terminar un plan con citas futuras avisa cuántas hay y que se mantienen', async () => {
    const programVM = mockProgramVM({
      programs: [makeProgram({ id: 'act' })],
      countFutureBookings: vi.fn().mockResolvedValue(2),
      endProgramEarly: vi.fn().mockResolvedValue(true),
    });
    const user = userEvent.setup();

    render(<ProgramListView />);
    expand('act');
    await user.click(screen.getByTestId('end-program-btn-act'));

    const dialog = await screen.findByTestId('end-program-confirm');
    expect(programVM.countFutureBookings).toHaveBeenCalledWith('act');
    expect(dialog).toHaveTextContent('Este plan tiene 2 citas futuras; se mantienen confirmadas.');
  });

  it('sin citas futuras la confirmación no menciona citas', async () => {
    mockProgramVM({
      programs: [makeProgram({ id: 'act' })],
      countFutureBookings: vi.fn().mockResolvedValue(0),
      endProgramEarly: vi.fn().mockResolvedValue(true),
    });
    const user = userEvent.setup();

    render(<ProgramListView />);
    expand('act');
    await user.click(screen.getByTestId('end-program-btn-act'));

    const dialog = await screen.findByTestId('end-program-confirm');
    expect(dialog).toHaveTextContent('vence hoy');
    expect(dialog).not.toHaveTextContent('citas futuras');
  });

  it('con una sola cita futura lo dice en singular', async () => {
    mockProgramVM({
      programs: [makeProgram({ id: 'act' })],
      countFutureBookings: vi.fn().mockResolvedValue(1),
      endProgramEarly: vi.fn().mockResolvedValue(true),
    });
    const user = userEvent.setup();

    render(<ProgramListView />);
    expand('act');
    await user.click(screen.getByTestId('end-program-btn-act'));

    expect(await screen.findByTestId('end-program-confirm')).toHaveTextContent(
      'Este plan tiene 1 cita futura; se mantiene confirmada.'
    );
  });

  it('al confirmar termina el plan y recarga la lista', async () => {
    const programVM = mockProgramVM({
      programs: [makeProgram({ id: 'act' })],
      countFutureBookings: vi.fn().mockResolvedValue(1),
      endProgramEarly: vi.fn().mockResolvedValue(true),
    });
    const user = userEvent.setup();

    render(<ProgramListView />);
    expand('act');
    await user.click(screen.getByTestId('end-program-btn-act'));
    await user.click(await screen.findByTestId('end-program-confirm-submit'));

    expect(programVM.endProgramEarly).toHaveBeenCalledWith('act');
    await waitFor(() => expect(programVM.loadPrograms).toHaveBeenCalledTimes(2));
    expect(screen.queryByTestId('end-program-confirm')).toBeNull();
  });

  it('cancelar no termina el plan', async () => {
    const programVM = mockProgramVM({
      programs: [makeProgram({ id: 'act' })],
      countFutureBookings: vi.fn().mockResolvedValue(0),
      endProgramEarly: vi.fn().mockResolvedValue(true),
    });
    const user = userEvent.setup();

    render(<ProgramListView />);
    expand('act');
    await user.click(screen.getByTestId('end-program-btn-act'));
    await user.click(await screen.findByTestId('end-program-confirm-cancel'));

    expect(programVM.endProgramEarly).not.toHaveBeenCalled();
    expect(screen.queryByTestId('end-program-confirm')).toBeNull();
  });
});

describe('ProgramListView: congelar un plan (hito 4)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuthenticatedTrainer(crypto.randomUUID());
    mockTrainerVM(crypto.randomUUID());
    mockClientVM();
  });

  it('un plan vigente con días disponibles ofrece "Congelar plan" y dice cuántos días quedan', () => {
    mockProgramVM({
      programs: [makeProgram({ id: 'act', freezeDaysAllowed: 7 })],
      freezeDaysLeft: vi.fn(() => 7),
    });

    render(<ProgramListView />);
    expand('act');

    expect(screen.getByTestId('freeze-program-btn-act')).toHaveTextContent('Congelar plan');
    expect(screen.getByTestId('freeze-days-left-act')).toHaveTextContent('Congelamiento: 7 días disponibles');
  });

  it('sin días incluidos que queden sigue ofreciendo congelar con extensión (hito 11)', () => {
    mockProgramVM({
      programs: [makeProgram({ id: 'act', freezeDaysAllowed: 7 })],
      freezeDaysLeft: vi.fn(() => 0),
    });

    render(<ProgramListView />);
    expand('act');

    expect(screen.getByTestId('freeze-program-btn-act')).toHaveTextContent('Congelar plan');
    expect(screen.getByTestId('freeze-days-left-act')).toHaveTextContent(
      'Congelamiento: sin días incluidos, puedes aprobar una extensión'
    );
  });

  it('un plan sin congelamiento incluido también se puede congelar con extensión (hito 11)', () => {
    mockProgramVM({ programs: [makeProgram({ id: 'act', freezeDaysAllowed: 0 })], freezeDaysLeft: vi.fn(() => 0) });

    render(<ProgramListView />);
    expand('act');

    expect(screen.getByTestId('freeze-program-btn-act')).toBeInTheDocument();
    expect(screen.getByTestId('freeze-days-left-act')).toHaveTextContent(
      'Congelamiento: sin días incluidos, puedes aprobar una extensión'
    );
  });

  it('un periodo con extensión dice cuántos días son de extensión, sin la nota (hito 11)', () => {
    const period = { start: '2026-12-12', end: '2026-12-31', extensionDays: 13, note: 'Indicación médica' };
    mockProgramVM({
      programs: [makeProgram({ id: 'frz', status: 'frozen', freezeDaysAllowed: 7, freezes: [period] })],
      freezeDaysLeft: vi.fn(() => 0),
      currentOrNextFreeze: vi.fn(() => period),
    });

    render(<ProgramListView />);
    expand('frz');

    expect(screen.getByTestId('freeze-period-frz')).toHaveTextContent(
      'Congelado del 12 dic 2026 al 31 dic 2026 (13 días de extensión)'
    );
    expect(screen.queryByText(/Indicación médica/)).toBeNull();
  });

  it('un plan pendiente no se puede congelar', () => {
    mockProgramVM({
      programs: [makeProgram({ id: 'pend', status: 'pending', startDate: null, endDate: null, freezeDaysAllowed: 7 })],
      freezeDaysLeft: vi.fn(() => 7),
    });

    render(<ProgramListView />);
    expand('pend');

    expect(screen.queryByTestId('freeze-program-btn-pend')).toBeNull();
  });

  it('un plan congelado muestra su periodo y puede usar los días que le quedan', () => {
    mockProgramVM({
      programs: [makeProgram({ id: 'frz', status: 'frozen', freezeDaysAllowed: 7, freezes: [{ start: '2026-12-12', end: '2026-12-14' }] })],
      freezeDaysLeft: vi.fn(() => 4),
      currentOrNextFreeze: vi.fn(() => ({ start: '2026-12-12', end: '2026-12-14' })),
    });

    render(<ProgramListView />);
    expand('frz');

    expect(screen.getByTestId('freeze-period-frz')).toHaveTextContent('Congelado del 12 dic 2026 al 14 dic 2026');
    expect(screen.getByTestId('freeze-days-left-frz')).toHaveTextContent('Congelamiento: 4 días disponibles');
    expect(screen.getByTestId('freeze-program-btn-frz')).toBeInTheDocument();
  });

  it('sin periodo vigente ni próximo no muestra la línea de congelado', () => {
    mockProgramVM({
      programs: [makeProgram({ id: 'act', freezeDaysAllowed: 7 })],
      freezeDaysLeft: vi.fn(() => 7),
    });

    render(<ProgramListView />);
    expand('act');

    expect(screen.queryByTestId('freeze-period-act')).toBeNull();
  });

  it('al congelar recarga la lista y avisa cuántas citas se cancelaron', async () => {
    const programVM = mockProgramVM({
      programs: [makeProgram({ id: 'act', freezeDaysAllowed: 7, endDate: new Date(2026, 11, 31) })],
      freezeDaysLeft: vi.fn(() => 7),
      freezeProgram: vi.fn().mockResolvedValue(2),
    });
    const user = userEvent.setup();

    render(<ProgramListView />);
    expand('act');
    await user.click(screen.getByTestId('freeze-program-btn-act'));
    await user.click(await screen.findByTestId('freeze-modal-submit'));

    expect(programVM.freezeProgram).toHaveBeenCalledWith('act', '2026-12-12', 7);
    await waitFor(() => expect(programVM.loadPrograms).toHaveBeenCalledTimes(2));
    expect(screen.queryByTestId('freeze-modal')).toBeNull();
    expect(screen.getByTestId('freeze-program-notice')).toHaveTextContent(
      'Plan congelado. Se cancelaron 2 citas y sus sesiones volvieron al plan.'
    );
  });

  it('sin citas canceladas el aviso solo dice que se congeló', async () => {
    mockProgramVM({
      programs: [makeProgram({ id: 'act', freezeDaysAllowed: 7, endDate: new Date(2026, 11, 31) })],
      freezeDaysLeft: vi.fn(() => 7),
      freezeProgram: vi.fn().mockResolvedValue(0),
    });
    const user = userEvent.setup();

    render(<ProgramListView />);
    expand('act');
    await user.click(screen.getByTestId('freeze-program-btn-act'));
    await user.click(await screen.findByTestId('freeze-modal-submit'));

    expect(await screen.findByTestId('freeze-program-notice')).toHaveTextContent(/^Plan congelado\.$/);
  });
});

describe('ProgramListView: plan dúo (hito 5)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuthenticatedTrainer(crypto.randomUUID());
    mockTrainerVM(crypto.randomUUID());
    mockClientVM([{ id: 'client1', name: 'Diego' }]);
  });

  it('el detalle de un plan dúo dice "Dúo" y su fila dice con quién entrena el representante', () => {
    mockProgramVM({
      programs: [makeProgram({ id: 'duo', isDuo: true, companionName: 'Ana Pérez' })],
    });

    render(<ProgramListView />);
    expand('duo');

    expect(screen.getByTestId('duo-label-duo')).toHaveTextContent('Dúo');
    expect(screen.getByTestId('plan-client-row-duo')).toHaveTextContent('con Ana Pérez');
  });

  it('un dúo sin acompañante registrado solo lleva la etiqueta "Dúo"', () => {
    mockProgramVM({ programs: [makeProgram({ id: 'duo', isDuo: true })] });

    render(<ProgramListView />);
    expand('duo');

    expect(screen.getByTestId('duo-label-duo')).toBeInTheDocument();
    expect(screen.getByTestId('plan-client-row-duo')).not.toHaveTextContent(' con ');
  });

  it('un plan individual no lleva la etiqueta "Dúo"', () => {
    mockProgramVM({ programs: [makeProgram({ id: 'solo' })] });

    render(<ProgramListView />);
    expand('solo');

    expect(screen.queryByTestId('duo-label-solo')).toBeNull();
  });

  it('en el historial el plan dúo también se identifica', () => {
    mockProgramVM({
      programs: [makeProgram({ id: 'old', status: 'expired', isDuo: true, companionName: 'Ana' })],
    });

    render(<ProgramListView />);
    expand('old');

    expect(screen.getByTestId('plan-client-row-old')).toHaveTextContent('con Ana');
    expect(screen.getByTestId('duo-label-old')).toHaveTextContent('Dúo');
  });
});

describe('ProgramListView: vistas Plan → Sesiones → Clientes (hito 6)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuthenticatedTrainer(crypto.randomUUID());
    mockTrainerVM(crypto.randomUUID());
    mockClientVM();
  });

  it('muestra la vista de planes arriba de la lista', () => {
    mockProgramVM({
      programs: [makeProgram({ id: 'act', planType: 'monthly' })],
      planSummary: [{ category: 'monthly', label: 'Mensual', clientCount: 1 }],
      browsePlan: null,
      browseSessions: null,
      browseSessionGroups: [],
      browseClientRows: [],
    } as never);

    render(<ProgramListView />);

    expect(screen.getByTestId('plan-sessions-view')).toBeInTheDocument();
    expect(screen.getByTestId('plan-summary-monthly')).toHaveTextContent('1 cliente');
  });
});

describe('ProgramListView: sección Planes jerárquica (hito 8)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuthenticatedTrainer(crypto.randomUUID());
    mockTrainerVM(crypto.randomUUID());
    mockClientVM();
  });

  it('ya no muestra tarjetas de planes en curso ni una tabla de historial aparte', () => {
    mockProgramVM({
      programs: [makeProgram({ id: 'act' }), makeProgram({ id: 'old', status: 'expired', clientIds: ['client2'] })],
    });

    render(<ProgramListView />);

    expect(screen.getByTestId('plan-sessions-view')).toBeInTheDocument();
    expect(screen.queryByTestId('active-programs-section')).toBeNull();
    expect(screen.queryByTestId('historical-programs-section')).toBeNull();
    expect(screen.queryByTestId('program-card-act')).toBeNull();
  });

  it('mientras carga dice "Cargando planes..."', () => {
    mockProgramVM({ isLoading: true });

    render(<ProgramListView />);

    expect(screen.getByTestId('program-list-loading')).toHaveTextContent('Cargando planes...');
  });

  it('el detalle de un plan vigente reúne su estado, sus sesiones y sus acciones', () => {
    mockProgramVM({ programs: [makeProgram({ id: 'act', usedSessions: 4, totalSessions: 10 })] });

    render(<ProgramListView />);
    expand('act');

    const details = screen.getByTestId('plan-client-details-act');
    expect(details).toHaveTextContent('Activo');
    expect(details).toHaveTextContent('4 usadas');
    expect(screen.getByTestId('end-program-btn-act')).toBeInTheDocument();
  });
});
