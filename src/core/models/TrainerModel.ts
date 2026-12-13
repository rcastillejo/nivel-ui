import { Trainer, TrainerSchedule, AVAILABLE_TIME_SLOTS, WeeklyBusinessHours } from '../types';
import { IDataService } from '../repositories';
import { TrainerValidationError } from '../types/errors';
import { DEFAULT_BUSINESS_HOURS, GYM_TIME_ZONE, businessDaySlots, hoursOn, trainerDayWeekday } from '../utils/businessHours';
import { formatDateInTimeZone } from '../utils/timezone';

// Semana del entrenador: 0 = lunes … 6 = domingo
const WEEK_DAYS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];

export class TrainerModel {
  constructor(private dataService: IDataService) {}

  async saveSchedule(trainerId: string, schedule: TrainerSchedule): Promise<void> {
    this.validateSchedule(schedule);
    const businessHours = await this.dataService.businessHours.getSchedule();
    this.validateWithinBusinessHours(schedule, hoursOn(businessHours, this.today()));
    // Con el horario por fecha, el repositorio deja no disponibles las semanas en que un cambio ya
    // programado cierra esa hora (horario hito 3)
    await this.dataService.trainers.saveSchedule(schedule, businessHours);
  }

  /** Horario de atención que rige hoy en el gimnasio, para armar la grilla de disponibilidad. */
  async getBusinessHours(): Promise<WeeklyBusinessHours> {
    return hoursOn(await this.dataService.businessHours.getSchedule(), this.today());
  }

  private today(): string {
    return formatDateInTimeZone(new Date(), GYM_TIME_ZONE);
  }

  async getSchedule(trainerId: string): Promise<TrainerSchedule | null> {
    return this.dataService.trainers.getSchedule(trainerId);
  }

  async getTrainerByAuthUser(authUserId: string): Promise<Trainer | null> {
    return this.dataService.trainers.getByAuthUserId(authUserId);
  }

  /** Semana completa con todas las horas del horario de atención disponibles. */
  generateDefaultSchedule(
    trainerId: string,
    trainerName: string,
    hours: WeeklyBusinessHours = DEFAULT_BUSINESS_HOURS
  ): TrainerSchedule {
    return {
      trainerId,
      trainerName,
      weeklySchedule: WEEK_DAYS.map((day, index) => ({
        day,
        slots: businessDaySlots(hours, trainerDayWeekday(index)).map(time => ({ time, available: true }))
      }))
    };
  }

  isTimeSlotValid(time: string): boolean {
    return (AVAILABLE_TIME_SLOTS as readonly string[]).includes(time);
  }

  async cancelBooking(bookingId: string): Promise<void> {
    const booking = await this.dataService.bookings.getById(bookingId);
    if (!booking) {
      throw new TrainerValidationError('bookingId', `La reserva '${bookingId}' no existe`);
    }
    await this.dataService.bookings.update(bookingId, { status: 'cancelled' });
  }

  private validateSchedule(schedule: TrainerSchedule): void {
    if (!schedule.trainerId?.trim()) {
      throw new TrainerValidationError('trainerId', 'El ID del entrenador es requerido');
    }
    if (!schedule.trainerName?.trim()) {
      throw new TrainerValidationError('trainerName', 'El nombre del entrenador es requerido');
    }
    if (!schedule.weeklySchedule || schedule.weeklySchedule.length === 0) {
      throw new TrainerValidationError('weeklySchedule', 'El horario semanal no puede estar vacío');
    }
    for (const day of schedule.weeklySchedule) {
      for (const slot of day.slots) {
        if (!this.isTimeSlotValid(slot.time)) {
          throw new TrainerValidationError('time', `El horario '${slot.time}' no es válido`);
        }
      }
    }
  }

  // Una hora disponible tiene que caer dentro del horario de atención de su día
  private validateWithinBusinessHours(schedule: TrainerSchedule, hours: WeeklyBusinessHours): void {
    schedule.weeklySchedule.forEach((day, index) => {
      const allowed = new Set(businessDaySlots(hours, trainerDayWeekday(index)));
      for (const slot of day.slots) {
        if (slot.available && !allowed.has(slot.time)) {
          throw new TrainerValidationError(
            'time',
            `El ${WEEK_DAYS[index] ?? day.day} a las ${slot.time} está fuera del horario de atención del gimnasio`
          );
        }
      }
    });
  }
}
