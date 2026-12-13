import { render, screen, fireEvent, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { BusinessDayHours, BusinessHoursChange, WeeklyBusinessHours } from '@/core/types';
import { DEFAULT_BUSINESS_HOURS } from '@/core/utils/businessHours';

vi.mock('@/core/providers/ViewModelProvider', () => ({
  useBusinessHoursViewModel: vi.fn(),
}));

import { useBusinessHoursViewModel } from '@/core/providers/ViewModelProvider';
import BusinessHoursEditor from '@/components/trainer/BusinessHoursEditor';

// Pantalla del horario del gimnasio para el administrador (PRD horario-atencion-gym, hito 3)

const SUNDAY_OPEN: WeeklyBusinessHours = DEFAULT_BUSINESS_HOURS.map(d =>
  d.weekday === 0 ? { weekday: 0, isOpen: true, opensAt: '08:00', lastStartAt: '12:00' } : { ...d },
);

const CHANGE: BusinessHoursChange = {
  id: 'c1',
  changedAt: '2026-12-10T15:00:00Z',
  effectiveFrom: '2026-12-20',
  changedByName: 'Diego',
  hours: SUNDAY_OPEN,
};

type VMState = Partial<{
  isLoading: boolean;
  error: string | null;
  step: 'edit' | 'confirm' | 'saved';
  problem: string | null;
  canReview: boolean;
  outsideCount: number | null;
  saveError: string | null;
  savedFrom: string | null;
  isSaving: boolean;
  isReviewing: boolean;
  changes: BusinessHoursChange[];
  changesError: string | null;
  draft: WeeklyBusinessHours;
}>;

function mockVM(state: VMState = {}) {
  const draft = state.draft ?? DEFAULT_BUSINESS_HOURS.map(d => ({ ...d }));
  const vm = {
    isLoading: false,
    error: null,
    current: { effectiveFrom: '2000-01-01', hours: DEFAULT_BUSINESS_HOURS },
    upcoming: [{ effectiveFrom: '2026-12-20', hours: SUNDAY_OPEN }],
    changes: [CHANGE],
    changesError: null,
    effectiveFrom: '2026-12-13',
    minDate: '2026-12-13',
    step: 'edit',
    problem: null,
    canReview: true,
    outsideCount: null,
    saveError: null,
    savedFrom: null,
    isSaving: false,
    isReviewing: false,
    ...state,
    draft,
    dayOf: (weekday: number) => draft.find(d => d.weekday === weekday) as BusinessDayHours,
    load: vi.fn(),
    setEffectiveFrom: vi.fn(),
    setOpen: vi.fn(),
    setOpensAt: vi.fn(),
    setLastStartAt: vi.fn(),
    review: vi.fn(),
    cancelReview: vi.fn(),
    confirmSave: vi.fn(),
    startNew: vi.fn(),
  };
  vi.mocked(useBusinessHoursViewModel).mockReturnValue(vm as unknown as ReturnType<typeof useBusinessHoursViewModel>);
  return vm;
}

describe('BusinessHoursEditor', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('carga el horario al abrirse y avisa mientras carga', () => {
    const vm = mockVM({ isLoading: true });
    render(<BusinessHoursEditor />);
    expect(vm.load).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('status')).toHaveTextContent('Cargando el horario del gimnasio');
  });

  it('si no carga, muestra el error y deja reintentar', () => {
    const vm = mockVM({ error: 'No se pudo leer el horario de atención' });
    render(<BusinessHoursEditor />);
    expect(screen.getByRole('alert')).toHaveTextContent('No se pudo leer el horario de atención');
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(vm.load).toHaveBeenCalledTimes(2);
  });

  it('muestra el horario que rige hoy y los cambios programados', () => {
    mockVM();
    render(<BusinessHoursEditor />);

    const current = screen.getByRole('region', { name: 'Horario que rige hoy' });
    expect(within(current).getByText('Lunes')).toBeInTheDocument();
    expect(within(current).getAllByText('06:00 a 20:00').length).toBeGreaterThan(0);
    expect(within(current).getByText('06:00 a 13:00')).toBeInTheDocument();
    expect(within(current).getByText('Cerrado')).toBeInTheDocument();

    const upcoming = screen.getByRole('region', { name: 'Cambios programados' });
    expect(upcoming).toHaveTextContent('Desde el domingo 20 de diciembre de 2026');
    expect(within(upcoming).getByText('08:00 a 12:00')).toBeInTheDocument();
  });

  it('edita la fecha y los días del horario nuevo', () => {
    const vm = mockVM();
    render(<BusinessHoursEditor />);

    const date = screen.getByLabelText('Rige desde');
    expect(date).toHaveAttribute('min', '2026-12-13');
    expect(date).toHaveValue('2026-12-13');
    fireEvent.change(date, { target: { value: '2026-12-21' } });
    expect(vm.setEffectiveFrom).toHaveBeenCalledWith('2026-12-21');

    fireEvent.click(screen.getByRole('checkbox', { name: 'Domingo abierto' }));
    expect(vm.setOpen).toHaveBeenCalledWith(0, true);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Sábado abierto' }));
    expect(vm.setOpen).toHaveBeenCalledWith(6, false);

    fireEvent.change(screen.getByRole('combobox', { name: 'Apertura del lunes' }), { target: { value: '07:00' } });
    expect(vm.setOpensAt).toHaveBeenCalledWith(1, '07:00');
    fireEvent.change(screen.getByRole('combobox', { name: 'Último inicio del lunes' }), { target: { value: '19:30' } });
    expect(vm.setLastStartAt).toHaveBeenCalledWith(1, '19:30');

    // Un día cerrado no pide horas
    expect(screen.queryByRole('combobox', { name: 'Apertura del domingo' })).toBeNull();
  });

  it('las horas van cada 30 minutos', () => {
    mockVM();
    render(<BusinessHoursEditor />);
    const options = within(screen.getByRole('combobox', { name: 'Apertura del lunes' }))
      .getAllByRole('option')
      .map(o => o.getAttribute('value'));
    expect(options).toContain('06:00');
    expect(options).toContain('06:30');
    expect(options.every(v => /^\d\d:(00|30)$/.test(v ?? ''))).toBe(true);
  });

  it('muestra el problema y no deja revisar', () => {
    const vm = mockVM({ problem: 'Miércoles: la apertura debe ser antes o igual al último inicio', canReview: false });
    render(<BusinessHoursEditor />);
    expect(screen.getByText('Miércoles: la apertura debe ser antes o igual al último inicio')).toBeInTheDocument();
    const button = screen.getByRole('button', { name: 'Revisar cambios' });
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(vm.review).not.toHaveBeenCalled();
  });

  it('revisar pide contar las reservas que quedan fuera', () => {
    const vm = mockVM();
    render(<BusinessHoursEditor />);
    fireEvent.click(screen.getByRole('button', { name: 'Revisar cambios' }));
    expect(vm.review).toHaveBeenCalledTimes(1);
  });

  it('antes de guardar dice cuántas reservas quedan fuera y que no se cancelan', () => {
    const vm = mockVM({ step: 'confirm', outsideCount: 3, problem: null });
    render(<BusinessHoursEditor />);
    expect(screen.getByText(/3 reservas confirmadas quedan fuera del horario nuevo/)).toBeInTheDocument();
    expect(screen.getByText(/No se cancelan/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Guardar horario' }));
    expect(vm.confirmSave).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Volver a editar' }));
    expect(vm.cancelReview).toHaveBeenCalledTimes(1);
  });

  it('con una sola reserva fuera lo dice en singular, y con ninguna lo dice', () => {
    mockVM({ step: 'confirm', outsideCount: 1 });
    const { unmount } = render(<BusinessHoursEditor />);
    expect(screen.getByText(/1 reserva confirmada queda fuera del horario nuevo/)).toBeInTheDocument();
    unmount();
    mockVM({ step: 'confirm', outsideCount: 0 });
    render(<BusinessHoursEditor />);
    expect(screen.getByText('Ninguna reserva confirmada queda fuera del horario nuevo.')).toBeInTheDocument();
  });

  it('un error al guardar se muestra junto al formulario', () => {
    mockVM({ saveError: 'Solo un administrador del gimnasio puede cambiar el horario de atención' });
    render(<BusinessHoursEditor />);
    expect(screen.getByRole('alert')).toHaveTextContent('Solo un administrador del gimnasio puede cambiar el horario de atención');
  });

  it('al guardar confirma la fecha y deja hacer otro cambio', () => {
    const vm = mockVM({ step: 'saved', savedFrom: '2026-12-21' });
    render(<BusinessHoursEditor />);
    expect(screen.getByText('Horario guardado. Rige desde el lunes 21 de diciembre de 2026.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Hacer otro cambio' }));
    expect(vm.startNew).toHaveBeenCalledTimes(1);
  });

  it('muestra el historial con quién cambió el horario y desde cuándo rige', () => {
    mockVM();
    render(<BusinessHoursEditor />);
    const history = screen.getByRole('table', { name: 'Historial de cambios' });
    const row = within(history).getAllByRole('row')[1];
    expect(row).toHaveTextContent('Diego');
    expect(row).toHaveTextContent('domingo 20 de diciembre de 2026');
    expect(row).toHaveTextContent('10:00');
  });

  it('sin cambios lo dice; si el historial falla, lo avisa sin bloquear la edición', () => {
    mockVM({ changes: [] });
    const { unmount } = render(<BusinessHoursEditor />);
    expect(screen.getByText('Todavía no hay cambios de horario.')).toBeInTheDocument();
    unmount();
    mockVM({ changes: [], changesError: 'No se pudo cargar el historial de cambios' });
    render(<BusinessHoursEditor />);
    expect(screen.getByText('No se pudo cargar el historial de cambios')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Revisar cambios' })).toBeEnabled();
  });
});
