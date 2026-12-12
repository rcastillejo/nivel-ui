import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { PLAN_CATEGORIES } from '@/core/utils/planSummary';

vi.mock('@/core/providers/ViewModelProvider', () => ({
  useProgramViewModel: vi.fn(),
  useClientViewModel: vi.fn(),
}));

import { useProgramViewModel, useClientViewModel } from '@/core/providers/ViewModelProvider';
import PlanSessionsView from '@/components/trainer/PlanSessionsView';

function mockProgramVM(overrides: Record<string, unknown> = {}) {
  const vm = {
    planSummary: PLAN_CATEGORIES.map(({ category, label }) => ({
      category,
      label,
      clientCount: category === 'monthly' ? 5 : 0,
    })),
    browseScope: 'ongoing',
    setBrowseScope: vi.fn(),
    browsePlan: null,
    browseSessions: null,
    browseSessionGroups: [],
    browseClientRows: [],
    openPlan: vi.fn(),
    openSessions: vi.fn(),
    backToPlans: vi.fn(),
    backToSessions: vi.fn(),
    ...overrides,
  } as unknown as ReturnType<typeof useProgramViewModel>;
  vi.mocked(useProgramViewModel).mockReturnValue(vm);
  return vm;
}

function mockClientVM() {
  vi.mocked(useClientViewModel).mockReturnValue({
    getClientNames: vi.fn((ids: string[]) => ids.map(id => (id === 'rep' ? 'Diego' : id)).join(', ')),
  } as unknown as ReturnType<typeof useClientViewModel>);
}

function row(overrides: Record<string, unknown> = {}) {
  return {
    programId: 'p1',
    clientIds: ['rep'],
    usedSessions: 0,
    totalSessions: 8,
    startDate: new Date(2026, 10, 1),
    endDate: new Date(2026, 11, 1),
    status: 'active',
    ...overrides,
  };
}

describe('PlanSessionsView (hito 6)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockClientVM();
  });

  describe('nivel 1: planes', () => {
    it('muestra los seis planes con sus clientes', () => {
      mockProgramVM();

      render(<PlanSessionsView />);

      for (const { category } of PLAN_CATEGORIES) {
        expect(screen.getByTestId(`plan-summary-${category}`)).toBeInTheDocument();
      }
      expect(screen.getByTestId('plan-summary-monthly')).toHaveTextContent('Mensual');
      expect(screen.getByTestId('plan-summary-monthly')).toHaveTextContent('5 clientes');
      expect(screen.getByTestId('plan-summary-duo-quarterly')).toHaveTextContent('Dúo Trimestral');
      expect(screen.getByTestId('plan-summary-duo-quarterly')).toHaveTextContent('0 clientes');
    });

    it('dice "1 cliente" en singular', () => {
      mockProgramVM({
        planSummary: [{ category: 'monthly', label: 'Mensual', clientCount: 1 }],
      });

      render(<PlanSessionsView />);

      expect(screen.getByTestId('plan-summary-monthly')).toHaveTextContent('1 cliente');
      expect(screen.getByTestId('plan-summary-monthly')).not.toHaveTextContent('1 clientes');
    });

    it('abrir un plan muestra sus sesiones', async () => {
      const vm = mockProgramVM();

      render(<PlanSessionsView />);
      await userEvent.setup().click(screen.getByTestId('plan-summary-monthly'));

      expect(vm.openPlan).toHaveBeenCalledWith('monthly');
    });
  });

  describe('nivel 2: sesiones del plan', () => {
    it('muestra una tabla de sesiones y clientes', () => {
      mockProgramVM({
        browsePlan: 'monthly',
        browseSessionGroups: [
          { totalSessions: 8, clientCount: 5 },
          { totalSessions: 12, clientCount: 3 },
        ],
      });

      render(<PlanSessionsView />);

      expect(screen.getByTestId('plan-sessions-table')).toBeInTheDocument();
      expect(screen.getByTestId('sessions-row-8')).toHaveTextContent('8 sesiones');
      expect(screen.getByTestId('sessions-row-8')).toHaveTextContent('5 clientes');
      expect(screen.getByTestId('sessions-row-12')).toHaveTextContent('3 clientes');
      expect(screen.getByTestId('plan-browse-breadcrumb')).toHaveTextContent('Planes › Mensual');
    });

    it('sin clientes en el plan lo dice', () => {
      mockProgramVM({ browsePlan: 'bimonthly', browseSessionGroups: [] });

      render(<PlanSessionsView />);

      expect(screen.getByTestId('plan-sessions-empty')).toHaveTextContent('No tienes clientes en curso con este plan');
    });

    it('abrir una fila muestra sus clientes y "Planes" vuelve atrás', async () => {
      const vm = mockProgramVM({
        browsePlan: 'monthly',
        browseSessionGroups: [{ totalSessions: 8, clientCount: 5 }],
      });
      const user = userEvent.setup();

      render(<PlanSessionsView />);
      await user.click(screen.getByTestId('sessions-row-8'));
      await user.click(screen.getByTestId('breadcrumb-plans'));

      expect(vm.openSessions).toHaveBeenCalledWith(8);
      expect(vm.backToPlans).toHaveBeenCalled();
    });
  });

  describe('nivel 3: clientes del grupo de sesiones', () => {
    it('lista los clientes con sesiones tomadas sobre las del plan', () => {
      mockProgramVM({
        browsePlan: 'monthly',
        browseSessions: 8,
        browseClientRows: [row({ programId: 'p1', usedSessions: 3 })],
      });

      render(<PlanSessionsView />);

      expect(screen.getByTestId('plan-clients-table')).toBeInTheDocument();
      expect(screen.getByTestId('plan-client-row-p1')).toHaveTextContent('Diego');
      expect(screen.getByTestId('plan-client-row-p1')).toHaveTextContent('3/8');
      expect(screen.getByTestId('plan-browse-breadcrumb')).toHaveTextContent('Planes › Mensual › 8 sesiones');
    });

    it('un dúo es una sola fila con el representante y el acompañante', () => {
      mockProgramVM({
        browsePlan: 'duo-monthly',
        browseSessions: 8,
        browseClientRows: [row({ programId: 'd1', companionName: 'Ana', usedSessions: 1 })],
      });

      render(<PlanSessionsView />);

      expect(screen.getAllByTestId(/^plan-client-row-/)).toHaveLength(1);
      expect(screen.getByTestId('plan-client-row-d1')).toHaveTextContent('Diego con Ana');
    });

    it('el nombre del plan en las migas vuelve a las sesiones', async () => {
      const vm = mockProgramVM({ browsePlan: 'monthly', browseSessions: 8, browseClientRows: [] });

      render(<PlanSessionsView />);
      await userEvent.setup().click(screen.getByTestId('breadcrumb-plan'));

      expect(vm.backToSessions).toHaveBeenCalled();
    });
  });
});

