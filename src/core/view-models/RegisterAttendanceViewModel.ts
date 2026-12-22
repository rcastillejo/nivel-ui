import { makeAutoObservable, runInAction } from 'mobx';
import { addDays, differenceInCalendarDays, format, parseISO, startOfDay } from 'date-fns';
import { es } from 'date-fns/locale';
import { BookingModel } from '../models/BookingModel';
import { ClientModel } from '../models/ClientModel';
import { IBookingCommands } from '../repositories';
import { Client, ZoneType } from '../types';
import { getBrowserTimeZone } from '../utils/timezone';
import { BookingDuplicateError } from '../types/errors';

/** Días que se ofrecen como botones: hoy y los 6 siguientes. */
export const REGISTER_DAY_OPTIONS = 7;

export interface RegisterDayOption {
  dateKey: string; // yyyy-MM-dd
  label: string; // "Hoy", "Mañana", "jue 24"
}

/**
 * Registro rápido del entrenador (hito 2b del PRD de adopción): cuando un cliente pide la cita por
 * el chat, el entrenador la registra en pocos toques con las mismas reglas de una reserva.
 */
export class RegisterAttendanceViewModel {
  isOpen = false;
  clients: Client[] = [];
  clientId = '';
  dateKey = '';
  slots: string[] = [];
  time: string | null = null;
  zone: ZoneType = 'gym';
  isLoadingSlots = false;
  isSubmitting = false;
  error: string | null = null;
  confirmation: string | null = null;

  private trainerId = '';

  constructor(
    private bookingModel: BookingModel,
    private clientModel: ClientModel,
    private commands: IBookingCommands,
    private getTimeZone: () => string = getBrowserTimeZone,
    private now: () => Date = () => new Date()
  ) {
    makeAutoObservable(this);
  }

  get dayOptions(): RegisterDayOption[] {
    const today = startOfDay(this.now());
    return Array.from({ length: REGISTER_DAY_OPTIONS }, (_, i) => {
      const date = addDays(today, i);
      return { dateKey: format(date, 'yyyy-MM-dd'), label: this.dayLabel(date) };
    });
  }

  get canSubmit(): boolean {
    return this.isOpen && !this.isSubmitting && this.clientId !== '' && this.time !== null;
  }

  async open(trainerId: string): Promise<void> {
    this.trainerId = trainerId;
    this.isOpen = true;
    this.error = null;
    this.confirmation = null;
    this.dateKey = this.dayOptions[0].dateKey;
    await Promise.all([this.loadClients(), this.loadSlots()]);
  }

  close(): void {
    this.isOpen = false;
    this.error = null;
    this.confirmation = null;
    this.clientId = '';
    this.time = null;
  }

  selectClient(clientId: string): void {
    this.clientId = clientId;
    this.confirmation = null;
  }

  async selectDay(dateKey: string): Promise<void> {
    this.dateKey = dateKey;
    this.time = null;
    await this.loadSlots();
  }

  selectTime(time: string): void {
    this.time = time;
    this.error = null;
  }

  selectZone(zone: ZoneType): void {
    this.zone = zone;
  }

  async submit(): Promise<boolean> {
    if (!this.canSubmit || this.time === null) {
      return false;
    }

    const clientId = this.clientId;
    const time = this.time;
    this.isSubmitting = true;
    this.error = null;
    this.confirmation = null;

    try {
      await this.commands.register({
        clientId,
        trainerId: this.trainerId,
        date: this.dateKey,
        time,
        zone: this.zone,
        timeZone: this.getTimeZone(),
      });
    } catch (err) {
      const name = this.clients.find(c => c.id === clientId)?.name ?? 'Tu cliente';
      runInAction(() => {
        this.error = trainerErrorMessage(err, name);
        this.isSubmitting = false;
      });
      return false;
    }

    const name = this.clients.find(c => c.id === clientId)?.name ?? 'tu cliente';
    runInAction(() => {
      this.confirmation = `Listo, quedó registrada la cita de ${name} a las ${time}`;
      this.clientId = '';
      this.time = null;
      this.isSubmitting = false;
    });
    // La hora registrada deja de estar libre (o con menos cupo)
    await this.loadSlots();
    return true;
  }

  private dayLabel(date: Date): string {
    const days = differenceInCalendarDays(date, this.now());
    if (days === 0) return 'Hoy';
    if (days === 1) return 'Mañana';
    return format(date, 'EEE d', { locale: es });
  }

  private async loadClients(): Promise<void> {
    try {
      const all = await this.clientModel.getAll();
      runInAction(() => {
        this.clients = all
          .filter(c => c.status === 'active')
          .sort((a, b) => a.name.localeCompare(b.name, 'es', { sensitivity: 'base' }));
      });
    } catch {
      runInAction(() => {
        this.error = 'No se pudieron cargar los clientes. Intenta de nuevo';
      });
    }
  }

  private async loadSlots(): Promise<void> {
    if (!this.trainerId || !this.dateKey) {
      this.slots = [];
      return;
    }
    const dateKey = this.dateKey;
    this.isLoadingSlots = true;
    try {
      const slots = await this.bookingModel.getAvailableSlots(this.trainerId, parseISO(dateKey), this.now());
      runInAction(() => {
        // Si cambió el día mientras cargaba, se ignora la respuesta vieja
        if (this.dateKey === dateKey) this.slots = slots;
      });
    } catch {
      runInAction(() => {
        this.slots = [];
        this.error = 'No se pudieron cargar los horarios. Intenta de nuevo';
      });
    } finally {
      runInAction(() => {
        this.isLoadingSlots = false;
      });
    }
  }
}

/**
 * El servidor escribe el choque de horario para el cliente ("Ya tienes…"); aquí lo lee el
 * entrenador, así que se cuenta desde su lado.
 */
function trainerErrorMessage(err: unknown, clientName: string): string {
  if (!(err instanceof Error)) return 'No se pudo registrar la cita';
  if (err instanceof BookingDuplicateError || err.message === new BookingDuplicateError().message) {
    return `${clientName} ya tiene una cita a esa hora`;
  }
  return err.message;
}
