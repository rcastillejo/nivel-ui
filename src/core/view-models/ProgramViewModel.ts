import { makeAutoObservable, runInAction } from 'mobx';
import { parseISO } from 'date-fns';
import { DUO_PLAN_TYPES, NextPlanInput, ProgramModel, defaultPlanName } from '../models/ProgramModel';
import { FreezeExtension, FreezePeriod, PLAN_SESSION_OPTIONS, PlanType, Program } from '../types';
import { INoticeTrigger } from '../repositories';
import {
  PlanCategory,
  PlanClientRow,
  PlanScope,
  PlanSummaryItem,
  SessionGroup,
  clientRows,
  sessionGroups,
  summarizePlans
} from '../utils/planSummary';
import {
  ProgramNotFoundError,
  ActiveProgramAlreadyExistsError,
  NextProgramAlreadyExistsError,
  PendingProgramNotStartedError,
  ProgramValidationError,
  InvalidSessionCountError
} from '../types/errors';

/** Opción del desplegable de sesiones de los planes del catálogo; el Especial escribe el número. */
export type SessionsOption = '8' | '12' | '16';

function sessionsOptionOf(total: number): SessionsOption | null {
  return (PLAN_SESSION_OPTIONS as readonly number[]).includes(total) ? (String(total) as SessionsOption) : null;
}

export interface ProgramFormData {
  name: string;
  description: string;
  trainerId: string;
  clientIds: string[];
  planType: PlanType;
  sessionsOption: SessionsOption;
  totalSessions: number;
  /** Plan dúo: el cliente es el representante y entrena con un acompañante (solo mensual o trimestral). */
  isDuo: boolean;
  /** Nombre opcional del acompañante del plan dúo. */
  companionName: string;
  /** Fecha de inicio 'yyyy-MM-dd' (hito 10); vacía: el plan empieza con la primera reserva. */
  startDate: string;
}

function emptyForm(): ProgramFormData {
  return {
    name: '',
    description: '',
    trainerId: '',
    clientIds: [],
    planType: 'monthly',
    sessionsOption: '12',
    totalSessions: 12,
    isDuo: false,
    companionName: '',
    startDate: ''
  };
}

const ONGOING: Program['status'][] = ['pending', 'active', 'frozen'];

const CREATE_FALLBACK_MESSAGE = 'No se pudo registrar el plan. Inténtalo de nuevo';

type CreateDomainError =
  | ActiveProgramAlreadyExistsError
  | NextProgramAlreadyExistsError
  | PendingProgramNotStartedError
  | ProgramValidationError
  | InvalidSessionCountError;

function isCreateDomainError(err: unknown): err is CreateDomainError {
  return (
    err instanceof ActiveProgramAlreadyExistsError ||
    err instanceof NextProgramAlreadyExistsError ||
    err instanceof PendingProgramNotStartedError ||
    err instanceof ProgramValidationError ||
    err instanceof InvalidSessionCountError
  );
}

export class ProgramViewModel {
  // Estado observable
  programs: Program[] = [];
  activeProgram: Program | null = null;
  /** Citas ya cumplidas del plan en curso (null: sin plan o sin dato). No es el saldo `usedSessions`. */
  completedSessions: number | null = null;
  /** Último plan vencido, solo cuando el cliente no tiene plan en curso. */
  expiredProgram: Program | null = null;
  /** Plan siguiente (pendiente) del cliente, que empieza cuando termine el actual. */
  nextProgram: Program | null = null;
  /** Clientes sin plan en curso (ids), para que el entrenador les registre uno. */
  clientsWithoutPlan: string[] = [];
  isLoading = false;
  error: string | null = null;
  /** Error del formulario de registro; solo lo muestra ese formulario (no la lista de planes). */
  createError: string | null = null;

  // Estado del formulario por catálogo: sin fechas, el plan empieza con la primera reserva
  formData: ProgramFormData = emptyForm();

  // Estado de modales
  showSuccessModal = false;
  createdProgram: Program | null = null;

