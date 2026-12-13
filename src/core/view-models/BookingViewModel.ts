import { makeAutoObservable, runInAction } from 'mobx';
import { BookingModel } from '../models/BookingModel';
import { IBookingCommands } from '../repositories';
import { getBrowserTimeZone } from '../utils/timezone';
import { format } from 'date-fns';
import { Booking, Trainer, BusinessHoursSchedule, ZoneType, ZONE_CONFIG } from '../types';
import { openDateFilter } from '../utils/businessHours';
import { BookingCapacityError } from '../types/errors';

interface ZoneCapacity {
  current: number;
  max: number;
  available: boolean;
}

interface ZonesCapacity {
  gym: ZoneCapacity;
  gabinete: ZoneCapacity;
}

export class BookingViewModel {
  // Estado observable
  trainers: Trainer[] = [];
  availableSlots: string[] = [];
  availableSlotsByTrainer: Record<string, string[]> = {};
  bookings: Booking[] = [];
  isLoading = false;
  isSubmitting = false;
  error: string | null = null;
  // Horario de atención: el calendario no deja elegir los días cerrados (null mientras carga o si falló)
  businessHours: BusinessHoursSchedule | null = null;
  private businessHoursRequested = false;
  
  // Cache para capacidades (para acceso síncrono desde UI)
  private capacityCache = new Map<string, ZonesCapacity>();
  
  // Estado del formulario
  selectedDate: Date | null = null;
  selectedTrainer: Trainer | null = null;
  selectedTime: string | null = null;
  selectedZone: ZoneType | null = null;
  clientId = '';
  
  // Estado de modales
  showSuccessModal = false;
  confirmedBooking: Booking | null = null;

  constructor(
    private model: BookingModel,
    private commands: IBookingCommands,
    private getTimeZone: () => string = getBrowserTimeZone,
    private now: () => Date = () => new Date()
  ) {
    makeAutoObservable(this);
    // No cargar automáticamente en constructor para evitar hydration issues
  }

  initialize() {
    if (this.trainers.length === 0) {
      this.loadTrainers();
    }
    if (!this.businessHoursRequested) {
      void this.loadBusinessHours();
    }
  }

  async loadBusinessHours() {
    this.businessHoursRequested = true;
    try {
      const hours = await this.model.getBusinessHours();
      runInAction(() => {
        this.businessHours = hours;
      });
    } catch (err) {
      runInAction(() => {
        // Se puede seguir eligiendo fecha: el servidor rechaza igual un día cerrado
        this.businessHoursRequested = false;
        this.error = err instanceof Error ? err.message : 'No se pudo leer el horario de atención';
      });
    }
  }

  /** Si el calendario deja elegir ese día. Sin horario cargado no bloquea ninguno. */
  isDateOpen(date: Date): boolean {
    return openDateFilter(this.businessHours)(date);
  }

  /**
   * Filtro de días para el calendario. Cambia cuando llega el horario, así la vista que
   * lo lee se vuelve a dibujar y bloquea los días cerrados aunque el horario tarde.
   */
  get dateFilter(): (date: Date) => boolean {
    return openDateFilter(this.businessHours);
  }

