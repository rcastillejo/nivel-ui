import {
  Trainer,
  Booking,
  TrainerSchedule,
  Client,
  Program,
  CreateBookingCommand,
  RescheduleBookingCommand,
  RegisterBookingCommand,
  RescheduleTarget,
  FreezeExtension,
  WeeklyBusinessHours,
  BusinessHoursSchedule,
  BusinessHoursChange,
  DevicePushSubscription,
  OnboardingState,
} from '../types';

// Interfaces de repositorios para abstracción de datos
export interface IClientRepository {
  getAll(): Promise<Client[]>;
  getById(id: string): Promise<Client | null>;
  getByEmail(email: string): Promise<Client | null>;
  save(client: Client): Promise<void>;
  delete(id: string): Promise<void>;
}

export interface ITrainerRepository {
  getAll(): Promise<Trainer[]>;
  getById(id: string): Promise<Trainer | null>;
  getByAuthUserId(userId: string): Promise<Trainer | null>;
  save(trainer: Trainer): Promise<void>;
  /**
   * Escribe la semana tipo en las próximas semanas. Con `businessHours`, una hora marcada que cae
   * fuera del horario vigente en esa fecha se guarda como no disponible.
   */
  saveSchedule(schedule: TrainerSchedule, businessHours?: BusinessHoursSchedule): Promise<void>;
  getSchedule(trainerId: string): Promise<TrainerSchedule | null>;
}

/** Exigir un plan usable al reservar o reprogramar (bloqueo del hito 2; apagado por defecto). */
export interface PlanRequirement {
  requirePlan?: boolean;
}

export interface IBookingRepository {
  getAll(): Promise<Booking[]>;
  getById(id: string): Promise<Booking | null>;
  getByDate(date: Date): Promise<Booking[]>;
  getByTrainer(trainerId: string): Promise<Booking[]>;
  getByClient(clientId: string): Promise<Booking[]>;
  create(booking: Omit<Booking, 'id'>): Promise<Booking>;
  /**
   * Crea la reserva y, si está confirmada, toma la sesión del plan del cliente en la misma
   * operación atómica: el plan vigente antes que el pendiente, y solo si le quedan sesiones.
   * La reserva devuelta indica de qué plan salió la sesión (programId) o null si de ninguno.
   * Si el plan tiene fechas automáticas, recalcula su inicio y su fin, y marca como vencidos
   * los planes que pasaron su fin o agotaron sesiones.
   * Con `requirePlan` exige un plan usable (con sesiones y la fecha dentro de su periodo) y si no
   * lanza BookingPlanRequiredError sin guardar nada.
   */
  createWithProgram(booking: Omit<Booking, 'id'>, options?: PlanRequirement): Promise<Booking>;
  save(booking: Booking): Promise<void>;
  update(id: string, booking: Partial<Booking>): Promise<void>;
  /** Cancela la reserva solo si sigue confirmada. Devuelve true si cambió una fila (operación atómica). */
  cancelIfConfirmed(id: string): Promise<boolean>;
  /**
   * Cancela la reserva del cliente solo si sigue confirmada y devuelve la sesión a su plan en la
   * misma operación atómica (recalculando sus fechas si son automáticas).
   * Devuelve la reserva cancelada, o null si no era suya o ya no estaba confirmada.
   */
  cancelWithProgram(id: string, clientId: string): Promise<Booking | null>;
  /**
   * Mueve la reserva confirmada del cliente a otro entrenador, fecha, horario y/o zona en una
   * operación atómica, sin consumir ni devolver sesiones, y recalcula las fechas de su plan.
   * Con `requirePlan` exige que la nueva fecha quepa en el periodo del plan de la reserva
   * (BookingPlanRequiredError). Devuelve la reserva movida, o null si no era del cliente o ya
   * no estaba confirmada.
   */
  rescheduleWithProgram(
    id: string,
    clientId: string,
    target: RescheduleTarget,
    options?: PlanRequirement
  ): Promise<Booking | null>;
  delete(id: string): Promise<void>;
}

// Comandos de reserva que deben ejecutarse donde se garantizan las reglas de negocio
// (backend). El cliente se identifica por su sesión, nunca por un parámetro.
export interface IBookingCommands {
  create(request: Omit<CreateBookingCommand, 'action'>): Promise<Booking>;
  cancel(bookingId: string): Promise<Booking>;
  reschedule(request: Omit<RescheduleBookingCommand, 'action'>): Promise<Booking>;
  /** El entrenador registra la cita de un cliente; quien registra sale de la sesión. */
  register(request: Omit<RegisterBookingCommand, 'action'>): Promise<Booking>;
}

