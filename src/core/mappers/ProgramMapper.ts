import { format, parseISO } from 'date-fns';
import { FreezePeriod, Program } from '../types';
import { FreezePeriodRow, ProgramInsert, ProgramRow } from '../types/supabase';

const toDate = (value: string | null): Date | null => (value ? parseISO(value) : null);
const toDateString = (value: Date | null): string | null => (value ? format(value, 'yyyy-MM-dd') : null);

export class ProgramMapper {
  static toDomain(row: ProgramRow): Program {
    return {
      id: row.id,
      name: row.name,
      description: row.description,
      trainerId: row.trainer_id,
      clientIds: row.client_ids,
      startDate: toDate(row.start_date),
      endDate: toDate(row.end_date),
      totalSessions: row.total_sessions,
      usedSessions: row.used_sessions,
      status: row.status,
      ...(row.previous_program_id !== null && { previousProgramId: row.previous_program_id }),
      planType: row.plan_type,
      durationMonths: row.duration_months,
      durationDays: row.duration_days,
      freezeDaysAllowed: row.freeze_days_allowed,
      purchasedAt: parseISO(row.purchased_at),
      autoDates: row.auto_dates,
      ...(row.ended_early_on && { endedEarlyOn: parseISO(row.ended_early_on) }),
      ...(row.freezes && row.freezes.length > 0 && { freezes: row.freezes.map(freezeToDomain) }),
      ...(row.is_duo && { isDuo: true }),
      ...(row.is_duo && row.companion_name && { companionName: row.companion_name }),
    };
  }

  // Sin datos de catálogo se escribe como Especial con fechas fijas: los mismos valores
  // por defecto que la migración 20261212000000 da a los programas anteriores.
  static toInsert(program: Omit<Program, 'id'>): ProgramInsert {
    return {
      name: program.name,
      description: program.description,
      trainer_id: program.trainerId,
      client_ids: program.clientIds,
      start_date: toDateString(program.startDate),
      end_date: toDateString(program.endDate),
      total_sessions: program.totalSessions,
      used_sessions: program.usedSessions,
      status: program.status,
      previous_program_id: program.previousProgramId ?? null,
      plan_type: program.planType ?? 'custom',
      duration_months: program.durationMonths ?? null,
      duration_days: program.durationDays ?? null,
      freeze_days_allowed: program.freezeDaysAllowed ?? 0,
      purchased_at: format(program.purchasedAt ?? new Date(), 'yyyy-MM-dd'),
      auto_dates: program.autoDates ?? false,
      ...(program.endedEarlyOn && { ended_early_on: format(program.endedEarlyOn, 'yyyy-MM-dd') }),
      ...(program.freezes && { freezes: program.freezes.map(freezeToRow) }),
      // Un plan personal no escribe estas columnas: la base les da false y null
      ...(program.isDuo && { is_duo: true, companion_name: program.companionName ?? null }),
    };
  }
}

function freezeToDomain(row: FreezePeriodRow): FreezePeriod {
  return {
    start: row.start,
    end: row.end,
    ...(row.extension_days && { extensionDays: row.extension_days }),
    ...(row.note && { note: row.note }),
  };
}

function freezeToRow(period: FreezePeriod): FreezePeriodRow {
  return {
    start: period.start,
    end: period.end,
    ...(period.extensionDays && { extension_days: period.extensionDays }),
    ...(period.note && { note: period.note }),
  };
}
