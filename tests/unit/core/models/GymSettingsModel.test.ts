import { describe, it, expect, vi } from 'vitest';
import { GymSettingsModel } from '@/core/models/GymSettingsModel';
import { IDataService } from '@/core/repositories';
import { GymSettingsSaveError } from '@/core/types/errors';

// Exigir plan para reservar desde la app (planes hito 12, PR B)

const makeService = (settings: { getRequirePlan?: unknown; setRequirePlan?: unknown } = {}) =>
  ({
    settings: { getRequirePlan: vi.fn(), setRequirePlan: vi.fn(), ...settings },
  }) as unknown as IDataService & { settings: { getRequirePlan: ReturnType<typeof vi.fn>; setRequirePlan: ReturnType<typeof vi.fn> } };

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
});