export interface IProgramRepository {
  getAll(): Promise<Program[]>;
  getById(id: string): Promise<Program | null>;
  getByTrainer(trainerId: string): Promise<Program[]>;
  getByClient(clientId: string): Promise<Program[]>;
  create(program: Omit<Program, 'id'>): Promise<Program>;
  save(program: Program): Promise<void>;
  /**
   * Consume una sesión en una sola operación atómica (used_sessions + 1).
   * Devuelve null si el programa no existe o no le quedan sesiones.
   */
  consumeSession(id: string): Promise<Program | null>;
  /**
   * Devuelve una sesión en una sola operación atómica (used_sessions - 1).
   * Devuelve null si el programa no existe, no está activo o no tiene sesiones consumidas.
   */
  restoreSession(id: string): Promise<Program | null>;
  /**
   * Recalcula inicio y fin de un plan con fechas automáticas que aún no empezó: el inicio es
   * la primera sesión confirmada; sin sesiones vuelve a "pendiente". Si no aplica, no cambia nada.
   * Devuelve el plan, o null si no existe.
   */
  recomputeDates(id: string): Promise<Program | null>;
  /**
   * Congela el plan desde `start` ('yyyy-MM-dd') por `days` días en una sola operación: extiende
   * el fin, cancela las citas confirmadas del plan en el periodo y devuelve sus sesiones.
   * Con `extension`, el entrenador aprueba pasar de los días incluidos y deja una nota (hito 11).
   * Lanza ProgramFreezeError si no se puede (mismas reglas que freeze_program).
   */
  freeze(id: string, start: string, days: number, extension?: FreezeExtension): Promise<FreezeResult>;
  delete(id: string): Promise<void>;
}

/** Plan congelado y cuántas citas se cancelaron. */
export interface FreezeResult {
  program: Program;
  cancelled: number;
}

/** Horario de atención del gimnasio (tabla gym_business_hours, con fecha de vigencia). */
export interface IBusinessHoursRepository {
  /**
   * Todas las versiones, de la más antigua a la más nueva; cada una con sus 7 días en el índice
   * de su día de la semana (0 = domingo). Falla si no puede leerlas o si a una le faltan días.
   */
  getSchedule(): Promise<BusinessHoursSchedule>;
  /** Si el usuario actual administra el gimnasio; si no se puede saber, false. */
  isAdmin(): Promise<boolean>;
  /** Reservas confirmadas desde `effectiveFrom` que quedarían fuera de `hours` (no las cancela). */
  countBookingsOutside(effectiveFrom: string, hours: WeeklyBusinessHours): Promise<number>;
  /** Guarda `hours` vigente desde `effectiveFrom`; lanza BusinessHoursSaveError si la base lo rechaza. */
  save(effectiveFrom: string, hours: WeeklyBusinessHours): Promise<void>;
  /** Historial de cambios, del más nuevo al más antiguo. */
  listChanges(): Promise<BusinessHoursChange[]>;
}

/** Ajustes del gimnasio (tabla gym_settings, una sola fila; planes hito 12). */
export interface IGymSettingsRepository {
  /** Si reservar y reprogramar exigen un plan vigente. Falla si no puede leerlo. */
  getRequirePlan(): Promise<boolean>;
  /** Lo enciende o apaga; lanza GymSettingsSaveError si no es administrador. */
  setRequirePlan(enabled: boolean): Promise<void>;
  /** Si la guía de primeros pasos se muestra a clientes y entrenadores (apagada por defecto). */
  getOnboardingGuideEnabled(): Promise<boolean>;
  /** La enciende o apaga; lanza GymSettingsSaveError si no es administrador. */
  setOnboardingGuideEnabled(enabled: boolean): Promise<void>;
}

export interface IDataService {
  clients: IClientRepository;
  trainers: ITrainerRepository;
  bookings: IBookingRepository;
  programs: IProgramRepository;
  businessHours: IBusinessHoursRepository;
  settings: IGymSettingsRepository;
  initialize(): Promise<void>;
  clear(): Promise<void>;
}

/**
 * Pide al servidor enviar los avisos pendientes (por ejemplo, tras una cancelación del entrenador).
 * No espera ni lanza: un aviso que no sale no debe impedir la acción.
 */
export interface INoticeTrigger {
  flush(): void;
}

/** Celulares que reciben avisos push: una fila por celular, a nombre de quien inició sesión. */
/**
 * Estado de la guía de primeros pasos guardado en el dispositivo (PRD guia-primeros-pasos).
 * La clave identifica la cuenta y el perfil. Leer o guardar nunca debe romper la pantalla.
 */
export interface IOnboardingStateStore {
  load(key: string): OnboardingState;
  save(key: string, state: OnboardingState): void;
}

export interface IPushSubscriptionRepository {
  /** Guarda o renueva este celular a nombre del usuario actual. */
  save(subscription: DevicePushSubscription): Promise<void>;
  /** Quita este celular (solo si es del usuario actual). */
  remove(endpoint: string): Promise<void>;
}

export type PushPermission = 'default' | 'granted' | 'denied';

/** El celular: permiso de notificaciones y suscripción push del navegador. */
/** De dónde sale la clave pública VAPID con la que el celular se suscribe a los avisos. */
export interface IVapidKeySource {
  /** La clave, o null si no hay (servidor sin claves o sin conexión). Nunca lanza. */
  getPublicKey(): Promise<string | null>;
}

export interface IPushDevice {
  isSupported(): boolean;
  /** iPhone o iPad con la app abierta en Safari: debe agregarse a la pantalla de inicio. */
  needsInstall(): boolean;
  permission(): PushPermission;
  /** Debe llamarse en el toque de la persona (iPhone lo exige). */
  requestPermission(): Promise<PushPermission>;
  currentSubscription(): Promise<DevicePushSubscription | null>;
  /**
   * false solo si el celular tiene una suscripción creada con otra clave VAPID (la clave
   * cambió). Sin suscripción, o si el navegador no informa la clave, es true.
   */
  subscriptionKeyMatches(applicationServerKey: string): Promise<boolean>;
  /** Reutiliza la suscripción si es de esta clave; si no, la da de baja y crea otra. */
  subscribe(applicationServerKey: string): Promise<DevicePushSubscription>;
  unsubscribe(): Promise<void>;
}
