import { render, screen, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Program } from '@/core/types';

vi.mock('@/core/providers/ViewModelProvider', () => ({
  useProgramViewModel: vi.fn(),
}));

vi.mock('@/core/providers/AuthProvider', () => ({
  useAuthViewModel: vi.fn(),
}));

import { useProgramViewModel } from '@/core/providers/ViewModelProvider';
import { useAuthViewModel } from '@/core/providers/AuthProvider';
import ClientProgramView from '@/components/ClientProgramView';

function makeProgram(overrides: Partial<Program> = {}): Program {
  return {
    id: 'prog1',
    name: 'Mensual · 12 sesiones',
    description: '',
    trainerId: 'trainer1',
    clientIds: ['client1'],
    startDate: null,
    endDate: null,
    totalSessions: 12,
    usedSessions: 0,
    status: 'pending',
    ...overrides,
  };
}

function mockProgramVM(program: Program | null, expiredProgram: Program | null = null, completedSessions: number | null = 0) {
  const pending = program ? program.totalSessions - program.usedSessions : null;
  const vm = {
    activeProgram: program,
    completedSessions,
    hasCurrentProgram: !!program && ['pending', 'active', 'frozen'].includes(program.status),
    hasActiveProgram: program?.status === 'active',
    activeProgramPendingSessions: pending,
    activeProgramProgress: program ? (program.usedSessions / program.totalSessions) * 100 : null,
    hasLowSessions: pending !== null && pending > 0 && pending < 3,
    expiredProgram,
    error: null,
    currentOrNextFreeze: vi.fn(() => null),
    loadActiveProgram: vi.fn(),
  } as unknown as ReturnType<typeof useProgramViewModel>;
  vi.mocked(useProgramViewModel).mockReturnValue(vm);
  return vm;
}

describe('ClientProgramView', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useAuthViewModel).mockReturnValue({
      currentUser: { id: 'client1', email: 'cliente@nivel.gym', role: 'client' },
    } as ReturnType<typeof useAuthViewModel>);
  });

  it('carga el plan en curso del cliente al entrar', () => {
    const vm = mockProgramVM(null);
    render(<ClientProgramView />);
    expect(vm.loadActiveProgram).toHaveBeenCalledWith('client1');
  });

  // Guía de primeros pasos, hito 3: ayuda en pantallas vacías
  it('sin plan en curso ni vencido, tras cargar, explica cómo conseguir el plan', async () => {
    mockProgramVM(null);
    render(<ClientProgramView />);
    const card = await screen.findByTestId('client-program-none');
    expect(card).toHaveTextContent('Aún no tienes un plan');
    expect(card).toHaveTextContent('Pide a tu entrenador');
    expect(card).toHaveTextContent('correo');
    expect(card).toHaveAttribute('id', 'mi-plan');
  });

  it('mientras el plan carga no muestra el aviso de que no hay plan', () => {
    const vm = mockProgramVM(null);
    vi.mocked(vm.loadActiveProgram).mockReturnValue(new Promise<void>(() => {}));
    const { container } = render(<ClientProgramView />);
    expect(container).toBeEmptyDOMElement();
  });

  it('si la carga del plan falla no dice que no hay plan', async () => {
    const vm = mockProgramVM(null);
    (vm as { error: string | null }).error = 'Error cargando tu plan';
    const { container } = render(<ClientProgramView />);
    await waitFor(() => expect(vm.loadActiveProgram).toHaveBeenCalled());
    await Promise.resolve();
    expect(container).toBeEmptyDOMElement();
  });

  it('un plan pendiente se muestra con "Pendiente de inicio" y sus sesiones', () => {
    mockProgramVM(makeProgram());
    render(<ClientProgramView />);

    expect(screen.getByText('Mi Plan')).toBeInTheDocument();
    expect(screen.getByTestId('client-program-pending')).toHaveTextContent(
      'Pendiente de inicio: tu plan empieza con tu primera sesión reservada'
    );
    expect(screen.getByText('0 / 12')).toBeInTheDocument();
    expect(screen.queryByTestId('client-program-dates')).toBeNull();
  });

  it('un plan vigente muestra hasta cuándo dura', () => {
    mockProgramVM(
      makeProgram({
        status: 'active',
        usedSessions: 1,
        startDate: new Date(2027, 0, 15),
        endDate: new Date(2027, 1, 14),
      })
    );
    render(<ClientProgramView />);

    expect(screen.getByTestId('client-program-dates')).toHaveTextContent('Vigente hasta el 14 feb 2027');
    expect(screen.queryByTestId('client-program-pending')).toBeNull();
  });

  it('un plan con fecha de inicio manual dice el día en que empieza (hito 10)', () => {
    mockProgramVM(
      makeProgram({ autoDates: false, startDate: new Date(2027, 0, 15), endDate: new Date(2027, 1, 13) })
    );
    render(<ClientProgramView />);

    expect(screen.getByTestId('client-program-pending')).toHaveTextContent(
      'Pendiente de inicio: tu plan empieza el 15 ene 2027 y dura hasta el 13 feb 2027'
    );
  });
});

