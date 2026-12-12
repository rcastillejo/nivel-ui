import { format, parseISO } from 'date-fns';
import { PLAN_CATALOG, PlanType, Program, ProgramStatus } from '../types';
import {
  ProgramNotFoundError,
  ProgramExpiredError,
  ActiveProgramAlreadyExistsError,
  ProgramValidationError,
  InvalidSessionCountError
} from '../types/errors';
import { IDataService } from '../repositories';
import { programEndDate } from '../utils/planDates';
import { planToday, statusOnDate } from '../utils/planEligibility';

/** Datos del formulario por catálogo. El plan nace pendiente: sus fechas las fija la primera reserva. */
export interface CreatePlanInput {
  trainerId: string;
  clientIds: string[];
  planType: PlanType;
  totalSessions: number;
  /** Solo para "Otro": cuántos días dura el plan contando el de inicio. */
  durationDays?: number | null;
  /** Opcional: si está vacío se usa el nombre sugerido ("Mensual · 12 sesiones"). */
  name?: string;
  description?: string;
}

const PLAN_TYPES: PlanType[] = ['monthly', 'bimonthly', 'quarterly', 'custom'];

/** Un cliente tiene como máximo un plan en estos estados; se elige en este orden. */
const ONGOING_STATUSES: ProgramStatus[] = ['active', 'frozen', 'pending'];

/** Nombre sugerido según los desplegables: "Mensual · 12 sesiones" u "Otro (45 días) · 10 sesiones". */
export function defaultPlanName(planType: PlanType, totalSessions: number, durationDays?: number | null): string {
  const sessions = `${totalSessions} sesiones`;
  if (planType === 'custom') {
    return durationDays ? `Otro (${durationDays} días) · ${sessions}` : `Otro · ${sessions}`;
  }
  return `${PLAN_CATALOG[planType].label} · ${sessions}`;
}

export class ProgramModel {
  constructor(
    private dataService: IDataService,
    // Reloj inyectable para las pruebas; "hoy" es el día de Lima
    private now: () => Date = () => new Date()
  ) {}

  /** Planes con el estado a la fecha: un vigente cuyo fin ya pasó se trata como vencido. */
  private withStatusOnDate(programs: Program[]): Program[] {
    const today = planToday(this.now());
    return programs.map(p => {
      const status = statusOnDate(p, today);
      return status === p.status ? p : { ...p, status };
    });
  }

  /**
   * Registra un plan del catálogo. Queda pendiente y sin fechas: la primera reserva confirmada
   * lo activa y fija inicio y fin (funciones book_with_program / recompute_program_dates).
   */
  async createProgram(data: CreatePlanInput): Promise<Program> {
    this.validatePlanData(data);

    // Un solo plan en curso (pendiente, vigente o congelado) por cliente
    await this.validateNoOngoingProgram(data.clientIds);

    const catalog = data.planType === 'custom' ? null : PLAN_CATALOG[data.planType];
    const durationDays = catalog ? null : data.durationDays!;

    return this.dataService.programs.create({
      name: data.name?.trim() || defaultPlanName(data.planType, data.totalSessions, durationDays),
      description: data.description?.trim() ?? '',
      trainerId: data.trainerId,
      clientIds: data.clientIds,
      startDate: null,
      endDate: null,
      totalSessions: data.totalSessions,
      usedSessions: 0,
      status: 'pending',
      planType: data.planType,
      durationMonths: catalog?.months ?? null,
      durationDays,
      freezeDaysAllowed: catalog?.freezeDays ?? 0,
      purchasedAt: new Date(),
      autoDates: true
    });
  }

  /**
   * Fin del plan si empezara en `startDate` (vista previa del formulario).
   * Misma regla que la base de datos; null si un plan "Otro" aún no tiene días.
   */
  computeEndDate(startDate: Date, planType: PlanType, durationDays?: number | null): Date | null {
    if (planType === 'custom' && !(durationDays && durationDays > 0)) {
      return null;
    }
    const months = planType === 'custom' ? null : PLAN_CATALOG[planType].months;
    const end = programEndDate(format(startDate, 'yyyy-MM-dd'), planType, months, durationDays ?? null);
    return parseISO(end);
  }

  /** Plan en curso del cliente: el vigente, si no el congelado, si no el pendiente. */
  async getCurrentProgram(clientId: string): Promise<Program | null> {
    const programs = await this.getProgramsByClient(clientId);
    for (const status of ONGOING_STATUSES) {
      const program = programs.find(p => p.status === status);
      if (program) return program;
    }
    return null;
  }

  async getActiveProgram(clientId: string): Promise<Program | null> {
    const programs = await this.getProgramsByClient(clientId);
    const activeProgram = programs.find(p => p.status === 'active');
    return activeProgram || null;
  }

  /** Último plan vencido del cliente (el de fin más reciente), para avisarle que venció. */
  async getLatestExpiredProgram(clientId: string): Promise<Program | null> {
    const expired = (await this.getProgramsByClient(clientId))
      .filter(p => p.status === 'expired')
      .sort((a, b) => (b.endDate?.getTime() ?? -Infinity) - (a.endDate?.getTime() ?? -Infinity));
    return expired[0] ?? null;
  }

  /**
   * De `clientIds`, los que no tienen plan en curso (pendiente, vigente o congelado) con ningún
   * entrenador. Con el bloqueo activo esos clientes no podrán reservar.
   */
  async getClientIdsWithoutOngoingPlan(clientIds: string[]): Promise<string[]> {
    const programs = this.withStatusOnDate(await this.dataService.programs.getAll());
    const withPlan = new Set(
      programs.filter(p => ONGOING_STATUSES.includes(p.status)).flatMap(p => p.clientIds)
    );
    return clientIds.filter(id => !withPlan.has(id));
  }

