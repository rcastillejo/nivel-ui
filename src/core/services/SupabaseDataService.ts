import type { SupabaseClient } from '@supabase/supabase-js';
import { addWeeks, format, startOfWeek } from 'date-fns';
import {
  Booking,
  BusinessDayHours,
  BusinessHoursChange,
  BusinessHoursSchedule,
  Client,
  FreezeExtension,
  Program,
  RescheduleTarget,
  Trainer,
  TrainerSchedule,
  WeeklyBusinessHours,
} from '../types';
import {
  IBookingRepository,
  IBusinessHoursRepository,
  IGymSettingsRepository,
  PlanRequirement,
  IClientRepository,
  FreezeResult,
  IDataService,
  IProgramRepository,
  ITrainerRepository,
} from '../repositories';
import {
  BookingMapper,
  ClientMapper,
  ProgramMapper,
  TrainerMapper,
  TrainerScheduleMapper,
} from '../mappers';
import {
  BookingDuplicateError,
  BookingPlanRequiredError,
  BusinessHoursSaveError,
  GymSettingsSaveError,
  GymSettingsSaveReason,
  BusinessHoursSaveReason,
  FREEZE_ERROR_REASONS,
  FreezeErrorReason,
  PlanRequiredReason,
  ProgramFreezeError,
  TrainerValidationError,
} from '../types/errors';
import { BookingRow, ProgramRow, TrainerRow, TrainerScheduleRow, UserProfileRow } from '../types/supabase';
import { hoursOn, isWithinBusinessHours } from '../utils/businessHours';

// Number of rolling calendar weeks written on each saveSchedule() call
const SCHEDULE_WEEKS = 4;

const PLAN_REQUIRED_PREFIX = 'plan_required:';
const PLAN_REQUIRED_REASONS: readonly PlanRequiredReason[] = ['no_plan', 'no_sessions', 'out_of_range', 'frozen', 'gym_only'];
const FREEZE_PREFIX = 'freeze:';
const OUTSIDE_BUSINESS_HOURS = 'outside_business_hours';

/**
 * Traduce los errores de las funciones de reservas a errores de dominio:
 * 23505 (reserva duplicada por cliente y horario) y P0001 'plan_required:<motivo>' con el
 * periodo del plan "inicio,fin" en HINT.
 */
function toBookingError(error: { code?: string; message: string; hint?: string | null }): Error {
  if (error.code === '23505') return new BookingDuplicateError();
  if (error.code === 'P0001' && error.message.startsWith(PLAN_REQUIRED_PREFIX)) {
    const reason = error.message.slice(PLAN_REQUIRED_PREFIX.length) as PlanRequiredReason;
    if (PLAN_REQUIRED_REASONS.includes(reason)) {
      const [start, end] = (error.hint ?? '').split(',');
      return new BookingPlanRequiredError(reason, start && end ? { start, end } : undefined);
    }
  }
  return new Error(error.message);
}

export class SupabaseClientRepository implements IClientRepository {
  constructor(private readonly client: SupabaseClient) {}

  async getAll(): Promise<Client[]> {
    const { data, error } = await this.client
      .from('user_profiles')
      .select('*')
      .eq('role', 'client');
    if (error) throw new Error(error.message);
    return (data as UserProfileRow[]).map((row) =>
      ClientMapper.toDomain(row, row.email ?? '', row.phone ?? ''),
    );
  }

  async getById(id: string): Promise<Client | null> {
    const { data, error } = await this.client
      .from('user_profiles')
      .select('*')
      .eq('id', id)
      .single();
    if (error) return null;
    const row = data as UserProfileRow;
    return ClientMapper.toDomain(row, row.email ?? '', row.phone ?? '');
  }

  async getByEmail(email: string): Promise<Client | null> {
    const { data, error } = await this.client
      .from('user_profiles')
      .select('*')
      .eq('email', email)
      .single();
    if (error) return null;
    const row = data as UserProfileRow;
    return ClientMapper.toDomain(row, row.email ?? '', row.phone ?? '');
  }

