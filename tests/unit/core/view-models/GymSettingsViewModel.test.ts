import { describe, it, expect, vi, beforeEach } from 'vitest';
import { GymSettingsViewModel } from '@/core/view-models/GymSettingsViewModel';
import { GymSettingsModel } from '@/core/models/GymSettingsModel';
import { GymSettingsSaveError } from '@/core/types/errors';

// Exigir plan para reservar desde la app (planes hito 12, PR B)

const model = {
  getRequirePlan: vi.fn(),
  setRequirePlan: vi.fn(),
  getOnboardingGuideEnabled: vi.fn(),
  setOnboardingGuideEnabled: vi.fn(),
};

describe('GymSettingsViewModel', () => {
  let vm: GymSettingsViewModel;

  beforeEach(() => {
    vi.clearAllMocks();
    vm = new GymSettingsViewModel(model as unknown as GymSettingsModel);
  });

  it('carga el valor actual', async () => {
    model.getRequirePlan.mockResolvedValue(true);

    await vm.load();

    expect(vm.requirePlan).toBe(true);
    expect(vm.isLoading).toBe(false);
    expect(vm.error).toBeNull();
  });

  it('si no puede leerlo muestra el error y no supone un valor', async () => {
    model.getRequirePlan.mockRejectedValue(new Error('No se pudo leer los ajustes del gimnasio: timeout'));

    await vm.load();

    expect(vm.requirePlan).toBeNull();
    expect(vm.error).toBe('No se pudo leer los ajustes del gimnasio: timeout');
  });

  it('pide confirmar antes de cambiar y no guarda nada todavía', async () => {
    model.getRequirePlan.mockResolvedValue(false);
    await vm.load();

    vm.askToChange();

    expect(vm.pending).toBe(true);
    expect(model.setRequirePlan).not.toHaveBeenCalled();
  });

  it('cancelar deja todo como estaba', async () => {
    model.getRequirePlan.mockResolvedValue(false);
    await vm.load();
    vm.askToChange();

    vm.cancel();

    expect(vm.pending).toBeNull();
    expect(vm.requirePlan).toBe(false);
  });

  it('al confirmar guarda el valor contrario y lo muestra', async () => {
    model.getRequirePlan.mockResolvedValue(false);
    model.setRequirePlan.mockResolvedValue(undefined);
    await vm.load();
    vm.askToChange();

    await vm.confirm();

    expect(model.setRequirePlan).toHaveBeenCalledWith(true);
    expect(vm.requirePlan).toBe(true);
    expect(vm.pending).toBeNull();
    expect(vm.savedMessage).toBe('Listo: desde la próxima reserva se exige un plan vigente.');
  });

  it('al apagar lo dice con sus palabras', async () => {
    model.getRequirePlan.mockResolvedValue(true);
    model.setRequirePlan.mockResolvedValue(undefined);
    await vm.load();
    vm.askToChange();

    await vm.confirm();

    expect(model.setRequirePlan).toHaveBeenCalledWith(false);
    expect(vm.requirePlan).toBe(false);
    expect(vm.savedMessage).toBe('Listo: los clientes pueden reservar sin plan.');
  });

  it('si la base lo rechaza, muestra el motivo y no cambia el valor', async () => {
    model.getRequirePlan.mockResolvedValue(false);
    model.setRequirePlan.mockRejectedValue(new GymSettingsSaveError('not_admin'));
    await vm.load();
    vm.askToChange();

    await vm.confirm();

    expect(vm.requirePlan).toBe(false);
    expect(vm.saveError).toBe('Solo un administrador del gimnasio puede cambiar este ajuste');
    expect(vm.isSaving).toBe(false);
    expect(vm.savedMessage).toBeNull();
  });

  it('sin valor cargado no ofrece cambiarlo', async () => {
    model.getRequirePlan.mockRejectedValue(new Error('x'));
    await vm.load();

    vm.askToChange();

    expect(vm.pending).toBeNull();
  });

  describe('guía de primeros pasos', () => {
    it('al inicio no se sabe si está encendida', () => {
      expect(vm.onboardingGuideEnabled).toBeNull();
    });

    it('carga si está encendida', async () => {
      model.getOnboardingGuideEnabled.mockResolvedValue(true);

      await vm.loadOnboardingGuide();

      expect(vm.onboardingGuideEnabled).toBe(true);
    });

    it('la guía viene apagada', async () => {
      model.getOnboardingGuideEnabled.mockResolvedValue(false);

      await vm.loadOnboardingGuide();

      expect(vm.onboardingGuideEnabled).toBe(false);
    });

    it('si no puede leerla la deja sin valor (oculta) y no muestra error', async () => {
      model.getOnboardingGuideEnabled.mockRejectedValue(new Error('timeout'));

      await vm.loadOnboardingGuide();

      expect(vm.onboardingGuideEnabled).toBeNull();
      expect(vm.error).toBeNull();
    });

    it('al encenderla la guarda sin pedir confirmar', async () => {
      model.setOnboardingGuideEnabled.mockResolvedValue(undefined);

      await vm.setOnboardingGuide(true);

      expect(model.setOnboardingGuideEnabled).toHaveBeenCalledWith(true);
      expect(vm.onboardingGuideEnabled).toBe(true);
      expect(vm.guideSaveError).toBeNull();
      expect(vm.isSavingGuide).toBe(false);
    });

    it('si no es administrador muestra el motivo y no cambia el valor', async () => {
      model.getOnboardingGuideEnabled.mockResolvedValue(false);
      await vm.loadOnboardingGuide();
      model.setOnboardingGuideEnabled.mockRejectedValue(new GymSettingsSaveError('not_admin'));

      await vm.setOnboardingGuide(true);

      expect(vm.onboardingGuideEnabled).toBe(false);
      expect(vm.guideSaveError).toBe('Solo un administrador del gimnasio puede cambiar este ajuste');
    });
  });
});