describe('ClientProgramView: plan vencido (hito 2)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useAuthViewModel).mockReturnValue({
      currentUser: { id: 'client1', email: 'cliente@nivel.gym', role: 'client' },
    } as ReturnType<typeof useAuthViewModel>);
  });

  it('sin plan en curso y con un plan vencido avisa que venció y a quién pedir la renovación', () => {
    mockProgramVM(null, makeProgram({ status: 'expired', endDate: new Date(2026, 11, 1), usedSessions: 12 }));

    render(<ClientProgramView />);

    const notice = screen.getByTestId('client-program-expired');
    expect(notice).toHaveTextContent('Tu plan venció');
    expect(notice).toHaveTextContent('Mensual · 12 sesiones');
    expect(notice).toHaveTextContent('1 dic 2026');
    expect(notice).toHaveTextContent('Consulta con tu entrenador para renovarlo');
  });

  it('con un plan en curso no muestra el aviso de plan vencido', () => {
    mockProgramVM(makeProgram(), makeProgram({ id: 'old', status: 'expired' }));

    render(<ClientProgramView />);

    expect(screen.queryByTestId('client-program-expired')).not.toBeInTheDocument();
  });
});

describe('ClientProgramView: siguiente plan (hito 3)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useAuthViewModel).mockReturnValue({
      currentUser: { id: 'client1', email: 'cliente@nivel.gym', role: 'client' },
    } as ReturnType<typeof useAuthViewModel>);
  });

  function withNext(next: Program | null) {
    const vm = mockProgramVM(
      makeProgram({ status: 'active', usedSessions: 4, startDate: new Date(2027, 0, 15), endDate: new Date(2027, 1, 14) })
    );
    (vm as unknown as { nextProgram: Program | null }).nextProgram = next;
  }

  it('con un plan siguiente registrado lo muestra bajo el plan actual', () => {
    withNext(makeProgram({ id: 'next', name: 'Bimensual · 16 sesiones' }));

    render(<ClientProgramView />);

    expect(screen.getByTestId('client-next-program')).toHaveTextContent('Siguiente plan: Bimensual · 16 sesiones');
    expect(screen.getByTestId('client-next-program')).toHaveTextContent('empieza cuando termine el actual');
  });

  it('sin plan siguiente no muestra la línea', () => {
    withNext(null);

    render(<ClientProgramView />);

    expect(screen.queryByTestId('client-next-program')).not.toBeInTheDocument();
  });
});

describe('ClientProgramView: plan congelado (hito 4)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useAuthViewModel).mockReturnValue({
      currentUser: { id: 'client1', email: 'cliente@nivel.gym', role: 'client' },
    } as ReturnType<typeof useAuthViewModel>);
  });

  const frozenPlan = () =>
    makeProgram({
      status: 'frozen',
      usedSessions: 4,
      startDate: new Date(2026, 11, 1),
      endDate: new Date(2027, 0, 3),
      freezes: [{ start: '2026-12-12', end: '2026-12-14' }],
    });

  it('con un periodo congelado vigente o próximo avisa las fechas y que debe reservar de nuevo', () => {
    const vm = mockProgramVM(frozenPlan());
    vi.mocked(vm.currentOrNextFreeze).mockReturnValue({ start: '2026-12-12', end: '2026-12-14' });

    render(<ClientProgramView />);

    expect(screen.getByTestId('client-program-frozen')).toHaveTextContent(
      'Tu plan está congelado del 12 dic 2026 al 14 dic 2026. Las citas de esos días se cancelaron y las sesiones volvieron a tu plan; reserva de nuevo para después.'
    );
    expect(screen.getByTestId('client-program-dates')).toHaveTextContent('Vigente hasta el 3 ene 2027');
  });

  it('sin periodo vigente ni próximo no muestra el aviso', () => {
    mockProgramVM(frozenPlan());

    render(<ClientProgramView />);

    expect(screen.queryByTestId('client-program-frozen')).toBeNull();
  });
});

