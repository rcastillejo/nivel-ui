import { SupabaseClient } from '@supabase/supabase-js';
import { INoticeTrigger } from '../repositories';

const FUNCTION_NAME = 'notices';

/**
 * Pide a la Edge Function `notices` que envíe los avisos pendientes.
 * No espera la respuesta ni lanza: si falla, el aviso sigue pendiente y sale con la próxima acción.
 */
export class EdgeFunctionNoticeTrigger implements INoticeTrigger {
  constructor(private readonly client: SupabaseClient) {}

  flush(): void {
    try {
      void this.client.functions.invoke(FUNCTION_NAME, { method: 'POST' }).catch(() => undefined);
    } catch {
      // El cliente falló antes de enviar: el aviso queda pendiente
    }
  }
}

/** Modo local (sin Supabase): no hay servidor que envíe avisos. */
export class NoopNoticeTrigger implements INoticeTrigger {
  flush(): void {}
}
