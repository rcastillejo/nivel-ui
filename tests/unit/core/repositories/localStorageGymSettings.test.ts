import { describe, it, expect } from 'vitest';
import { LocalStorageDataService } from '@/core/repositories/localStorage';
import { GymSettingsSaveError } from '@/core/types/errors';

describe('LocalStorageDataService: ajustes del gimnasio', () => {
  it('en el modo de demostración no exige plan para reservar', async () => {
    const service = new LocalStorageDataService();

    await expect(service.settings.getRequirePlan()).resolves.toBe(false);
  });

  it('en el modo de demostración nadie cambia el ajuste', async () => {
    const service = new LocalStorageDataService();

    const attempt = service.settings.setRequirePlan(true);
    await expect(attempt).rejects.toBeInstanceOf(GymSettingsSaveError);
    await expect(service.settings.setRequirePlan(true)).rejects.toThrow(
      'Solo un administrador del gimnasio puede cambiar este ajuste',
    );
    await expect(service.settings.getRequirePlan()).resolves.toBe(false);
  });

  it('en el modo de demostración la guía de primeros pasos queda apagada y nadie la cambia', async () => {
    const service = new LocalStorageDataService();

    await expect(service.settings.getOnboardingGuideEnabled()).resolves.toBe(false);
    await expect(service.settings.setOnboardingGuideEnabled(true)).rejects.toBeInstanceOf(GymSettingsSaveError);
  });
});
