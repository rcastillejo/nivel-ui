import {
  Booking,
  CANCELLATION_NOTICE_MINUTES,
  ClientAppointments,
  RescheduleTarget,
  Trainer,
  BusinessHoursSchedule,
  ZoneType,
  ZONE_CONFIG,
} from '../types';
import {
  BookingOutsideBusinessHoursError,
  BookingAlreadyCancelledError,
  BookingCancellationNoticeError,
  BookingCapacityError,
  BookingDuplicateError,
  BookingNotFoundError,
  BookingPlanRequiredError,
  BookingRescheduleNoticeError,
  BookingValidationError,
} from '../types/errors';
import { IDataService, PlanRequirement } from '../repositories';
import { zonedDateTimeToUtc } from '../utils/timezone';
import { businessHoursCheck, hoursOn, isWithinBusinessHours } from '../utils/businessHours';
import { pickPlanForBooking, planToday, sessionDay } from '../utils/planEligibility';
import { BOOKING_DURATION_MINUTES, SLOT_MINUTES, bookingsOverlap, peakSeats } from '../utils/bookingSlots';
import { addMinutes, format, isSameDay, startOfDay } from 'date-fns';

/** Cupos que ocupa una reserva: una reserva dúo cubre a dos personas. */
const seats = (booking: Pick<Booking, 'isDuo'>): number => (booking.isDuo ? 2 : 1);

/** Duración de una reserva; las que no la traen duran lo de siempre. */
const durationOf = (booking: Pick<Booking, 'duration'>): number => booking.duration || BOOKING_DURATION_MINUTES;

/**
 * Máximo de cupos ocupados a la vez dentro de [time, time + duration) por un grupo de reservas
 * (una reserva dúo ocupa 2). Una reserva de 09:00 de 60 minutos también ocupa las 09:30.
 */
const peakSeatsDuring = (bookings: Booking[], time: string, duration: number): number =>
  peakSeats(
    bookings.map(b => ({ time: b.time, duration: durationOf(b), seats: seats(b) })),
    time,
    duration
  );

export class BookingModel {
  constructor(private dataService: IDataService) {}

  async createBooking(
    booking: Omit<Booking, 'id'>,
    now: Date = new Date(),
    options: PlanRequirement = {}
  ): Promise<Booking> {
    // Validaciones de negocio
    this.validateBooking(booking, now);
    
    // Verificar disponibilidad
    await this.checkAvailability(booking.trainerId, booking.date, booking.time);
    
    // Un cliente no puede tener dos reservas confirmadas en el mismo horario (con cualquier entrenador)
    await this.validateNoDuplicate(booking);

    // Validar capacidad en tiempo real; una reserva que cubre un plan dúo necesita 2 cupos
    await this.validateCapacity(booking, () => this.isCoveredByDuoPlan(booking, now));

    // Una sola operación atómica: guarda la reserva y toma la sesión del plan del cliente
    // (con requirePlan, solo si tiene un plan usable para esa fecha)
    return this.dataService.bookings.createWithProgram(booking, { requirePlan: options.requirePlan ?? false });
  }

  async getTrainers(): Promise<Trainer[]> {
    return this.dataService.trainers.getAll();
  }

  async getTrainerById(id: string): Promise<Trainer | null> {
    return this.dataService.trainers.getById(id);
  }

  async getAllBookings(): Promise<Booking[]> {
    return this.dataService.bookings.getAll();
  }

  async getBookingsByDate(date: Date): Promise<Booking[]> {
    return this.dataService.bookings.getByDate(date);
  }

  async getClientAppointments(clientId: string, now: Date): Promise<ClientAppointments> {
    if (!clientId.trim()) {
      throw new BookingValidationError('El cliente es requerido');
    }

    const bookings = await this.dataService.bookings.getByClient(clientId);
    const upcoming: Booking[] = [];
    const past: Booking[] = [];

    for (const booking of bookings) {
      const isFinished = this.getBookingEnd(booking) <= now;
      if (booking.status === 'cancelled' || isFinished) {
        past.push(booking);
      } else {
        upcoming.push(booking);
      }
    }

    upcoming.sort((a, b) => this.getBookingStart(a).getTime() - this.getBookingStart(b).getTime());
    past.sort((a, b) => this.getBookingStart(b).getTime() - this.getBookingStart(a).getTime());

    return { upcoming, past };
  }

