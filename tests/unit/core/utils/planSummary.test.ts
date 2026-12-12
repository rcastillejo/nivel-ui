import { describe, it, expect } from 'vitest';
import { Program } from '@/core/types';
import {
  PLAN_CATEGORIES,
  planCategoryOf,
  summarizePlans,
  sessionGroups,
  clientRows
} from '@/core/utils/planSummary';

let seq = 0;
function program(overrides: Partial<Program> = {}): Program {
  seq += 1;
  return {
    id: `p${seq}`,
    name: 'Plan',
    description: '',
    trainerId: 't1',
    clientIds: [`c${seq}`],
    startDate: null,
    endDate: null,
    totalSessions: 8,
    usedSessions: 0,
    status: 'active',
    planType: 'monthly',
    ...overrides
  };
}

describe('PLAN_CATEGORIES', () => {
  it('son los seis planes del catálogo en orden', () => {
    expect(PLAN_CATEGORIES.map(c => c.label)).toEqual([
      'Mensual',
      'Bimestral',
      'Trimestral',
      'Dúo mensual',
      'Dúo trimestral',
      'Otro'
    ]);
  });
});

describe('planCategoryOf', () => {
  it('separa el dúo de su duración', () => {
    expect(planCategoryOf(program({ planType: 'monthly' }))).toBe('monthly');
    expect(planCategoryOf(program({ planType: 'monthly', isDuo: true }))).toBe('duo-monthly');
    expect(planCategoryOf(program({ planType: 'quarterly', isDuo: true }))).toBe('duo-quarterly');
    expect(planCategoryOf(program({ planType: 'bimonthly' }))).toBe('bimonthly');
  });

  it('un plan "Otro" o un programa anterior al catálogo cuentan como "Otro"', () => {
    expect(planCategoryOf(program({ planType: 'custom' }))).toBe('custom');
    expect(planCategoryOf(program({ planType: undefined }))).toBe('custom');
  });
});

describe('summarizePlans', () => {
  it('cuenta los clientes en curso de cada plan, con cero donde no hay', () => {
    const programs = [
      program({ planType: 'monthly' }),
      program({ planType: 'monthly', status: 'pending' }),
      program({ planType: 'quarterly', status: 'frozen' }),
      program({ planType: 'monthly', isDuo: true })
    ];

    const summary = summarizePlans(programs);

    expect(summary.map(s => [s.category, s.clientCount])).toEqual([
      ['monthly', 2],
      ['bimonthly', 0],
      ['quarterly', 1],
      ['duo-monthly', 1],
      ['duo-quarterly', 0],
      ['custom', 0]
    ]);
  });

  it('no cuenta planes vencidos ni terminados', () => {
    const programs = [
      program({ status: 'expired' }),
      program({ status: 'inactive' }),
      program({ status: 'active' })
    ];

    expect(summarizePlans(programs)[0].clientCount).toBe(1);
  });
});

describe('sessionGroups', () => {
  it('agrupa un plan por total de sesiones, de menor a mayor', () => {
    const programs = [
      program({ totalSessions: 12 }),
      program({ totalSessions: 8 }),
      program({ totalSessions: 8 }),
      program({ totalSessions: 16 }),
      program({ planType: 'bimonthly', totalSessions: 8 })
    ];

    expect(sessionGroups(programs, 'monthly')).toEqual([
      { totalSessions: 8, clientCount: 2 },
      { totalSessions: 12, clientCount: 1 },
      { totalSessions: 16, clientCount: 1 }
    ]);
  });

  it('"Otro" también se agrupa por su total de sesiones', () => {
    const programs = [
      program({ planType: 'custom', totalSessions: 10 }),
      program({ planType: undefined, totalSessions: 10 }),
      program({ planType: 'custom', totalSessions: 5 })
    ];

    expect(sessionGroups(programs, 'custom')).toEqual([
      { totalSessions: 5, clientCount: 1 },
      { totalSessions: 10, clientCount: 2 }
    ]);
  });

  it('solo cuenta planes en curso', () => {
    const programs = [program({ status: 'expired' })];
    expect(sessionGroups(programs, 'monthly')).toEqual([]);
  });
});

describe('clientRows', () => {
  it('lista una fila por plan con sesiones tomadas sobre el total', () => {
    const a = program({ id: 'a', clientIds: ['c1'], usedSessions: 3 });
    const b = program({ id: 'b', clientIds: ['c2'], usedSessions: 0, status: 'pending' });
    const other = program({ id: 'x', totalSessions: 12 });

    expect(clientRows([a, b, other], 'monthly', 8)).toEqual([
      { programId: 'a', clientIds: ['c1'], usedSessions: 3, totalSessions: 8 },
      { programId: 'b', clientIds: ['c2'], usedSessions: 0, totalSessions: 8 }
    ]);
  });

  it('un dúo es una sola fila con el representante y el acompañante', () => {
    const duo = program({ id: 'd', clientIds: ['rep'], isDuo: true, companionName: 'Ana', usedSessions: 5 });

    expect(clientRows([duo], 'duo-monthly', 8)).toEqual([
      { programId: 'd', clientIds: ['rep'], companionName: 'Ana', usedSessions: 5, totalSessions: 8 }
    ]);
  });
});
