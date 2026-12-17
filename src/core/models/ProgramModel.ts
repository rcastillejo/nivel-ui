import { format, parseISO } from 'date-fns';
import { FreezeExtension, FreezePeriod, PLAN_CATALOG, PLAN_SESSION_OPTIONS, PlanType, Program, ProgramStatus, SPECIAL_PLAN } from '../types';
import {
  ProgramNotFoundError,
  ProgramExpiredError,
  NextProgramAlreadyExistsError,
  PendingProgramNotStartedError,
  ProgramValidationError,
  InvalidSessionCountError,
  ProgramFreezeError
} from '../types/errors';
import { FreezeResult, IDataService } from '../repositories';
import { programEndDate } from '../utils/planDates';
import {
  currentOrNextFreeze,
  freezeDaysLeft,
  freezeEnd,
  freezeError,
  planToday,
  sessionDay,
  startedByManualDate,
  statusOnDate
} from '../utils/planEligibility';

/**
 * Datos del formulario por catálogo. El plan nace pendiente: sus fechas las fija la primera reserva,
 * salvo que el entrenador indique la fecha de inicio (hito 10).
 */
export interface CreatePlanInput {
  trainerId: string;
  clientIds: string[];
  planType: PlanType;
  /** 8, 12 o 16 en los planes del catálogo (y dúo); cualquier número desde 1 en el Especial. */
  totalSessions: number;
  /** Opcional: si está vacío se usa el nombre sugerido ("Mensual · 12 sesiones"). */
  name?: string;
  description?: string;
  /** Plan dúo (solo mensual o trimestral): un solo cliente, el representante, y su acompañante. */
  isDuo?: boolean;
  /** Nombre del acompañante del dúo; opcional y se recorta. En un plan personal se ignora. */
  companionName?: string;
  /** Fecha de inicio 'yyyy-MM-dd' (hito 10); vacía o ausente: empieza con la primera reserva. */
  startDate?: string;
}

/** El plan siguiente que registra "Renovar": los mismos desplegables, para los mismos clientes. */
export type NextPlanInput = Omit<CreatePlanInput, 'trainerId' | 'clientIds'>;

const PLAN_TYPES: PlanType[] = ['monthly', 'bimonthly', 'quarterly', 'custom'];

/** Plan en curso del cliente, elegido en este orden. */
const ONGOING_STATUSES: ProgramStatus[] = ['active', 'frozen', 'pending'];

/** Estados en los que un plan ya empezó; a su lado puede haber un plan siguiente pendiente. */
const STARTED_STATUSES: ProgramStatus[] = ['active', 'frozen'];

/** Tipos de plan que pueden ser dúo (los mismos que admite la base). */
export const DUO_PLAN_TYPES: PlanType[] = ['monthly', 'quarterly'];

/** Largo máximo del nombre del acompañante (CHECK programs_companion_length). */
export const COMPANION_NAME_MAX = 80;

/**
 * Nombre sugerido según los desplegables: "Mensual · 12 sesiones", "Mensual dúo · 12 sesiones"
 * o "Especial · 10 sesiones".
 */
export function defaultPlanName(planType: PlanType, totalSessions: number, isDuo = false): string {
  const label = planType === 'custom' ? SPECIAL_PLAN.label : PLAN_CATALOG[planType].label;
  return `${label}${isDuo ? ' dúo' : ''} · ${totalSessions} sesiones`;
}