  async save(client: Client): Promise<void> {
    const row = {
      id: client.id,
      role: 'client' as const,
      full_name: client.name,
      email: client.email,
      phone: client.phone,
    };
    const { error } = await this.client.from('user_profiles').upsert(row);
    if (error) throw new Error(error.message);
  }

  async delete(id: string): Promise<void> {
    const { error } = await this.client
      .from('user_profiles')
      .delete()
      .eq('id', id);
    if (error) throw new Error(error.message);
  }
}

export class SupabaseTrainerRepository implements ITrainerRepository {
  constructor(private readonly client: SupabaseClient) {}

  async getAll(): Promise<Trainer[]> {
    const today = format(new Date(), 'yyyy-MM-dd');
    const [trainersResult, scheduleResult] = await Promise.all([
      this.client.from('trainers').select('*').eq('is_active', true),
      this.client
        .from('trainer_schedules')
        .select('*')
        .eq('date', today)
        .eq('is_available', true),
    ]);
    if (trainersResult.error) throw new Error(trainersResult.error.message);
    if (scheduleResult.error) throw new Error(scheduleResult.error.message);

    const slotsByTrainer = new Map<string, string[]>();
    for (const row of scheduleResult.data as TrainerScheduleRow[]) {
      const slots = slotsByTrainer.get(row.trainer_id) ?? [];
      slots.push(row.time_slot);
      slotsByTrainer.set(row.trainer_id, slots);
    }

    return (trainersResult.data as TrainerRow[]).map((row) =>
      TrainerMapper.toDomain(row, (slotsByTrainer.get(row.id) ?? []).sort()),
    );
  }

  async getById(id: string): Promise<Trainer | null> {
    const today = format(new Date(), 'yyyy-MM-dd');
    const [trainerResult, scheduleResult] = await Promise.all([
      this.client.from('trainers').select('*').eq('id', id).single(),
      this.client
        .from('trainer_schedules')
        .select('*')
        .eq('trainer_id', id)
        .eq('date', today)
        .eq('is_available', true),
    ]);
    if (trainerResult.error) return null;
    const slots = (scheduleResult.data as TrainerScheduleRow[] | null)?.map(
      (r) => r.time_slot,
    ) ?? [];
    return TrainerMapper.toDomain(trainerResult.data as TrainerRow, slots.sort());
  }

  async getByAuthUserId(userId: string): Promise<Trainer | null> {
    const { data: trainerData, error: trainerError } = await this.client
      .from('trainers')
      .select('*')
      .eq('user_id', userId)
      .single();
    if (trainerError) return null;

    const trainerRow = trainerData as TrainerRow;
    const today = format(new Date(), 'yyyy-MM-dd');
    const { data: scheduleData, error: scheduleError } = await this.client
      .from('trainer_schedules')
      .select('*')
      .eq('trainer_id', trainerRow.id)
      .eq('date', today)
      .eq('is_available', true);
    if (scheduleError) throw new Error(scheduleError.message);

    const slots = (scheduleData as TrainerScheduleRow[] | null)?.map((r) => r.time_slot) ?? [];
    return TrainerMapper.toDomain(trainerRow, slots.sort());
  }

  async save(trainer: Trainer): Promise<void> {
    const row = { id: trainer.id, name: trainer.name, is_active: true };
    const { error } = await this.client.from('trainers').upsert(row);
    if (error) throw new Error(error.message);
  }

