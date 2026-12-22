export type UserRole = 'client' | 'trainer';

export interface AuthUser {
  id: string;
  email: string;
  role: UserRole;
}

export const AVAILABLE_TIME_SLOTS = [
  '06:00', '06:30', '07:00', '07:30', '08:00', '08:30',
  '09:00', '09:30', '10:00', '10:30', '11:00', '11:30',
  '12:00', '12:30', '13:00', '13:30', '14:00', '14:30',
  '15:00', '15:30', '16:00', '16:30', '17:00', '17:30',
  '18:00', '18:30', '19:00', '19:30', '20:00', '20:30',
  '21:00', '21:30',
] as const;

// Interfaces base del dominio
export interface Client {
  id: string;
  name: string;
  email: string;
  phone: string;
  status: 'active' | 'inactive';
  createdAt: Date;
}

export interface Trainer {
  id: string;
  userId: string;
  name: string;
  availableSlots: string[];
}

// Configuración de zonas
export const ZONE_CONFIG = {
  gym: {
    id: 'gym' as const,
    name: 'Gym',
    label: 'Entrenamiento en el gym',
    icon: '🏋️',
    maxCapacity: 10 // Capacidad por entrenador
  },
  gabinete: {
    id: 'gabinete' as const,
    name: 'Gabinete',
    label: 'Sesión en gabinete',
    icon: '🏢',
    maxCapacity: 1 // Capacidad global
  }
} as const;

export type ZoneType = keyof typeof ZONE_CONFIG;

export interface ZoneConfig {
  id: string;
  name: string;
  label: string;
  icon: string;
  maxCapacity: number;
}

export interface Booking {
  id: string;
  clientId: string;
  trainerId: string;
  trainerName: string;
  date: Date;
  time: string;
  duration: number; // minutos
  zone: ZoneType;
  // TODO: 'pending' is never assigned — bookings are always created as 'confirmed'. Keep for future pre-confirmation flow.
  status: 'confirmed' | 'cancelled' | 'pending';
  startsAt?: Date; // instante UTC de inicio, calculado en el servidor al reservar
  clientTimezone?: string; // zona IANA del cliente usada al reservar
  programId?: string | null; // programa del que se consumió la sesión (si hubo)
  /** La sesión salió de un plan dúo: cubre al representante y a su acompañante y ocupa 2 cupos. */
  isDuo?: boolean;
  /** Usuario que registró la cita por el cliente (el entrenador); sin valor, la reservó el propio cliente. */
  createdBy?: string | null;
}

// Anticipación mínima (en minutos) para cancelar una cita, por zona
export const CANCELLATION_NOTICE_MINUTES: Record<ZoneType, number> = {
  gym: 60,
  gabinete: 24 * 60,
};

/** La hora que el cliente suele reservar: se toma de su última reserva no cancelada. */
export interface UsualSlot {
  trainerId: string;
  trainerName: string;
  time: string; // HH:mm, hora local del gimnasio
  zone: ZoneType;
}

/** Un día en que la hora de siempre sigue libre para ese entrenador y para el cliente. */
export interface UsualSlotOption {
  date: Date; // inicio del día local
  dateKey: string; // yyyy-MM-dd
}

export interface ClientAppointments {
  upcoming: Booking[]; // no canceladas, aún no terminadas; orden ascendente
  past: Booking[]; // terminadas o canceladas; orden descendente
}

/**
 * Horario de atención de un día de la semana (0 = domingo … 6 = sábado), en hora del gimnasio.
 * `lastStartAt` es la última hora a la que puede empezar una sesión. Un día cerrado no lleva horas.
 */
export interface BusinessDayHours {
  weekday: number;
  isOpen: boolean;
  opensAt: string | null;
  lastStartAt: string | null;
}

/** Horario semanal de atención: un elemento por día, en el índice de su `weekday`. */
export type WeeklyBusinessHours = BusinessDayHours[];

/** Horario semanal que rige desde `effectiveFrom` ('yyyy-MM-dd', hora del gimnasio) hasta la versión siguiente. */
export interface BusinessHoursVersion {
  effectiveFrom: string;
  hours: WeeklyBusinessHours;
}

/** Versiones del horario de atención, de la más antigua a la más nueva. */
export type BusinessHoursSchedule = BusinessHoursVersion[];

/** Un cambio del horario hecho por un administrador del gimnasio (historial). */
export interface BusinessHoursChange {
  id: string;
  /** Momento del cambio (ISO). */
  changedAt: string;
  effectiveFrom: string;
  /** Nombre de quien lo hizo; null si su cuenta ya no existe. */
  changedByName: string | null;
  hours: WeeklyBusinessHours;
}