  // Vistas Plan → Sesiones → Clientes: plan y grupo de sesiones abiertos (null = nivel anterior)
  browsePlan: PlanCategory | null = null;
  browseSessions: number | null = null;
  /** La sección Planes muestra los planes en curso o el historial. */
  browseScope: PlanScope = 'ongoing';

  /** Número de la última carga del plan del cliente pedida (no observable). */
  private activeProgramRequest = 0;

  constructor(private model: ProgramModel, private notices?: INoticeTrigger) {
    // today depende del reloj, no de observables: no se cachea como computed
    makeAutoObservable<ProgramViewModel, 'activeProgramRequest' | 'notices'>(this, {
      today: false,
      activeProgramRequest: false,
      notices: false,
    });
  }

  // Acciones
  async loadPrograms(trainerId: string) {
    this.setLoading(true);
    try {
      const programs = await this.model.getProgramsByTrainer(trainerId);
      runInAction(() => {
        this.programs = programs;
        this.error = null;
      });
    } catch (err) {
      runInAction(() => {
        this.error = err instanceof Error ? err.message : 'Error cargando programas';
      });
    } finally {
      this.setLoading(false);
    }
  }

  async loadProgramsByClient(clientId: string) {
    this.setLoading(true);
    try {
      const programs = await this.model.getProgramsByClient(clientId);
      runInAction(() => {
        this.programs = programs;
        // Plan en curso: el vigente, si no el congelado, si no el pendiente
        this.activeProgram =
          programs.find(p => p.status === 'active') ??
          programs.find(p => p.status === 'frozen') ??
          programs.find(p => p.status === 'pending') ??
          null;
        this.error = null;
      });
    } catch (err) {
      runInAction(() => {
        this.error = err instanceof Error ? err.message : 'Error cargando programas del cliente';
      });
    } finally {
      this.setLoading(false);
    }
  }

  /** Carga el plan en curso del cliente (también si está pendiente de inicio). */
  async loadActiveProgram(clientId: string) {
    // Sin cliente (sesión aún sin resolver) no hay nada que cargar ni que borrar
    if (!clientId) return;
    // Si dos cargas se cruzan, solo cuenta la última que se pidió
    const request = ++this.activeProgramRequest;
    this.setLoading(true);
    try {
      const program = await this.model.getCurrentProgram(clientId);
      const expired = program ? null : await this.model.getLatestExpiredProgram(clientId);
      const next = program ? await this.model.getNextProgram(clientId) : null;
      // Un conteo que falla no debe esconder el plan: queda sin dato
      const completed = program ? await this.loadCompletedSessions(program.id) : null;
      if (request !== this.activeProgramRequest) return;
      runInAction(() => {
        this.activeProgram = program;
        this.completedSessions = completed;
        this.expiredProgram = expired;
        this.nextProgram = next ?? null;
        this.error = null;
      });
    } catch (err) {
      runInAction(() => {
        this.error = err instanceof Error ? err.message : 'Error cargando tu plan';
      });
    } finally {
      this.setLoading(false);
    }
  }

  /** Sesiones cumplidas del plan; null si no se pudieron contar (no debe afectar al resto de Mi Plan). */
  private async loadCompletedSessions(programId: string): Promise<number | null> {
    try {
      return (await this.model.countCompletedSessions(programId)) ?? null;
    } catch {
      return null;
    }
  }

  /** Carga cuáles de estos clientes no tienen plan en curso. */
  async loadClientsWithoutPlan(clientIds: string[]) {
    try {
      const ids = await this.model.getClientIdsWithoutOngoingPlan(clientIds);
      runInAction(() => {
        this.clientsWithoutPlan = ids;
      });
    } catch (err) {
      runInAction(() => {
        this.clientsWithoutPlan = [];
        this.error = err instanceof Error ? err.message : 'Error cargando clientes sin plan';
      });
    }
  }