  async saveSchedule(schedule: TrainerSchedule, businessHours?: BusinessHoursSchedule): Promise<void> {
    const weekStart = startOfWeek(new Date(), { weekStartsOn: 1 });
    const rows = Array.from({ length: SCHEDULE_WEEKS }, (_, i) =>
      TrainerScheduleMapper.toInsertRows(schedule, addWeeks(weekStart, i)),
    )
      .flat()
      // Un cambio de horario ya programado (horario hito 3) puede cerrar una hora en semanas
      // futuras: esas fechas se guardan como no disponibles en vez de que la base rechace todo
      .map(row =>
        businessHours && row.is_available && !isWithinBusinessHours(hoursOn(businessHours, row.date), row.date, row.time_slot)
          ? { ...row, is_available: false }
          : row,
      );

    const { error } = await this.client
      .from('trainer_schedules')
      .upsert(rows, { onConflict: 'trainer_id,date,time_slot' });
    if (error) {
      // La base rechaza una hora disponible fuera del horario de atención (horario hito 2):
      // pasa si el horario cambió mientras la grilla estaba abierta
      if (error.code === 'P0001' && error.message === OUTSIDE_BUSINESS_HOURS) {
        throw new TrainerValidationError(
          'time',
          'Hay horas marcadas fuera del horario de atención del gimnasio. Vuelve a cargar la página y guarda de nuevo.',
        );
      }
      throw new Error(error.message);
    }
  }

  async getSchedule(trainerId: string): Promise<TrainerSchedule | null> {
    // Only fetch rows from the current week onwards so stale past rows with
    // is_available=true don't override slots that were later removed.
    const weekStart = format(startOfWeek(new Date(), { weekStartsOn: 1 }), 'yyyy-MM-dd');
    const [scheduleResult, trainerResult] = await Promise.all([
      this.client
        .from('trainer_schedules')
        .select('*')
        .eq('trainer_id', trainerId)
        .gte('date', weekStart),
      this.client.from('trainers').select('name').eq('id', trainerId).single(),
    ]);
    if (scheduleResult.error) throw new Error(scheduleResult.error.message);

    const rows = scheduleResult.data as TrainerScheduleRow[];
    if (rows.length === 0) return null;

    const trainerName = (trainerResult.data as Pick<TrainerRow, 'name'> | null)?.name ?? '';
    return TrainerScheduleMapper.toDomain(rows, trainerId, trainerName);
  }
}

export class SupabaseBookingRepository implements IBookingRepository {
  constructor(private readonly client: SupabaseClient) {}

  async getAll(): Promise<Booking[]> {
    const { data, error } = await this.client.from('bookings').select('*');
    if (error) throw new Error(error.message);
    return (data as BookingRow[]).map(BookingMapper.toDomain);
  }

  async getById(id: string): Promise<Booking | null> {
    const { data, error } = await this.client
      .from('bookings')
      .select('*')
      .eq('id', id)
      .single();
    if (error) return null;
    return BookingMapper.toDomain(data as BookingRow);
  }

  async getByDate(date: Date): Promise<Booking[]> {
    const { data, error } = await this.client
      .from('bookings')
      .select('*')
      .eq('date', format(date, 'yyyy-MM-dd'));
    if (error) throw new Error(error.message);
    return (data as BookingRow[]).map(BookingMapper.toDomain);
  }

  async getByTrainer(trainerId: string): Promise<Booking[]> {
    const { data, error } = await this.client
      .from('bookings')
      .select('*')
      .eq('trainer_id', trainerId);
    if (error) throw new Error(error.message);
    return (data as BookingRow[]).map(BookingMapper.toDomain);
  }

  async getByClient(clientId: string): Promise<Booking[]> {
    const { data, error } = await this.client
      .from('bookings')
      .select('*')
      .eq('client_id', clientId);
    if (error) throw new Error(error.message);
    return (data as BookingRow[]).map(BookingMapper.toDomain);
  }

  async create(booking: Omit<Booking, 'id'>): Promise<Booking> {
    const { data, error } = await this.client
      .from('bookings')
      .insert(BookingMapper.toInsert(booking))
      .select()
      .single();
    // 23505 = unique_violation: el índice único de reservas confirmadas por cliente y horario
    if (error?.code === '23505') throw new BookingDuplicateError();
    if (error) throw new Error(error.message);
    return BookingMapper.toDomain(data as BookingRow);
  }

