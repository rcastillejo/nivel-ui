import { IDataService } from '../repositories';

/**
 * Ajustes del gimnasio que cambia su administrador desde la app (planes hito 12).
 * La base solo deja guardar a quien esté en gym_admins.
 */
export class GymSettingsModel {
  constructor(private dataService: IDataService) {}

  /** Si para reservar o mover una cita se exige un plan vigente con sesiones. */
  getRequirePlan(): Promise<boolean> {
    return this.dataService.settings.getRequirePlan();
  }

  setRequirePlan(enabled: boolean): Promise<void> {
    return this.dataService.settings.setRequirePlan(enabled);
  }

  /** Si la guía de primeros pasos se muestra a clientes y entrenadores. Nace apagada. */
  getOnboardingGuideEnabled(): Promise<boolean> {
    return this.dataService.settings.getOnboardingGuideEnabled();
  }

  setOnboardingGuideEnabled(enabled: boolean): Promise<void> {
    return this.dataService.settings.setOnboardingGuideEnabled(enabled);
  }
}