  async createProgram(): Promise<boolean> {
    if (!this.canCreateProgram) {
      runInAction(() => {
        this.createError = 'Faltan datos para crear el programa';
      });
      return false;
    }
    this.setLoading(true);
    try {
      const { name, description, trainerId, clientIds, planType, totalSessions, isDuo } = this.formData;
      const companionName = this.formData.companionName.trim();
      const startDate = this.formData.startDate.trim();
      const programData = {
        name,
        description,
        trainerId,
        clientIds,
        planType,
        totalSessions,
        ...(isDuo && { isDuo: true }),
        ...(isDuo && companionName && { companionName }),
        ...(startDate && { startDate })
      };

      const createdProgram = await this.model.createProgram(programData);

      runInAction(() => {
        this.createError = null;
        this.programs.push(createdProgram);
        this.openSuccessModal(createdProgram);
        this.resetForm();
      });

      return true;
    } catch (err) {
      runInAction(() => {
        // Un rechazo no puede convivir con el aviso de éxito del plan anterior
        this.closeSuccessModal();
        // Solo los errores de dominio llegan a la UI; el resto (infraestructura) se oculta
        this.createError = isCreateDomainError(err) ? err.message : CREATE_FALLBACK_MESSAGE;
      });
      return false;
    } finally {
      this.setLoading(false);
    }
  }

  /** Registra el plan siguiente de los clientes de `programId`; el actual no cambia. */
  async renewProgram(programId: string, next: NextPlanInput): Promise<boolean> {
    this.setLoading(true);
    try {
      const nextProgram = await this.model.renewProgram(programId, next);

      runInAction(() => {
        this.error = null;
        this.programs.push(nextProgram);
        this.openSuccessModal(nextProgram);
      });

      return true;
    } catch (err) {
      runInAction(() => {
        this.error = err instanceof Error ? err.message : 'Error registrando el siguiente plan';
      });
      return false;
    } finally {
      this.setLoading(false);
    }
  }

  /** Termina un plan vigente o congelado antes de tiempo. */
  async endProgramEarly(programId: string): Promise<boolean> {
    this.setLoading(true);
    try {
      const ended = await this.model.endProgramEarly(programId);

      runInAction(() => {
        this.error = null;
        const index = this.programs.findIndex(p => p.id === programId);
        if (index !== -1) {
          this.programs[index] = ended;
        }
        if (this.activeProgram?.id === programId) {
          this.activeProgram = null;
        }
      });

      return true;
    } catch (err) {
      runInAction(() => {
        this.error = err instanceof Error ? err.message : 'Error terminando el plan';
      });
      return false;
    } finally {
      this.setLoading(false);
    }
  }

  /**
   * Congela el plan desde `start` por `days` días. Devuelve cuántas citas se cancelaron, o null si
   * no se pudo (el motivo queda en `error`).
   */
  async freezeProgram(programId: string, start: string, days: number, extension?: FreezeExtension): Promise<number | null> {
    this.setLoading(true);
    try {
      const { program, cancelled } = extension
        ? await this.model.freezeProgram(programId, start, days, extension)
        : await this.model.freezeProgram(programId, start, days);
      if (cancelled > 0) {
        this.notices?.flush();
      }

      runInAction(() => {
        this.error = null;
        const index = this.programs.findIndex(p => p.id === programId);
        if (index !== -1) {
          this.programs[index] = program;
        }
        if (this.activeProgram?.id === programId) {
          this.activeProgram = program;
        }
      });

      return cancelled;
    } catch (err) {
      runInAction(() => {
        this.error = err instanceof Error ? err.message : 'Error congelando el plan';
      });
      return null;
    } finally {
      this.setLoading(false);
    }
  }

  /** Días de congelamiento que le quedan al plan. */
  freezeDaysLeft(program: Program): number {
    return this.model.freezeDaysLeft(program);
  }

  /** Fecha de hoy en Lima ('yyyy-MM-dd'), para el congelamiento. */
  get today(): string {
    return this.model.today();
  }

  /** Periodo congelado vigente o próximo, para los avisos. */
  currentOrNextFreeze(program: Program): FreezePeriod | null {
    return this.model.currentOrNextFreeze(program);
  }

  /** Citas confirmadas del plan en el periodo a congelar, para avisar; 0 si no se pudo contar. */
  async countBookingsInRange(programId: string, start: string, days: number): Promise<number> {
    try {
      return await this.model.countBookingsInRange(programId, start, days);
    } catch {
      return 0;
    }
  }