  async createWithProgram(booking: Omit<Booking, 'id'>, options: PlanRequirement = {}): Promise<Booking> {
    // book_with_program elige el plan, inserta y descuenta la sesión en una sola transacción;
    // ignora el program_id que llegue en la reserva.
    const { data, error } = await this.client.rpc('book_with_program', {
      p_booking: BookingMapper.toInsert(booking),
      p_require_plan: options.requirePlan ?? false,
    });
    if (error) throw toBookingError(error);
    const rows = data as BookingRow[] | null;
    if (!rows || rows.length === 0) throw new Error('La reserva no se pudo crear');
    return BookingMapper.toDomain(rows[0]);
  }

  async save(booking: Booking): Promise<void> {
    const { id, ...rest } = booking;
    const row = { id, ...BookingMapper.toInsert(rest) };
    const { error } = await this.client.from('bookings').upsert(row);
    if (error) throw new Error(error.message);
  }

  async update(id: string, booking: Partial<Booking>): Promise<void> {
    const updates: Record<string, unknown> = {};
    if (booking.clientId   !== undefined) updates['client_id']        = booking.clientId;
    if (booking.trainerId  !== undefined) updates['trainer_id']       = booking.trainerId;
    if (booking.trainerName !== undefined) updates['trainer_name']    = booking.trainerName;
    if (booking.date       !== undefined) updates['date']             = format(booking.date, 'yyyy-MM-dd');
    if (booking.time       !== undefined) updates['time_slot']        = booking.time;
    if (booking.duration   !== undefined) updates['duration_minutes'] = booking.duration;
    if (booking.zone       !== undefined) updates['zone']             = booking.zone;
    if (booking.status     !== undefined) updates['status']           = booking.status;
    if (booking.startsAt   !== undefined) updates['starts_at']        = booking.startsAt.toISOString();
    if (booking.clientTimezone !== undefined) updates['client_timezone'] = booking.clientTimezone;
    if (booking.programId  !== undefined) updates['program_id']       = booking.programId;

    const { error } = await this.client
      .from('bookings')
      .update(updates)
      .eq('id', id);
    if (error) throw new Error(error.message);
  }

  async cancelIfConfirmed(id: string): Promise<boolean> {
    const { data, error } = await this.client
      .from('bookings')
      .update({ status: 'cancelled' })
      .eq('id', id)
      .eq('status', 'confirmed')
      .select('id');
    if (error) throw new Error(error.message);
    return Array.isArray(data) && data.length > 0;
  }

  async cancelWithProgram(id: string, clientId: string): Promise<Booking | null> {
    const { data, error } = await this.client.rpc('cancel_booking_with_program', {
      p_booking_id: id,
      p_client_id: clientId,
    });
    if (error) throw new Error(error.message);
    const rows = data as BookingRow[] | null;
    return rows && rows.length > 0 ? BookingMapper.toDomain(rows[0]) : null;
  }

  async rescheduleWithProgram(
    id: string,
    clientId: string,
    target: RescheduleTarget,
    options: PlanRequirement = {}
  ): Promise<Booking | null> {
    // Un solo paso en la base: mueve la cita solo si sigue confirmada y es del cliente, respeta el
    // periodo del plan si se exige y recalcula sus fechas. No toca estado, programa ni duración.
    const { data, error } = await this.client.rpc('reschedule_booking_with_program', {
      p_booking_id: id,
      p_client_id: clientId,
      p_target: {
        trainer_id: target.trainerId,
        trainer_name: target.trainerName,
        date: format(target.date, 'yyyy-MM-dd'),
        time_slot: target.time,
        zone: target.zone,
        starts_at: target.startsAt.toISOString(),
        client_timezone: target.clientTimezone,
      },
      p_require_plan: options.requirePlan ?? false,
    });
    if (error) throw toBookingError(error);
    const rows = data as BookingRow[] | null;
    return rows && rows.length > 0 ? BookingMapper.toDomain(rows[0]) : null;
  }

  async delete(id: string): Promise<void> {
    const { error } = await this.client
      .from('bookings')
      .delete()
      .eq('id', id);
    if (error) throw new Error(error.message);
  }
}

