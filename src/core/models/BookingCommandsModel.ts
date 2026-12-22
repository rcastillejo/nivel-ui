import { parseISO } from 'date-fns';
import { Booking, Trainer, ZoneType } from '../types';
import { BookingValidationError, InvalidTimeZoneError } from '../types/errors';
import { isValidTimeZone, zonedDateTimeToUtc } from '../utils/timezone';
import { GYM_TIME_ZONE } from '../utils/businessHours';
import { BOOKING_DURATION_MINUTES } from '../utils/bookingSlots';
import { BookingModel } from './BookingModel';
import { ProgramModel } from './ProgramModel';

export interface CreateBookingInput {
  clientId: string;
  trainerId: string;
  date: string; // yyyy-MM-dd
  time: string; // HH:mm
  zone: ZoneType;
  timeZone: string; // zona IANA del cliente
}

export interface RescheduleBookingInput {
  bookingId: string;
  clientId: string;
  trainerId: string;
  date: string; // yyyy-MM-dd
  time: string; // HH:mm
  zone: ZoneType;
  timeZone: string; // zona IANA del cliente
}

/** Cita que el entrenador registra por el cliente; `registeredBy` es el usuario que la registra. */
export interface RegisterBookingInput extends CreateBookingInput {
  registeredBy: string;
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_PATTERN = /^\d{2}:\d{2}$/;

/**
 * Si reservar y reprogramar exigen un plan usable. Una función se consulta en cada reserva o
 * reprogramación (la Edge Function lee el ajuste del gimnasio, planes hito 12); si falla, la
 * operación falla y no se reserva sin saber la regla.
 */
export interface BookingCommandsOptions {
  requirePlan?: boolean | (() => Promise<boolean>);
}

/**
 * Casos de uso que coordinan reservas y planes: reservar (toma una sesión del plan),
 * cancelar (la devuelve) y reprogramar (recalcula las fechas del plan). Cada uno se guarda en
 * una sola operación atómica junto con el plan. Con `requirePlan` (el ajuste del gimnasio en la
 * Edge Function) reservar y reprogramar exigen un plan usable. Se ejecuta en el backend (Edge
 * Function) y, en modo local, en el navegador.
 */
export class BookingCommandsModel {
  private readonly requirePlan: () => Promise<boolean>;

  constructor(
    private bookingModel: BookingModel,
    // Se conserva para los casos de uso de planes que coordinan ambos modelos
    private programModel: ProgramModel,
    options: BookingCommandsOptions = {}
  ) {
    const requirePlan = options.requirePlan ?? false;
    this.requirePlan = typeof requirePlan === 'function' ? requirePlan : async () => requirePlan;
  }

  async createBooking(input: CreateBookingInput, now: Date): Promise<Booking> {
    return this.book(input, now);
  }

  /**
   * El entrenador registra la cita de un cliente con las mismas reglas que una reserva del cliente
   * (horario, aforo, duplicados, plan). Guarda quién la registró: la métrica del piloto distingue el
   * origen y el entrenador no recibe aviso de su propia cita.
   */
  async registerBooking(input: RegisterBookingInput, now: Date): Promise<Booking> {
    const { registeredBy, ...booking } = input;
    return this.book(booking, now, registeredBy);
  }

  private async book(input: CreateBookingInput, now: Date, createdBy?: string): Promise<Booking> {
    const { trainer, startsAt } = await this.resolveSlot(input);
    const requirePlan = await this.requirePlan();

    // La reserva y el descuento de la sesión del plan ocurren juntos en el repositorio
    return this.bookingModel.createBooking(
      {
        clientId: input.clientId,
        trainerId: input.trainerId,
        trainerName: `Entrenador ${trainer.name}`,
        date: parseISO(input.date),
        time: input.time,
        duration: BOOKING_DURATION_MINUTES,
        zone: input.zone,
        status: 'confirmed',
        startsAt,
        clientTimezone: input.timeZone,
        ...(createdBy && { createdBy }),
      },
      now,
      { requirePlan }
    );
  }

  async cancelBooking(bookingId: string, clientId: string, now: Date): Promise<Booking> {
    // La sesión vuelve al plan en la misma operación que cancela la reserva
    return this.bookingModel.cancelBooking(bookingId, clientId, now);
  }

  /**
   * Mueve una cita a otro entrenador, fecha, horario y/o zona. La sesión ya consumida pasa a la
   * nueva fecha (no se consume ni se devuelve ninguna); si era la primera del plan, la misma
   * operación recalcula su inicio y su fin.
   */
  async rescheduleBooking(input: RescheduleBookingInput, now: Date): Promise<Booking> {
    const { trainer, startsAt } = await this.resolveSlot(input);
    const requirePlan = await this.requirePlan();

    return this.bookingModel.rescheduleBooking(
      input.bookingId,
      input.clientId,
      {
        trainerId: input.trainerId,
        trainerName: `Entrenador ${trainer.name}`,
        date: parseISO(input.date),
        time: input.time,
        zone: input.zone,
        startsAt,
        clientTimezone: input.timeZone,
      },
      now,
      { requirePlan }
    );
  }

  // Valida zona horaria, formatos y entrenador, y calcula el inicio en UTC con la zona del cliente
  private async resolveSlot(slot: {
    trainerId: string;
    date: string;
    time: string;
    timeZone: string;
  }): Promise<{ trainer: Trainer; startsAt: Date }> {
    if (!isValidTimeZone(slot.timeZone)) {
      throw new InvalidTimeZoneError(slot.timeZone);
    }
    if (!DATE_PATTERN.test(slot.date) || !TIME_PATTERN.test(slot.time)) {
      throw new BookingValidationError('La fecha o la hora no tienen un formato válido');
    }

    const trainer = await this.bookingModel.getTrainerById(slot.trainerId);
    if (!trainer) {
      throw new BookingValidationError('El entrenador no existe');
    }

    // La fecha y la hora de la cita son las del gimnasio: el inicio se calcula en su zona,
    // no en la del navegador del cliente (que se guarda aparte)
    return { trainer, startsAt: zonedDateTimeToUtc(slot.date, slot.time, GYM_TIME_ZONE) };
  }
}
