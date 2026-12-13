'use client';

import { useEffect } from 'react';
import { observer } from 'mobx-react-lite';
import { format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import { PLAN_CATALOG, PlanType, SPECIAL_PLAN } from '@/core/types';
import type { SessionsOption } from '@/core/view-models/ProgramViewModel';
import { COMPANION_NAME_MAX } from '@/core/models/ProgramModel';
import { useProgramViewModel, useClientViewModel, useTrainerViewModel } from '@/core/providers/ViewModelProvider';
import { useAuthViewModel } from '@/core/providers/AuthProvider';

const inputClass =
  'w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500';

const PLAN_OPTIONS: { value: PlanType; label: string }[] = [
  { value: 'monthly', label: PLAN_CATALOG.monthly.label },
  { value: 'bimonthly', label: PLAN_CATALOG.bimonthly.label },
  { value: 'quarterly', label: PLAN_CATALOG.quarterly.label },
  { value: 'custom', label: SPECIAL_PLAN.label }
];

// Los planes del catálogo (y los dúo) se venden con 8, 12 o 16 sesiones; el Especial escribe el número
const SESSION_OPTIONS: { value: SessionsOption; label: string }[] = [
  { value: '8', label: '8 sesiones' },
  { value: '12', label: '12 sesiones' },
  { value: '16', label: '16 sesiones' }
];

const CreateProgramForm = observer(function CreateProgramForm() {
  const programVM = useProgramViewModel();
  const clientVM = useClientViewModel();
  const trainerVM = useTrainerViewModel();
  const authVM = useAuthViewModel();
  // AuthGuard (src/app/trainer/layout.tsx) guarantees an authenticated trainer here.
  const authUserId = authVM.currentUser!.id;
  // programs.trainer_id is a FK to public.trainers(id), not the auth user id —
  // resolve the trainer row via TrainerViewModel (same pattern as TrainerSchedule).
  // AuthGuard + the mount-time loadCurrentTrainer call guarantee it's populated.
  const trainerId = trainerVM.selectedTrainerId!;

  useEffect(() => {
    trainerVM.loadCurrentTrainer(authUserId);
  }, [trainerVM, authUserId]);

  useEffect(() => {
    programVM.setFormTrainerId(trainerId);
  }, [programVM, trainerId]);

  const { formData } = programVM;

  const isCustomPlan = formData.planType === 'custom';
  const endPreview = programVM.endDatePreview;

  const handleClientToggle = (clientId: string) => {
    const current = formData.clientIds;
    if (current.includes(clientId)) {
      programVM.setFormClientIds(current.filter(id => id !== clientId));
    } else {
      programVM.setFormClientIds([...current, clientId]);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await programVM.createProgram();
  };

  return (
    <form data-testid="create-program-form" onSubmit={handleSubmit} className="space-y-5">
      {programVM.error && (
        <div data-testid="create-program-error" className="p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
          {programVM.error}
        </div>
      )}

      {programVM.showSuccessModal && programVM.createdProgram && (
        <div data-testid="create-program-success" className="p-3 bg-green-50 border border-green-200 rounded-lg text-sm text-green-700">
          Plan <strong>{programVM.createdProgram.name}</strong> registrado. Empieza con la primera sesión que reserve el cliente.
          <button
            type="button"
            onClick={() => programVM.closeSuccessModal()}
            className="ml-2 underline"
          >
            Cerrar
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <div>
          <label htmlFor="select-plan-type" className="block text-sm font-medium text-gray-700 mb-1">
            Plan <span className="text-red-500">*</span>
          </label>
          <select
            id="select-plan-type"
            data-testid="select-plan-type"
            value={formData.planType}
            onChange={e => programVM.setFormPlanType(e.target.value as PlanType)}
            className={inputClass}
          >
            {PLAN_OPTIONS.map(o => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </div>

        {isCustomPlan ? (
          <div>
            <label htmlFor="input-total-sessions" className="block text-sm font-medium text-gray-700 mb-1">
              Número de sesiones <span className="text-red-500">*</span>
            </label>
            <input
              id="input-total-sessions"
              data-testid="input-total-sessions"
              type="number"
              min={1}
              value={formData.totalSessions || ''}
              onChange={e => programVM.setFormTotalSessions(parseInt(e.target.value, 10) || 0)}
              placeholder="Ej. 10"
              className={inputClass}
            />
          </div>
        ) : (
          <div>
            <label htmlFor="select-sessions" className="block text-sm font-medium text-gray-700 mb-1">
              Sesiones <span className="text-red-500">*</span>
            </label>
            <select
              id="select-sessions"
              data-testid="select-sessions"
              value={formData.sessionsOption}
              onChange={e => programVM.setFormSessionsOption(e.target.value as SessionsOption)}
              className={inputClass}
            >
              {SESSION_OPTIONS.map(o => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          </div>
        )}
      </div>

      <div data-testid="duo-section" className="rounded-lg border border-gray-200 px-3 py-3 space-y-3">
        <label className="flex items-center space-x-2 cursor-pointer">
          <input
            data-testid="checkbox-duo"
            type="checkbox"
            checked={formData.isDuo}
            disabled={!programVM.canBeDuo}
            onChange={e => programVM.setFormIsDuo(e.target.checked)}
            className="rounded border-gray-300 text-blue-600 focus:ring-blue-500 disabled:opacity-50"
          />
          <span className="text-sm font-medium text-gray-700">Plan dúo</span>
          {!programVM.canBeDuo && (
            <span className="text-xs text-gray-400">(solo Mensual o Trimestral)</span>
          )}
        </label>
        {formData.isDuo && (
          <>
            <p data-testid="duo-note" className="text-xs text-gray-600">
              El cliente es el representante y entrena con un acompañante. Cada cita cuenta para los dos: ocupa 2 cupos del gym y descuenta una sesión. Solo en el gym.
            </p>
            <div>
              <label htmlFor="input-companion-name" className="block text-sm font-medium text-gray-700 mb-1">
                Nombre del acompañante <span className="text-gray-400 font-normal">(opcional)</span>
              </label>
              <input
                id="input-companion-name"
                data-testid="input-companion-name"
                type="text"
                maxLength={COMPANION_NAME_MAX}
                value={formData.companionName}
                onChange={e => programVM.setFormCompanionName(e.target.value)}
                placeholder="Ej. Ana Pérez"
                className={inputClass}
              />
            </div>
          </>
        )}
      </div>

      <div>
        <label htmlFor="input-start-date" className="block text-sm font-medium text-gray-700 mb-1">
          Fecha de inicio <span className="text-gray-400 font-normal">(opcional)</span>
        </label>
        <input
          id="input-start-date"
          data-testid="input-start-date"
          type="date"
          value={formData.startDate}
          onChange={e => programVM.setFormStartDate(e.target.value)}
          aria-describedby="start-date-hint"
          className={inputClass}
        />
        <p id="start-date-hint" data-testid="start-date-hint" className="mt-1 text-xs text-gray-500">
          Vacía: empieza con la primera reserva del cliente.
        </p>
      </div>

      <div data-testid="plan-dates-info" className="rounded-lg border border-blue-100 bg-blue-50 px-3 py-2 text-sm text-blue-800 space-y-1">
        {programVM.hasManualStart ? (
          <p data-testid="plan-start-note">
            El plan empieza el {format(parseISO(formData.startDate), 'd MMM yyyy', { locale: es })} y vence el{' '}
            {format(endPreview, 'd MMM yyyy', { locale: es })}.
          </p>
        ) : (
          <>
            <p data-testid="plan-start-note">
              El plan empieza con la primera sesión que reserve el cliente.
            </p>
            {endPreview && (
              <p data-testid="plan-end-preview">
                Si la primera sesión fuera hoy, vencería el {format(endPreview, 'd MMM yyyy', { locale: es })}.
              </p>
            )}
          </>
        )}
      </div>

      <div>
        <label htmlFor="input-program-name" className="block text-sm font-medium text-gray-700 mb-1">
          Nombre del plan <span className="text-gray-400 font-normal">(opcional)</span>
        </label>
        <input
          id="input-program-name"
          data-testid="input-program-name"
          type="text"
          value={formData.name}
          onChange={e => programVM.setFormName(e.target.value)}
          placeholder={programVM.suggestedName}
          className={inputClass}
        />
      </div>

      <div>
        <label htmlFor="input-description" className="block text-sm font-medium text-gray-700 mb-1">
          Descripción <span className="text-gray-400 font-normal">(opcional)</span>
        </label>
        <textarea
          id="input-description"
          data-testid="input-description"
          value={formData.description}
          onChange={e => programVM.setFormDescription(e.target.value)}
          placeholder="Objetivos y detalles del plan..."
          rows={3}
          className={`${inputClass} resize-none`}
        />
      </div>

      <div>
        <label data-testid="clients-label" className="block text-sm font-medium text-gray-700 mb-2">
          {formData.isDuo ? 'Cliente representante' : 'Cliente(s)'} <span className="text-red-500">*</span>
        </label>
        {clientVM.error && (
          <div data-testid="client-list-error" className="mb-2 p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
            {clientVM.error}
          </div>
        )}
        <div data-testid="clients-checkbox-container" className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-48 overflow-y-auto border border-gray-200 rounded-lg p-3">
          {clientVM.isLoading ? (
            <p data-testid="clients-loading" className="text-sm text-gray-400 col-span-full">Cargando clientes...</p>
          ) : (
            <>
              {clientVM.clients.filter(c => c.status === 'active').map(client => (
                <label
                  key={client.id}
                  className="flex items-center space-x-2 cursor-pointer"
                >
                  <input
                    data-testid={`client-checkbox-${client.id}`}
                    type="checkbox"
                    checked={formData.clientIds.includes(client.id)}
                    onChange={() => handleClientToggle(client.id)}
                    className="rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                  />
                  <span className="text-sm text-gray-700 truncate">{client.name}</span>
                </label>
              ))}
              {clientVM.clients.filter(c => c.status === 'active').length === 0 && !clientVM.error && (
                <p data-testid="clients-empty" className="text-sm text-gray-600 col-span-full">
                  Aún no hay clientes para elegir. Un cliente aparece aquí después de entrar una vez a la app con su correo.
                </p>
              )}
            </>
          )}
        </div>
      </div>

      <div className="flex justify-end space-x-3 pt-2">
        <button
          data-testid="btn-clear-form"
          type="button"
          onClick={() => {
            programVM.resetForm();
            programVM.setFormTrainerId(trainerId);
            programVM.clearError();
          }}
          className="px-4 py-2 border border-gray-300 rounded-lg text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors"
        >
          Limpiar
        </button>
        <button
          data-testid="btn-submit-program"
          type="submit"
          disabled={programVM.isLoading || !programVM.canCreateProgram}
          className="px-6 py-2 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
        >
          {programVM.isLoading ? 'Guardando...' : 'Registrar plan'}
        </button>
      </div>
    </form>
  );
});

export default CreateProgramForm;