export class SupabaseProgramRepository implements IProgramRepository {
  constructor(private readonly client: SupabaseClient) {}

  async getAll(): Promise<Program[]> {
    const { data, error } = await this.client.from('programs').select('*');
    if (error) throw new Error(error.message);
    return (data as ProgramRow[]).map(ProgramMapper.toDomain);
  }

  async getById(id: string): Promise<Program | null> {
    const { data, error } = await this.client
      .from('programs')
      .select('*')
      .eq('id', id)
      .single();
    if (error) return null;
    return ProgramMapper.toDomain(data as ProgramRow);
  }

  async getByTrainer(trainerId: string): Promise<Program[]> {
    const { data, error } = await this.client
      .from('programs')
      .select('*')
      .eq('trainer_id', trainerId);
    if (error) throw new Error(error.message);
    return (data as ProgramRow[]).map(ProgramMapper.toDomain);
  }

  async getByClient(clientId: string): Promise<Program[]> {
    // client_ids is jsonb, not a native Postgres array — supabase-js's .contains()
    // serializes a JS array as Postgres array-literal syntax (cs.{val}), which
    // PostgREST rejects as invalid JSON for a jsonb column. Pre-serializing to a
    // JSON string routes through the string branch instead, producing cs.["val"].
    const { data, error } = await this.client
      .from('programs')
      .select('*')
      .contains('client_ids', JSON.stringify([clientId]));
    if (error) throw new Error(error.message);
    return (data as ProgramRow[]).map(ProgramMapper.toDomain);
  }

  async create(program: Omit<Program, 'id'>): Promise<Program> {
    const { data, error } = await this.client
      .from('programs')
      .insert(ProgramMapper.toInsert(program))
      .select()
      .single();
    if (error) throw new Error(error.message);
    return ProgramMapper.toDomain(data as ProgramRow);
  }

  async save(program: Program): Promise<void> {
    const { id, ...rest } = program;
    const { error } = await this.client
      .from('programs')
      .update(ProgramMapper.toInsert(rest))
      .eq('id', id);
    if (error) throw new Error(error.message);
  }

  async consumeSession(id: string): Promise<Program | null> {
    return this.callSessionFunction('consume_program_session', id);
  }

  async restoreSession(id: string): Promise<Program | null> {
    return this.callSessionFunction('restore_program_session', id);
  }

  async recomputeDates(id: string): Promise<Program | null> {
    return this.callSessionFunction('recompute_program_dates', id);
  }

  async freeze(id: string, start: string, days: number, extension?: FreezeExtension): Promise<FreezeResult> {
    const { data, error } = await this.client.rpc('freeze_program', {
      p_program_id: id,
      p_start: start,
      p_days: days,
      ...(extension && { p_extension: true, p_note: extension.note }),
    });
    if (error) {
      const reason = error.message.slice(FREEZE_PREFIX.length) as FreezeErrorReason;
      if (error.code === 'P0001' && error.message.startsWith(FREEZE_PREFIX) && FREEZE_ERROR_REASONS.includes(reason)) {
        throw new ProgramFreezeError(reason);
      }
      throw new Error(error.message);
    }
    const result = data as { program: ProgramRow; cancelled: number };
    return { program: ProgramMapper.toDomain(result.program), cancelled: result.cancelled };
  }

  // Las funciones SQL hacen el UPDATE condicional en una sola sentencia, de modo que
  // peticiones simultáneas no se pisan (a diferencia de leer y luego escribir).
  private async callSessionFunction(fn: string, id: string): Promise<Program | null> {
    const { data, error } = await this.client.rpc(fn, { p_program_id: id });
    if (error) throw new Error(error.message);
    const rows = data as ProgramRow[] | null;
    return rows && rows.length > 0 ? ProgramMapper.toDomain(rows[0]) : null;
  }

  async delete(id: string): Promise<void> {
    const { error } = await this.client
      .from('programs')
      .delete()
      .eq('id', id);
    if (error) throw new Error(error.message);
  }
}