  async attachProgram(bookingId: string, programId: string): Promise<void> {
    await this.dataService.bookings.update(bookingId, { programId });
  }

  /** Indica si una cita puede cancelarse ahora (confirmada, no terminada y con la anticipación mínima). */
  canCancel(booking: Booking, now: Date): boolean {
    if (booking.status !== 'confirmed') return false;
    if (this.getBookingEnd(booking) <= now) return false;
    return this.hasEnoughNotice(booking, now);
  }

  async cancelBooking(bookingId: string, clientId: string, now: Date): Promise<Booking> {
    if (!clientId.trim()) {
      throw new BookingValidationError('El cliente es requerido');
    }

    const booking = await this.dataService.bookings.getById(bookingId);
    // Una cita ajena se trata igual que una inexistente para no revelar su existencia
    if (!booking || booking.clientId !== clientId) {
      throw new BookingNotFoundError(bookingId);
    }

    if (booking.status === 'cancelled') {
      throw new BookingAlreadyCancelledError(bookingId);
    }

    if (this.getBookingEnd(booking) <= now) {
      throw new BookingValidationError('La cita ya terminó y no se puede cancelar');
    }

    if (!this.hasEnoughNotice(booking, now)) {
      throw new BookingCancellationNoticeError(booking.zone, CANCELLATION_NOTICE_MINUTES[booking.zone]);
    }

    // Cancelación atómica que además devuelve la sesión al plan: si otra petición ya la
    // canceló, no se repite el efecto
    const cancelled = await this.dataService.bookings.cancelWithProgram(bookingId, clientId);
    if (!cancelled) {
      throw new BookingAlreadyCancelledError(bookingId);
    }

    return { ...booking, status: 'cancelled' };
  }

  /** Indica si una cita puede reprogramarse ahora: misma regla que cancelar (confirmada, no terminada y con anticipación). */
  canReschedule(booking: Booking, now: Date): boolean {
    return this.canCancel(booking, now);
  }

  /**
   * Mueve una cita confirmada a otro entrenador, fecha, horario y/o zona en una sola operación.
   * La anticipación se mide contra la cita ORIGINAL; el destino solo debe ser futuro y tener cupo.
   * Se actualiza la misma reserva: conserva su id y su programa, y no consume ni devuelve sesiones.
   * Con requirePlan la nueva fecha debe caber en el periodo de su plan.
   */
  async rescheduleBooking(
    bookingId: string,
    clientId: string,
    target: RescheduleTarget,
    now: Date,
    options: PlanRequirement = {}
  ): Promise<Booking> {
    if (!clientId.trim()) {
      throw new BookingValidationError('El cliente es requerido');
    }

    const booking = await this.dataService.bookings.getById(bookingId);
    // Una cita ajena se trata igual que una inexistente para no revelar su existencia
    if (!booking || booking.clientId !== clientId) {
      throw new BookingNotFoundError(bookingId);
    }

    if (booking.status === 'cancelled') {
      throw new BookingAlreadyCancelledError(bookingId);
    }

    if (this.getBookingEnd(booking) <= now) {
      throw new BookingValidationError('La cita ya terminó y no se puede reprogramar');
    }

    if (!this.hasEnoughNotice(booking, now)) {
      throw new BookingRescheduleNoticeError(booking.zone, CANCELLATION_NOTICE_MINUTES[booking.zone]);
    }

    const destination: Omit<Booking, 'id'> = {
      clientId: booking.clientId,
      trainerId: target.trainerId,
      trainerName: target.trainerName,
      date: target.date,
      time: target.time,
      duration: booking.duration,
      zone: target.zone,
      status: 'confirmed',
      startsAt: target.startsAt,
      clientTimezone: target.clientTimezone,
      programId: booking.programId,
    };

    this.validateBooking(destination, now);

    if (
      booking.trainerId === target.trainerId &&
      booking.zone === target.zone &&
      booking.time === target.time &&
      isSameDay(booking.date, target.date)
    ) {
      throw new BookingValidationError('Elige un horario distinto al actual');
    }

    // Una cita dúo solo se mueve dentro del gym (la base lo vuelve a validar al mover)
    if (booking.isDuo && target.zone !== 'gym') {
      throw new BookingPlanRequiredError('gym_only');
    }

    // La cita que se mueve no cuenta contra sí misma en disponibilidad, duplicados ni aforo
    await this.checkAvailability(target.trainerId, target.date, target.time, bookingId);
    await this.validateNoDuplicate(destination, bookingId);
    await this.validateCapacity(destination, async () => booking.isDuo === true, bookingId);

    // Operación atómica que también recalcula las fechas del plan: si otra petición la canceló
    // antes, no se reactiva
    const moved = await this.dataService.bookings.rescheduleWithProgram(
      bookingId, clientId, target, { requirePlan: options.requirePlan ?? false }
    );
    if (!moved) {
      throw new BookingAlreadyCancelledError(bookingId);
    }
    return moved;
  }

