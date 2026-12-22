import { addDays, format, isSameDay, startOfDay } from 'date-fns';
import { BookingModel } from './BookingModel';
import { Booking, UsualSlot, UsualSlotOption } from '../types';
import { BookingValidationError } from '../types/errors';
import { BOOKING_DURATION_MINUTES, bookingsOverlap } from '../utils/bookingSlots';

/** Días hacia adelante que se revisan para ofrecer la hora de siempre. */
export const USUAL_SLOT_LOOKAHEAD_DAYS = 14;

const durationOf = (booking: Pick<Booking, 'duration'>): number => booking.duration || BOOKING_DURATION_MINUTES;

/**
 * Reserva habitual: la hora que el cliente repite (su última reserva no cancelada) y los
 * próximos días en que esa hora sigue libre. Reservar sigue pasando por el comando de
 * crear reserva, que valida plan, aforo y duplicados en el servidor.
 */
export class UsualBookingModel {
  constructor(private bookingModel: BookingModel) {}

  async getUsualSlot(clientId: string, now: Date): Promise<UsualSlot | null> {
    if (!clientId.trim()) {
      throw new BookingValidationError('El cliente es requerido');
    }

    const { upcoming, past } = await this.bookingModel.getClientAppointments(clientId, now);
    // upcoming va en orden ascendente y no trae canceladas; past va en orden descendente
    const latest = upcoming.length > 0
      ? upcoming[upcoming.length - 1]
      : past.find(b => b.status !== 'cancelled');

    if (!latest) return null;

    return {
      trainerId: latest.trainerId,
      trainerName: latest.trainerName,
      time: latest.time,
      zone: latest.zone,
    };
  }

  async getNextOptions(slot: UsualSlot, clientId: string, now: Date, max: number): Promise<UsualSlotOption[]> {
    if (max < 1) {
      throw new BookingValidationError('Se necesita al menos una opción');
    }

    const { upcoming } = await this.bookingModel.getClientAppointments(clientId, now);
    const options: UsualSlotOption[] = [];
    const today = startOfDay(now);

    for (let offset = 0; offset < USUAL_SLOT_LOOKAHEAD_DAYS && options.length < max; offset++) {
      const date = addDays(today, offset);
      const clashes = upcoming.some(
        b => b.status === 'confirmed' &&
             isSameDay(b.date, date) &&
             bookingsOverlap(b.time, durationOf(b), slot.time, BOOKING_DURATION_MINUTES)
      );
      if (clashes) continue;

      const free = await this.bookingModel.getAvailableSlots(slot.trainerId, date, now);
      if (free.includes(slot.time)) {
        options.push({ date, dateKey: format(date, 'yyyy-MM-dd') });
      }
    }

    return options;
  }
}
