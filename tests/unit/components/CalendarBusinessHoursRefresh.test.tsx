import { act, render, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import BookingView from '@/components/BookingView';
import RescheduleDialog from '@/components/client/RescheduleDialog';
import { BookingViewModel } from '@/core/view-models/BookingViewModel';
import { RescheduleViewModel } from '@/core/view-models/RescheduleViewModel';
import type { BookingModel } from '@/core/models/BookingModel';
import type { IBookingCommands } from '@/core/repositories';
import type { Booking, BusinessHoursSchedule } from '@/core/types';
import { DEFAULT_BUSINESS_HOURS, scheduleFrom } from '@/core/utils/businessHours';

vi.mock('@/core/providers/ViewModelProvider', () => ({
  useBookingViewModel: vi.fn(),
  useRescheduleViewModel: vi.fn(),
  useProgramViewModel: vi.fn(),
  useUsualBookingViewModel: vi.fn(),
}));

import {
  useBookingViewModel,
  useRescheduleViewModel,
  useProgramViewModel,
} from '@/core/providers/ViewModelProvider';

/**
 * El horario de atención llega después del primer dibujo del calendario.
 * Cuando llega, los días cerrados tienen que quedar bloqueados sin que el cliente
 * toque nada (antes el domingo seguía habilitado si el horario tardaba).
 */
function deferredSchedule() {
  let resolve!: (value: BusinessHoursSchedule) => void;
  const promise = new Promise<BusinessHoursSchedule>(r => {
    resolve = r;
  });
  return { promise, resolve };
}

function makeModel(schedule: Promise<BusinessHoursSchedule>) {
  return {
    getTrainers: vi.fn().mockResolvedValue([]),
    getBookingsByDate: vi.fn().mockResolvedValue([]),
    getBusinessHours: vi.fn().mockReturnValue(schedule),
  } as unknown as BookingModel;
}

const commands = { create: vi.fn(), cancel: vi.fn(), reschedule: vi.fn() } as unknown as IBookingCommands;

// Sábado 12 de diciembre de 2026, mediodía: el domingo 13 cae dentro del calendario
const SATURDAY_NOON = new Date(2026, 11, 12, 12, 0);

function sundayCell(container: HTMLElement): Element {
  const cell = container.querySelector('.react-datepicker__day--013:not(.react-datepicker__day--outside-month)');
  if (!cell) throw new Error('no aparece el domingo 13 en el calendario');
  return cell;
}

describe('calendario: días cerrados cuando el horario llega después', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(SATURDAY_NOON);
    vi.mocked(useProgramViewModel).mockReturnValue({
      loadActiveProgram: vi.fn(),
      activeProgram: null,
    } as unknown as ReturnType<typeof useProgramViewModel>);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('reservar: el domingo queda bloqueado al llegar el horario', async () => {
    const pending = deferredSchedule();
    const vm = new BookingViewModel(makeModel(pending.promise), commands, () => 'America/Lima', () => SATURDAY_NOON);
    vi.mocked(useBookingViewModel).mockReturnValue(vm);

    const { container } = render(<BookingView />);
    // Los entrenadores llegan primero y el calendario se dibuja sin horario todavía
    await waitFor(() => expect(sundayCell(container)).toHaveAttribute('aria-disabled', 'false'));

    await act(async () => {
      pending.resolve(scheduleFrom(DEFAULT_BUSINESS_HOURS));
      await pending.promise;
    });

    await waitFor(() => expect(sundayCell(container)).toHaveAttribute('aria-disabled', 'true'));
  });

  it('reprogramar: el domingo queda bloqueado al llegar el horario', async () => {
    const pending = deferredSchedule();
    const vm = new RescheduleViewModel(makeModel(pending.promise), commands, () => 'America/Lima', () => SATURDAY_NOON);
    vi.mocked(useRescheduleViewModel).mockReturnValue(vm);
    const booking: Booking = {
      id: 'b1',
      clientId: 'c1',
      trainerId: 't1',
      trainerName: 'Entrenador Diego',
      date: new Date(2026, 11, 14),
      time: '09:00',
      duration: 60,
      zone: 'gym',
      status: 'confirmed',
    };

    let started!: Promise<void>;
    act(() => {
      started = vm.start(booking);
    });
    const { container } = render(<RescheduleDialog onRescheduled={vi.fn()} />);
    expect(sundayCell(container)).toHaveAttribute('aria-disabled', 'false');

    await act(async () => {
      pending.resolve(scheduleFrom(DEFAULT_BUSINESS_HOURS));
      await started;
    });

    await waitFor(() => expect(sundayCell(container)).toHaveAttribute('aria-disabled', 'true'));
  });
});