  /**
   * Horarios con cupo para un entrenador y una fecha. Si se indica `now`, se omiten los
   * horarios del día que ya empezaron (hora local), para no ofrecer lo que no se puede reservar.
   * Con `ignoreBookingId` no se cuenta esa reserva (la que se está reprogramando).
   */
  async getAvailableSlots(trainerId: string, date: Date, now?: Date, ignoreBookingId?: string): Promise<string[]> {
    const slots = await this.listOpenSlots(trainerId, date, ignoreBookingId);
    if (!now) {
      return slots;
    }
    return slots.filter(time => this.getBookingStart({ date, time }).getTime() > now.getTime());
  }

  /** Horario de atención del gimnasio con sus fechas de vigencia, para que el calendario no deje elegir días cerrados. */
  async getBusinessHours(): Promise<BusinessHoursSchedule> {
    return this.dataService.businessHours.getSchedule();
  }

  private async listOpenSlots(trainerId: string, date: Date, ignoreBookingId?: string): Promise<string[]> {
    const trainer = await this.getTrainerById(trainerId);
    if (!trainer) return [];

    const [trainerSchedule, businessHours] = await Promise.all([
      this.dataService.trainers.getSchedule(trainerId),
      this.dataService.businessHours.getSchedule(),
    ]);
    const hours = hoursOn(businessHours, format(date, 'yyyy-MM-dd'));

    // Horas que el entrenador marcó para ese día; sin horario configurado, sus horas por defecto
    let trainerSlots: string[];
    if (!trainerSchedule) {
      trainerSlots = trainer.availableSlots;
    } else {
      const dayIndex = (date.getDay() + 6) % 7; // semana del entrenador: 0 = lunes … 6 = domingo
      const daySchedule = trainerSchedule.weeklySchedule[dayIndex];
      trainerSlots = daySchedule ? daySchedule.slots.filter(slot => slot.available).map(slot => slot.time) : [];
    }

    // Solo se ofrece lo que cae dentro del horario de atención (también lo marcado antes de cambiarlo)
    const dateKey = format(date, 'yyyy-MM-dd');
    const withinHours = trainerSlots.filter(slot => isWithinBusinessHours(hours, dateKey, slot));
    if (withinHours.length === 0) return [];

    // Filtrar los que ya están llenos (capacidad máxima = 10)
    const existingBookings = await this.getBookingsExcluding(date, ignoreBookingId);
    const maxCapacity = 10;

    const trainerBookings = existingBookings.filter(b => b.trainerId === trainerId && b.status === 'confirmed');
    // Una reserva nueva dura 60 minutos: cabe si, en toda su duración, quedan cupos (una reserva dúo ocupa 2)
    return withinHours.filter(slot => peakSeatsDuring(trainerBookings, slot, BOOKING_DURATION_MINUTES) < maxCapacity);
  }