  // Acciones
  async loadTrainers() {
    this.setLoading(true);
    try {
      const trainers = await this.model.getTrainers();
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

  async loadAvailableSlots(trainerId: string, date: Date) {
    this.setLoading(true);
    try {
      // Pre-cargar capacidades para los slots disponibles
      const slots = await this.model.getAvailableSlots(trainerId, date, this.now());
      
      // Pre-cachear capacidades para todos los slots
      await this.preloadCapacities(trainerId, date, slots);
      
      runInAction(() => {
        this.availableSlots = slots;
        this.error = null;
      });
    } catch (err) {
      runInAction(() => {
        this.error = err instanceof Error ? err.message : 'Error cargando disponibilidad';
      });
    } finally {
      this.setLoading(false);
    }
  }

  // Carga los horarios disponibles de todos los entrenadores para la fecha seleccionada,
  // ya que el cliente elige entrenador y horario en un mismo paso (ver TimeSelectionView).
  async loadAvailableSlotsForDate(date: Date) {
    this.setLoading(true);
    try {
      const entries = await Promise.all(
        this.trainers.map(async (trainer) => {
          const slots = await this.model.getAvailableSlots(trainer.id, date, this.now());
          return [trainer.id, slots] as const;
        })
      );
      runInAction(() => {
        this.availableSlotsByTrainer = Object.fromEntries(entries);
        this.error = null;
      });
    } catch (err) {
      runInAction(() => {
        this.error = err instanceof Error ? err.message : 'Error cargando disponibilidad';
      });
    } finally {
      this.setLoading(false);
    }
  }

  getSlotsForTrainer(trainerId: string): string[] {
    return this.availableSlotsByTrainer[trainerId] ?? [];
  }

  async createBooking(): Promise<boolean> {
    // Evita reservas duplicadas por clics repetidos mientras la petición sigue en curso
    if (this.isSubmitting) {
      return false;
    }

    if (!this.canCreateBooking) {
      this.setError('Faltan datos para crear la reserva');
      return false;
    }

    this.isSubmitting = true;
    this.setLoading(true);
    try {
      // El backend valida disponibilidad y aforo, consume la sesión del programa
      // y calcula el instante UTC a partir de la zona horaria del cliente.
      const createdBooking = await this.commands.create({
        trainerId: this.selectedTrainer!.id,
        date: format(this.selectedDate!, 'yyyy-MM-dd'),
        time: this.selectedTime!,
        zone: this.selectedZone!,
        timeZone: this.getTimeZone(),
      });

      runInAction(() => {
        this.error = null;
        // Mostrar modal de éxito con los datos de la reserva confirmada
        this.openSuccessModal(createdBooking);
      });
      
      return true;
    } catch (err) {
      runInAction(() => {
        if (err instanceof BookingCapacityError) {
          this.error = err.message;
        } else {
          this.error = err instanceof Error ? err.message : 'Error creando reserva';
        }
      });
      return false;
    } finally {
      runInAction(() => {
        this.isSubmitting = false;
      });
      this.setLoading(false);
    }
  }

  // Métodos unificados para obtener capacidades
  async getZoneOccupancy(zone: ZoneType, date: Date, time: string, trainerId?: string): Promise<number> {
    return await this.model.getZoneOccupancy(zone, date, time, trainerId);
  }

  async getAllZonesOccupancy(date: Date, time: string, trainerId?: string): Promise<ZonesCapacity> {
    const cacheKey = `${date.toISOString()}-${time}-${trainerId || 'global'}`;
    
    // Verificar cache primero
    if (this.capacityCache.has(cacheKey)) {
      return this.capacityCache.get(cacheKey)!;
    }

    // Obtener del modelo
    const occupancies = await this.model.getAllZonesOccupancy(date, time, trainerId);
    
    const capacities: ZonesCapacity = {
      gym: {
        current: occupancies.gym,
        max: ZONE_CONFIG.gym.maxCapacity,
        available: occupancies.gym < ZONE_CONFIG.gym.maxCapacity
      },
      gabinete: {
        current: occupancies.gabinete,
        max: ZONE_CONFIG.gabinete.maxCapacity,
        available: occupancies.gabinete < ZONE_CONFIG.gabinete.maxCapacity
      }
    };

    // Guardar en cache
    runInAction(() => {
      this.capacityCache.set(cacheKey, capacities);
    });

    return capacities;
  }

  // Versión síncrona para uso en componentes (usa cache)
  getZonesCapacitySync(date: Date, time: string, trainerId?: string): ZonesCapacity | null {
    const cacheKey = `${date.toISOString()}-${time}-${trainerId || 'global'}`;
    return this.capacityCache.get(cacheKey) || null;
  }

  // Pre-cargar capacidades para múltiples slots
  private async preloadCapacities(trainerId: string, date: Date, slots: string[]) {
    const promises = slots.map(async (time) => {
      await this.getAllZonesOccupancy(date, time, trainerId);
    });
    
    await Promise.all(promises);
  }

  // Limpiar cache cuando cambian los bookings
  clearCapacityCache() {
    runInAction(() => {
      this.capacityCache.clear();
    });
  }

  async refreshBookings(): Promise<void> {
    if (!this.selectedDate) return;
    const requestedDate = this.selectedDate;
    try {
      const bookings = await this.model.getBookingsByDate(requestedDate);
      runInAction(() => {
        // Si la fecha cambió mientras se cargaba, descartar esta respuesta desactualizada
        if (this.selectedDate !== requestedDate) return;
        this.bookings = bookings;
        this.clearCapacityCache();
      });
    } catch {
      // silent — bookings son opcionales para el cálculo de aforo
    }
  }

  setBookings(bookings: Booking[]) {
    this.bookings = bookings;
    this.clearCapacityCache();
  }

  openSuccessModal(booking: Booking) {
    this.confirmedBooking = booking;
    this.showSuccessModal = true;
  }

  closeSuccessModal() {
    this.showSuccessModal = false;
    this.confirmedBooking = null;
    // Reset form después de cerrar el modal
    this.resetForm();
  }

  async setDate(date: Date): Promise<void> {
    this.selectedDate = date;
    this.selectedTime = null; // Reset time when date changes
    this.clearCapacityCache(); // Limpiar cache al cambiar fecha

    const tasks: Promise<void>[] = [
      this.loadAvailableSlotsForDate(date),
      // Cargar reservas reales de la fecha para que el aforo del cliente no quede en 0/10 (issue #176)
      this.refreshBookings(),
    ];

    if (this.selectedTrainer) {
      tasks.push(this.loadAvailableSlots(this.selectedTrainer.id, date));
    }

    await Promise.all(tasks);
  }

  setTrainer(trainerId: string) {
    const trainer = this.trainers.find(t => t.id === trainerId);
    this.selectedTrainer = trainer || null;
    this.selectedTime = null; // Reset time when trainer changes
    this.clearCapacityCache(); // Limpiar cache al cambiar trainer
    
    if (trainer && this.selectedDate) {
      this.loadAvailableSlots(trainer.id, this.selectedDate);
    }
  }

  setTime(time: string) {
    this.selectedTime = time;
  }

  setZone(zone: ZoneType) {
    this.selectedZone = zone;
  }

  setClientId(id: string) {
    this.clientId = id;
  }

  resetForm() {
    this.selectedDate = null;
    this.selectedTrainer = null;
    this.selectedTime = null;
    this.selectedZone = null;
    this.availableSlots = [];
    this.availableSlotsByTrainer = {};
    this.clearCapacityCache();
  }

  clearError() {
    this.error = null;
  }

  private setLoading(loading: boolean) {
    this.isLoading = loading;
  }

  private setError(error: string) {
    this.error = error;
  }

  // Computed values
  get canCreateBooking() {
    return !!(
      this.selectedDate &&
      this.selectedTrainer &&
      this.selectedTime &&
      this.selectedZone &&
      this.clientId.trim()
    );
  }

  get selectedTrainerName() {
    return this.selectedTrainer ? `Entrenador ${this.selectedTrainer.name}` : null;
  }

  get formattedSelectedDate() {
    return this.selectedDate ? this.selectedDate.toLocaleDateString('es-ES') : null;
  }

  get hasAvailableSlots() {
    return this.availableSlots.length > 0;
  }
}