interface BusinessHoursRow {
  effective_from: string;
  weekday: number;
  is_open: boolean;
  opens_at: string | null;
  last_start_at: string | null;
}

/** Un día como lo reciben y devuelven las funciones del horario (jsonb). */
interface BusinessDayJson {
  weekday: number;
  is_open: boolean;
  opens_at: string | null;
  last_start_at: string | null;
}

interface BusinessHoursChangeRow {
  id: string;
  changed_at: string;
  effective_from: string;
  changed_by_name: string | null;
  days: BusinessDayJson[];
}

const BUSINESS_HOURS_READ_ERROR = 'No se pudo leer el horario de atención';
const BUSINESS_HOURS_SAVE_ERROR = 'No se pudo guardar el horario de atención';
const BUSINESS_HOURS_PREFIX = 'business_hours:';
const BUSINESS_HOURS_SAVE_REASONS: readonly BusinessHoursSaveReason[] = ['not_admin', 'past_date', 'invalid'];

/** 'HH:mm:ss' de Postgres a 'HH:mm'. */
const toHourMinute = (time: string | null): string | null => (time ? time.slice(0, 5) : null);

const toDay = (row: { weekday: number; is_open: boolean; opens_at: string | null; last_start_at: string | null }): BusinessDayHours => ({
  weekday: row.weekday,
  isOpen: row.is_open,
  opensAt: toHourMinute(row.opens_at),
  lastStartAt: toHourMinute(row.last_start_at),
});

const toDayJson = (day: BusinessDayHours): BusinessDayJson => ({
  weekday: day.weekday,
  is_open: day.isOpen,
  opens_at: day.opensAt,
  last_start_at: day.lastStartAt,
});

/** P0001 'business_hours:<motivo>' de las funciones del horario a BusinessHoursSaveError. */
function toBusinessHoursError(error: { code?: string; message: string }, fallback: string): Error {
  if (error.code === 'P0001' && error.message.startsWith(BUSINESS_HOURS_PREFIX)) {
    const reason = error.message.slice(BUSINESS_HOURS_PREFIX.length) as BusinessHoursSaveReason;
    if (BUSINESS_HOURS_SAVE_REASONS.includes(reason)) return new BusinessHoursSaveError(reason);
  }
  return new Error(`${fallback}: ${error.message}`);
}

export class SupabaseBusinessHoursRepository implements IBusinessHoursRepository {
  constructor(private readonly client: SupabaseClient) {}

  async getSchedule(): Promise<BusinessHoursSchedule> {
    const { data, error } = await this.client
      .from('gym_business_hours')
      .select('effective_from, weekday, is_open, opens_at, last_start_at')
      .order('effective_from')
      .order('weekday');
    if (error) throw new Error(`${BUSINESS_HOURS_READ_ERROR}: ${error.message}`);

    const byDate = new Map<string, BusinessDayHours[]>();
    for (const row of (data ?? []) as BusinessHoursRow[]) {
      const weekly = byDate.get(row.effective_from) ?? [];
      weekly[row.weekday] = toDay(row);
      byDate.set(row.effective_from, weekly);
    }
    // Sin un día no hay forma segura de decidir: mejor avisar que asumir que está cerrado o abierto
    if (byDate.size === 0 || [...byDate.values()].some(weekly => weekly.length !== 7 || [...weekly].some(day => !day))) {
      throw new Error(`${BUSINESS_HOURS_READ_ERROR}: faltan días`);
    }
    return [...byDate.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([effectiveFrom, hours]) => ({ effectiveFrom, hours }));
  }

  async isAdmin(): Promise<boolean> {
    const { data, error } = await this.client.rpc('is_gym_admin');
    return !error && data === true;
  }

  async countBookingsOutside(effectiveFrom: string, hours: WeeklyBusinessHours): Promise<number> {
    const { data, error } = await this.client.rpc('count_bookings_outside_business_hours', {
      p_effective_from: effectiveFrom,
      p_days: hours.map(toDayJson),
    });
    if (error) throw toBusinessHoursError(error, BUSINESS_HOURS_READ_ERROR);
    return Number(data ?? 0);
  }