export interface TrainerSchedule {
  trainerId: string;
  trainerName: string;
  weeklySchedule: DaySchedule[];
}

export interface DaySchedule {
  day: string;
  slots: TimeSlot[];
}

export interface TimeSlot {
  time: string;
  available: boolean;
}

export interface TimeSlotWithCapacity {
  time: string;
  count: number;
  totalCapacity: number;
  gymOccupancy?: number;
  gabineteOccupancy?: number;
  bookings: Booking[];
}

/**
 * Planes que vende el gimnasio. "custom" es el plan Especial: personal, con las sesiones que
 * fija el entrenador y 30 días (o fechas fijas, en los programas anteriores al catálogo).
 */
export type PlanType = 'monthly' | 'bimonthly' | 'quarterly' | 'custom';

export type ProgramStatus = 'pending' | 'active' | 'frozen' | 'inactive' | 'expired';

/**
 * Planes del catálogo: duran bloques de 30 días por mes (30, 60 y 90) contando el día de inicio,
 * con sus días de congelamiento permitidos.
 */
export const PLAN_CATALOG: Record<Exclude<PlanType, 'custom'>, { label: string; months: number; freezeDays: number }> = {
  monthly: { label: 'Mensual', months: 1, freezeDays: 7 },
  bimonthly: { label: 'Bimensual', months: 2, freezeDays: 10 },
  quarterly: { label: 'Trimestral', months: 3, freezeDays: 14 },
};

/** Días que dura cada mes de un plan del catálogo (Mensual 30, Bimensual 60, Trimestral 90). */
export const PLAN_DAYS_PER_MONTH = 30;

/** Plan Especial ("custom"): dura 30 días y se congela como el mensual (supuesto hasta que el gimnasio confirme). */
export const SPECIAL_PLAN = { label: 'Especial', days: 30, freezeDays: 7 } as const;

/** Sesiones con que se venden los planes del catálogo y los dúo; el Especial admite cualquier número. */
export const PLAN_SESSION_OPTIONS = [8, 12, 16] as const;

/** Periodo congelado de un plan, con días 'yyyy-MM-dd' (Lima) inclusivos. */
export interface FreezePeriod {
  start: string;
  end: string;
  /** Días del periodo que el entrenador aprobó por encima de los incluidos (hito 11). */
  extensionDays?: number;
  /** Nota corta del entrenador sobre la extensión. Solo la ve el entrenador. */
  note?: string;
}

/** Extensión de freezing aprobada por el entrenador: pide una nota de 1 a 200 caracteres. */
export interface FreezeExtension {
  note: string;
}

export interface Program {
  id: string;
  name: string;
  description: string;
  trainerId: string;
  clientIds: string[];
  /** Nulas mientras el plan está pendiente (aún no tiene sesiones reservadas). */
  startDate: Date | null;
  endDate: Date | null;
  totalSessions: number;
  usedSessions: number;
  status: ProgramStatus;
  previousProgramId?: string; // Referencia al programa anterior en caso de renovación
  // Datos de catálogo. Si faltan, el programa es "Otro" con fechas fijas (como antes de los planes).
  planType?: PlanType;
  durationMonths?: number | null;
  durationDays?: number | null;
  freezeDaysAllowed?: number;
  purchasedAt?: Date;
  /** true: el inicio es la primera sesión reservada y el fin se calcula con la duración. */
  autoDates?: boolean;
  /** Día (Lima) en que el entrenador terminó el plan antes de tiempo. */
  endedEarlyOn?: Date;
  /** Periodos congelados; en esos días no se reserva y el fin ya los incluye. */
  freezes?: FreezePeriod[];
  /**
   * Plan dúo (solo mensual o trimestral): el único cliente es el representante y cada reserva cubre
   * también a su acompañante, que no tiene cuenta. Solo sirve para entrenar en el gym.
   */
  isDuo?: boolean;
  /** Nombre del acompañante del plan dúo (opcional, hasta 80 caracteres). */
  companionName?: string;
}
// Comandos de reserva ejecutados en el backend (Edge Function `bookings`)
export interface CreateBookingCommand {
  action: 'create';
  trainerId: string;
  date: string; // yyyy-MM-dd
  time: string; // HH:mm
  zone: ZoneType;
  timeZone: string; // zona IANA del cliente
}

export interface CancelBookingCommand {
  action: 'cancel';
  bookingId: string;
}

export interface RescheduleBookingCommand {
  action: 'reschedule';
  bookingId: string;
  trainerId: string;
  date: string; // yyyy-MM-dd
  time: string; // HH:mm
  zone: ZoneType;
  timeZone: string; // zona IANA del cliente
}

