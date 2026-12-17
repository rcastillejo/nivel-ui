'use client';

import React, { useEffect } from 'react';
import { observer } from 'mobx-react-lite';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import {
  useClientAppointmentsViewModel,
  useOnboardingViewModel,
  useRescheduleViewModel,
} from '@/core/providers/ViewModelProvider';
import { useAuthViewModel } from '@/core/providers/AuthProvider';
import { Booking, ZONE_CONFIG } from '@/core/types';
import CancelAppointmentDialog from './CancelAppointmentDialog';
import RescheduleDialog from './RescheduleDialog';
import { buttonDangerOutline, buttonSecondary } from '@/components/ui/buttonStyles';

const STATUS_LABELS: Record<Booking['status'], string> = {
  confirmed: 'Confirmada',
  pending: 'Pendiente',
  cancelled: 'Cancelada',
};

const STATUS_STYLES: Record<Booking['status'], string> = {
  confirmed: 'bg-green-100 text-green-800',
  pending: 'bg-yellow-100 text-yellow-800',
  cancelled: 'bg-red-100 text-red-800',
};

interface CancelControl {
  canCancel: boolean;
  canReschedule: boolean;
  notice: string;
  onRequest: () => void;
  onReschedule: () => void;
}

function AppointmentItem({ booking, cancel }: { booking: Booking; cancel?: CancelControl }) {
  const zone = ZONE_CONFIG[booking.zone];

  return (
    <li
      data-testid={`appointment-item-${booking.id}`}
      className="rounded-lg border border-gray-200 p-4"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold text-gray-900 first-letter:uppercase">
            {format(booking.date, "EEEE, d 'de' MMMM", { locale: es })} · {booking.time}
          </p>
          <p className="text-sm text-gray-600">
            {booking.trainerName} · {zone.icon} {zone.name}
          </p>
          {booking.isDuo && (
            <p data-testid={`appointment-duo-${booking.id}`} className="mt-1 text-xs font-medium text-violet-700">
              Dúo: entrenas con tu acompañante
            </p>
          )}
          {cancel && !cancel.canCancel && !cancel.canReschedule && (
            <p data-testid={`appointment-cancel-blocked-${booking.id}`} className="mt-1 text-xs text-gray-500">
              {cancel.notice}
            </p>
          )}
        </div>
        <span
          data-testid={`appointment-status-${booking.id}`}
          className={`shrink-0 px-3 py-1 rounded-full text-xs font-medium ${STATUS_STYLES[booking.status]}`}
        >
          {STATUS_LABELS[booking.status]}
        </span>
      </div>
      {(cancel?.canReschedule || cancel?.canCancel) && (
        <div className="mt-3 flex gap-3 sm:justify-end">
          {cancel?.canReschedule && (
            <button
              type="button"
              data-testid={`appointment-reschedule-${booking.id}`}
              onClick={cancel.onReschedule}
              className={`${buttonSecondary} flex-1 sm:flex-none`}
            >
              Reprogramar
            </button>
          )}
          {cancel?.canCancel && (
            <button
              type="button"
              data-testid={`appointment-cancel-${booking.id}`}
              onClick={cancel.onRequest}
              className={`${buttonDangerOutline} flex-1 sm:flex-none`}
            >
              Cancelar
            </button>
          )}
        </div>
      )}
    </li>
  );
}

const ClientAppointmentsView = observer(() => {
  const vm = useClientAppointmentsViewModel();
  const rescheduleVM = useRescheduleViewModel();
  const authVM = useAuthViewModel();
  const onboarding = useOnboardingViewModel();

  useEffect(() => {
    const userId = authVM.currentUser?.id;
    if (userId) {
      vm.load(userId);
    }
  }, [vm, authVM.currentUser]);

  // Ver Mis citas completa el paso de la guía, entre por donde entre: enlace, guía o recarga directa.
  // `start` es idempotente y va primero para que el paso se guarde aunque la guía aún no se haya cargado.
  useEffect(() => {
    const userId = authVM.currentUser?.id;
    if (!userId) return;
    onboarding.start(userId, 'client');
    onboarding.markSeen('appointments');
  }, [onboarding, authVM.currentUser]);

  if (vm.isLoading) {
    return (
      <p data-testid="appointments-loading" className="text-gray-600">
        Cargando tus citas...
      </p>
    );
  }

  if (vm.error) {
    return (
      <p data-testid="appointments-error" role="alert" className="text-red-700">
        {vm.error}
      </p>
    );
  }

  if (vm.isEmpty) {
    return (
      <p data-testid="appointments-empty" className="text-gray-600">
        Aún no tienes citas reservadas.
      </p>
    );
  }

  return (
    <div className="space-y-8">
      {vm.hasUpcoming && (
        <section data-testid="appointments-upcoming">
          <h2 className="text-xl font-semibold text-gray-900 mb-3">Próximas citas</h2>
          <ul className="space-y-3">
            {vm.upcoming.map((booking) => (
              <AppointmentItem
                key={booking.id}
                booking={booking}
                cancel={{
                  canCancel: vm.canCancel(booking),
                  canReschedule: vm.canReschedule(booking),
                  notice: vm.cancellationNotice(booking),
                  onRequest: () => vm.requestCancel(booking),
                  onReschedule: () => {
                    void rescheduleVM.start(booking);
                  },
                }}
              />
            ))}
          </ul>
        </section>
      )}
      {vm.hasPast && (
        <section data-testid="appointments-history">
          <h2 className="text-xl font-semibold text-gray-900 mb-3">Historial</h2>
          <ul className="space-y-3">
            {vm.past.map((booking) => (
              <AppointmentItem key={booking.id} booking={booking} />
            ))}
          </ul>
        </section>
      )}
      {vm.cancelTarget && (
        <CancelAppointmentDialog
          booking={vm.cancelTarget}
          isCancelling={vm.cancellingId !== null}
          error={vm.cancelError}
          onConfirm={() => vm.confirmCancel()}
          onDismiss={() => vm.dismissCancel()}
        />
      )}
      <RescheduleDialog
        onRescheduled={() => {
          void vm.refresh();
        }}
      />
    </div>
  );
});

export default ClientAppointmentsView;