  async save(effectiveFrom: string, hours: WeeklyBusinessHours): Promise<void> {
    const { error } = await this.client.rpc('save_gym_business_hours', {
      p_effective_from: effectiveFrom,
      p_days: hours.map(toDayJson),
    });
    if (error) throw toBusinessHoursError(error, BUSINESS_HOURS_SAVE_ERROR);
  }

  async listChanges(): Promise<BusinessHoursChange[]> {
    const { data, error } = await this.client.rpc('list_gym_business_hours_changes');
    if (error) throw toBusinessHoursError(error, BUSINESS_HOURS_READ_ERROR);
    return ((data ?? []) as BusinessHoursChangeRow[]).map(row => ({
      id: row.id,
      changedAt: row.changed_at,
      effectiveFrom: row.effective_from,
      changedByName: row.changed_by_name,
      hours: [...row.days].sort((a, b) => a.weekday - b.weekday).map(toDay),
    }));
  }
}

const GYM_SETTINGS_PREFIX = 'gym_settings:';
const GYM_SETTINGS_SAVE_REASONS: readonly GymSettingsSaveReason[] = ['not_admin', 'invalid'];

/** Ajustes del gimnasio: exigir plan para reservar (planes hito 12) y mostrar la guía de primeros pasos. */
export class SupabaseGymSettingsRepository implements IGymSettingsRepository {
  constructor(private readonly client: SupabaseClient) {}

  async getRequirePlan(): Promise<boolean> {
    const { data, error } = await this.client.rpc('gym_require_plan');
    // Sin el valor no se puede saber la regla: mejor fallar que reservar con una supuesta
    if (error) throw new Error(`No se pudo leer los ajustes del gimnasio: ${error.message}`);
    return data === true;
  }

  async setRequirePlan(enabled: boolean): Promise<void> {
    await this.save('set_gym_require_plan', enabled);
  }

  async getOnboardingGuideEnabled(): Promise<boolean> {
    const { data, error } = await this.client.rpc('gym_onboarding_guide_enabled');
    if (error) throw new Error(`No se pudo leer los ajustes del gimnasio: ${error.message}`);
    return data === true;
  }

  async setOnboardingGuideEnabled(enabled: boolean): Promise<void> {
    await this.save('set_gym_onboarding_guide_enabled', enabled);
  }

  private async save(rpc: string, enabled: boolean): Promise<void> {
    const { error } = await this.client.rpc(rpc, { p_enabled: enabled });
    if (!error) return;
    if (error.code === 'P0001' && error.message.startsWith(GYM_SETTINGS_PREFIX)) {
      const reason = error.message.slice(GYM_SETTINGS_PREFIX.length) as GymSettingsSaveReason;
      if (GYM_SETTINGS_SAVE_REASONS.includes(reason)) throw new GymSettingsSaveError(reason);
    }
    throw new Error(`No se pudo guardar los ajustes del gimnasio: ${error.message}`);
  }
}

export class SupabaseDataService implements IDataService {
  readonly clients: IClientRepository;
  readonly trainers: ITrainerRepository;
  readonly bookings: IBookingRepository;
  readonly programs: IProgramRepository;
  readonly businessHours: IBusinessHoursRepository;
  readonly settings: IGymSettingsRepository;

  constructor(client: SupabaseClient) {
    this.clients = new SupabaseClientRepository(client);
    this.trainers = new SupabaseTrainerRepository(client);
    this.bookings = new SupabaseBookingRepository(client);
    this.programs = new SupabaseProgramRepository(client);
    this.businessHours = new SupabaseBusinessHoursRepository(client);
    this.settings = new SupabaseGymSettingsRepository(client);
  }

  async initialize(): Promise<void> {
    // Schema and seed data are managed via Supabase migrations — no client-side setup needed.
  }

  async clear(): Promise<void> {
    // No-op: clearing remote data is a destructive operation managed outside the client.
  }
}
