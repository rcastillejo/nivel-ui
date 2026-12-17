'use client';

import { useEffect, useState } from 'react';
import { observer } from 'mobx-react-lite';
import { useNotificationsViewModel } from '@/core/providers/ViewModelProvider';
import { buttonBase } from '@/components/ui/buttonStyles';

/**
 * Ayuda, error o estado de los avisos: ocupa su propia fila debajo de los botones de la cuenta,
 * para que «Cerrar sesión» no cambie de lugar cuando aparece el texto.
 */
const NOTE_CLASS = 'basis-full order-last text-xs sm:text-right';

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
      <p data-testid="notifications-status" className={`${NOTE_CLASS} text-gray-500`}>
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
    <>
      <button
        type="button"
        onClick={onClick}
        disabled={vm.isBusy}
        aria-pressed={isOn}
        data-testid="notifications-toggle"
        className={`${buttonBase} flex-1 sm:flex-none focus-visible:ring-blue-500 ${
          isOn
            ? 'bg-green-50 text-green-800 border border-green-300 hover:bg-green-100'
            : 'bg-white text-blue-700 border border-blue-300 hover:bg-blue-50'
        }`}
      >
        {isOn ? 'Avisos activados' : 'Activar avisos'}
      </button>
      {showInstallHelp && vm.status === 'needs-install' && (
        <p data-testid="notifications-install-help" className={`${NOTE_CLASS} text-gray-600`}>
          Para recibir avisos en iPhone, toca Compartir y luego Agregar a inicio. Abre Nivel desde ese ícono y
          vuelve a tocar Activar avisos.
        </p>
      )}
      {vm.error && (
        <p role="alert" className={`${NOTE_CLASS} text-red-700`}>
          {vm.error}
        </p>
      )}
    </>
  );
});
