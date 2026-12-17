import { makeAutoObservable, runInAction } from 'mobx';
import { GymSettingsModel } from '../models/GymSettingsModel';

const errorMessage = (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback);

const SAVED_ON = 'Listo: desde la próxima reserva se exige un plan vigente.';
const SAVED_OFF = 'Listo: los clientes pueden reservar sin plan.';

/**
 * Interruptor "Exigir plan para reservar" del administrador (planes hito 12).
 * Siempre pide confirmar antes de guardar. Si no pudo leer el ajuste no supone
 * un valor ni ofrece cambiarlo.
 */
export class GymSettingsViewModel {
  requirePlan: boolean | null = null;
  isLoading = false;
  error: string | null = null;

  /** Valor que se pide confirmar; null si no hay nada por confirmar. */
  pending: boolean | null = null;
  isSaving = false;
  saveError: string | null = null;
  savedMessage: string | null = null;

  /** Guía de primeros pasos: null mientras no se sepa (se oculta); apagada por defecto. */
  onboardingGuideEnabled: boolean | null = null;
  isSavingGuide = false;
  guideSaveError: string | null = null;

  constructor(private model: GymSettingsModel) {
    makeAutoObservable(this);
  }

  async load(): Promise<void> {
    this.isLoading = true;
    this.error = null;
    try {
      const requirePlan = await this.model.getRequirePlan();
      runInAction(() => {
        this.requirePlan = requirePlan;
      });
    } catch (err) {
      runInAction(() => {
        this.requirePlan = null;
        this.error = errorMessage(err, 'No se pudo leer los ajustes del gimnasio');
      });
    } finally {
      runInAction(() => {
        this.isLoading = false;
      });
    }
  }

  /** Sin poder leer el ajuste la guía queda oculta: mejor no mostrarla que mostrarla sin permiso. */
  async loadOnboardingGuide(): Promise<void> {
    try {
      const enabled = await this.model.getOnboardingGuideEnabled();
      runInAction(() => {
        this.onboardingGuideEnabled = enabled;
      });
    } catch {
      runInAction(() => {
        this.onboardingGuideEnabled = null;
      });
    }
  }

  /** Enciende o apaga la guía para todos. No pide confirmar: no cambia reservas ni planes. */
  async setOnboardingGuide(enabled: boolean): Promise<void> {
    if (this.isSavingGuide) return;
    this.isSavingGuide = true;
    this.guideSaveError = null;
    try {
      await this.model.setOnboardingGuideEnabled(enabled);
      runInAction(() => {
        this.onboardingGuideEnabled = enabled;
      });
    } catch (err) {
      runInAction(() => {
        this.guideSaveError = errorMessage(err, 'No se pudo guardar los ajustes del gimnasio');
      });
    } finally {
      runInAction(() => {
        this.isSavingGuide = false;
      });
    }
  }

  askToChange(): void {
    if (this.requirePlan === null || this.isSaving) return;
    this.pending = !this.requirePlan;
    this.saveError = null;
    this.savedMessage = null;
  }

  cancel(): void {
    if (this.isSaving) return;
    this.pending = null;
  }

  async confirm(): Promise<void> {
    if (this.pending === null || this.isSaving) return;
    const value = this.pending;
    this.isSaving = true;
    this.saveError = null;
    try {
      await this.model.setRequirePlan(value);
      runInAction(() => {
        this.requirePlan = value;
        this.pending = null;
        this.savedMessage = value ? SAVED_ON : SAVED_OFF;
      });
    } catch (err) {
      runInAction(() => {
        this.pending = null;
        this.saveError = errorMessage(err, 'No se pudo guardar los ajustes del gimnasio');
      });
    } finally {
      runInAction(() => {
        this.isSaving = false;
      });
    }
  }
}
