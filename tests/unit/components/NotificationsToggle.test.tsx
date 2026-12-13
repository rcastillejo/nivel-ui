import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { PushStatus } from '@/core/types';

vi.mock('@/core/providers/ViewModelProvider', () => ({
  useNotificationsViewModel: vi.fn(),
}));

import { useNotificationsViewModel } from '@/core/providers/ViewModelProvider';
import { NotificationsToggle } from '@/components/NotificationsToggle';
import type { NotificationsViewModel } from '@/core/view-models/NotificationsViewModel';

function mockVm(status: PushStatus, extra: Partial<{ isBusy: boolean; error: string | null }> = {}) {
  const vm = {
    status,
    isBusy: extra.isBusy ?? false,
    error: extra.error ?? null,
    load: vi.fn(async () => {}),
    enable: vi.fn(async () => {}),
    disable: vi.fn(async () => {}),
  };
  vi.mocked(useNotificationsViewModel).mockReturnValue(vm as unknown as NotificationsViewModel);
  return vm;
}

describe('NotificationsToggle', () => {
  beforeEach(() => vi.clearAllMocks());

  it('revisa el estado del celular al mostrarse', () => {
    const vm = mockVm('off');
    render(<NotificationsToggle />);
    expect(vm.load).toHaveBeenCalled();
  });

  it('no muestra nada si la app no tiene avisos', () => {
    mockVm('hidden');
    const { container } = render(<NotificationsToggle />);
    expect(container).toBeEmptyDOMElement();
  });

  it('activa los avisos al tocar el botón', async () => {
    const vm = mockVm('off');
    render(<NotificationsToggle />);

    const button = screen.getByRole('button', { name: 'Activar avisos' });
    expect(button).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(button);

    expect(vm.enable).toHaveBeenCalled();
  });

  it('apaga los avisos si ya estaban activados', async () => {
    const vm = mockVm('on');
    render(<NotificationsToggle />);

    const button = screen.getByRole('button', { name: 'Avisos activados' });
    expect(button).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(button);

    expect(vm.disable).toHaveBeenCalled();
  });

  it('deshabilita el botón mientras trabaja', () => {
    mockVm('off', { isBusy: true });
    render(<NotificationsToggle />);
    expect(screen.getByRole('button', { name: 'Activar avisos' })).toBeDisabled();
  });

  it('muestra el error', () => {
    mockVm('off', { error: 'No se pudieron activar los avisos. Inténtalo de nuevo.' });
    render(<NotificationsToggle />);
    expect(screen.getByRole('alert')).toHaveTextContent('No se pudieron activar los avisos. Inténtalo de nuevo.');
  });

  it('en iPhone explica cómo agregar la app a la pantalla de inicio', async () => {
    mockVm('needs-install');
    render(<NotificationsToggle />);

    await userEvent.click(screen.getByRole('button', { name: 'Activar avisos' }));

    const help = screen.getByTestId('notifications-install-help');
    expect(help).toHaveTextContent('Compartir');
    expect(help).toHaveTextContent('Agregar a inicio');
  });

  it('explica cómo desbloquear si el permiso fue negado', () => {
    mockVm('blocked');
    render(<NotificationsToggle />);
    expect(screen.getByTestId('notifications-status')).toHaveTextContent(
      'Avisos bloqueados: actívalos en los ajustes del navegador',
    );
  });

  it('avisa si el navegador no recibe avisos', () => {
    mockVm('unsupported');
    render(<NotificationsToggle />);
    expect(screen.getByTestId('notifications-status')).toHaveTextContent('Este navegador no recibe avisos');
  });
});
