import { describe, it, expect, vi, beforeEach } from 'vitest';
import { UsualBookingModel } from '@/core/models/UsualBookingModel';
import { BookingModel } from '@/core/models/BookingModel';
import { Booking } from '@/core/types';
import { BookingValidationError } from '@/core/types/errors';

const mockBookingModel = {
  getClientAppointments: vi.fn(),
  getAvailableSlots: vi.fn(),
};

// Martes 22 de diciembre de 2026, 7:00 (hora local)
const now = new Date(2026, 11, 22, 7, 0);

function booking(id: string, overrides: Partial<Booking> = {}): Booking {
  return {
    id,
    clientId: 'c1',
    trainerId: 't1',
    trainerName: 'Entrenador Diego Lamas',
    date: new Date(2026, 11, 18),
    time: '07:30',
    duration: 60,
    zone: 'gym',
    status: 'confirmed',
    ...overrides,
  };
}

describe('UsualBookingModel', () => {
  let model: UsualBookingModel;

  beforeEach(() => {
    vi.clearAllMocks();
    model = new UsualBookingModel(mockBookingModel as unknown as BookingModel);
  });

  describe('getUsualSlot', () => {
    it('requiere el cliente', async () => {
      await expect(model.getUsualSlot('  ', now)).rejects.toThrow(BookingValidationError);
    });

    it('devuelve null si el cliente no tiene reservas', async () => {
      mockBookingModel.getClientAppointments.mockResolvedValue({ upcoming: [], past: [] });
      expect(await model.getUsualSlot('c1', now)).toBeNull();
    });

    it('toma la última reserva pasada no cancelada', async () => {
      mockBookingModel.getClientAppointments.mockResolvedValue({
        upcoming: [],
        past: [
          booking('cancelada', { status: 'cancelled', time: '18:00', date: new Date(2026, 11, 21) }),
          booking('ultima', { time: '07:30', trainerId: 't1', zone: 'gym' }),
          booking('vieja', { time: '19:00', date: new Date(2026, 11, 10) }),
        ],
      });

      expect(await model.getUsualSlot('c1', now)).toEqual({
        trainerId: 't1',
        trainerName: 'Entrenador Diego Lamas',
        time: '07:30',
        zone: 'gym',
      });
      expect(mockBookingModel.getClientAppointments).toHaveBeenCalledWith('c1', now);
    });

    it('prefiere la próxima reserva más lejana si hay reservas por venir', async () => {
      mockBookingModel.getClientAppointments.mockResolvedValue({
        upcoming: [
          booking('u1', { date: new Date(2026, 11, 23), time: '07:30' }),
          booking('u2', { date: new Date(2026, 11, 24), time: '18:00', zone: 'gabinete', trainerId: 't2', trainerName: 'Entrenador JP' }),
        ],
        past: [booking('p1')],
      });

      expect(await model.getUsualSlot('c1', now)).toEqual({
        trainerId: 't2',
        trainerName: 'Entrenador JP',
        time: '18:00',
        zone: 'gabinete',
      });
    });

    it('devuelve null si todas sus reservas están canceladas', async () => {
      mockBookingModel.getClientAppointments.mockResolvedValue({
        upcoming: [],
        past: [booking('x', { status: 'cancelled' })],
      });
      expect(await model.getUsualSlot('c1', now)).toBeNull();
    });
  });

  describe('getNextOptions', () => {
    const slot = { trainerId: 't1', trainerName: 'Entrenador Diego Lamas', time: '07:30', zone: 'gym' as const };

    it('ofrece los primeros días con la hora libre, desde hoy y hasta el máximo pedido', async () => {
      mockBookingModel.getClientAppointments.mockResolvedValue({ upcoming: [], past: [] });
      mockBookingModel.getAvailableSlots.mockImplementation(async (_t: string, date: Date) => {
        // El miércoles 23 no hay cupo a las 7:30
        return date.getDate() === 23 ? ['08:00'] : ['07:30', '08:00'];
      });

      const options = await model.getNextOptions(slot, 'c1', now, 3);

      expect(options.map(o => o.dateKey)).toEqual(['2026-12-22', '2026-12-24', '2026-12-25']);
      expect(options[0].date).toEqual(new Date(2026, 11, 22));
      expect(mockBookingModel.getAvailableSlots).toHaveBeenCalledWith('t1', new Date(2026, 11, 22), now);
    });

    it('salta los días en que el cliente ya tiene una reserva que se cruza con esa hora', async () => {
      mockBookingModel.getClientAppointments.mockResolvedValue({
        upcoming: [
          booking('u1', { date: new Date(2026, 11, 22), time: '07:00' }),
          booking('u2', { date: new Date(2026, 11, 23), time: '18:00' }),
        ],
        past: [],
      });
      mockBookingModel.getAvailableSlots.mockResolvedValue(['07:30']);

      const options = await model.getNextOptions(slot, 'c1', now, 2);

      expect(options.map(o => o.dateKey)).toEqual(['2026-12-23', '2026-12-24']);
    });

    it('no mira más de 14 días adelante', async () => {
      mockBookingModel.getClientAppointments.mockResolvedValue({ upcoming: [], past: [] });
      mockBookingModel.getAvailableSlots.mockResolvedValue([]);

      const options = await model.getNextOptions(slot, 'c1', now, 3);

      expect(options).toEqual([]);
      expect(mockBookingModel.getAvailableSlots).toHaveBeenCalledTimes(14);
    });

    it('requiere un máximo positivo', async () => {
      await expect(model.getNextOptions(slot, 'c1', now, 0)).rejects.toThrow(BookingValidationError);
    });
  });
});
