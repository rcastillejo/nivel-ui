import { makeAutoObservable, runInAction } from 'mobx';
import { BookingModel } from '../models/BookingModel';
import { TrainerModel } from '../models/TrainerModel';
import { Booking, Trainer, ZoneType, DaySchedule, TrainerSchedule, WeeklyBusinessHours } from '../types';
import { INoticeTrigger } from '../repositories';

/** Mensaje cuando la cuenta no está vinculada a la lista de entrenadores (la guía lo distingue de un error de red). */
export const TRAINER_NOT_LINKED_ERROR = 'No se encontró un entrenador asociado a este usuario';

export class TrainerViewModel {
  trainers: Trainer[] = [];
  bookings: Booking[] = [];
  currentSchedule: TrainerSchedule | null = null;
  // Horario de atención del gimnasio: arma la grilla de disponibilidad (null mientras carga o si falló)
  businessHours: WeeklyBusinessHours | null = null;
  isLoading = false;
  error: string | null = null;

  selectedDate: Date = new Date();
  selectedTrainerId: string | null = null;
  selectedDayIndex: number = new Date().getDay() === 0 ? -1 : new Date().getDay() - 1;

  constructor(
    private bookingModel: BookingModel,
    private trainerModel: TrainerModel,
    private notices?: INoticeTrigger
  ) {
    makeAutoObservable(this);
  }

  async loadTrainers(): Promise<void> {
    this.setLoading(true);
    try {
      const trainers = await this.bookingModel.getTrainers();
      runInAction(() => {
        this.trainers = trainers;
        this.error = null;
      });
    } catch (err) {
      runInAction(() => {
        this.error = err instanceof Error ? err.message : 'Error cargando entrenadores';
      });
    } finally {
      this.setLoading(false);
    }
  }

  async loadBookings(date: Date): Promise<void> {
    this.setLoading(true);
    try {
      const bookings = await this.bookingModel.getBookingsByDate(date);
      runInAction(() => {
        this.bookings = bookings;
        this.error = null;
      });
    } catch (err) {
      runInAction(() => {
        this.error = err instanceof Error ? err.message : 'Error cargando reservas';
      });
    } finally {
      this.setLoading(false);
    }
  }

  async loadAllBookings(): Promise<void> {
    this.setLoading(true);
    try {
      const bookings = await this.bookingModel.getAllBookings();
      runInAction(() => {
        this.bookings = bookings;
        this.error = null;
      });
    } catch (err) {
      runInAction(() => {
        this.error = err instanceof Error ? err.message : 'Error cargando reservas';
      });
    } finally {
      this.setLoading(false);
    }
  }

  async loadCurrentTrainer(authUserId: string): Promise<void> {
    this.setLoading(true);
    try {
      const trainer = await this.trainerModel.getTrainerByAuthUser(authUserId);
      runInAction(() => {
        this.trainers = trainer ? [trainer] : [];
        this.selectedTrainerId = trainer?.id ?? null;
        this.error = trainer ? null : TRAINER_NOT_LINKED_ERROR;
      });
      if (trainer) {
        await this.loadSchedule(trainer.id);
        await this.loadBusinessHours();
      }
    } catch (err) {
      runInAction(() => {
        this.error = err instanceof Error ? err.message : 'Error cargando entrenador';
      });
    } finally {
      this.setLoading(false);
    }
  }

  async loadBusinessHours(): Promise<void> {
    try {
      const hours = await this.trainerModel.getBusinessHours();
      runInAction(() => {
        this.businessHours = hours;
      });
    } catch (err) {
      runInAction(() => {
        this.businessHours = null;
        this.error = err instanceof Error ? err.message : 'No se pudo leer el horario de atención';
      });
    }
  }

  async loadSchedule(trainerId: string): Promise<void> {
    this.setLoading(true);
    try {
      const schedule = await this.trainerModel.getSchedule(trainerId);
      runInAction(() => {
        this.currentSchedule = schedule;
        this.error = null;
      });
    } catch (err) {
      runInAction(() => {
        this.error = err instanceof Error ? err.message : 'Error cargando horario';
      });
    } finally {
      this.setLoading(false);
    }
  }

