import { makeAutoObservable, runInAction } from 'mobx';
import { differenceInCalendarDays, format } from 'date-fns';
import { es } from 'date-fns/locale';
import { UsualBookingModel } from '../models/UsualBookingModel';
import { IBookingCommands } from '../repositories';
import { Booking, UsualSlot, UsualSlotOption } from '../types';
import { getBrowserTimeZone } from '../utils/timezone';

/** Días que se ofrecen como botones en la tarjeta "Tu hora de siempre". */
export const USUAL_SLOT_OPTIONS = 3;

/** Estado de la reserva en un toque de la hora de siempre (hito 2 del PRD de adopción). */
export class UsualBookingViewModel {
  slot: UsualSlot | null = null;
  options: UsualSlotOption[] = [];
  isLoading = false;
  bookingKey: string | null = null;
  error: string | null = null;
  confirmed: Booking | null = null;

  private clientId = '';

  constructor(
    private model: UsualBookingModel,
    private commands: IBookingCommands,
    private getTimeZone: () => string = getBrowserTimeZone,
    private now: () => Date = () => new Date()
  ) {
    makeAutoObservable(this);
  }

  /** La tarjeta aparece solo si hay una hora de siempre (aunque no queden días libres). */
  get isVisible(): boolean {
    return this.slot !== null;
  }

  get isBooking(): boolean {
    return this.bookingKey !== null;
  }

  /** "Entrenador Diego Lamas" → "Diego Lamas", para leer la tarjeta como un mensaje. */
  get trainerShortName(): string {
    return this.slot ? this.slot.trainerName.replace(/^Entrenador\s+/i, '') : '';
  }

  /** "Hoy", "Mañana" o el día corto ("jue 24"), como lo diría el cliente en el chat. */
  dayLabel(option: UsualSlotOption): string {
    const days = differenceInCalendarDays(option.date, this.now());
    if (days === 0) return 'Hoy';
    if (days === 1) return 'Mañana';
    return format(option.date, 'EEE d', { locale: es });
  }

  async load(clientId: string): Promise<void> {
    this.clientId = clientId;
    if (!clientId.trim()) {
      this.slot = null;
      this.options = [];
      return;
    }

    this.isLoading = true;
    try {
      const slot = await this.model.getUsualSlot(clientId, this.now());
      const options = slot
        ? await this.model.getNextOptions(slot, clientId, this.now(), USUAL_SLOT_OPTIONS)
        : [];
      runInAction(() => {
        this.slot = slot;
        this.options = options;
      });
    } catch {
      // Es un atajo: si falla, se oculta y el cliente reserva con el calendario de abajo
      runInAction(() => {
        this.slot = null;
        this.options = [];
      });
    } finally {
      runInAction(() => {
        this.isLoading = false;
      });
    }
  }

  async book(option: UsualSlotOption): Promise<boolean> {
    if (this.bookingKey || !this.slot) {
      return false;
    }

    const slot = this.slot;
    this.bookingKey = option.dateKey;
    this.error = null;
    this.confirmed = null;

    try {
      const booking = await this.commands.create({
        trainerId: slot.trainerId,
        date: option.dateKey,
        time: slot.time,
        zone: slot.zone,
        timeZone: this.getTimeZone(),
      });
      runInAction(() => {
        this.confirmed = booking;
        // El día reservado sale de la lista al instante; el refresco trae el siguiente
        this.options = this.options.filter(o => o.dateKey !== option.dateKey);
        this.bookingKey = null;
      });
    } catch (err) {
      runInAction(() => {
        this.error = err instanceof Error ? err.message : 'No se pudo reservar';
        this.bookingKey = null;
      });
      return false;
    }

    await this.reloadOptions(slot);
    return true;
  }

  dismiss(): void {
    this.confirmed = null;
    this.error = null;
  }

  private async reloadOptions(slot: UsualSlot): Promise<void> {
    try {
      const options = await this.model.getNextOptions(slot, this.clientId, this.now(), USUAL_SLOT_OPTIONS);
      runInAction(() => {
        this.options = options;
      });
    } catch {
      // La reserva ya se hizo; si falla el refresco, quedan los días anteriores
    }
  }
}