/** 'yyyy-MM-dd' que es una fecha real (no 2026-13-40 ni 2026-02-30). */
function isValidYmd(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = parseISO(value);
  return !Number.isNaN(date.getTime()) && format(date, 'yyyy-MM-dd') === value;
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
    const dated = programs.map(p => {
      const status = statusOnDate(p, today);
      return status === p.status ? p : { ...p, status };
    });
    // Un plan de inicio manual no empieza mientras otro plan del cliente siga en curso (igual que la base)
    return dated.map((p, i) => {
      const original = programs[i];
      if (!startedByManualDate(original, today)) return p;
      const blocked = dated.some(
        (other, j) =>
          j !== i &&
          STARTED_STATUSES.includes(other.status) &&
          !startedByManualDate(programs[j], today) &&
          other.clientIds.some(c => p.clientIds.includes(c))
      );
      return blocked ? original : p;
    });
  }

  /**
   * Registra un plan del catálogo. Queda pendiente. Sin fecha de inicio no tiene fechas: la
   * primera reserva confirmada lo activa y fija inicio y fin (book_with_program /
   * recompute_program_dates). Con fecha de inicio guarda inicio y fin fijos y empieza ese día.
   */
  async createProgram(data: CreatePlanInput, previousProgramId?: string): Promise<Program> {
    this.validatePlanData(data);

    // Como máximo un plan pendiente por cliente: el siguiente, que empieza cuando termine el actual
    await this.validateNoPendingProgram(data.clientIds);

    const manualStart = data.startDate?.trim() || null;
    if (manualStart) {
      await this.validateStartAfterCurrent(data.clientIds, manualStart);
    }

    const catalog = data.planType === 'custom' ? null : PLAN_CATALOG[data.planType];
    const durationMonths = catalog?.months ?? null;
    const durationDays = catalog ? null : SPECIAL_PLAN.days;
    const isDuo = data.isDuo === true;
    const companionName = isDuo ? data.companionName?.trim() : undefined;

    return this.dataService.programs.create({
      name: data.name?.trim() || defaultPlanName(data.planType, data.totalSessions, isDuo),
      description: data.description?.trim() ?? '',
      trainerId: data.trainerId,
      clientIds: data.clientIds,
      startDate: manualStart ? parseISO(manualStart) : null,
      endDate: manualStart
        ? parseISO(programEndDate(manualStart, data.planType, durationMonths, durationDays))
        : null,
      totalSessions: data.totalSessions,
      usedSessions: 0,
      status: 'pending',
      planType: data.planType,
      durationMonths,
      durationDays,
      freezeDaysAllowed: catalog?.freezeDays ?? SPECIAL_PLAN.freezeDays,
      purchasedAt: new Date(),
      autoDates: !manualStart,
      ...(isDuo && { isDuo: true }),
      ...(companionName && { companionName }),
      ...(previousProgramId && { previousProgramId })
    });
  }

  /** Fin del plan si empezara en `startDate` (vista previa del formulario). Misma regla que la base de datos. */
  computeEndDate(startDate: Date, planType: PlanType): Date {
    const months = planType === 'custom' ? null : PLAN_CATALOG[planType].months;
    const days = planType === 'custom' ? SPECIAL_PLAN.days : null;
    return parseISO(programEndDate(format(startDate, 'yyyy-MM-dd'), planType, months, days));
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

  /**
   * Registra el plan siguiente de los clientes del plan `programId`. Queda pendiente y enlazado al
   * actual, que sigue como está: el cliente lo empieza a usar cuando el actual termina.
   */
  async renewProgram(programId: string, next: NextPlanInput): Promise<Program> {
    const previousProgram = await this.dataService.programs.getById(programId);
    if (!previousProgram) {
      throw new ProgramNotFoundError(programId);
    }
    if (previousProgram.status === 'expired') {
      throw new ProgramExpiredError(programId);
    }

    // Un dúo se renueva como dúo con el mismo acompañante, salvo que se indique otra cosa
    return this.createProgram(
      {
        ...next,
        trainerId: previousProgram.trainerId,
        clientIds: previousProgram.clientIds,
        isDuo: next.isDuo ?? previousProgram.isDuo,
        companionName: next.companionName ?? previousProgram.companionName
      },
      programId
    );
  }

  /**
   * Termina un plan vigente o congelado antes de tiempo: vence hoy (día de Lima) y ya no vuelve a
   * vigente al cancelar una cita. Sus citas futuras se mantienen. Si el plan aún no empezó, el fin
   * queda en su inicio para respetar el orden de fechas.
   */
  async endProgramEarly(programId: string): Promise<Program> {
    const program = await this.dataService.programs.getById(programId);
    if (!program) {
      throw new ProgramNotFoundError(programId);
    }
    if (!STARTED_STATUSES.includes(program.status)) {
      throw new ProgramValidationError('status', 'Solo se puede terminar un plan vigente o congelado');
    }

    const today = parseISO(planToday(this.now()));
    const endDate = program.startDate && program.startDate > today ? program.startDate : today;
    const ended: Program = { ...program, status: 'expired', endDate, endedEarlyOn: today };
    await this.dataService.programs.save(ended);
    return ended;
  }

  /** Citas confirmadas del plan desde hoy (día de Lima), de cualquiera de sus clientes. */
  /** Sesiones cumplidas: citas confirmadas del plan con día anterior a hoy (hoy cuenta como futura). */
  async countCompletedSessions(programId: string): Promise<number> {
    const program = await this.dataService.programs.getById(programId);
    if (!program) {
      throw new ProgramNotFoundError(programId);
    }
    const today = planToday(this.now());
    const ids = new Set<string>();
    for (const clientId of program.clientIds) {
      for (const booking of await this.dataService.bookings.getByClient(clientId)) {
        if (booking.programId === programId && booking.status === 'confirmed' && sessionDay(booking) < today) {
          ids.add(booking.id);
        }
      }
    }
    return ids.size;
  }

  async countFutureBookings(programId: string): Promise<number> {
    const program = await this.dataService.programs.getById(programId);
    if (!program) {
      throw new ProgramNotFoundError(programId);
    }
    const today = planToday(this.now());
    const ids = new Set<string>();
    for (const clientId of program.clientIds) {
      for (const booking of await this.dataService.bookings.getByClient(clientId)) {
        if (booking.programId === programId && booking.status === 'confirmed' && sessionDay(booking) >= today) {
          ids.add(booking.id);
        }
      }
    }
    return ids.size;
  }

  /** Días de congelamiento que le quedan al plan (los incluidos menos los ya congelados). */
  freezeDaysLeft(program: Program): number {
    return freezeDaysLeft(program);
  }

  /** Fecha de hoy en Lima ('yyyy-MM-dd'). */
  today(): string {
    return planToday(this.now());
  }

  /** Periodo congelado vigente o próximo del plan, o null. */
  currentOrNextFreeze(program: Program): FreezePeriod | null {
    return currentOrNextFreeze(program, this.today()) ?? null;
  }

  /**
   * Congela el plan desde `start` ('yyyy-MM-dd', Lima) por `days` días. Valida con las mismas
   * reglas que la base para dar el motivo sin ir a ella; la base vuelve a validar al congelar.
   */
  async freezeProgram(programId: string, start: string, days: number, extension?: FreezeExtension): Promise<FreezeResult> {
    const program = await this.dataService.programs.getById(programId);
    if (!program) {
      throw new ProgramNotFoundError(programId);
    }
    const reason = freezeError(program, start, days, planToday(this.now()), extension);
    if (reason) {
      throw new ProgramFreezeError(reason);
    }
    return extension
      ? this.dataService.programs.freeze(programId, start, days, extension)
      : this.dataService.programs.freeze(programId, start, days);
  }

  /** Citas confirmadas del plan entre `start` y los `days` días siguientes, de cualquiera de sus clientes. */
  async countBookingsInRange(programId: string, start: string, days: number): Promise<number> {
    const program = await this.dataService.programs.getById(programId);
    if (!program) {
      throw new ProgramNotFoundError(programId);
    }
    const end = freezeEnd(start, days);
    const ids = new Set<string>();
    for (const clientId of program.clientIds) {
      for (const booking of await this.dataService.bookings.getByClient(clientId)) {
        const day = sessionDay(booking);
        if (booking.programId === programId && booking.status === 'confirmed' && day >= start && day <= end) {
          ids.add(booking.id);
        }
      }
    }
    return ids.size;
  }

  /** Plan siguiente del cliente: el pendiente, cuando a la vez tiene uno vigente o congelado. */
  async getNextProgram(clientId: string): Promise<Program | null> {
    const programs = await this.getProgramsByClient(clientId);
    if (!programs.some(p => STARTED_STATUSES.includes(p.status))) {
      return null;
    }
    return programs.find(p => p.status === 'pending') ?? null;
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

  private async validateNoPendingProgram(clientIds: string[]): Promise<void> {
    for (const clientId of clientIds) {
      const programs = await this.getProgramsByClient(clientId);
      if (programs.some(p => p.status === 'pending')) {
        const clientName = await this.getClientName(clientId);
        // Sin plan iniciado, el pendiente es el actual (aún sin empezar), no un "siguiente".
        if (!programs.some(p => STARTED_STATUSES.includes(p.status))) {
          throw new PendingProgramNotStartedError(clientId, clientName);
        }
        throw new NextProgramAlreadyExistsError(clientId, clientName);
      }
    }
  }

  /** Con un plan en curso, el nuevo debe empezar después de su fin (nunca dos planes a la vez). */
  private async validateStartAfterCurrent(clientIds: string[], startDate: string): Promise<void> {
    for (const clientId of clientIds) {
      const programs = await this.getProgramsByClient(clientId);
      const current = programs.find(p => STARTED_STATUSES.includes(p.status) && p.endDate);
      if (current?.endDate && startDate <= format(current.endDate, 'yyyy-MM-dd')) {
        throw new ProgramValidationError(
          'startDate',
          `La fecha de inicio debe ser posterior al fin del plan actual (${format(current.endDate, 'd/M/yyyy')})`
        );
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

    if (data.planType !== 'custom' && !(PLAN_SESSION_OPTIONS as readonly number[]).includes(data.totalSessions)) {
      throw new ProgramValidationError('totalSessions', 'Elige 8, 12 o 16 sesiones');
    }

    const startDate = data.startDate?.trim();
    if (startDate && !isValidYmd(startDate)) {
      throw new ProgramValidationError('startDate', 'Fecha de inicio inválida');
    }

    if (data.isDuo) {
      if (!DUO_PLAN_TYPES.includes(data.planType)) {
        throw new ProgramValidationError('planType', 'El plan dúo solo puede ser mensual o trimestral');
      }
      if (data.clientIds.length !== 1) {
        throw new ProgramValidationError('clientIds', 'El plan dúo es para un solo cliente; el acompañante va por nombre');
      }
      if ((data.companionName?.trim().length ?? 0) > COMPANION_NAME_MAX) {
        throw new ProgramValidationError(
          'companionName',
          `El nombre del acompañante puede tener hasta ${COMPANION_NAME_MAX} caracteres`
        );
      }
    }
  }
}