/** El entrenador registra la cita de un cliente (por ejemplo, la que le pidieron por el chat). */
export interface RegisterBookingCommand {
  action: 'register';
  clientId: string;
  trainerId: string;
  date: string; // yyyy-MM-dd
  time: string; // HH:mm
  zone: ZoneType;
  timeZone: string; // zona IANA de quien registra
}

export type BookingCommand =
  | CreateBookingCommand
  | CancelBookingCommand
  | RescheduleBookingCommand
  | RegisterBookingCommand;

// Destino de una reprogramación ya resuelto por el backend (hora convertida a UTC)
export interface RescheduleTarget {
  trainerId: string;
  trainerName: string;
  date: Date;
  time: string;
  zone: ZoneType;
  startsAt: Date;
  clientTimezone: string;
}

// Representación serializable de una reserva (respuesta de la Edge Function)
export interface BookingDto {
  id: string;
  clientId: string;
  trainerId: string;
  trainerName: string;
  date: string; // yyyy-MM-dd
  time: string;
  duration: number;
  zone: ZoneType;
  status: Booking['status'];
  startsAt: string | null; // ISO 8601 UTC
  clientTimezone: string | null;
  programId: string | null;
  isDuo?: boolean;
}

/** Suscripción push de un celular: dónde enviar y con qué claves cifrar (PRD avisos-reservas). */
export interface DevicePushSubscription {
  endpoint: string;
  p256dh: string;
  auth: string;
  userAgent: string | null;
}

/**
 * Estado de los avisos en este celular: oculto (la app no tiene clave de avisos), falta instalar
 * (iPhone abierto en Safari), sin soporte, bloqueado (permiso negado), apagado o activado.
 */
export type PushStatus = 'hidden' | 'needs-install' | 'unsupported' | 'blocked' | 'off' | 'on';

/** Perfil para el que se arma la guía de primeros pasos (PRD guia-primeros-pasos). */
export type OnboardingProfile = 'client' | 'trainer';

/** Pasos de la guía de primeros pasos. */
export type OnboardingStepId =
  | 'plan'
  | 'first-booking'
  | 'appointments'
  | 'notifications'
  // Entrenador y administrador (hito 2)
  | 'availability'
  | 'programs'
  | 'gym-hours'
  | 'booking-settings'
  | 'trainer-link';

/**
 * Estado de un paso: pendiente, hecho, en espera de otro paso (no cuenta como pendiente)
 * o solo informativo (no cuenta para el avance).
 */
export type OnboardingStepStatus = 'pending' | 'done' | 'blocked' | 'info';

/** Qué hace el botón de un paso: ir a una sección, a una página o activar avisos. */
export type OnboardingAction =
  | 'go-plan'
  | 'go-booking'
  | 'go-appointments'
  | 'enable-notifications'
  // Pestañas del panel del entrenador (hito 2)
  | 'go-availability'
  | 'go-programs'
  | 'go-gym-hours'
  | 'go-booking-settings'
  | 'none';

/** Pestañas del panel del entrenador; la guía las abre por nombre. */
export type TrainerPanelView = 'schedule' | 'appointments' | 'programs' | 'hours' | 'settings';

export interface OnboardingStep {
  id: OnboardingStepId;
  title: string;
  description: string;
  status: OnboardingStepStatus;
  action: OnboardingAction;
  /** Texto del botón; sin acción no hay botón. */
  actionLabel?: string;
}

/** Plan del cliente para la guía: en curso, por empezar, vencido o sin plan. */
export type ClientPlanState = 'current' | 'pending' | 'expired' | 'none';

/** Datos reales del cliente de los que sale su avance en la guía. */
/** Datos reales del entrenador que deciden su guía (hito 2). */
export interface TrainerOnboardingFacts {
  /** La cuenta está vinculada a la lista de entrenadores. */
  linked: boolean;
  /** Tiene al menos una hora disponible guardada desde esta semana. */
  hasAvailability: boolean;
  /** Planes registrados por este entrenador. */
  programCount: number;
  /** Está en gym_admins: revisa el horario del gimnasio y el ajuste de reservas. */
  isAdmin: boolean;
  notifications: PushStatus;
}

export interface ClientOnboardingFacts {
  plan: ClientPlanState;
  /** Citas del cliente, futuras o pasadas. */
  bookingCount: number;
  /** Si el gimnasio exige plan vigente para reservar. */
  requirePlan: boolean;
  notifications: PushStatus;
}

/** Lo que la guía recuerda en este dispositivo: si la cerró y qué pasos ya vio. */
export interface OnboardingState {
  dismissed: boolean;
  seen: OnboardingStepId[];
}