  private hasEnoughNotice(booking: Booking, now: Date): boolean {
    const minNoticeMs = CANCELLATION_NOTICE_MINUTES[booking.zone] * 60_000;
    return this.getBookingStart(booking).getTime() - now.getTime() >= minNoticeMs;
  }

  private getBookingStart(booking: Pick<Booking, 'startsAt' | 'date' | 'time'>): Date {
    // Si el servidor ya calculó el instante UTC, ese es el inicio real
    if (booking.startsAt) {
      return booking.startsAt;
    }
    const [hours, minutes] = booking.time.split(':').map(Number);
    const start = startOfDay(booking.date);
    start.setHours(hours, minutes, 0, 0);
    return start;
  }

  private getBookingEnd(booking: Booking): Date {
    return addMinutes(this.getBookingStart(booking), booking.duration);
  }

  private validateBooking(booking: Omit<Booking, 'id'>, now: Date): void {
    if (!booking.clientId.trim()) {
      throw new BookingValidationError('El cliente es requerido');
    }

    if (booking.duration < 30) {
      throw new BookingValidationError('La duración mínima es 30 minutos');
    }

    if (booking.duration > 180) {
      throw new BookingValidationError('La duración máxima es 180 minutos');
    }

    // La reserva debe empezar después de "ahora": comparar solo el día dejaba reservar
    // hoy en un horario que ya pasó.
    if (this.resolveBookingStart(booking).getTime() <= now.getTime()) {
      throw new BookingValidationError('No se pueden hacer reservas en el pasado');
    }
  }

  /**
   * Instante en que empieza la reserva: el que ya calculó el servidor (startsAt), o bien
   * fecha + hora en la zona del cliente (el servidor corre en UTC), o en hora local.
   */
  private resolveBookingStart(booking: Pick<Booking, 'startsAt' | 'clientTimezone' | 'date' | 'time'>): Date {
    if (booking.startsAt) {
      return booking.startsAt;
    }
    if (booking.clientTimezone) {
      return zonedDateTimeToUtc(format(booking.date, 'yyyy-MM-dd'), booking.time, booking.clientTimezone);
    }
    return this.getBookingStart(booking);
  }

  private async checkAvailability(trainerId: string, date: Date, time: string, ignoreBookingId?: string): Promise<void> {
    // Primero el horario del gimnasio: aunque el entrenador tenga la hora libre, fuera de horario no se reserva
    const day = format(date, 'yyyy-MM-dd');
    const check = businessHoursCheck(hoursOn(await this.dataService.businessHours.getSchedule(), day), day, time);
    if (check !== 'open') {
      throw new BookingOutsideBusinessHoursError(check);
    }

    const availableSlots = await this.getAvailableSlots(trainerId, date, undefined, ignoreBookingId);
    if (!availableSlots.includes(time)) {
      throw new BookingValidationError('El horario seleccionado no está disponible');
    }
  }

  private async validateNoDuplicate(booking: Omit<Booking, 'id'>, ignoreBookingId?: string): Promise<void> {
    const clientBookings = await this.dataService.bookings.getByClient(booking.clientId);
    const hasSameSlot = clientBookings.some(
      b => b.id !== ignoreBookingId &&
           b.status === 'confirmed' &&
           isSameDay(b.date, booking.date) &&
           bookingsOverlap(b.time, durationOf(b), booking.time, durationOf(booking))
    );
    if (hasSameSlot) {
      throw new BookingDuplicateError();
    }
  }

  /** Reservas de una fecha, sin contar la indicada (la que se está reprogramando). */
  private async getBookingsExcluding(date: Date, ignoreBookingId?: string): Promise<Booking[]> {
    const bookings = await this.getBookingsByDate(date);
    return ignoreBookingId ? bookings.filter(b => b.id !== ignoreBookingId) : bookings;
  }