  /** Citas confirmadas del plan desde hoy, para avisar antes de terminarlo; 0 si no se pudo contar. */
  async countFutureBookings(programId: string): Promise<number> {
    try {
      return await this.model.countFutureBookings(programId);
    } catch {
      return 0;
    }
  }

  async expireProgram(programId: string): Promise<boolean> {
    this.setLoading(true);
    try {
      await this.model.expireProgram(programId);

      runInAction(() => {
        this.error = null;
        const index = this.programs.findIndex(p => p.id === programId);
        if (index !== -1) {
          this.programs[index].status = 'expired';
        }
        if (this.activeProgram?.id === programId) {
          this.activeProgram = null;
        }
      });

      return true;
    } catch (err) {
      runInAction(() => {
        if (err instanceof ProgramNotFoundError) {
          this.error = err.message;
        } else {
          this.error = err instanceof Error ? err.message : 'Error expirando programa';
        }
      });
      return false;
    } finally {
      this.setLoading(false);
    }
  }

  async updateUsedSessions(programId: string, usedSessions: number): Promise<boolean> {
    this.setLoading(true);
    try {
      const updatedProgram = await this.model.updateUsedSessions(programId, usedSessions);

      runInAction(() => {
        this.error = null;
        const index = this.programs.findIndex(p => p.id === programId);
        if (index !== -1) {
          this.programs[index] = updatedProgram;
        }
        if (this.activeProgram?.id === programId) {
          this.activeProgram = updatedProgram;
        }
      });

      return true;
    } catch (err) {
      runInAction(() => {
        if (err instanceof ProgramNotFoundError) {
          this.error = err.message;
        } else if (err instanceof InvalidSessionCountError) {
          this.error = err.message;
        } else {
          this.error = err instanceof Error ? err.message : 'Error actualizando sesiones';
        }
      });
      return false;
    } finally {
      this.setLoading(false);
    }
  }

  // Métodos para actualizar el formulario
  setFormData<K extends keyof typeof this.formData>(field: K, value: typeof this.formData[K]): void {
    this.formData[field] = value;
  }

  setFormName(name: string) {
    this.formData.name = name;
  }

  setFormDescription(description: string) {
    this.formData.description = description;
  }

  setFormTrainerId(trainerId: string) {
    this.formData.trainerId = trainerId;
  }

  setFormClientIds(clientIds: string[]) {
    this.formData.clientIds = clientIds;
  }

  setFormPlanType(planType: PlanType) {
    this.formData.planType = planType;
    // El catálogo solo se vende con 8, 12 o 16: si el Especial tenía otro número, vuelve a 12
    if (planType !== 'custom') {
      const option = sessionsOptionOf(this.formData.totalSessions) ?? '12';
      this.setFormSessionsOption(option);
    }
    // Bimensual y Especial no admiten dúo
    if (!DUO_PLAN_TYPES.includes(planType)) {
      this.setFormIsDuo(false);
    }
  }

  /** Marca o desmarca el plan dúo; solo se puede marcar con Mensual o Trimestral. */
  setFormIsDuo(isDuo: boolean) {
    this.formData.isDuo = isDuo && this.canBeDuo;
    if (!this.formData.isDuo) {
      this.formData.companionName = '';
    }
  }

  setFormCompanionName(companionName: string) {
    this.formData.companionName = companionName;
  }

  /** Fecha de inicio del plan ('yyyy-MM-dd'); vacía para que empiece con la primera reserva. */
  setFormStartDate(startDate: string) {
    this.formData.startDate = startDate;
  }

  /** 8, 12 o 16 sesiones en los planes del catálogo. */
  setFormSessionsOption(option: SessionsOption) {
    this.formData.sessionsOption = option;
    this.formData.totalSessions = Number(option);
  }

  /** Número de sesiones escrito en el plan Especial. */
  setFormTotalSessions(sessions: number) {
    this.formData.totalSessions = sessions;
  }

  openSuccessModal(program: Program) {
    this.createdProgram = program;
    this.showSuccessModal = true;
  }

  closeSuccessModal() {
    this.showSuccessModal = false;
    this.createdProgram = null;
  }

