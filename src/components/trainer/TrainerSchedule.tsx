'use client';

import { useState, useEffect, useMemo } from 'react';
import { observer } from 'mobx-react-lite';
import SaveScheduleModal from './SaveScheduleModal';
import ScheduleSavedModal from './ScheduleSavedModal';
import { useTrainerViewModel } from '@/core/providers/ViewModelProvider';
import { useAuthViewModel } from '@/core/providers/AuthProvider';
import { DaySchedule, TrainerSchedule } from '@/core/types';
import { businessDaySlots, trainerDayWeekday } from '@/core/utils/businessHours';
import { hoursLabel } from '@/core/utils/plurals';

// Semana del entrenador: 0 = lunes … 6 = domingo (el domingo se muestra si el gimnasio abre)
const WEEK_DAYS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];

const slotKey = (dayIndex: number, time: string) => `${dayIndex} ${time}`;

const TrainerScheduleComponent = observer(function TrainerSchedule() {
  const vm = useTrainerViewModel();
  const authVM = useAuthViewModel();
  const currentSchedule = vm.currentSchedule;
  const businessHours = vm.businessHours;
  const trainerName = vm.selectedTrainer?.name ?? '';

  // Horas marcadas como disponibles, por día de la semana del entrenador y hora
  const [marked, setMarked] = useState<Set<string>>(() => new Set());
  const [showSaveModal, setShowSaveModal] = useState(false);
  const [showSuccessModal, setShowSuccessModal] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (authVM.currentUser) {
      vm.loadCurrentTrainer(authVM.currentUser.id);
    }
  }, [authVM.currentUser]); // eslint-disable-line react-hooks/exhaustive-deps

  // Lo que el entrenador ya tenía guardado
  useEffect(() => {
    if (currentSchedule) {
      const next = new Set<string>();
      currentSchedule.weeklySchedule.forEach((day, dayIndex) => {
        for (const slot of day.slots) {
          if (slot.available) next.add(slotKey(dayIndex, slot.time));
        }
      });
      setMarked(next);
    }
  }, [currentSchedule]);

  // La grilla sale del horario de atención: días abiertos y horas cada 30 minutos
  const days = useMemo(
    () =>
      businessHours
        ? WEEK_DAYS.map((day, dayIndex) => ({
            day,
            dayIndex,
            slots: businessDaySlots(businessHours, trainerDayWeekday(dayIndex)),
          }))
        : [],
    [businessHours],
  );
  const openDays = useMemo(() => days.filter(d => d.slots.length > 0), [days]);
  const rowTimes = useMemo(
    () => Array.from(new Set(openDays.flatMap(d => d.slots))).sort(),
    [openDays],
  );

  const isMarked = (dayIndex: number, time: string) => marked.has(slotKey(dayIndex, time));

  const handleSlotToggle = (dayIndex: number, time: string) => {
    setMarked(prev => {
      const next = new Set(prev);
      const key = slotKey(dayIndex, time);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  };

  const handleSelectAllDay = (dayIndex: number) => {
    const daySlots = days[dayIndex]?.slots ?? [];
    const allSelected = daySlots.every(time => isMarked(dayIndex, time));
    setMarked(prev => {
      const next = new Set(prev);
      for (const time of daySlots) {
        if (allSelected) {
          next.delete(slotKey(dayIndex, time));
        } else {
          next.add(slotKey(dayIndex, time));
        }
      }
      return next;
    });
  };

  const handleSaveSchedule = () => {
    setShowSaveModal(true);
  };

  const handleConfirmSave = async () => {
    const trainerId = vm.selectedTrainerId;
    if (!trainerId) {
      // Trainer hasn't loaded yet; inform the user
      setShowSaveModal(false);
      return;
    }

    setIsSaving(true);
    // La semana completa: cada día con las horas de su horario de atención
    const weeklySchedule: DaySchedule[] = days.map(({ day, dayIndex, slots }) => ({
      day,
      slots: slots.map(time => ({ time, available: isMarked(dayIndex, time) })),
    }));
    const scheduleData: TrainerSchedule = {
      trainerId,
      trainerName,
      weeklySchedule
    };

    const success = await vm.saveSchedule(scheduleData);
    setIsSaving(false);
    setShowSaveModal(false);
    if (success) {
      setShowSuccessModal(true);
    }
  };

  const handleCancelSave = () => {
    setShowSaveModal(false);
  };

  const handleCloseSuccess = () => {
    setShowSuccessModal(false);
  };

  const getTotalAvailableSlots = () =>
    openDays.reduce((total, d) => total + d.slots.filter(time => isMarked(d.dayIndex, time)).length, 0);

  return (
    <div className="space-y-6">
      {/* Trainer Info Section */}
      <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
        <h3 className="text-lg font-semibold text-blue-900 mb-4">Información del Entrenador</h3>
        <div className="grid grid-cols-1 gap-4">
          <div>
            <span className="block text-sm font-medium text-gray-700 mb-1">
              Entrenador
            </span>
            <p data-testid="current-trainer-name" className="text-gray-900 font-medium">
              {trainerName || 'Cargando...'}
            </p>
          </div>
        </div>
      </div>

      {/* Schedule Grid */}
      <div>
        <div className="flex justify-between items-center mb-4">
          <h3 className="text-lg font-semibold text-gray-900">
            Configurar Horario Semanal
          </h3>
          <div className="text-sm text-gray-600">
            Total de horas disponibles: <span className="font-semibold">{hoursLabel(getTotalAvailableSlots())}</span>
          </div>
        </div>

        {!businessHours ? (
          !vm.error && (
            <p className="rounded-lg border border-gray-200 px-4 py-6 text-center text-gray-600">
              Cargando el horario de atención del gimnasio...
            </p>
          )
        ) : (
          <div className="bg-white border border-gray-200 rounded-lg overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse">
              <thead>
                <tr className="border-b">
                  <th scope="col" className="p-3 font-medium text-gray-700 text-center">Horario</th>
                  {openDays.map(({ day, dayIndex }) => (
                    <th key={day} scope="col" className="p-3 font-medium text-gray-700 text-center">
                      <div>{day}</div>
                      <button
                        type="button"
                        onClick={() => handleSelectAllDay(dayIndex)}
                        className="text-xs font-normal text-blue-600 hover:text-blue-800 mt-1"
                      >
                        Seleccionar todo
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rowTimes.map(time => (
                  <tr key={time} className="border-b border-gray-100 hover:bg-gray-50">
                    <th scope="row" className="p-2 text-center font-medium text-gray-600">
                      {time}
                    </th>
                    {openDays.map(({ day, dayIndex, slots }) => {
                      const available = isMarked(dayIndex, time);
                      return (
                        <td key={`${day}-${time}`} className="p-1 text-center">
                          {slots.includes(time) ? (
                            <button
                              type="button"
                              aria-label={`${day} ${time}`}
                              aria-pressed={available}
                              onClick={() => handleSlotToggle(dayIndex, time)}
                              className={`w-8 h-8 rounded-full border-2 transition-all duration-200 ${
                                available
                                  ? 'bg-green-700 border-green-700 text-white'
                                  : 'bg-white border-gray-300 hover:border-green-400'
                              }`}
                              title={available ? 'Disponible - Click para desactivar' : 'No disponible - Click para activar'}
                            >
                              {available ? '✓' : ''}
                            </button>
                          ) : (
                            <span className="text-gray-500 text-sm" aria-hidden="true">-</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="text-sm text-gray-500 mt-2">
          <p>• Haz clic en los círculos para marcar tu disponibilidad</p>
          <p>• Usa &quot;Seleccionar todo&quot; para activar/desactivar todos los horarios de un día</p>
        </div>
      </div>

      {/* Error feedback */}
      {vm.error && (
        <div className="rounded-lg bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700">
          {vm.error}
        </div>
      )}

      {/* Save Section */}
      <div className="flex justify-between items-center pt-6 border-t border-gray-200">
        <div className="text-sm text-gray-600">
          {getTotalAvailableSlots() > 0 ? (
            <span className="text-green-700 font-medium">
              ✓ {hoursLabel(getTotalAvailableSlots())} configuradas
            </span>
          ) : (
            <span className="text-gray-500">
              Selecciona al menos un horario disponible
            </span>
          )}
        </div>
        <button
          onClick={handleSaveSchedule}
          disabled={!trainerName || !businessHours || getTotalAvailableSlots() === 0}
          className={`px-6 py-3 rounded-lg font-semibold transition-colors ${
            trainerName && businessHours && getTotalAvailableSlots() > 0
              ? 'bg-blue-600 text-white hover:bg-blue-700'
              : 'bg-gray-300 text-gray-500 cursor-not-allowed'
          }`}
        >
          Guardar Horario
        </button>
      </div>

      {/* Save Confirmation Modal */}
      <SaveScheduleModal
        isOpen={showSaveModal}
        trainerName={trainerName}
        specialization=""
        totalSlots={getTotalAvailableSlots()}
        onConfirm={handleConfirmSave}
        onCancel={handleCancelSave}
        isSaving={isSaving}
      />

      {/* Success Modal */}
      <ScheduleSavedModal
        isOpen={showSuccessModal}
        trainerName={trainerName}
        specialization=""
        totalSlots={getTotalAvailableSlots()}
        onClose={handleCloseSuccess}
      />
    </div>
  );
});

export default TrainerScheduleComponent;