  /**
   * Hay cupo si quedan libres los que necesita la reserva: 1, o 2 si es dúo. `isDuo` solo se
   * consulta cuando queda un único cupo, para no leer el plan del cliente en cada reserva.
   */
  private async validateCapacity(
    booking: Omit<Booking, 'id'>,
    isDuo: () => Promise<boolean>,
    ignoreBookingId?: string
  ): Promise<void> {
    const existingBookings = await this.getBookingsExcluding(booking.date, ignoreBookingId);
    
    // Reservas de la misma zona ese día; el aforo se mide en toda la duración de la reserva nueva
    const sameZoneBookings = existingBookings.filter(
      b => isSameDay(b.date, booking.date) &&
           b.zone === booking.zone &&
           b.status === 'confirmed'
    );
    
    // Obtener la capacidad máxima de la zona
    const maxCapacity = ZONE_CONFIG[booking.zone].maxCapacity;
    const currentOccupancy = peakSeatsDuring(sameZoneBookings, booking.time, durationOf(booking));
    
    // Si la reserva excede la capacidad, lanzar error específico
    if (currentOccupancy >= maxCapacity) {
      throw new BookingCapacityError(booking.zone, currentOccupancy, maxCapacity);
    }
    if (maxCapacity - currentOccupancy === 1 && (await isDuo())) {
      throw new BookingCapacityError(booking.zone, currentOccupancy, maxCapacity);
    }
  }

  /**
   * Si la reserva nueva saldría de un plan dúo, con la misma regla que la base (sin bloqueo:
   * solo para saber cuántos cupos ocupa). Si el plan no sirve, la reserva cuenta como personal
   * y la base da el motivo al reservar; un plan dúo nunca cubre el gabinete.
   */
  private async isCoveredByDuoPlan(booking: Omit<Booking, 'id'>, now: Date): Promise<boolean> {
    if (booking.zone !== 'gym') {
      return false;
    }
    const [programs, bookings] = await Promise.all([
      this.dataService.programs.getByClient(booking.clientId),
      this.dataService.bookings.getByClient(booking.clientId),
    ]);
    let programId: string | null;
    try {
      programId = pickPlanForBooking(programs, bookings, booking.clientId, sessionDay(booking), planToday(now), false, booking.zone);
    } catch {
      // p. ej. un día congelado: la reserva no se hará y la base dará ese mismo motivo
      return false;
    }
    return programs.some(p => p.id === programId && p.isDuo === true);
  }

  async getZoneOccupancy(zone: ZoneType, date: Date, time: string, trainerId?: string): Promise<number> {
    const existingBookings = await this.getBookingsByDate(date);
    
    // Para GYM: capacidad por zona y horario (filtrar por trainer si se especifica)
    if (zone === 'gym') {
      const gymBookings = existingBookings.filter(
        b => isSameDay(b.date, date) &&
             b.zone === 'gym' &&
             b.status === 'confirmed' &&
             // Filtrar por trainer SOLO si se especifica
             (!trainerId || b.trainerId === trainerId)
      );
      // Cuentan las reservas en curso a esa hora: una de 09:00 sigue ocupando cupo a las 09:30
      return peakSeatsDuring(gymBookings, time, SLOT_MINUTES);
    }

    // Para GABINETE: capacidad global por horario (ignora trainerId)
    const gabineteBookings = existingBookings.filter(
      b => isSameDay(b.date, date) &&
           b.zone === 'gabinete' &&
           b.status === 'confirmed'
    );
    return peakSeatsDuring(gabineteBookings, time, SLOT_MINUTES);
  }

  async getAllZonesOccupancy(date: Date, time: string, trainerId?: string): Promise<Record<ZoneType, number>> {
    return {
      gym: await this.getZoneOccupancy('gym', date, time, trainerId),
      gabinete: await this.getZoneOccupancy('gabinete', date, time)
    };
  }
}