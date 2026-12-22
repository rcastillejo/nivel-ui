import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { UsualBookingCard } from '@/components/client/UsualBookingCard';
import { UsualSlot, UsualSlotOption, Booking } from '@/core/types';

vi.mock('@/core/providers/ViewModelProvider', () => ({
  useUsualBookingViewModel: vi.fn(),
}));

import { useUsualBookingViewModel } from '@/core/providers/ViewModelProvider';

const slot: UsualSlot = { trainerId: 't1', trainerName: 'Entrenador Diego Lamas', time: '07:30', zone: 'gym' };
const options: UsualSlotOption[] = [
  { date: new Date(2026, 11, 22), dateKey: '2026-12-22' },
  { date: new Date(2026, 11, 23), dateKey: '2026-12-23' },
];

function fakeVm(overrides: Record<string, unknown> = {}) {
  return {
    slot,
    options,
    isVisible: true,
    isBooking: false,
    bookingKey: null as string | null,
    error: null as string | null,
    confirmed: null as Booking | null,
    trainerShortName: 'Diego Lamas',
    dayLabel: (o: UsualSlotOption) => (o.dateKey === '2026-12-22' ? 'Hoy' : 'Mañana'),
    load: vi.fn().mockResolvedValue(undefined),
    book: vi.fn().mockResolvedValue(true),
    dismiss: vi.fn(),
    ...overrides,
  };
}

describe('UsualBookingCard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('carga la hora de siempre del cliente', () => {
    const vm = fakeVm();
    vi.mocked(useUsualBookingViewModel).mockReturnValue(vm as never);

    render(<UsualBookingCard clientId="c1" />);

    expect(vm.load).toHaveBeenCalledWith('c1');
    expect(screen.getByText('Tu hora de siempre')).toBeInTheDocument();
    expect(screen.getByTestId('usual-booking-summary')).toHaveTextContent('07:30 con Diego Lamas · Gym');
  });

  it('no se muestra sin historial', () => {
    vi.mocked(useUsualBookingViewModel).mockReturnValue(fakeVm({ isVisible: false, slot: null }) as never);
    render(<UsualBookingCard clientId="c1" />);
    expect(screen.queryByTestId('usual-booking')).not.toBeInTheDocument();
  });

  it('un toque en el día reserva y avisa para refrescar', async () => {
    const vm = fakeVm();
    const onBooked = vi.fn();
    vi.mocked(useUsualBookingViewModel).mockReturnValue(vm as never);
    render(<UsualBookingCard clientId="c1" onBooked={onBooked} />);

    const button = screen.getByRole('button', { name: 'Reservar mañana a las 07:30 con Diego Lamas en Gym' });
    expect(button).toHaveTextContent('Mañana 07:30');
    fireEvent.click(button);

    expect(vm.book).toHaveBeenCalledWith(options[1]);
    await waitFor(() => expect(onBooked).toHaveBeenCalled());
  });

  it('no avisa si la reserva falló', async () => {
    const vm = fakeVm({ book: vi.fn().mockResolvedValue(false) });
    const onBooked = vi.fn();
    vi.mocked(useUsualBookingViewModel).mockReturnValue(vm as never);
    render(<UsualBookingCard clientId="c1" onBooked={onBooked} />);

    fireEvent.click(screen.getByTestId('usual-booking-option-2026-12-22'));

    await waitFor(() => expect(vm.book).toHaveBeenCalled());
    expect(onBooked).not.toHaveBeenCalled();
  });

  it('desactiva los días mientras reserva', () => {
    vi.mocked(useUsualBookingViewModel).mockReturnValue(fakeVm({ isBooking: true, bookingKey: '2026-12-22' }) as never);
    render(<UsualBookingCard clientId="c1" />);

    expect(screen.getByTestId('usual-booking-option-2026-12-22')).toHaveTextContent('Reservando…');
    expect(screen.getByTestId('usual-booking-option-2026-12-23')).toBeDisabled();
  });

  it('sin días libres sugiere usar el calendario', () => {
    vi.mocked(useUsualBookingViewModel).mockReturnValue(fakeVm({ options: [] }) as never);
    render(<UsualBookingCard clientId="c1" />);
    expect(screen.getByTestId('usual-booking-none')).toHaveTextContent('Elige otro horario abajo');
  });

  it('muestra la confirmación y el error, y se cierran', () => {
    const vm = fakeVm({
      confirmed: { id: 'b1', time: '07:30' } as Booking,
      error: 'Zona Gym llena para ese horario',
    });
    vi.mocked(useUsualBookingViewModel).mockReturnValue(vm as never);
    render(<UsualBookingCard clientId="c1" />);

    expect(screen.getByTestId('usual-booking-confirmed')).toHaveTextContent('quedó reservada tu sesión de las 07:30');
    expect(screen.getByRole('alert')).toHaveTextContent('Zona Gym llena');
    fireEvent.click(screen.getAllByRole('button', { name: 'Cerrar' })[0]);
    expect(vm.dismiss).toHaveBeenCalled();
  });
});
