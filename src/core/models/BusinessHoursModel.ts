import { BusinessHoursChange, BusinessHoursVersion, WeeklyBusinessHours } from '../types';
import { IDataService } from '../repositories';
import { BusinessHoursSaveError } from '../types/errors';
import { GYM_TIME_ZONE, hoursOn, normalizeWeeklyHours, weeklyHoursProblem } from '../utils/businessHours';
import { formatDateInTimeZone } from '../utils/timezone';

/** Horario que rige hoy y los cambios ya programados para después. */
export interface BusinessHoursOverview {
  current: BusinessHoursVersion;
  upcoming: BusinessHoursVersion[];
}

/**
 * Casos de uso del administrador del gimnasio sobre el horario de atención
 * (PRD horario-atencion-gym, hito 3). La base vuelve a validar todo y solo deja
 * guardar a quien esté en gym_admins.
 */
export class BusinessHoursModel {
  constructor(private dataService: IDataService) {}

  /** Hoy en el gimnasio ('yyyy-MM-dd', hora de Lima). */
  today(): string {
    return formatDateInTimeZone(new Date(), GYM_TIME_ZONE);
  }

  isAdmin(): Promise<boolean> {
    return this.dataService.businessHours.isAdmin();
  }

  async getOverview(): Promise<BusinessHoursOverview> {
    const schedule = await this.dataService.businessHours.getSchedule();
    const today = this.today();
    const currentHours = hoursOn(schedule, today);
    const current = schedule.find(version => version.hours === currentHours) ?? schedule[0];
    const upcoming = schedule
      .filter(version => version.effectiveFrom > today)
      .sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
    return { current, upcoming };
  }

  /** Reservas confirmadas desde `effectiveFrom` que quedarían fuera del horario propuesto. */
  async countBookingsOutside(effectiveFrom: string, hours: WeeklyBusinessHours): Promise<number> {
    const clean = this.validate(effectiveFrom, hours);
    return this.dataService.businessHours.countBookingsOutside(effectiveFrom, clean);
  }

  /** Guarda el horario vigente desde `effectiveFrom` (hoy o después); la misma fecha reemplaza. */
  async save(effectiveFrom: string, hours: WeeklyBusinessHours): Promise<void> {
    const clean = this.validate(effectiveFrom, hours);
    await this.dataService.businessHours.save(effectiveFrom, clean);
  }

  listChanges(): Promise<BusinessHoursChange[]> {
    return this.dataService.businessHours.listChanges();
  }

  private validate(effectiveFrom: string, hours: WeeklyBusinessHours): WeeklyBusinessHours {
    if (!effectiveFrom) {
      throw new BusinessHoursSaveError('past_date', 'Elige desde qué fecha rige el horario nuevo');
    }
    if (effectiveFrom < this.today()) {
      throw new BusinessHoursSaveError('past_date');
    }
    const problem = weeklyHoursProblem(hours);
    if (problem) {
      throw new BusinessHoursSaveError('invalid', problem);
    }
    return normalizeWeeklyHours(hours);
  }
}