describe('PlanSessionsView: sección Planes jerárquica (hito 8)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockClientVM();
  });

  it('ofrece ver los planes en curso o el historial, con el actual marcado', async () => {
    const vm = mockProgramVM();

    render(<PlanSessionsView />);

    expect(screen.getByTestId('plan-scope-ongoing')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('plan-scope-history')).toHaveAttribute('aria-pressed', 'false');
    await userEvent.setup().click(screen.getByTestId('plan-scope-history'));
    expect(vm.setBrowseScope).toHaveBeenCalledWith('history');
  });

  it('en el historial, un plan sin clientes lo dice sin hablar de "en curso"', () => {
    mockProgramVM({ browseScope: 'history', browsePlan: 'monthly', browseSessionGroups: [] });

    render(<PlanSessionsView />);

    expect(screen.getByTestId('plan-sessions-empty')).toHaveTextContent('No hay planes terminados o vencidos de este tipo');
  });

  it('la vista de un plan se titula "Plan {tipo}" con columnas Sesiones y Clientes', () => {
    mockProgramVM({ browsePlan: 'monthly', browseSessionGroups: [{ totalSessions: 8, clientCount: 4 }] });

    render(<PlanSessionsView />);

    expect(screen.getByTestId('plan-browse-title')).toHaveTextContent('Plan Mensual');
    expect(screen.getByTestId('plan-sessions-table')).toHaveTextContent('Sesiones');
    expect(screen.getByTestId('plan-sessions-table')).toHaveTextContent('Clientes');
  });

  it('la vista de un grupo se titula "Plan {tipo} · {n} sesiones" con cliente, fechas y sesiones', () => {
    mockProgramVM({
      browsePlan: 'monthly',
      browseSessions: 8,
      browseClientRows: [row({ programId: 'p1', usedSessions: 4 })],
    });

    render(<PlanSessionsView />);

    expect(screen.getByTestId('plan-browse-title')).toHaveTextContent('Plan Mensual · 8 sesiones');
    const table = screen.getByTestId('plan-clients-table');
    for (const header of ['Cliente', 'Fecha inicio', 'Fecha fin', 'Sesiones']) {
      expect(table).toHaveTextContent(header);
    }
    expect(screen.getByTestId('plan-client-start-p1')).toHaveTextContent('1/11/2026');
    expect(screen.getByTestId('plan-client-end-p1')).toHaveTextContent('1/12/2026');
    expect(screen.getByTestId('plan-client-row-p1')).toHaveTextContent('4/8');
  });

  it('un plan pendiente sin fechas dice "Pendiente"', () => {
    mockProgramVM({
      browsePlan: 'monthly',
      browseSessions: 8,
      browseClientRows: [row({ programId: 'p1', startDate: null, endDate: null, status: 'pending' })],
    });

    render(<PlanSessionsView />);

    expect(screen.getByTestId('plan-client-start-p1')).toHaveTextContent('Pendiente');
    expect(screen.getByTestId('plan-client-end-p1')).toHaveTextContent('Pendiente');
  });

  it('tocar una fila despliega su detalle y tocarla otra vez lo cierra', async () => {
    mockProgramVM({
      browsePlan: 'monthly',
      browseSessions: 8,
      browseClientRows: [row({ programId: 'p1' })],
    });
    const user = userEvent.setup();

    render(<PlanSessionsView renderDetails={id => <p>detalle de {id}</p>} />);

    expect(screen.queryByTestId('plan-client-details-p1')).not.toBeInTheDocument();
    await user.click(screen.getByTestId('plan-client-row-p1'));
    expect(screen.getByTestId('plan-client-details-p1')).toHaveTextContent('detalle de p1');
    await user.click(screen.getByTestId('plan-client-row-p1'));
    expect(screen.queryByTestId('plan-client-details-p1')).not.toBeInTheDocument();
  });
});
