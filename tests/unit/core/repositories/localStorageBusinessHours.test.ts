import { describe, it, expect } from 'vitest';
import { LocalStorageDataService } from '@/core/repositories/localStorage';
import { DEFAULT_BUSINESS_HOURS, scheduleFrom } from '@/core/utils/businessHours';

describe('LocalStorageDataService: horario de atención', () => {
  it('devuelve el horario actual del gimnasio como única versión', async () => {
    const service = new LocalStorageDataService();

    await expect(service.businessHours.getSchedule()).resolves.toEqual(scheduleFrom(DEFAULT_BUSINESS_HOURS));
  });

  it('en el modo de demostración nadie administra el horario', async () => {
    const service = new LocalStorageDataService();

    await expect(service.businessHours.isAdmin()).resolves.toBe(false);
    await expect(service.businessHours.listChanges()).resolves.toEqual([]);
    await expect(service.businessHours.save('2026-12-20', DEFAULT_BUSINESS_HOURS)).rejects.toThrow(
      'Solo un administrador del gimnasio puede cambiar el horario de atención',
    );
  });
});
