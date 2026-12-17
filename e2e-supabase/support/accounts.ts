// Cuentas temporales de la suite E2E. Cada prueba crea las suyas con la clave de
// servicio del Supabase local y las borra al terminar; nunca usa cuentas sembradas.
import { randomBytes, randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { readLocalSupabaseEnv } from './localSupabaseGuard';

export type TestRole = 'trainer' | 'client';

export interface TestAccount {
  role: TestRole;
  userId: string;
  email: string;
  password: string;
  fullName: string;
  /** Fila de `trainers` cuando el rol es entrenador. */
  trainerId?: string;
}

export function makeTestEmail(role: TestRole): string {
  return `e2e-${role}-${randomUUID()}@example.test`;
}

export function makeTestPassword(): string {
  return randomBytes(24).toString('base64url');
}

let adminClient: SupabaseClient | undefined;

export function adminSupabase(): SupabaseClient {
  if (!adminClient) {
    const { url, serviceRoleKey } = readLocalSupabaseEnv();
    adminClient = createClient(url, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return adminClient;
}

export async function createTestAccount(role: TestRole): Promise<TestAccount> {
  const admin = adminSupabase();
  const email = makeTestEmail(role);
  const password = makeTestPassword();
  const fullName = role === 'trainer' ? 'Entrenador E2E' : 'Cliente E2E';

  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { role, full_name: fullName },
  });
  if (error || !data.user) {
    throw new Error(`No se pudo crear la cuenta temporal (${role}): ${error?.message ?? 'sin usuario'}`);
  }
  const account: TestAccount = { role, userId: data.user.id, email, password, fullName };

  if (role === 'trainer') {
    const { data: trainer, error: trainerError } = await admin
      .from('trainers')
      .insert({ user_id: account.userId, name: fullName, email, is_active: true })
      .select('id')
      .single();
    if (trainerError || !trainer) {
      await deleteTestAccount(account);
      throw new Error(`No se pudo registrar al entrenador temporal: ${trainerError?.message}`);
    }
    account.trainerId = trainer.id as string;

    const { error: profileError } = await admin
      .from('user_profiles')
      .upsert({ id: account.userId, role: 'trainer', email, full_name: fullName });
    if (profileError) {
      await deleteTestAccount(account);
      throw new Error(`No se pudo marcar el perfil como entrenador: ${profileError.message}`);
    }
  }

  return account;
}

/** Borra la cuenta; las filas de perfil, entrenador y reservas caen en cascada. */
export async function deleteTestAccount(account: Pick<TestAccount, 'userId'> | undefined): Promise<void> {
  if (!account) return;
  const { error } = await adminSupabase().auth.admin.deleteUser(account.userId);
  if (error && !/not.?found/i.test(error.message)) {
    throw new Error(`No se pudo borrar la cuenta temporal: ${error.message}`);
  }
}

/** Enciende o apaga la guía de primeros pasos del gimnasio (nace apagada; la cambia el administrador). */
export async function setOnboardingGuideEnabled(enabled: boolean): Promise<void> {
  const { error } = await adminSupabase().from('gym_settings').update({ onboarding_guide_enabled: enabled }).eq('id', true);
  if (error) {
    throw new Error(`No se pudo cambiar la guía de primeros pasos: ${error.message}`);
  }
}

/** Hace administrador del gimnasio a la cuenta temporal (puede editar el horario de atención). */
export async function grantGymAdmin(account: Pick<TestAccount, 'userId'>): Promise<void> {
  const { error } = await adminSupabase().from('gym_admins').insert({ user_id: account.userId });
  if (error) {
    throw new Error(`No se pudo dar el permiso de administrador: ${error.message}`);
  }
}

/** Quita el horario que rige desde `isoDate` y su historial, para dejar la base como estaba. */
export async function removeBusinessHoursFrom(isoDate: string): Promise<void> {
  const admin = adminSupabase();
  const hours = await admin.from('gym_business_hours').delete().eq('effective_from', isoDate);
  const changes = await admin.from('gym_business_hours_changes').delete().eq('effective_from', isoDate);
  const error = hours.error ?? changes.error;
  if (error) {
    throw new Error(`No se pudo quitar el horario de prueba: ${error.message}`);
  }
}

/** Deja el ajuste "Exigir plan para reservar" como se indica (por defecto apagado, como nace en la base). */
export async function setGymRequirePlan(enabled = false): Promise<void> {
  const { error } = await adminSupabase()
    .from('gym_settings')
    .update({ require_plan: enabled, updated_at: new Date().toISOString() })
    .eq('id', true);
  if (error) {
    throw new Error(`No se pudo dejar el ajuste de reservas: ${error.message}`);
  }
}
