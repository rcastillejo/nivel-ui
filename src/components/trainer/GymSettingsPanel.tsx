'use client';

import { useEffect, useId } from 'react';
import { observer } from 'mobx-react-lite';
import { useGymSettingsViewModel } from '@/core/providers/ViewModelProvider';
import { buttonPrimary, buttonSecondary } from '@/components/ui/buttonStyles';

/**
 * Ajustes de reservas del administrador (planes hito 12): exigir o no un plan vigente
 * para reservar y mover citas. Siempre se confirma antes de guardar.
 */
const GymSettingsPanel = observer(function GymSettingsPanel() {
  const vm = useGymSettingsViewModel();
  const titleId = useId();
  const dialogTitleId = useId();

  useEffect(() => {
    vm.load();
    vm.loadOnboardingGuide();
  }, [vm]);

  const on = vm.requirePlan === true;
  const guideOn = vm.onboardingGuideEnabled === true;
  const guideId = useId();

  return (
    <section aria-labelledby={titleId} className="max-w-2xl space-y-4">
      <h3 id={titleId} className="text-lg font-semibold text-gray-900">
        Reservas
      </h3>

      {vm.isLoading && vm.requirePlan === null && <p className="text-sm text-gray-500">Cargando ajustes…</p>}

      {vm.error && (
        <div role="alert" className="bg-red-50 border border-red-200 rounded-md p-3">
          <p className="text-sm text-red-800">{vm.error}</p>
        </div>
      )}

      {vm.requirePlan !== null && (
        <div className="flex items-start justify-between gap-4 rounded-lg border border-gray-200 p-4">
          <div className="min-w-0">
            <p className="font-medium text-gray-900">Exigir plan para reservar</p>
            <p className="mt-1 text-sm text-gray-600">
              {on
                ? 'Encendido: para reservar o mover una cita, el cliente necesita un plan vigente con sesiones.'
                : 'Apagado: cualquier cliente puede reservar, tenga o no un plan.'}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={on}
            aria-label="Exigir plan para reservar"
            data-testid="switch-require-plan"
            disabled={vm.isSaving || vm.pending !== null}
            onClick={() => vm.askToChange()}
            className={`relative inline-flex h-7 w-12 flex-shrink-0 items-center rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 disabled:opacity-60 ${
              on ? 'bg-blue-600' : 'bg-gray-300'
            }`}
          >
            <span
              aria-hidden="true"
              className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${
                on ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>
      )}

      {vm.pending !== null && (
        <div
          role="alertdialog"
          aria-labelledby={dialogTitleId}
          className="rounded-lg border border-amber-300 bg-amber-50 p-4 space-y-3"
        >
          <p id={dialogTitleId} className="font-medium text-gray-900">
            {vm.pending ? '¿Exigir plan para reservar?' : '¿Dejar de exigir plan?'}
          </p>
          <p className="text-sm text-gray-700">
            {vm.pending
              ? 'Los clientes sin un plan vigente con sesiones no podrán reservar ni mover citas. Revisa antes la lista «Clientes sin plan en curso» en Planes.'
              : 'Cualquier cliente podrá reservar, tenga o no un plan.'}
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              data-testid="confirm-require-plan"
              disabled={vm.isSaving}
              onClick={() => vm.confirm()}
              className={buttonPrimary}
            >
              {vm.isSaving ? 'Guardando…' : vm.pending ? 'Sí, exigir plan' : 'Sí, dejar de exigir'}
            </button>
            <button
              type="button"
              disabled={vm.isSaving}
              onClick={() => vm.cancel()}
              className={buttonSecondary}
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      {vm.onboardingGuideEnabled !== null && (
        <div className="flex items-start justify-between gap-4 rounded-lg border border-gray-200 p-4">
          <div className="min-w-0">
            <p id={guideId} className="font-medium text-gray-900">
              Guía de primeros pasos
            </p>
            <p className="mt-1 text-sm text-gray-600">
              {guideOn
                ? 'Encendida: clientes y entrenadores ven la guía de primeros pasos en su pantalla.'
                : 'Apagada: nadie ve la guía de primeros pasos. Enciéndela para que tus clientes y entrenadores la vean.'}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={guideOn}
            aria-labelledby={guideId}
            data-testid="switch-onboarding-guide"
            disabled={vm.isSavingGuide}
            onClick={() => vm.setOnboardingGuide(!guideOn)}
            className={`relative inline-flex h-7 w-12 flex-shrink-0 items-center rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 disabled:opacity-60 ${
              guideOn ? 'bg-blue-600' : 'bg-gray-300'
            }`}
          >
            <span
              aria-hidden="true"
              className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${
                guideOn ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>
      )}

      {vm.guideSaveError && (
        <div role="alert" className="bg-red-50 border border-red-200 rounded-md p-3">
          <p className="text-sm text-red-800">{vm.guideSaveError}</p>
        </div>
      )}

      {vm.saveError && (
        <div role="alert" className="bg-red-50 border border-red-200 rounded-md p-3">
          <p className="text-sm text-red-800">{vm.saveError}</p>
        </div>
      )}

      {vm.savedMessage && (
        <p role="status" className="text-sm text-green-700">
          {vm.savedMessage}
        </p>
      )}
    </section>
  );
});

export default GymSettingsPanel;
