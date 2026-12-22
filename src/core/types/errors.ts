import { format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import { ZoneType, ZONE_CONFIG } from './index';

export class AuthenticationError extends Error {
  /** Código de Supabase Auth que originó el error, si lo hubo (diagnóstico; no se muestra). */
  readonly code?: string;

  constructor(message: string, code?: string) {
    super(message);
    this.name = 'AuthenticationError';
    if (code) this.code = code;
  }
}

export class BookingValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BookingValidationError';
  }
}

export class BookingDuplicateError extends Error {
  constructor() {
    super('Ya tienes una reserva en ese horario');
    this.name = 'BookingDuplicateError';
  }
}

export class BookingNotFoundError extends Error {
  constructor(public bookingId: string) {
    super('La cita no fue encontrada');
    this.name = 'BookingNotFoundError';
  }
}

export class BookingAlreadyCancelledError extends Error {
  constructor(public bookingId: string) {
    super('La cita ya está cancelada');
    this.name = 'BookingAlreadyCancelledError';
  }
}

export class BookingCancellationNoticeError extends Error {
  constructor(
    public zone: ZoneType,
    public minNoticeMinutes: number
  ) {
    const hours = minNoticeMinutes / 60;
    const label = hours === 1 ? '1 hora' : `${hours} horas`;
    super(`Solo puedes cancelar una cita del ${ZONE_CONFIG[zone].name} con al menos ${label} de anticipación`);
    this.name = 'BookingCancellationNoticeError';
  }
}

export class BookingRescheduleNoticeError extends Error {
  constructor(
    public zone: ZoneType,
    public minNoticeMinutes: number
  ) {
    const hours = minNoticeMinutes / 60;
    const label = hours === 1 ? '1 hora' : `${hours} horas`;
    super(`Solo puedes reprogramar una cita del ${ZONE_CONFIG[zone].name} con al menos ${label} de anticipación`);
    this.name = 'BookingRescheduleNoticeError';
  }
}

export type BusinessHoursReason = 'closed_day' | 'outside_hours';

const BUSINESS_HOURS_MESSAGES: Record<BusinessHoursReason, string> = {
  closed_day: 'El gimnasio no atiende ese día',
  outside_hours: 'Esa hora está fuera del horario de atención del gimnasio',
};

/** La fecha u hora de la cita cae fuera del horario de atención del gimnasio. */
export class BookingOutsideBusinessHoursError extends Error {
  constructor(public reason: BusinessHoursReason) {
    super(BUSINESS_HOURS_MESSAGES[reason]);
    this.name = 'BookingOutsideBusinessHoursError';
  }
}

export type BusinessHoursSaveReason = 'not_admin' | 'past_date' | 'invalid';

const BUSINESS_HOURS_SAVE_MESSAGES: Record<BusinessHoursSaveReason, string> = {
  not_admin: 'Solo un administrador del gimnasio puede cambiar el horario de atención',
  past_date: 'El horario nuevo debe regir desde hoy o una fecha futura',
  invalid: 'El horario tiene datos incorrectos. Revisa las horas de cada día.',
};

/** No se pudo cambiar el horario de atención (horario hito 3). `message` puede detallar el motivo. */
export class BusinessHoursSaveError extends Error {
  constructor(
    public reason: BusinessHoursSaveReason,
    message: string = BUSINESS_HOURS_SAVE_MESSAGES[reason]
  ) {
    super(message);
    this.name = 'BusinessHoursSaveError';
  }
}

export class InvalidTimeZoneError extends Error {
  constructor(public timeZone: string) {
    super(`Zona horaria inválida: ${timeZone}`);
    this.name = 'InvalidTimeZoneError';
  }
}

export class BookingCapacityError extends Error {
  constructor(
    public zone: ZoneType,
    public current: number,
    public max: number
  ) {
    super(`El ${ZONE_CONFIG[zone].name} está lleno (${current}/${max})`);
    this.name = 'BookingCapacityError';
  }
}

/** Motivo por el que una reserva no tiene un plan usable (mismos códigos que la base). */
export type PlanRequiredReason = 'no_plan' | 'no_sessions' | 'out_of_range' | 'frozen' | 'gym_only';

/** Periodo del plan, con fechas 'yyyy-MM-dd' inclusivas. */
export interface PlanWindow {
  start: string;
  end: string;
}

const formatPlanDay = (day: string): string => format(parseISO(day), 'd MMM yyyy', { locale: es });

function planRequiredMessage(reason: PlanRequiredReason, window?: PlanWindow): string {
  switch (reason) {
    case 'no_sessions':
      return 'Ya usaste todas las sesiones de tu plan. Consulta con tu entrenador para renovarlo.';
    case 'out_of_range':
      return window
        ? `Tu plan está vigente del ${formatPlanDay(window.start)} al ${formatPlanDay(window.end)}. Elige una fecha dentro de ese periodo.`
        : 'La fecha queda fuera del periodo de tu plan. Elige una fecha dentro de ese periodo.';
    case 'frozen':
      return window
        ? `Tu plan está congelado del ${formatPlanDay(window.start)} al ${formatPlanDay(window.end)}. Elige una fecha fuera de ese periodo.`
        : 'Tu plan está congelado en esa fecha. Elige una fecha fuera del congelamiento.';
    case 'gym_only':
      return 'Tu plan dúo es solo para entrenamientos en el gym.';
    default:
      return 'Necesitas un plan vigente para reservar. Consulta con tu entrenador.';
  }
}

