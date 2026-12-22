'use client';

import React from 'react';
import { observer } from 'mobx-react-lite';
import { useRegisterAttendanceViewModel } from '@/core/providers/ViewModelProvider';
import { ZONE_CONFIG, ZoneType } from '@/core/types';
import { buttonBase, buttonPrimary, buttonSecondary } from '@/components/ui/buttonStyles';

interface RegisterAttendanceFormProps {
  /** Fila de `trainers` del entrenador conectado; sin ella no se puede registrar. */
  trainerId: string | null;
  /** Se llama después de registrar, para refrescar las citas de la semana. */
  onRegistered?: () => void;
}

const ZONES = Object.keys(ZONE_CONFIG) as ZoneType[];

// Botón de elección (día, hora, zona): azul cuando está elegido, borde gris si no
const choice = (selected: boolean): string =>
  selected
    ? `${buttonBase} bg-blue-600 text-white hover:bg-blue-700 focus-visible:ring-blue-500`
    : `${buttonBase} border border-gray-300 bg-white text-gray-700 hover:bg-gray-50 focus-visible:ring-blue-500`;

/**
 * "Registrar una cita": el entrenador apunta en pocos toques la cita que un cliente le pidió por el
 * chat (PRD adopcion-app-vs-chat, hito 2b). Aplica las mismas reglas que una reserva del cliente.
 */
export const RegisterAttendanceForm = observer(function RegisterAttendanceForm({
  trainerId,
  onRegistered,
}: RegisterAttendanceFormProps) {
  const vm = useRegisterAttendanceViewModel();

  if (!vm.isOpen) {
    return (
      <button
        type="button"
        data-testid="register-attendance-open"
        className={`${buttonPrimary} w-full sm:w-auto`}
        disabled={!trainerId}
        onClick={() => trainerId && void vm.open(trainerId)}
      >
        Registrar una cita
      </button>
    );
  }

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const ok = await vm.submit();
    if (ok) onRegistered?.();
  };

  return (
    <section
      data-testid="register-attendance"
      aria-labelledby="register-attendance-title"
      className="rounded-xl border border-blue-200 bg-blue-50 p-4 sm:p-5"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="register-attendance-title" className="text-base font-semibold text-gray-900">
            Registrar una cita
          </h2>
          <p className="mt-1 text-sm text-gray-700">Para cuando un cliente te pide la cita por el chat.</p>
        </div>
        <button type="button" className={buttonSecondary} onClick={() => vm.close()}>
          Cerrar
        </button>
      </div>

      <form className="mt-4 space-y-4" onSubmit={(event) => void handleSubmit(event)}>
        <div>
          <label htmlFor="register-attendance-client" className="block text-sm font-medium text-gray-900">
            Cliente
          </label>
          <select
            id="register-attendance-client"
            data-testid="register-attendance-client"
            className="mt-1 block w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-base text-gray-900 sm:text-sm"
            value={vm.clientId}
            onChange={(event) => vm.selectClient(event.target.value)}
          >
            <option value="">Elige un cliente</option>
            {vm.clients.map((client) => (
              <option key={client.id} value={client.id}>
                {client.name}
              </option>
            ))}
          </select>
        </div>

        <fieldset>
          <legend className="text-sm font-medium text-gray-900">Día</legend>
          <div className="mt-1 flex flex-wrap gap-2">
            {vm.dayOptions.map((day) => (
              <button
                key={day.dateKey}
                type="button"
                data-testid={`register-attendance-day-${day.dateKey}`}
                aria-pressed={vm.dateKey === day.dateKey}
                className={choice(vm.dateKey === day.dateKey)}
                onClick={() => void vm.selectDay(day.dateKey)}
              >
                {day.label}
              </button>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend className="text-sm font-medium text-gray-900">Hora</legend>
          {vm.isLoadingSlots && vm.slots.length === 0 ? (
            <p className="mt-1 text-sm text-gray-600">Buscando horas libres…</p>
          ) : vm.slots.length === 0 ? (
            <p className="mt-1 text-sm text-gray-600">No quedan horas libres ese día. Elige otro día.</p>
          ) : (
            <div className="mt-1 flex flex-wrap gap-2">
              {vm.slots.map((time) => (
                <button
                  key={time}
                  type="button"
                  data-testid={`register-attendance-time-${time}`}
                  aria-pressed={vm.time === time}
                  className={choice(vm.time === time)}
                  onClick={() => vm.selectTime(time)}
                >
                  {time}
                </button>
              ))}
            </div>
          )}
        </fieldset>

        <fieldset>
          <legend className="text-sm font-medium text-gray-900">Zona</legend>
          <div className="mt-1 flex flex-wrap gap-2">
            {ZONES.map((zone) => (
              <button
                key={zone}
                type="button"
                data-testid={`register-attendance-zone-${zone}`}
                aria-pressed={vm.zone === zone}
                className={choice(vm.zone === zone)}
                onClick={() => vm.selectZone(zone)}
              >
                {ZONE_CONFIG[zone].name}
              </button>
            ))}
          </div>
        </fieldset>

        <button
          type="submit"
          data-testid="register-attendance-submit"
          className={`${buttonPrimary} w-full sm:w-auto`}
          disabled={!vm.canSubmit}
        >
          {vm.isSubmitting ? 'Registrando…' : 'Registrar'}
        </button>
      </form>

      {vm.confirmation && (
        <p
          role="status"
          data-testid="register-attendance-confirmed"
          className="mt-3 rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-800"
        >
          {vm.confirmation}
        </p>
      )}

      {vm.error && (
        <p
          role="alert"
          data-testid="register-attendance-error"
          className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800"
        >
          {vm.error}
        </p>
      )}
    </section>
  );
});
