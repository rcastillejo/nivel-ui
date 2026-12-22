import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Client } from '@/core/types';

vi.mock('@/core/providers/ViewModelProvider', () => ({
  useRegisterAttendanceViewModel: vi.fn(),
}));

import { useRegisterAttendanceViewModel } from '@/core/providers/ViewModelProvider';
import { RegisterAttendanceForm } from '@/components/trainer/RegisterAttendanceForm';

const clients = [
  { id: 'c1', name: 'Ana Torres', status: 'active' },
  { id: 'c2', name: 'Zoe Ramos', status: 'active' },
] as Client[];

function fakeVm(overrides: Record<string, unknown> = {}) {
  return {
    isOpen: true,
    clients,
    clientId: '',
    dateKey: '2026-12-22',
    dayOptions: [
      { dateKey: '2026-12-22', label: 'Hoy' },
      { dateKey: '2026-12-23', label: 'Mañana' },
    ],
    slots: ['07:00', '08:00'],
    time: null as string | null,
    zone: 'gym',
    isLoadingSlots: false,
    isSubmitting: false,
    canSubmit: false,
    error: null as string | null,
    confirmation: null as string | null,
    open: vi.fn().mockResolvedValue(undefined),
    close: vi.fn(),
    selectClient: vi.fn(),
    selectDay: vi.fn().mockResolvedValue(undefined),
    selectTime: vi.fn(),
    selectZone: vi.fn(),
    submit: vi.fn().mockResolvedValue(true),
    ...overrides,
  };
}

describe('RegisterAttendanceForm', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('cerrado muestra solo el botón para registrar y lo abre con el entrenador conectado', () => {
    const vm = fakeVm({ isOpen: false });
    vi.mocked(useRegisterAttendanceViewModel).mockReturnValue(vm as never);

    render(<RegisterAttendanceForm trainerId="t1" />);

    expect(screen.queryByLabelText('Cliente')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Registrar una cita' }));
    expect(vm.open).toHaveBeenCalledWith('t1');
  });

  it('no deja abrir sin saber quién es el entrenador', () => {
    const vm = fakeVm({ isOpen: false });
    vi.mocked(useRegisterAttendanceViewModel).mockReturnValue(vm as never);

    render(<RegisterAttendanceForm trainerId={null} />);

    expect(screen.getByRole('button', { name: 'Registrar una cita' })).toBeDisabled();
  });

  it('abierto deja elegir cliente, día, hora y zona', () => {
    const vm = fakeVm();
    vi.mocked(useRegisterAttendanceViewModel).mockReturnValue(vm as never);

    render(<RegisterAttendanceForm trainerId="t1" />);

    fireEvent.change(screen.getByLabelText('Cliente'), { target: { value: 'c2' } });
    expect(vm.selectClient).toHaveBeenCalledWith('c2');

    fireEvent.click(screen.getByRole('button', { name: 'Mañana' }));
    expect(vm.selectDay).toHaveBeenCalledWith('2026-12-23');

    fireEvent.click(screen.getByRole('button', { name: '08:00' }));
    expect(vm.selectTime).toHaveBeenCalledWith('08:00');

    fireEvent.click(screen.getByRole('button', { name: 'Gabinete' }));
    expect(vm.selectZone).toHaveBeenCalledWith('gabinete');
  });

  it('marca el día, la hora y la zona elegidos', () => {
    vi.mocked(useRegisterAttendanceViewModel).mockReturnValue(fakeVm({ time: '07:00' }) as never);

    render(<RegisterAttendanceForm trainerId="t1" />);

    expect(screen.getByRole('button', { name: 'Hoy' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: '07:00' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: '08:00' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: 'Gym' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('el botón Registrar espera a que haya cliente y hora', () => {
    vi.mocked(useRegisterAttendanceViewModel).mockReturnValue(fakeVm() as never);

    render(<RegisterAttendanceForm trainerId="t1" />);

    expect(screen.getByRole('button', { name: 'Registrar' })).toBeDisabled();
  });

  it('registra y avisa para refrescar las citas', async () => {
    const vm = fakeVm({ clientId: 'c1', time: '07:00', canSubmit: true });
    vi.mocked(useRegisterAttendanceViewModel).mockReturnValue(vm as never);
    const onRegistered = vi.fn();

    render(<RegisterAttendanceForm trainerId="t1" onRegistered={onRegistered} />);
    fireEvent.click(screen.getByRole('button', { name: 'Registrar' }));

    await waitFor(() => expect(onRegistered).toHaveBeenCalled());
    expect(vm.submit).toHaveBeenCalled();
  });

  it('no refresca si no se pudo registrar', async () => {
    const vm = fakeVm({ clientId: 'c1', time: '07:00', canSubmit: true, submit: vi.fn().mockResolvedValue(false) });
    vi.mocked(useRegisterAttendanceViewModel).mockReturnValue(vm as never);
    const onRegistered = vi.fn();

    render(<RegisterAttendanceForm trainerId="t1" onRegistered={onRegistered} />);
    fireEvent.click(screen.getByRole('button', { name: 'Registrar' }));

    await waitFor(() => expect(vm.submit).toHaveBeenCalled());
    expect(onRegistered).not.toHaveBeenCalled();
  });

  it('muestra la confirmación y el error', () => {
    vi.mocked(useRegisterAttendanceViewModel).mockReturnValue(
      fakeVm({ confirmation: 'Listo, quedó registrada la cita de Ana Torres a las 07:00', error: 'El Gym está lleno (6/6)' }) as never
    );

    render(<RegisterAttendanceForm trainerId="t1" />);

    expect(screen.getByRole('status')).toHaveTextContent('Listo, quedó registrada la cita de Ana Torres a las 07:00');
    expect(screen.getByRole('alert')).toHaveTextContent('El Gym está lleno (6/6)');
  });

  it('explica cuando ese día no quedan horas libres', () => {
    vi.mocked(useRegisterAttendanceViewModel).mockReturnValue(fakeVm({ slots: [] }) as never);

    render(<RegisterAttendanceForm trainerId="t1" />);

    expect(screen.getByText('No quedan horas libres ese día. Elige otro día.')).toBeInTheDocument();
  });

  it('se cierra con Cerrar', () => {
    const vm = fakeVm();
    vi.mocked(useRegisterAttendanceViewModel).mockReturnValue(vm as never);

    render(<RegisterAttendanceForm trainerId="t1" />);
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));

    expect(vm.close).toHaveBeenCalled();
  });
});
