'use client';

import React, { useEffect } from 'react';
import { observer } from 'mobx-react-lite';
import { useUsualBookingViewModel } from '@/core/providers/ViewModelProvider';
import { ZONE_CONFIG } from '@/core/types';
import { buttonPrimary, closeIconButton } from '@/components/ui/buttonStyles';

interface UsualBookingCardProps {
  clientId: string;
  /** Se llama después de reservar, para refrescar el calendario y el plan. */
  onBooked?: () => void;
}

/**
 * "Tu hora de siempre": repite la última hora del cliente en un toque, tan simple como
 * avisar por el chat (PRD adopcion-app-vs-chat, hito 2). Sin historial no se muestra.
 */
export const UsualBookingCard = observer(function UsualBookingCard({ clientId, onBooked }: UsualBookingCardProps) {
  const vm = useUsualBookingViewModel();

  useEffect(() => {
    void vm.load(clientId);
  }, [vm, clientId]);

  if (!vm.isVisible || !vm.slot) {
    return null;
  }

  const slot = vm.slot;
  const zoneName = ZONE_CONFIG[slot.zone].name;
  const summary = `${slot.time} con ${vm.trainerShortName} · ${zoneName}`;

  const handleBook = async (index: number) => {
    const option = vm.options[index];
    if (!option) return;
    const ok = await vm.book(option);
    if (ok) onBooked?.();
  };

  return (
    <section
      data-testid="usual-booking"
      aria-labelledby="usual-booking-title"
      className="rounded-xl border border-blue-200 bg-blue-50 p-4 sm:p-5"
    >
      <h2 id="usual-booking-title" className="text-base font-semibold text-gray-900">
        Tu hora de siempre
      </h2>
      <p className="mt-1 text-sm text-gray-700" data-testid="usual-booking-summary">{summary}</p>

      {vm.options.length > 0 ? (
        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Reservar tu hora de siempre">
          {vm.options.map((option, index) => {
            const label = vm.dayLabel(option);
            const isThis = vm.bookingKey === option.dateKey;
            return (
              <button
                key={option.dateKey}
                type="button"
                data-testid={`usual-booking-option-${option.dateKey}`}
                aria-label={`Reservar ${label.toLowerCase()} a las ${slot.time} con ${vm.trainerShortName} en ${zoneName}`}
                className={`${buttonPrimary} flex-1 sm:flex-none`}
                disabled={vm.isBooking}
                onClick={() => void handleBook(index)}
              >
                {isThis ? 'Reservando…' : `${label} ${slot.time}`}
              </button>
            );
          })}
        </div>
      ) : (
        <p className="mt-3 text-sm text-gray-600" data-testid="usual-booking-none">
          No queda cupo a esa hora en los próximos días. Elige otro horario abajo.
        </p>
      )}

      {vm.confirmed && (
        <div
          role="status"
          data-testid="usual-booking-confirmed"
          className="mt-3 flex items-start justify-between gap-3 rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-800"
        >
          <p>
            Listo, quedó reservada tu sesión de las {vm.confirmed.time}. Si no puedes ir, cancélala en Mis citas.
          </p>
          <button type="button" aria-label="Cerrar" className={closeIconButton} onClick={() => vm.dismiss()}>
            ×
          </button>
        </div>
      )}

      {vm.error && (
        <div
          role="alert"
          data-testid="usual-booking-error"
          className="mt-3 flex items-start justify-between gap-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800"
        >
          <p>{vm.error}</p>
          <button type="button" aria-label="Cerrar" className={closeIconButton} onClick={() => vm.dismiss()}>
            ×
          </button>
        </div>
      )}
    </section>
  );
});
