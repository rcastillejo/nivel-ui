// Row types that match exactly the Supabase PostgreSQL schema columns.
// Used exclusively by mappers — domain code never imports these directly.

import { PlanType, ProgramStatus, UserRole } from '.';

export interface TrainerRow {
  id: string;               // UUID, PK
  user_id: string;          // UUID, FK → auth.users.id
  name: string;
  email: string;
  specialization: string | null;
  is_active: boolean;
  created_at: string;       // ISO timestamp
}

export interface TrainerScheduleRow {
  id: string;               // UUID, PK
  trainer_id: string;       // UUID, FK → trainers.id
  date: string;             // YYYY-MM-DD (specific calendar date)
  time_slot: string;        // HH:MM
  is_available: boolean;
  created_at: string;
}

export interface BookingRow {
  id: string;               // UUID, PK
  client_id: string;        // UUID, FK → auth.users.id
  trainer_id: string;       // UUID, FK → trainers.id
  trainer_name: string;     // Denormalized for read performance
  date: string;             // YYYY-MM-DD
  time_slot: string;        // HH:MM
  duration_minutes: number;
  zone: 'gym' | 'gabinete';
  status: 'confirmed' | 'cancelled' | 'pending';
  starts_at: string | null;        // TIMESTAMPTZ (UTC), calculado en el servidor
  client_timezone: string | null;  // Zona IANA del cliente al reservar
  program_id: string | null;       // FK → programs.id (sesión consumida)
  is_duo?: boolean;                // la sesión salió de un plan dúo (ocupa 2 cupos)
  created_by?: string | null;      // FK → auth.users.id: quién la registró por el cliente
  created_at: string;
}

export interface UserProfileRow {
  id: string;               // UUID, PK = auth.users.id
  role: UserRole;
  full_name: string | null;
  email: string | null;     // Denormalized from auth.users for client-side reads
  phone: string | null;     // Denormalized from auth.users for client-side reads
  created_at: string;
}

/** Periodo congelado tal como lo guarda programs.freezes (JSONB). */
export interface FreezePeriodRow {
  start: string;              // YYYY-MM-DD
  end: string;                // YYYY-MM-DD, inclusivo
  extension_days?: number;    // días aprobados por encima de los incluidos (hito 11)
  note?: string;              // nota del entrenador sobre la extensión
}

export interface ProgramRow {
  id: string;               // UUID, PK
  name: string;
  description: string;
  trainer_id: string;       // UUID, FK → trainers.id
  client_ids: string[];     // UUID[] stored as jsonb
  start_date: string | null;  // YYYY-MM-DD; null mientras está pendiente
  end_date: string | null;    // YYYY-MM-DD; null mientras está pendiente
  total_sessions: number;
  used_sessions: number;
  status: ProgramStatus;
  previous_program_id: string | null;  // FK → programs.id (renewal chain)
  plan_type: PlanType;
  duration_months: number | null;
  duration_days: number | null;
  freeze_days_allowed: number;
  purchased_at: string;       // YYYY-MM-DD
  auto_dates: boolean;
  ended_early_on?: string | null;  // YYYY-MM-DD; día en que el entrenador terminó el plan antes de tiempo
  freezes?: FreezePeriodRow[] | null;  // periodos congelados {start, end} (YYYY-MM-DD, inclusivos)
  is_duo?: boolean;                 // plan dúo: representante + acompañante sin cuenta, solo gym
  companion_name?: string | null;   // nombre del acompañante (1 a 80 caracteres)
  created_at: string;
}

// Insert types omit server-generated fields (id, created_at)
export type BookingInsert = Omit<BookingRow, 'id' | 'created_at'>;
export type ProgramInsert = Omit<ProgramRow, 'id' | 'created_at'>;
export type TrainerScheduleInsert = Omit<TrainerScheduleRow, 'id' | 'created_at'>;