  async renewProgram(programId: string, newTotalSessions: number): Promise<Program> {
    // Obtener el programa anterior
    const previousProgram = await this.dataService.programs.getById(programId);
    if (!previousProgram) {
      throw new ProgramNotFoundError(programId);
    }

    if (previousProgram.status === 'expired') {
      throw new ProgramExpiredError(programId);
    }

    // Validar que no exista otro programa activo para los mismos clientes
    // (necesitamos expirar el anterior primero)
    for (const clientId of previousProgram.clientIds) {
      const clientPrograms = await this.dataService.programs.getByClient(clientId);
      const activePrograms = clientPrograms.filter(p => p.status === 'active');
      // Si hay más de un programa activo, significa que hay otro además del que estamos renovando
      if (activePrograms.length > 1) {
        throw new ActiveProgramAlreadyExistsError(clientId, await this.getClientName(clientId));
      }
    }

    // Crear el nuevo programa
    const newProgram = await this.dataService.programs.create({
      name: previousProgram.name,
      description: previousProgram.description,
      trainerId: previousProgram.trainerId,
      clientIds: previousProgram.clientIds,
      startDate: new Date(),
      endDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000), // 30 días por defecto
      totalSessions: newTotalSessions,
      usedSessions: 0,
      status: 'active',
      previousProgramId: programId
    });

    // Expirar el programa anterior
    await this.expireProgram(programId);

    return newProgram;
  }

  async expireProgram(programId: string): Promise<void> {
    const program = await this.dataService.programs.getById(programId);
    if (!program) {
      throw new ProgramNotFoundError(programId);
    }

    const expiredProgram: Program = {
      ...program,
      status: 'expired'
    };

    await this.dataService.programs.save(expiredProgram);
  }

  getPendingSessions(program: Program): number {
    return program.totalSessions - program.usedSessions;
  }

  async updateUsedSessions(programId: string, usedSessions: number): Promise<Program> {
    const program = await this.dataService.programs.getById(programId);
    if (!program) {
      throw new ProgramNotFoundError(programId);
    }

    if (usedSessions > program.totalSessions) {
      throw new InvalidSessionCountError(usedSessions, program.totalSessions);
    }

    const updatedProgram: Program = {
      ...program,
      usedSessions
    };

    await this.dataService.programs.save(updatedProgram);
    return updatedProgram;
  }

  async getProgramsByTrainer(trainerId: string): Promise<Program[]> {
    return this.withStatusOnDate(await this.dataService.programs.getByTrainer(trainerId));
  }

  async getProgramsByClient(clientId: string): Promise<Program[]> {
    return this.withStatusOnDate(await this.dataService.programs.getByClient(clientId));
  }

  async consumeSession(programId: string): Promise<Program | null> {
    // El descuento es atómico en el repositorio: con peticiones simultáneas no se pierden sesiones
    const updated = await this.dataService.programs.consumeSession(programId);
    if (updated) {
      return updated;
    }

    const program = await this.dataService.programs.getById(programId);
    if (!program) {
      throw new ProgramNotFoundError(programId);
    }
    return null; // Sesiones agotadas — no es un error, simplemente no se consume
  }

  /** Devuelve una sesión consumida (p. ej. al cancelar una cita). No es error si no procede. */
  async restoreSession(programId: string): Promise<Program | null> {
    // Atómico en el repositorio; null si el programa no existe, venció o no tiene sesiones consumidas
    return this.dataService.programs.restoreSession(programId);
  }

  /** Recalcula inicio y fin de un plan con fechas automáticas (p. ej. tras mover su primera sesión). */
  async recomputeDates(programId: string): Promise<Program | null> {
    return this.dataService.programs.recomputeDates(programId);
  }

  async consumeSessionForClient(clientId: string): Promise<Program | null> {
    const activeProgram = await this.getActiveProgram(clientId);
    if (!activeProgram) {
      return null; // Sin programa activo — estado válido, no es error
    }

    return this.consumeSession(activeProgram.id);
  }

  private async validateNoOngoingProgram(clientIds: string[]): Promise<void> {
    for (const clientId of clientIds) {
      if (await this.getCurrentProgram(clientId)) {
        throw new ActiveProgramAlreadyExistsError(clientId, await this.getClientName(clientId));
      }
    }
  }

  private async getClientName(clientId: string): Promise<string> {
    const client = await this.dataService.clients.getById(clientId);
    return client?.name ?? clientId;
  }

  private validatePlanData(data: CreatePlanInput): void {
    if (!data.trainerId.trim()) {
      throw new ProgramValidationError('trainerId', 'El entrenador es requerido');
    }

    if (data.clientIds.length === 0) {
      throw new ProgramValidationError('clientIds', 'Al menos un cliente es requerido');
    }

    if (!PLAN_TYPES.includes(data.planType)) {
      throw new ProgramValidationError('planType', 'Elige un plan del catálogo');
    }

    if (!Number.isInteger(data.totalSessions) || data.totalSessions < 1) {
      throw new ProgramValidationError('totalSessions', 'El plan debe tener al menos 1 sesión');
    }

    if (
      data.planType === 'custom' &&
      !(Number.isInteger(data.durationDays) && (data.durationDays as number) > 0)
    ) {
      throw new ProgramValidationError('durationDays', 'Indica cuántos días dura el plan');
    }
  }
}
