import { describe, it, expect, vi } from 'vitest';
import { GymSettingsModel } from '@/core/models/GymSettingsModel';
import { IDataService } from '@/core/repositories';
import { GymSettingsSaveError } from '@/core/types/errors';

// Exigir plan para reservar desde la app (planes hito 12, PR B)

type SettingsMocks = Record<
  'getRequirePlan' | 'setRequirePlan' | 'getOnboardingGuideEnabled' | 'setOnboardingGuideEnabled',
  ReturnType<typeof vi.fn>
>;

const makeService = (settings: Partial<SettingsMocks> = {}) =>
  ({
    settings: {
      getRequirePlan: vi.fn(),
      setRequirePlan: vi.fn(),
      getOnboardingGuideEnabled: vi.fn(),
      setOnboardingGuideEnabled: vi.fn(),
      ...settings,
    },
  }) as unknown as IDataService & { settings: SettingsMocks };

describe('GymSettingsModel', () => {
  it('lee si se exige plan para reservar', async () => {
    const service = makeService({ getRequirePlan: vi.fn().mockResolvedValue(true) });

    await expect(new GymSettingsModel(service).getRequirePlan()).resolves.toBe(true);
  });

  it('guarda el valor elegido', async () => {
    const service = makeService({ setRequirePlan: vi.fn().mockResolvedValue(undefined) });

    await new GymSettingsModel(service).setRequirePlan(false);

    expect(service.settings.setRequirePlan).toHaveBeenCalledWith(false);
  });

  it('deja pasar el rechazo de la base', async () => {
    const service = makeService({ setRequirePlan: vi.fn().mockRejectedValue(new GymSettingsSaveError('not_admin')) });

    await expect(new GymSettingsModel(service).setRequirePlan(true)).rejects.toBeInstanceOf(GymSettingsSaveError);
  });

  it('lee si la guía de primeros pasos está encendida', async () => {
    const service = makeService({ getOnboardingGuideEnabled: vi.fn().mockResolvedValue(true) });

    await expect(new GymSettingsModel(service).getOnboardingGuideEnabled()).resolves.toBe(true);
  });

  it('guarda si la guía está encendida', async () => {
    const service = makeService({ setOnboardingGuideEnabled: vi.fn().mockResolvedValue(undefined) });

    await new GymSettingsModel(service).setOnboardingGuideEnabled(true);

    expect(service.settings.setOnboardingGuideEnabled).toHaveBeenCalledWith(true);
  });

  it('deja pasar el rechazo al cambiar la guía', async () => {
    const service = makeService({
      setOnboardingGuideEnabled: vi.fn().mockRejectedValue(new GymSettingsSaveError('not_admin')),
    });

    await expect(new GymSettingsModel(service).setOnboardingGuideEnabled(true)).rejects.toBeInstanceOf(
      GymSettingsSaveError,
    );
  });
});
