'use client';

import { useEffect, useState } from 'react';
import { observer } from 'mobx-react-lite';
import { useNotificationsViewModel } from '@/core/providers/ViewModelProvider';

/**
 * Botón de la cabecera para activar o apagar los avisos en este celular.
 * En iPhone con la app abierta en Safari explica cómo agregarla a la pantalla de inicio.
 */
export const NotificationsToggle = observer(function NotificationsToggle() {
  const vm = useNotificationsViewModel();
  const [showInstallHelp, setShowInstallHelp] = useState(false);

  useEffect(() => {
    vm.load();
  }, [vm]);

  if (vm.status === 'hidden') return null;

  if (vm.status === 'blocked' || vm.status === 'unsupported') {
    return (
      <p data-testid="notifications-status" className="text-xs text-gray-500 max-w-xs sm:text-right">
        {vm.status === 'blocked'
          ? 'Avisos bloqueados: actívalos en los ajustes del navegador'
          : 'Este navegador no recibe avisos'}
      </p>
    );
  }

  const isOn = vm.status === 'on';
  const onClick = () => {
    if (vm.status === 'needs-install') setShowInstallHelp(true);
    else if (isOn) vm.disable();
    else vm.enable();
  };

  return (
    <div className="flex flex-col items-start sm:items-end gap-1 max-w-xs">
      <button
        type="button"
        onClick={onClick}
        disabled={vm.isBusy}
        aria-pressed={isOn}
        data-testid="notifications-toggle"
        className={`px-3 py-2 rounded-lg text-sm font-medium transition-colors disabled:opacity-60 ${
          isOn
            ? 'bg-green-50 text-green-800 border border-green-300 hover:bg-green-100'
            : 'bg-white text-blue-700 border border-blue-300 hover:bg-blue-50'
        }`}
      >
        {isOn ? 'Avisos activados' : 'Activar avisos'}
      </button>
      {showInstallHelp && vm.status === 'needs-install' && (
        <p data-testid="notifications-install-help" className="text-xs text-gray-600 sm:text-right">
          Para recibir avisos en iPhone, toca Compartir y luego Agregar a inicio. Abre Nivel desde ese ícono y
          vuelve a tocar Activar avisos.
        </p>
      )}
      {vm.error && (
        <p role="alert" className="text-xs text-red-700 sm:text-right">
          {vm.error}
        </p>
      )}
    </div>
  );
});
