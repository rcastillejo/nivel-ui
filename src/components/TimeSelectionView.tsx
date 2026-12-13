'use client';

import React from 'react';
import { observer } from 'mobx-react-lite';
import { format, isSameDay } from 'date-fns';
import { es } from 'date-fns/locale';
import { useProgramViewModel } from '@/core/providers/ViewModelProvider';
import { Booking, ZoneType, ZONE_CONFIG } from '@/core/types';

// Muestra las sesiones pendientes del programa activo en la sección de confirmación
const ProgramSessionInfo = observer(() => {
  const programVM = useProgramViewModel();

  if (!programVM.hasActiveProgram || programVM.activeProgramPendingSessions === null) {
    return null;
  }

  const pendingSessions = programVM.activeProgramPendingSessions;
  const pendingAfterBooking = pendingSessions - 1;
  const isLow = pendingAfterBooking >= 0 && pendingAfterBooking < 3;

  return (
    <div className={`rounded-lg p-3 mb-4 border text-sm ${
      isLow ? 'bg-orange-50 border-orange-200' : 'bg-indigo-50 border-indigo-200'
    }`}>
      <div className="flex items-center gap-2">
        <svg className={`w-4 h-4 flex-shrink-0 ${isLow ? 'text-orange-500' : 'text-indigo-500'}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
        </svg>
        <p className={isLow ? 'text-orange-800' : 'text-indigo-800'}>
          <span className="font-semibold">Mi Plan:</span>{' '}
          {pendingSessions === 0
            ? 'No tienes sesiones pendientes. Habla con tu entrenador para renovar.'
            : pendingAfterBooking <= 0
            ? 'Esta será tu última sesión del plan.'
            : (
              <>
                Después de esta reserva te quedarán{' '}
                <span className="font-semibold">{pendingAfterBooking} sesión{pendingAfterBooking !== 1 ? 'es' : ''}</span>.
                {isLow && ' ¡Considera renovar pronto!'}
              </>
            )}
        </p>
      </div>
    </div>
  );
});

const ALL_ZONES = Object.keys(ZONE_CONFIG) as ZoneType[];

// Selección de horario, zona y confirmación. Se usa al reservar y al reprogramar una cita.
export interface TimeSelectionViewProps {
  selectedDate: Date;
  trainers: Array<{
    id: string;
    name: string;
  }>;
  slotsByTrainer: Record<string, string[]>;
  bookings: Booking[];
  /** Entrenador elegido, por id: dos entrenadores pueden llamarse igual. */
  selectedTrainerId: string | null;
  /** Solo para mostrar en la confirmación. */
  selectedTrainerName: string | null;
  selectedTime: string | null;
  selectedZone: ZoneType | null;
  onTimeSelect: (trainerId: string, time: string) => void;
  onZoneSelect: (zone: ZoneType) => void;
  onBack: () => void;
  onConfirm: () => void;
  canConfirm: boolean;
  isSubmitting: boolean;
  // Textos y secciones configurables; los valores por defecto son los de reservar
  title?: string;
  confirmationTitle?: string;
  confirmLabel?: string;
  submittingLabel?: string;
  showProgramInfo?: boolean;
  /** Zonas que se ofrecen; un cliente con plan dúo solo puede reservar en el gym. */
  zones?: readonly ZoneType[];
  /** Mientras cargan las horas no se dice que el día no tiene horas. */
  isLoadingSlots?: boolean;
}

const TimeSelectionView: React.FC<TimeSelectionViewProps> = ({
  selectedDate,
  trainers,
  slotsByTrainer,
  bookings,
  selectedTrainerId,
  selectedTrainerName,
  selectedTime,
  selectedZone,
  onTimeSelect,
  onZoneSelect,
  onBack,
  onConfirm,
  canConfirm,
  isSubmitting,
  title = '¿Qué horario prefieres?',
  confirmationTitle = '¡Perfecto! Solo falta confirmar tu reserva',
  confirmLabel = 'Confirmar Reserva',
  submittingLabel = 'Confirmando...',
  showProgramInfo = true,
  zones = ALL_ZONES,
  isLoadingSlots = false,
}) => {
  const offersGabinete = zones.includes('gabinete');

  // Function to calculate capacity for a specific zone, time slot and trainer
  const getZoneCapacity = (trainerId: string, time: string, zone: ZoneType) => {
    // Para GYM: capacidad por entrenador
    if (zone === 'gym') {
      const gymBookings = bookings.filter(booking => 
        booking.trainerId === trainerId && 
        isSameDay(booking.date, selectedDate) && 
        booking.time === time &&
        booking.zone === 'gym' &&
        booking.status === 'confirmed'
      );
      
      return {
        current: gymBookings.length,
        max: ZONE_CONFIG.gym.maxCapacity,
        available: gymBookings.length < ZONE_CONFIG.gym.maxCapacity
      };
    }

    // Para GABINETE: capacidad global
    const gabineteBookings = bookings.filter(booking => 
      isSameDay(booking.date, selectedDate) && 
      booking.time === time &&
      booking.zone === 'gabinete' &&
      booking.status === 'confirmed'
    );
    
    return {
      current: gabineteBookings.length,
      max: ZONE_CONFIG.gabinete.maxCapacity,
      available: gabineteBookings.length < ZONE_CONFIG.gabinete.maxCapacity
    };
  };

  return (
    <div className="border-t border-gray-200 pt-8">
      <div className="text-center mb-8">
        <h2 className="text-2xl font-bold text-gray-900 mb-4">
          {title}
        </h2>
      </div>

      {!isLoadingSlots && !trainers.some(trainer => (slotsByTrainer[trainer.id] ?? []).length > 0) && (
        <p
          role="status"
          data-testid="no-slots-message"
          className="rounded-lg border border-gray-200 bg-gray-50 p-4 text-center text-sm text-gray-700"
        >
          <span className="block font-semibold text-gray-900">No hay horas disponibles este día.</span>
          Puede que el gimnasio esté cerrado o que los entrenadores aún no marquen su disponibilidad. Elige otro día en el calendario.
        </p>
      )}

      <div className="space-y-6">
        {trainers.map((trainer) => {
          const trainerSlots = slotsByTrainer[trainer.id] ?? [];

          if (trainerSlots.length === 0) return null;

          return (
          <div key={trainer.id} className="border border-gray-200 rounded-lg p-3 sm:p-4">
            <div className="mb-4">
              <h3 className="text-lg font-semibold text-gray-900">Entrenador {trainer.name}</h3>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2">
              {trainerSlots.map((time: string) => {
                const isSelected = selectedTrainerId === trainer.id && selectedTime === time;
                const gymCapacity = getZoneCapacity(trainer.id, time, 'gym');
                const gabineteCapacity = getZoneCapacity(trainer.id, time, 'gabinete');
                // Sin gabinete ofrecido, la hora se llena cuando se llena el gym
                const isFull = !gymCapacity.available && (!offersGabinete || !gabineteCapacity.available);
                
                return (
                  <button
                    key={time}
                    data-testid={`time-slot-${trainer.id}-${time}`}
                    onClick={() => onTimeSelect(trainer.id, time)}
                    disabled={isFull}
                    className={`px-3 py-2 text-sm font-medium rounded-md border transition-all duration-200 ${
                      isSelected
                        ? 'bg-blue-600 text-white border-blue-600 shadow-md'
                        : isFull
                        ? 'bg-gray-100 text-gray-400 border-gray-200 cursor-not-allowed'
                        : 'bg-white text-gray-700 border-gray-300 hover:border-blue-500 hover:bg-blue-50'
                    }`}
                  >
                    <div className="text-center">
                      <div className="font-medium">{time}</div>
                      <div className={`text-xs mt-1 ${isSelected ? 'text-blue-100' : isFull ? 'text-gray-400' : 'text-gray-500'}`}>
                        <div className="flex justify-center gap-1">
                          <span>{gymCapacity.current}/{gymCapacity.max}</span>
                          {offersGabinete && (
                            <>
                              <span>/</span>
                              <span>{gabineteCapacity.current}/{gabineteCapacity.max}</span>
                            </>
                          )}
                        </div>
                        <div className="text-xs opacity-75">
                          {offersGabinete ? 'GYM / GABINETE' : 'GYM'}
                        </div>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
          );
        })}
      </div>

      {/* Confirmation section */}
      {selectedTrainerName && selectedTime && (
        <div className="mt-6 sm:mt-8 p-4 sm:p-6 bg-gradient-to-r from-green-50 to-blue-50 border border-green-200 rounded-xl shadow-sm">
          <div className="text-center mb-6">
            <div className="w-16 h-16 bg-green-100 rounded-full flex items-center justify-center mx-auto mb-4">
              <svg className="w-8 h-8 text-green-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
              </svg>
            </div>
            <h4 className="text-xl font-semibold text-gray-900 mb-2">
              {confirmationTitle}
            </h4>
          </div>

          <div className="mb-6">
            <div className="text-center">
              <h5 className="text-lg font-semibold text-gray-900">{selectedTrainerName}</h5>
              <div className="text-gray-700 mt-2">
                <span className="inline-block first-letter:uppercase">{format(selectedDate, "EEEE, d 'de' MMMM", { locale: es })}</span>
                <span className="text-2xl font-bold text-blue-600 block mt-1">{selectedTime}</span>
              </div>
            </div>
          </div>

          {/* Zone Selection */}
          <div className="bg-white rounded-lg p-3 sm:p-4 mb-6 border border-gray-200">
            <h6 className="font-semibold text-gray-900 mb-3 text-center">¿Dónde prefieres tu sesión?</h6>
            <div className={`grid gap-3 ${zones.length > 1 ? 'grid-cols-2' : 'grid-cols-1'}`}>
              {zones.map((zone) => [zone, ZONE_CONFIG[zone]] as const).map(([zone, config]) => (
                <button
                  key={zone}
                  data-testid={`zone-${zone}`}
                  onClick={() => onZoneSelect(zone)}
                  className={`px-4 py-3 rounded-lg border font-medium transition-all duration-200 ${
                    selectedZone === zone
                      ? 'bg-blue-600 text-white border-blue-600 shadow-md'
                      : 'bg-white text-gray-700 border-gray-300 hover:border-blue-500 hover:bg-blue-50'
                  }`}
                >
                  <div className="flex flex-col items-center">
                    <span className="text-2xl mb-1">{config.icon}</span>
                    <span>{config.name}</span>
                  </div>
                </button>
              ))}
            </div>
            {selectedZone && (
              <div className="mt-3 text-center">
                <span className="inline-flex items-center px-3 py-1 bg-green-100 text-green-800 rounded-full text-sm">
                  <svg className="w-4 h-4 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                  </svg>
                  {ZONE_CONFIG[selectedZone].label}
                </span>
              </div>
            )}
          </div>

          <div className="bg-blue-50 border border-blue-200 rounded-lg p-3 sm:p-4 mb-6">
            <div className="text-center">
              <h6 className="font-semibold text-blue-900 mb-2">Recuerda traer:</h6>
              <div className="flex flex-wrap justify-center gap-x-6 gap-y-1 text-sm text-blue-800">
                <span>🥤 Agua</span>
                <span>🏃‍♂️ Ropa deportiva</span>
                <span>🧺 Toalla</span>
              </div>
              <p className="text-xs text-blue-700 mt-2 flex items-center justify-center gap-1">
                <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                Llega 10 min antes
              </p>
            </div>
          </div>

          {/* Info del programa activo (al reprogramar no se consume otra sesión) */}
          {showProgramInfo && <ProgramSessionInfo />}

          <div className="flex flex-col sm:flex-row gap-3">
            <button
              data-testid="time-selection-back"
              onClick={onBack}
              className="flex-1 px-6 py-3 border border-gray-300 text-gray-700 rounded-lg font-semibold hover:bg-gray-50 transition-colors"
            >
              Modificar Selección
            </button>
            <button
              data-testid="time-selection-confirm"
              onClick={onConfirm}
              disabled={!canConfirm}
              className={`flex-1 px-6 py-3 rounded-lg font-semibold transition-colors shadow-md ${
                canConfirm
                  ? 'bg-green-600 text-white hover:bg-green-700'
                  : 'bg-gray-300 text-gray-500 cursor-not-allowed'
              }`}
            >
              {isSubmitting ? submittingLabel : confirmLabel}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default TimeSelectionView;
