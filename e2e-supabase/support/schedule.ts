import { adminSupabase } from './accounts';

/**
 * Abre una hora en el horario del entrenador temporal para una fecha.
 * Sin filas en trainer_schedules la app no ofrece horas para reservar.
 * Se borra en cascada al eliminar la cuenta del entrenador.
 */
export async function seedTrainerSlot(trainerId: string, isoDate: string, time: string): Promise<void> {
  const { error } = await adminSupabase()
    .from('trainer_schedules')
    .upsert(
      { trainer_id: trainerId, date: isoDate, time_slot: time, is_available: true },
      { onConflict: 'trainer_id,date,time_slot' },
    );
  if (error) throw new Error(`No se pudo abrir el horario ${isoDate} ${time}: ${error.message}`);
}