/** Reservar o reprogramar exige un plan vigente o pendiente, con sesiones y dentro de su periodo. */
export class BookingPlanRequiredError extends Error {
  constructor(
    public reason: PlanRequiredReason,
    public window?: PlanWindow
  ) {
    super(planRequiredMessage(reason, window));
    this.name = 'BookingPlanRequiredError';
  }
}

/** Motivo por el que no se puede congelar un plan (mismos códigos que freeze_program). */
export type FreezeErrorReason =
  | 'not_found'
  | 'not_started'
  | 'not_ongoing'
  | 'no_freeze_days'
  | 'too_many_days'
  | 'start_in_past'
  | 'start_after_end'
  | 'overlap'
  | 'note_required';

export const FREEZE_ERROR_REASONS: readonly FreezeErrorReason[] = [
  'not_found', 'not_started', 'not_ongoing', 'no_freeze_days',
  'too_many_days', 'start_in_past', 'start_after_end', 'overlap', 'note_required',
];

const FREEZE_ERROR_MESSAGES: Record<FreezeErrorReason, string> = {
  not_found: 'No se encontró el plan.',
  not_started: 'El plan aún no empieza. Se puede congelar desde su primera sesión.',
  not_ongoing: 'Solo se puede congelar un plan vigente o congelado.',
  no_freeze_days: 'Este plan no incluye días de congelamiento.',
  too_many_days: 'Elige al menos 1 día. Para pasar de los días incluidos, aprueba una extensión.',
  start_in_past: 'El congelamiento empieza hoy o después.',
  start_after_end: 'El congelamiento debe empezar antes de que termine el plan.',
  overlap: 'Ese periodo se cruza con otro congelamiento del plan.',
  note_required: 'Para pasar de los días incluidos, aprueba la extensión y escribe una nota corta.',
};

/** El entrenador no puede congelar el plan con ese inicio y esos días. */
export class ProgramFreezeError extends Error {
  constructor(public reason: FreezeErrorReason) {
    super(FREEZE_ERROR_MESSAGES[reason]);
    this.name = 'ProgramFreezeError';
  }
}

export class ProgramNotFoundError extends Error {
  constructor(public programId: string) {
    super(`El programa con id '${programId}' no fue encontrado`);
    this.name = 'ProgramNotFoundError';
  }
}

export class ProgramExpiredError extends Error {
  constructor(public programId: string) {
    super(`El programa con id '${programId}' ha expirado`);
    this.name = 'ProgramExpiredError';
  }
}

/** El cliente ya tiene registrado su plan siguiente (pendiente); como máximo uno. */
export class NextProgramAlreadyExistsError extends Error {
  constructor(
    public clientId: string,
    public clientName: string = clientId
  ) {
    super(`El cliente '${clientName}' ya tiene registrado su siguiente plan. Empezará cuando termine el actual`);
    this.name = 'NextProgramAlreadyExistsError';
  }
}

/** Su único plan está pendiente: aún no empieza (lo activa su primera reserva), así que no hay "siguiente". */
export class PendingProgramNotStartedError extends Error {
  constructor(
    public clientId: string,
    public clientName: string = clientId
  ) {
    super(`El cliente '${clientName}' ya tiene un plan registrado que aún no empieza. Empezará con su primera reserva; no se puede registrar otro todavía`);
    this.name = 'PendingProgramNotStartedError';
  }
}

export class ActiveProgramAlreadyExistsError extends Error {
  constructor(
    public clientId: string,
    public clientName: string = clientId
  ) {
    super(`El cliente '${clientName}' ya tiene un plan en curso (pendiente, vigente o congelado). Debe terminar ese plan antes de registrar otro`);
    this.name = 'ActiveProgramAlreadyExistsError';
  }
}

export class ProgramValidationError extends Error {
  constructor(
    public field: string,
    message: string
  ) {
    super(message);
    this.name = 'ProgramValidationError';
  }
}

export class InvalidSessionCountError extends Error {
  constructor(
    public usedSessions: number,
    public totalSessions: number
  ) {
    super(`Las sesiones usadas (${usedSessions}) no pueden exceder el total (${totalSessions})`);
    this.name = 'InvalidSessionCountError';
  }
}

export class TrainerValidationError extends Error {
  constructor(
    public field: string,
    message: string
  ) {
    super(message);
    this.name = 'TrainerValidationError';
  }
}

export class ClientNotFoundError extends Error {
  constructor(public clientId: string) {
    super(`Cliente no encontrado: ${clientId}`);
    this.name = 'ClientNotFoundError';
  }
}

export type GymSettingsSaveReason = 'not_admin' | 'invalid';

const GYM_SETTINGS_SAVE_MESSAGES: Record<GymSettingsSaveReason, string> = {
  not_admin: 'Solo un administrador del gimnasio puede cambiar este ajuste',
  invalid: 'El ajuste tiene un valor incorrecto',
};

/** No se pudo cambiar un ajuste del gimnasio (planes hito 12). */
export class GymSettingsSaveError extends Error {
  constructor(
    public reason: GymSettingsSaveReason,
    message: string = GYM_SETTINGS_SAVE_MESSAGES[reason]
  ) {
    super(message);
    this.name = 'GymSettingsSaveError';
  }
}

/** No se pudo activar o apagar los avisos push en este celular. */
export class PushSubscriptionError extends Error {
  constructor(message = 'No se pudieron activar los avisos en este celular') {
    super(message);
    this.name = 'PushSubscriptionError';
  }
}