describe('ClientProgramView: "Plan" en lugar de "Programa" (hito 7)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useAuthViewModel).mockReturnValue({
      currentUser: { id: 'client1', email: 'cliente@nivel.gym', role: 'client' },
    } as ReturnType<typeof useAuthViewModel>);
  });

  it('el encabezado dice "Mi Plan"', () => {
    mockProgramVM(makeProgram({ status: 'active', usedSessions: 3 }));
    render(<ClientProgramView />);

    expect(screen.getByText('Mi Plan')).toBeInTheDocument();
    expect(screen.queryByText('Mi Programa')).toBeNull();
  });

  it('con pocas sesiones pide renovar el plan y no dice "programa"', () => {
    mockProgramVM(makeProgram({ status: 'active', usedSessions: 10 }));
    const { container } = render(<ClientProgramView />);

    expect(container).toHaveTextContent('Habla con tu entrenador para renovar el plan.');
    expect(container.textContent).not.toMatch(/programa/i);
  });

  it('con todas las sesiones tomadas dice "¡Plan completado!" y no dice "programa"', () => {
    mockProgramVM(makeProgram({ status: 'active', usedSessions: 12 }));
    const { container } = render(<ClientProgramView />);

    expect(container).toHaveTextContent('¡Plan completado!');
    expect(container.textContent).not.toMatch(/programa/i);
  });

  it('no muestra el recuadro de sesiones recomendadas', () => {
    mockProgramVM(makeProgram({ status: 'active', usedSessions: 2 }));
    const { container } = render(<ClientProgramView />);

    expect(container).not.toHaveTextContent('Sesiones recomendadas');
    expect(container).not.toHaveTextContent('resultados visibles');
  });

  it('tampoco lo muestra al pasar las 12 sesiones', () => {
    mockProgramVM(makeProgram({ status: 'active', totalSessions: 16, usedSessions: 13 }));
    const { container } = render(<ClientProgramView />);

    expect(container).not.toHaveTextContent('¡Ya ves resultados!');
    expect(container).not.toHaveTextContent('sesiones mínimas recomendadas');
  });
});

describe('ClientProgramView: sesiones realizadas (QA #297, hito 2)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useAuthViewModel).mockReturnValue({
      currentUser: { id: 'client1', email: 'cliente@nivel.gym', role: 'client' },
    } as ReturnType<typeof useAuthViewModel>);
  });

  it('"Sesiones realizadas" muestra las cumplidas y no las reservas futuras', () => {
    // 5 reservadas (saldo consumido) pero solo 2 ya pasaron
    mockProgramVM(makeProgram({ status: 'active', usedSessions: 5 }), null, 2);

    render(<ClientProgramView />);

    const card = screen.getByText('Sesiones realizadas').parentElement as HTMLElement;
    expect(card).toHaveTextContent('2');
    expect(card).not.toHaveTextContent('5');
  });

  it('las pendientes siguen saliendo del saldo (total menos reservadas)', () => {
    mockProgramVM(makeProgram({ status: 'active', usedSessions: 5 }), null, 2);

    render(<ClientProgramView />);

    expect(screen.getByText('Sesiones pendientes').parentElement).toHaveTextContent('7');
  });

  it('sin dato de realizadas muestra un guion y no un número inventado', () => {
    mockProgramVM(makeProgram({ status: 'active', usedSessions: 5 }), null, null);

    render(<ClientProgramView />);

    expect(screen.getByText('Sesiones realizadas').parentElement).toHaveTextContent('—');
  });

  it('con pocas sesiones el aviso dice "sesiones" y no "sesiónes"', () => {
    mockProgramVM(makeProgram({ status: 'active', usedSessions: 10 }), null, 8);

    render(<ClientProgramView />);

    expect(document.body.textContent).toContain('Te quedan 2 sesiones');
    expect(document.body.textContent).not.toContain('sesiónes');
  });
});