  /** Abre un plan del catálogo y muestra sus grupos de sesiones. */
  openPlan(category: PlanCategory) {
    this.browsePlan = category;
    this.browseSessions = null;
  }

  /** Abre un grupo de sesiones del plan abierto y muestra sus clientes. */
  openSessions(totalSessions: number) {
    this.browseSessions = totalSessions;
  }

  backToSessions() {
    this.browseSessions = null;
  }

  /** Cambia entre planes en curso e historial; vuelve a la lista de planes. */
  setBrowseScope(scope: PlanScope) {
    this.browseScope = scope;
    this.browsePlan = null;
    this.browseSessions = null;
  }

  backToPlans() {
    this.browsePlan = null;
    this.browseSessions = null;
  }

  /** Vacía el formulario; el entrenador es contexto (no un campo) y se conserva. */
  resetForm() {
    this.formData = { ...emptyForm(), trainerId: this.formData.trainerId };
  }

  clearError() {
    this.error = null;
  }

  clearCreateError() {
    this.createError = null;
  }

  private setLoading(loading: boolean) {
    this.isLoading = loading;
  }

  private setError(error: string) {
    this.error = error;
  }

  // Computed values
  get canCreateProgram(): boolean {
    const { trainerId, clientIds, totalSessions, planType, isDuo } = this.formData;
    return (
      !!trainerId.trim() &&
      clientIds.length > 0 &&
      // El dúo es de un solo cliente (el representante); el acompañante va por nombre
      (!isDuo || clientIds.length === 1) &&
      Number.isInteger(totalSessions) &&
      totalSessions > 0 &&
      (planType === 'custom' || sessionsOptionOf(totalSessions) !== null)
    );
  }

  /** Nombre que se usa si el entrenador no escribe uno. */
  get suggestedName(): string {
    const { planType, totalSessions, isDuo } = this.formData;
    return defaultPlanName(planType, totalSessions, isDuo);
  }

  /** Los seis planes con sus clientes en el alcance elegido (en curso o historial). */
  get planSummary(): PlanSummaryItem[] {
    return summarizePlans(this.programs, this.browseScope);
  }

  /** Grupos de sesiones del plan abierto (vacío si no hay plan abierto). */
  get browseSessionGroups(): SessionGroup[] {
    return this.browsePlan ? sessionGroups(this.programs, this.browsePlan, this.browseScope) : [];
  }

  /** Clientes del grupo de sesiones abierto (vacío si no hay grupo abierto). */
  get browseClientRows(): PlanClientRow[] {
    if (!this.browsePlan || this.browseSessions === null) return [];
    return clientRows(this.programs, this.browsePlan, this.browseSessions, this.browseScope);
  }

  /** El plan elegido admite la modalidad dúo (Mensual o Trimestral). */
  get canBeDuo(): boolean {
    return DUO_PLAN_TYPES.includes(this.formData.planType);
  }

  /** El entrenador escribió la fecha de inicio del plan. */
  get hasManualStart(): boolean {
    return this.formData.startDate.trim() !== '';
  }

  /** Fin del plan: desde la fecha de inicio escrita, o si la primera sesión fuera hoy (vista previa). */
  get endDatePreview(): Date {
    const start = this.hasManualStart ? parseISO(this.formData.startDate) : new Date();
    return this.model.computeEndDate(start, this.formData.planType);
  }

  get activeProgramPendingSessions(): number | null {
    if (!this.activeProgram) return null;
    return this.activeProgram.totalSessions - this.activeProgram.usedSessions;
  }

  get activeProgramProgress(): number | null {
    if (!this.activeProgram) return null;
    return (this.activeProgram.usedSessions / this.activeProgram.totalSessions) * 100;
  }

  /** El cliente tiene un plan pendiente, vigente o congelado. */
  get hasCurrentProgram(): boolean {
    return this.activeProgram !== null && ONGOING.includes(this.activeProgram.status);
  }

  get hasActiveProgram(): boolean {
    return this.activeProgram !== null && this.activeProgram.status === 'active';
  }

  get hasLowSessions(): boolean {
    const pending = this.activeProgramPendingSessions;
    return pending !== null && pending > 0 && pending < 3;
  }
}