  async saveSchedule(scheduleData: TrainerSchedule): Promise<boolean> {
    try {
      await this.trainerModel.saveSchedule(scheduleData.trainerId, scheduleData);
      runInAction(() => {
        this.currentSchedule = scheduleData;
        this.error = null;
      });
      return true;
    } catch (err) {
      runInAction(() => {
        this.error = err instanceof Error ? err.message : 'Error guardando horario';
      });
      return false;
    }
  }

  async getZoneOccupancy(zone: ZoneType, date: Date, time: string, trainerId?: string): Promise<number> {
    return await this.bookingModel.getZoneOccupancy(zone, date, time, trainerId);
  }

  async getAllZonesOccupancy(date: Date, time: string, trainerId?: string): Promise<Record<ZoneType, number>> {
    return await this.bookingModel.getAllZonesOccupancy(date, time, trainerId);
  }

  async deleteBooking(bookingId: string): Promise<boolean> {
    try {
      await this.trainerModel.cancelBooking(bookingId);
      this.notices?.flush();
      runInAction(() => {
        this.bookings = this.bookings.filter(b => b.id !== bookingId);
        this.error = null;
      });
      return true;
    } catch (err) {
      runInAction(() => {
        this.error = err instanceof Error ? err.message : 'Error eliminando reserva';
      });
      return false;
    }
  }

  get selectedTrainer(): Trainer | undefined {
    return this.trainers.find(t => t.id === this.selectedTrainerId);
  }

  // Todas las reservas del entrenador conectado (cualquier estado). `bookings` trae las de
  // todos los entrenadores porque RLS permite leerlas; filtrar aquí evita mostrar ajenas.
  get trainerAppointments(): Booking[] {
    if (!this.selectedTrainerId) return [];
    return this.bookings.filter(booking => booking.trainerId === this.selectedTrainerId);
  }

  get trainerBookings(): Booking[] {
    if (!this.selectedTrainerId) return [];
    return this.bookings.filter(booking =>
      booking.trainerId === this.selectedTrainerId &&
      booking.status === 'confirmed'
    );
  }

  get trainerSchedule(): TrainerSchedule | null {
    return this.currentSchedule;
  }

  get dailySlots(): DaySchedule {
    const schedule = this.trainerSchedule;
    if (!schedule || this.selectedDayIndex === -1) {
      const trainer = this.selectedTrainer;
      if (trainer) {
        return {
          day: this.getDayName(this.selectedDayIndex),
          slots: trainer.availableSlots.map(time => ({ time, available: true }))
        };
      }
      return { day: this.getDayName(this.selectedDayIndex), slots: [] };
    }

    return schedule.weeklySchedule[this.selectedDayIndex] || {
      day: this.getDayName(this.selectedDayIndex),
      slots: []
    };
  }

  setSelectedDate(date: Date): void {
    this.selectedDate = date;
    const dayOfWeek = date.getDay();
    this.selectedDayIndex = dayOfWeek === 0 ? -1 : dayOfWeek - 1;
    this.loadBookings(date);
  }

  setSelectedTrainer(trainerId: string): void {
    this.selectedTrainerId = trainerId;
    this.loadSchedule(trainerId);
  }

  generateDefaultSchedule(): TrainerSchedule {
    return this.trainerModel.generateDefaultSchedule(
      this.selectedTrainerId!,
      this.selectedTrainer?.name || ''
    );
  }

  isTimeSlotValid(time: string): boolean {
    return this.trainerModel.isTimeSlotValid(time);
  }

  hasBookingsAtTime(time: string): boolean {
    return this.trainerBookings.some(booking => booking.time === time);
  }

  async validateBookingLimit(time: string): Promise<boolean> {
    try {
      const occupancy = await this.getZoneOccupancy('gym', this.selectedDate, time, this.selectedTrainerId!);
      return occupancy < 10;
    } catch (error) {
      console.error('Error validating booking limit:', error);
      return false;
    }
  }

  clearError(): void {
    this.error = null;
  }

  private getDayName(dayIndex: number): string {
    const days = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
    return dayIndex >= 0 && dayIndex < days.length ? days[dayIndex] : 'Día no válido';
  }

  private setLoading(loading: boolean): void {
    this.isLoading = loading;
  }
}
