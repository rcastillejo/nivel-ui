import { describe, it, expect } from 'vitest';
import { LocalStorageDataService } from '@/core/repositories/localStorage';
import { DEFAULT_BUSINESS_HOURS } from '@/core/utils/businessHours';

describe('LocalStorageDataService: horario de atención', () => {
  it('devuelve el horario actual del gimnasio', async () => {
    const service = new LocalStorageDataService();

    await expect(service.businessHours.getWeekly()).resolves.toEqual(DEFAULT_BUSINESS_HOURS);
  });
});
