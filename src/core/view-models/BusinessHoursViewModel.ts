import { makeAutoObservable, runInAction } from 'mobx';
import { BusinessHoursModel } from '../models/BusinessHoursModel';
import { BusinessDayHours, BusinessHoursChange, BusinessHoursVersion, WeeklyBusinessHours } from '../types';
import { weeklyHoursProblem } from '../utils/businessHours';

export type BusinessHoursStep = 'edit' | 'confirm' | 'saved';

// Horas con las que se abre un día que estaba cerrado
const DEFAULT_OPENS_AT = '06:00';
const DEFAULT_LAST_START_AT = '20:00';

const errorMessage = (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback);

/**
 * Pantalla del horario del gimnasio (PRD horario-atencion-gym, hito 3): el administrador
 * arma un horario semanal nuevo, elige desde qué fecha rige, ve cuántas reservas confirmadas
 * quedan fuera y lo guarda. La base vuelve a validar todo y solo deja guardar a gym_admins.
 */
export class BusinessHoursViewModel {
  isAdmin = false;
  isLoading = false;
  error: string | null = null;

  current: BusinessHoursVersion | null = null;
  upcoming: BusinessHoursVersion[] = [];
  changes: BusinessHoursChange[] = [];
  changesError: string | null = null;

  draft: WeeklyBusinessHours = [];
  effectiveFrom = '';
  minDate = '';

  step: BusinessHoursStep = 'edit';
  outsideCount: number | null = null;
  isReviewing = false;
  isSaving = false;
  saveError: string | null = null;
  savedFrom: string | null = null;

  constructor(private model: BusinessHoursModel) {
    makeAutoObservable(this);
  }

  async checkAdmin(): Promise<void> {
    try {
      const isAdmin = await this.model.isAdmin();
      runInAction(() => {
        this.isAdmin = isAdmin;
      });
    } catch {
      runInAction(() => {
        this.isAdmin = false;
      });
    }
  }

  async load(): Promise<void> {
    this.isLoading = true;
    this.error = null;
    try {
      const [overview] = await Promise.all([this.model.getOverview(), this.loadChanges()]);
      runInAction(() => {
        this.current = overview.current;
        this.upcoming = overview.upcoming;
        this.resetDraft();
      });
    } catch (err) {
      runInAction(() => {
        this.error = errorMessage(err, 'No se pudo leer el horario de atención');
      });
    } finally {
      runInAction(() => {
        this.isLoading = false;
      });
    }
  }

  dayOf(weekday: number): BusinessDayHours {
    return this.draft.find(day => day.weekday === weekday) ?? { weekday, isOpen: false, opensAt: null, lastStartAt: null };
  }

  /** Lo que impide revisar el horario nuevo, o null si está listo. */
  get problem(): string | null {
    if (!this.effectiveFrom) return 'Elige desde qué fecha rige el horario nuevo';
    if (this.effectiveFrom < this.minDate) return 'El horario nuevo debe regir desde hoy o una fecha futura';
    return weeklyHoursProblem(this.draft);
  }

  get canReview(): boolean {
    return this.problem === null && !this.isReviewing && !this.isSaving;
  }

  setEffectiveFrom(date: string): void {
    this.effectiveFrom = date;
    this.backToEdit();
  }

  setOpen(weekday: number, isOpen: boolean): void {
    this.updateDay(weekday, day =>
      isOpen
        ? { ...day, isOpen: true, opensAt: day.opensAt ?? DEFAULT_OPENS_AT, lastStartAt: day.lastStartAt ?? DEFAULT_LAST_START_AT }
        : { ...day, isOpen: false },
    );
  }

  setOpensAt(weekday: number, time: string): void {
    this.updateDay(weekday, day => ({ ...day, opensAt: time }));
  }

  setLastStartAt(weekday: number, time: string): void {
    this.updateDay(weekday, day => ({ ...day, lastStartAt: time }));
  }

  /** Cuenta las reservas confirmadas que quedarían fuera; no guarda nada. */
  async review(): Promise<void> {
    if (!this.canReview) return;
    this.isReviewing = true;
    this.saveError = null;
    try {
      const count = await this.model.countBookingsOutside(this.effectiveFrom, this.draft);
      runInAction(() => {
        this.outsideCount = count;
        this.step = 'confirm';
      });
    } catch (err) {
      runInAction(() => {
        this.saveError = errorMessage(err, 'No se pudo revisar el horario nuevo');
        this.step = 'edit';
      });
    } finally {
      runInAction(() => {
        this.isReviewing = false;
      });
    }
  }

  cancelReview(): void {
    this.backToEdit();
  }

  async confirmSave(): Promise<void> {
    if (this.step !== 'confirm' || this.isSaving) return;
    this.isSaving = true;
    this.saveError = null;
    const from = this.effectiveFrom;
    try {
      await this.model.save(from, this.draft);
      const [overview] = await Promise.all([this.model.getOverview(), this.loadChanges()]);
      runInAction(() => {
        this.current = overview.current;
        this.upcoming = overview.upcoming;
        this.savedFrom = from;
        this.step = 'saved';
      });
    } catch (err) {
      runInAction(() => {
        this.saveError = errorMessage(err, 'No se pudo guardar el horario de atención');
        this.step = 'edit';
        this.outsideCount = null;
      });
    } finally {
      runInAction(() => {
        this.isSaving = false;
      });
    }
  }

  /** Vuelve a editar desde el horario que rige hoy. */
  startNew(): void {
    this.resetDraft();
  }

  private async loadChanges(): Promise<void> {
    try {
      const changes = await this.model.listChanges();
      runInAction(() => {
        this.changes = changes;
        this.changesError = null;
      });
    } catch {
      runInAction(() => {
        this.changesError = 'No se pudo cargar el historial de cambios';
      });
    }
  }

  private resetDraft(): void {
    this.minDate = this.model.today();
    this.effectiveFrom = this.minDate;
    this.draft = (this.current?.hours ?? []).map(day => ({ ...day }));
    this.step = 'edit';
    this.outsideCount = null;
    this.saveError = null;
    this.savedFrom = null;
  }

  private updateDay(weekday: number, change: (day: BusinessDayHours) => BusinessDayHours): void {
    this.draft = this.draft.map(day => (day.weekday === weekday ? change(day) : day));
    this.backToEdit();
  }

  private backToEdit(): void {
    if (this.step !== 'saved') {
      this.step = 'edit';
      this.outsideCount = null;
    }
  }
}
