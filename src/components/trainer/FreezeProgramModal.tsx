'use client';

import { useEffect, useState } from 'react';
import { observer } from 'mobx-react-lite';
import { addDays, differenceInCalendarDays, format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import { useProgramViewModel, useClientViewModel } from '@/core/providers/ViewModelProvider';
import { Program } from '@/core/types';
import { MAX_EXTENSION_NOTE, validExtensionNote } from '@/core/utils/planEligibility';

interface FreezeProgramModalProps {
  program: Program;
  onClose: () => void;
  /** Recibe cuántas citas del periodo se cancelaron. */
  onSuccess: (cancelled: number) => void;
}

const inputClass =
  'w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500';

const DATE_PATTERN = 'd MMM yyyy';
const formatDay = (date: Date) => format(date, DATE_PATTERN, { locale: es });

const dayWord = (n: number) => (n === 1 ? 'día' : 'días');

function bookingsNote(count: number): string {
  return count === 1
    ? 'Se cancelará 1 cita de esos días y su sesión vuelve al plan.'
    : `Se cancelarán ${count} citas de esos días y sus sesiones vuelven al plan.`;
}

/**
 * Congela un plan vigente o congelado: pausa sus días y corre el fin del plan. Si los días pasan
 * de los incluidos que quedan, el entrenador aprueba la extensión con una nota corta (hito 11).
 */
const FreezeProgramModal = observer(function FreezeProgramModal({
  program,
  onClose,
  onSuccess
}: FreezeProgramModalProps) {
  const programVM = useProgramViewModel();
  const clientVM = useClientViewModel();
  const today = programVM.today;
  const daysLeft = programVM.freezeDaysLeft(program);
  const [start, setStart] = useState(today);
  const [days, setDays] = useState(Math.max(daysLeft, 1));
  const [approved, setApproved] = useState(false);
  const [note, setNote] = useState('');
  const [bookingsInRange, setBookingsInRange] = useState(0);

  const lastDay = program.endDate ? format(program.endDate, 'yyyy-MM-dd') : null;
  const periodValid =
    Number.isInteger(days) && days >= 1 &&
    start !== '' && start >= today && (lastDay === null || start <= lastDay);
  const extraDays = Math.max(0, days - daysLeft);
  const isValid = periodValid && (extraDays === 0 || (approved && validExtensionNote(note)));
  const endDay = periodValid ? format(addDays(parseISO(start), days - 1), 'yyyy-MM-dd') : '';

  const handleEndChange = (value: string) => {
    if (!value || !start) return;
    setDays(differenceInCalendarDays(parseISO(value), parseISO(start)) + 1);
  };

  useEffect(() => {
    if (!periodValid) {
      setBookingsInRange(0);
      return;
    }
    let current = true;
    programVM.countBookingsInRange(program.id, start, days).then(count => {
      if (current) setBookingsInRange(count);
    });
    return () => {
      current = false;
    };
  }, [programVM, program.id, start, days, periodValid]);

  const handleFreeze = async () => {
    const cancelled = extraDays > 0
      ? await programVM.freezeProgram(program.id, start, days, { note: note.trim() })
      : await programVM.freezeProgram(program.id, start, days);
    if (cancelled !== null) {
      onSuccess(cancelled);
    }
  };

  return (
    <div data-testid="freeze-modal" className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
      <div className="bg-white rounded-xl shadow-xl p-6 w-full max-w-md mx-4">
        <div className="flex justify-between items-center mb-4">
          <h3 className="text-lg font-semibold text-gray-900">Congelar plan</h3>
          <button
            data-testid="freeze-modal-close-x"
            onClick={onClose}
            aria-label="Cerrar"
            className="text-gray-400 hover:text-gray-600 text-xl font-bold"
          >
            ×
          </button>
        </div>

        <div className="mb-4 p-3 bg-gray-50 rounded-lg">
          <p className="text-sm font-medium text-gray-700">{program.name}</p>
          <p className="text-sm text-gray-500 mt-1">Cliente(s): {clientVM.getClientNames(program.clientIds)}</p>
          <p data-testid="freeze-modal-days-left" className="text-sm text-gray-500">
            {daysLeft === 0
              ? 'No le quedan días incluidos de congelamiento. Puedes aprobar una extensión.'
              : `Le quedan ${daysLeft} ${dayWord(daysLeft)} de congelamiento.`}
          </p>
        </div>

        {programVM.error && (
          <div data-testid="freeze-modal-error" className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
            {programVM.error}
          </div>
        )}

        <div className="space-y-4 mb-4">
          <div>
            <label htmlFor="freeze-input-start" className="block text-sm font-medium text-gray-700 mb-1">Desde</label>
            <input
              id="freeze-input-start"
              data-testid="freeze-input-start"
              type="date"
              min={today}
              max={lastDay ?? undefined}
              value={start}
              onChange={e => setStart(e.target.value)}
              className={inputClass}
            />
          </div>
          <div>
            <label htmlFor="freeze-input-days" className="block text-sm font-medium text-gray-700 mb-1">Días</label>
            <input
              id="freeze-input-days"
              data-testid="freeze-input-days"
              type="number"
              min={1}
              value={days || ''}
              onChange={e => setDays(parseInt(e.target.value, 10) || 0)}
              className={inputClass}
            />
          </div>
          <div>
            <label htmlFor="freeze-input-end" className="block text-sm font-medium text-gray-700 mb-1">Hasta</label>
            <input
              id="freeze-input-end"
              data-testid="freeze-input-end"
              type="date"
              min={start || today}
              value={endDay}
              onChange={e => handleEndChange(e.target.value)}
              className={inputClass}
            />
          </div>
        </div>

        {extraDays > 0 && (
          <div data-testid="freeze-extension" className="mb-4 p-3 bg-amber-50 border border-amber-200 rounded-lg space-y-2 text-sm">
            <p className="text-amber-900">
              {extraDays} {extraDays === 1 ? 'día pasa' : 'días pasan'} de los incluidos. Solo se congelan si apruebas la extensión.
            </p>
            <label className="flex items-start gap-2 text-gray-800">
              <input
                data-testid="freeze-extension-approve"
                type="checkbox"
                checked={approved}
                onChange={e => setApproved(e.target.checked)}
                className="mt-0.5"
              />
              <span>Apruebo la extensión de {extraDays} {dayWord(extraDays)}</span>
            </label>
            <div>
              <label htmlFor="freeze-input-note" className="block font-medium text-gray-700 mb-1">Nota</label>
              <textarea
                id="freeze-input-note"
                data-testid="freeze-input-note"
                rows={2}
                maxLength={MAX_EXTENSION_NOTE}
                value={note}
                onChange={e => setNote(e.target.value)}
                aria-describedby="freeze-note-hint"
                className={inputClass}
              />
              <p id="freeze-note-hint" data-testid="freeze-note-hint" className="text-xs text-gray-500 mt-1">
                Un motivo corto, sin detalles médicos. El cliente no ve esta nota.
              </p>
            </div>
          </div>
        )}

        {periodValid && (
          <div className="mb-4 space-y-2 text-sm">
            <p data-testid="freeze-modal-period" className="text-gray-700">
              Congelado del {formatDay(parseISO(start))} al {formatDay(addDays(parseISO(start), days - 1))}.
            </p>
            {program.endDate && (
              <p data-testid="freeze-modal-new-end" className="text-gray-700">
                El plan terminará el {formatDay(addDays(program.endDate, days))}.
              </p>
            )}
            {bookingsInRange > 0 && (
              <p data-testid="freeze-modal-bookings" className="text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                {bookingsNote(bookingsInRange)}
              </p>
            )}
          </div>
        )}

        <div className="flex space-x-3">
          <button
            data-testid="freeze-modal-cancel"
            onClick={onClose}
            className="flex-1 px-4 py-2 border border-gray-300 rounded-lg text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors"
          >
            Cancelar
          </button>
          <button
            data-testid="freeze-modal-submit"
            onClick={handleFreeze}
            disabled={programVM.isLoading || !isValid}
            className="flex-1 px-4 py-2 bg-sky-600 text-white rounded-lg text-sm font-medium hover:bg-sky-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
          >
            {programVM.isLoading ? 'Congelando...' : 'Congelar'}
          </button>
        </div>
      </div>
    </div>
  );
});

export default FreezeProgramModal;
