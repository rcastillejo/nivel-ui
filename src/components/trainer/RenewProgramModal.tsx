'use client';

import { useState } from 'react';
import { observer } from 'mobx-react-lite';
import { useProgramViewModel, useClientViewModel } from '@/core/providers/ViewModelProvider';
import { PLAN_CATALOG, PlanType, Program } from '@/core/types';
import type { SessionsOption } from '@/core/view-models/ProgramViewModel';

interface RenewProgramModalProps {
  program: Program;
  onClose: () => void;
  onSuccess: () => void;
}

const inputClass =
  'w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500';

// Mismos desplegables que CreateProgramForm
const PLAN_OPTIONS: { value: PlanType; label: string }[] = [
  { value: 'monthly', label: PLAN_CATALOG.monthly.label },
  { value: 'bimonthly', label: PLAN_CATALOG.bimonthly.label },
  { value: 'quarterly', label: PLAN_CATALOG.quarterly.label },
  { value: 'custom', label: 'Otro' }
];

const SESSION_OPTIONS: { value: SessionsOption; label: string }[] = [
  { value: '8', label: '8 sesiones' },
  { value: '12', label: '12 sesiones' },
  { value: '16', label: '16 sesiones' },
  { value: 'other', label: 'Otro' }
];

function sessionsOptionFor(total: number): SessionsOption {
  return ['8', '12', '16'].includes(String(total)) ? (String(total) as SessionsOption) : 'other';
}

/** Registra el siguiente plan del cliente; queda pendiente y empieza cuando termine el actual. */
const RenewProgramModal = observer(function RenewProgramModal({
  program,
  onClose,
  onSuccess
}: RenewProgramModalProps) {
  const programVM = useProgramViewModel();
  const clientVM = useClientViewModel();
  const [planType, setPlanType] = useState<PlanType>(program.planType ?? 'monthly');
  const [sessionsOption, setSessionsOption] = useState<SessionsOption>(sessionsOptionFor(program.totalSessions));
  const [customSessions, setCustomSessions] = useState(program.totalSessions);
  const [durationDays, setDurationDays] = useState(
    program.planType === 'custom' ? program.durationDays ?? 0 : 0
  );

  const clientNames = clientVM.getClientNames(program.clientIds);
  const isCustomPlan = planType === 'custom';
  const totalSessions = sessionsOption === 'other' ? customSessions : parseInt(sessionsOption, 10);
  const isValid =
    Number.isInteger(totalSessions) && totalSessions > 0 &&
    (!isCustomPlan || (Number.isInteger(durationDays) && durationDays > 0));

  const handleRenew = async () => {
    const success = await programVM.renewProgram(program.id, {
      planType,
      totalSessions,
      durationDays: isCustomPlan ? durationDays : null
    });
    if (success) {
      onSuccess();
    }
  };

  return (
    <div data-testid="renew-modal" className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
      <div className="bg-white rounded-xl shadow-xl p-6 w-full max-w-md mx-4">
        <div className="flex justify-between items-center mb-4">
          <h3 className="text-lg font-semibold text-gray-900">Registrar siguiente plan</h3>
          <button
            data-testid="renew-modal-close-x"
            onClick={onClose}
            aria-label="Cerrar"
            className="text-gray-400 hover:text-gray-600 text-xl font-bold"
          >
            ×
          </button>
        </div>

        <div className="mb-4 p-3 bg-gray-50 rounded-lg">
          <p data-testid="renew-modal-program-name" className="text-sm font-medium text-gray-700">{program.name}</p>
          <p data-testid="renew-modal-clients" className="text-sm text-gray-500 mt-1">Cliente(s): {clientNames}</p>
          <p data-testid="renew-modal-sessions-used" className="text-sm text-gray-500">
            Sesiones usadas: {program.usedSessions} / {program.totalSessions}
          </p>
        </div>

        {programVM.error && (
          <div data-testid="renew-modal-error" className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
            {programVM.error}
          </div>
        )}

        <div className="space-y-4 mb-4">
          <div>
            <label htmlFor="renew-select-plan-type" className="block text-sm font-medium text-gray-700 mb-1">Plan</label>
            <select
              id="renew-select-plan-type"
              data-testid="renew-select-plan-type"
              value={planType}
              onChange={e => setPlanType(e.target.value as PlanType)}
              className={inputClass}
            >
              {PLAN_OPTIONS.map(o => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          </div>

          {isCustomPlan && (
            <div>
              <label htmlFor="renew-input-duration-days" className="block text-sm font-medium text-gray-700 mb-1">
                Duración en días
              </label>
              <input
                id="renew-input-duration-days"
                data-testid="renew-input-duration-days"
                type="number"
                min={1}
                value={durationDays || ''}
                onChange={e => setDurationDays(parseInt(e.target.value, 10) || 0)}
                placeholder="Ej. 45"
                className={inputClass}
              />
            </div>
          )}

          <div>
            <label htmlFor="renew-select-sessions" className="block text-sm font-medium text-gray-700 mb-1">Sesiones</label>
            <select
              id="renew-select-sessions"
              data-testid="renew-select-sessions"
              value={sessionsOption}
              onChange={e => setSessionsOption(e.target.value as SessionsOption)}
              className={inputClass}
            >
              {SESSION_OPTIONS.map(o => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          </div>

          {sessionsOption === 'other' && (
            <div>
              <label htmlFor="renew-input-total-sessions" className="block text-sm font-medium text-gray-700 mb-1">
                Número de sesiones
              </label>
              <input
                id="renew-input-total-sessions"
                data-testid="renew-input-total-sessions"
                type="number"
                min={1}
                value={customSessions || ''}
                onChange={e => setCustomSessions(parseInt(e.target.value, 10) || 0)}
                className={inputClass}
              />
            </div>
          )}
        </div>

        <p data-testid="renew-modal-start-note" className="mb-6 rounded-lg border border-blue-100 bg-blue-50 px-3 py-2 text-sm text-blue-800">
          El siguiente plan empieza cuando termine el actual, con la primera sesión que reserve el cliente después.
        </p>

        <div className="flex space-x-3">
          <button
            data-testid="renew-modal-cancel"
            onClick={onClose}
            className="flex-1 px-4 py-2 border border-gray-300 rounded-lg text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors"
          >
            Cancelar
          </button>
          <button
            data-testid="renew-modal-submit"
            onClick={handleRenew}
            disabled={programVM.isLoading || !isValid}
            className="flex-1 px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
          >
            {programVM.isLoading ? 'Registrando...' : 'Registrar'}
          </button>
        </div>
      </div>
    </div>
  );
});

export default RenewProgramModal;
