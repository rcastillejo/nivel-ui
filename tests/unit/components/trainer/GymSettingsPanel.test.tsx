import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/core/providers/ViewModelProvider', () => ({
  useGymSettingsViewModel: vi.fn(),
}));

import { useGymSettingsViewModel } from '@/core/providers/ViewModelProvider';
import GymSettingsPanel from '@/components/trainer/GymSettingsPanel';

// Exigir plan para reservar desde la app (planes hito 12, PR B)

type VMState = Partial<{
  requirePlan: boolean | null;
  isLoading: boolean;
  error: string | null;
  pending: boolean | null;
  isSaving: boolean;
  saveError: string | null;
  savedMessage: string | null;
  onboardingGuideEnabled: boolean | null;
  isSavingGuide: boolean;
  guideSaveError: string | null;
}>;

function setup(state: VMState) {
  const vm = {
    requirePlan: false,
    isLoading: false,
    error: null,
    pending: null,
    isSaving: false,
    saveError: null,
    savedMessage: null,
    onboardingGuideEnabled: false,
    isSavingGuide: false,
    guideSaveError: null,
    loadOnboardingGuide: vi.fn().mockResolvedValue(undefined),
    setOnboardingGuide: vi.fn().mockResolvedValue(undefined),
    load: vi.fn().mockResolvedValue(undefined),
    askToChange: vi.fn(),
    cancel: vi.fn(),
    confirm: vi.fn().mockResolvedValue(undefined),
    ...state,
  };
  vi.mocked(useGymSettingsViewModel).mockReturnValue(vm as unknown as ReturnType<typeof useGymSettingsViewModel>);
  return vm;
}

describe('GymSettingsPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('carga el ajuste al abrirse', () => {
    const vm = setup({});
    render(<GymSettingsPanel />);
    expect(vm.load).toHaveBeenCalledTimes(1);
  });

  it('muestra el interruptor apagado con su explicación', () => {
    setup({ requirePlan: false });
    render(<GymSettingsPanel />);

    const toggle = screen.getByRole('switch', { name: 'Exigir plan para reservar' });
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByText('Apagado: cualquier cliente puede reservar, tenga o no un plan.')).toBeInTheDocument();
  });

  it('muestra el interruptor encendido', () => {
    setup({ requirePlan: true });
    render(<GymSettingsPanel />);

    expect(screen.getByRole('switch', { name: 'Exigir plan para reservar' })).toHaveAttribute('aria-checked', 'true');
    expect(
      screen.getByText('Encendido: para reservar o mover una cita, el cliente necesita un plan vigente con sesiones.'),
    ).toBeInTheDocument();
  });

  it('al tocar el interruptor pide confirmar', () => {
    const vm = setup({ requirePlan: false });
    render(<GymSettingsPanel />);

    fireEvent.click(screen.getByRole('switch', { name: 'Exigir plan para reservar' }));

    expect(vm.askToChange).toHaveBeenCalledTimes(1);
  });

  it('antes de encender avisa a quién afecta y deja confirmar o cancelar', () => {
    const vm = setup({ requirePlan: false, pending: true });
    render(<GymSettingsPanel />);

    expect(screen.getByRole('alertdialog', { name: '¿Exigir plan para reservar?' })).toBeInTheDocument();
    expect(
      screen.getByText(
        'Los clientes sin un plan vigente con sesiones no podrán reservar ni mover citas. Revisa antes la lista «Clientes sin plan en curso» en Planes.',
      ),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Sí, exigir plan' }));
    expect(vm.confirm).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(vm.cancel).toHaveBeenCalledTimes(1);
  });

  it('antes de apagar explica el efecto', () => {
    setup({ requirePlan: true, pending: false });
    render(<GymSettingsPanel />);

    expect(screen.getByRole('alertdialog', { name: '¿Dejar de exigir plan?' })).toBeInTheDocument();
    expect(screen.getByText('Cualquier cliente podrá reservar, tenga o no un plan.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sí, dejar de exigir' })).toBeInTheDocument();
  });

  it('mientras guarda no deja confirmar dos veces', () => {
    setup({ requirePlan: false, pending: true, isSaving: true });
    render(<GymSettingsPanel />);

    expect(screen.getByRole('button', { name: 'Guardando…' })).toBeDisabled();
  });

  it('muestra el resultado y los errores', () => {
    setup({ requirePlan: true, savedMessage: 'Listo: desde la próxima reserva se exige un plan vigente.', saveError: 'Solo un administrador del gimnasio puede cambiar este ajuste' });
    render(<GymSettingsPanel />);

    expect(screen.getByRole('status')).toHaveTextContent('Listo: desde la próxima reserva se exige un plan vigente.');
    expect(screen.getByRole('alert')).toHaveTextContent('Solo un administrador del gimnasio puede cambiar este ajuste');
  });

  it('si no pudo leer el ajuste no muestra el interruptor', () => {
    setup({ requirePlan: null, onboardingGuideEnabled: null, error: 'No se pudo leer los ajustes del gimnasio: timeout' });
    render(<GymSettingsPanel />);

    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.getByRole('alert')).toHaveTextContent('No se pudo leer los ajustes del gimnasio: timeout');
  });

  describe('guía de primeros pasos', () => {
    it('carga el ajuste de la guía al abrirse', () => {
      const vm = setup({});
      render(<GymSettingsPanel />);
      expect(vm.loadOnboardingGuide).toHaveBeenCalledTimes(1);
    });

    it('la guía se muestra apagada por defecto', () => {
      setup({ onboardingGuideEnabled: false });
      render(<GymSettingsPanel />);

      const toggle = screen.getByRole('switch', { name: 'Guía de primeros pasos' });
      expect(toggle).toHaveAttribute('aria-checked', 'false');
    });

    it('el administrador la enciende con un toque', () => {
      const vm = setup({ onboardingGuideEnabled: false });
      render(<GymSettingsPanel />);

      fireEvent.click(screen.getByTestId('switch-onboarding-guide'));

      expect(vm.setOnboardingGuide).toHaveBeenCalledWith(true);
    });

    it('si está encendida, el toque la apaga', () => {
      const vm = setup({ onboardingGuideEnabled: true });
      render(<GymSettingsPanel />);

      fireEvent.click(screen.getByTestId('switch-onboarding-guide'));

      expect(vm.setOnboardingGuide).toHaveBeenCalledWith(false);
    });

    it('sin poder leer el ajuste no ofrece el interruptor', () => {
      setup({ onboardingGuideEnabled: null });
      render(<GymSettingsPanel />);

      expect(screen.queryByTestId('switch-onboarding-guide')).not.toBeInTheDocument();
    });

    it('muestra el error si no pudo guardar', () => {
      setup({ guideSaveError: 'Solo un administrador del gimnasio puede cambiar este ajuste' });
      render(<GymSettingsPanel />);

      expect(screen.getByRole('alert')).toHaveTextContent('Solo un administrador');
    });
  });
});
