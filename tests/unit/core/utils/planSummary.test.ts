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
      'Bimensual',
      'Trimestral',
      'Dúo Mensual',
      'Dúo Trimestral',
      'Especial'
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

  it('un plan Especial o un programa anterior al catálogo cuentan como Especial', () => {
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

  it('Especial también se agrupa por su total de sesiones', () => {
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
      { programId: 'a', clientIds: ['c1'], usedSessions: 3, totalSessions: 8, startDate: null, endDate: null, status: 'active' },
      { programId: 'b', clientIds: ['c2'], usedSessions: 0, totalSessions: 8, startDate: null, endDate: null, status: 'pending' }
    ]);
  });

  it('un dúo es una sola fila con el representante y el acompañante', () => {
    const duo = program({ id: 'd', clientIds: ['rep'], isDuo: true, companionName: 'Ana', usedSessions: 5 });

    expect(clientRows([duo], 'duo-monthly', 8)).toEqual([
      { programId: 'd', clientIds: ['rep'], companionName: 'Ana', usedSessions: 5, totalSessions: 8, startDate: null, endDate: null, status: 'active' }
    ]);
  });
});

describe('historial dentro de la jerarquía (hito 8)', () => {
  it('cada fila trae la fecha de inicio y de fin del plan', () => {
    const start = new Date(2026, 10, 1);
    const end = new Date(2026, 11, 1);
    const a = program({ id: 'a', startDate: start, endDate: end });

    expect(clientRows([a], 'monthly', 8)[0]).toMatchObject({ startDate: start, endDate: end });
  });

  it('con alcance historial solo cuentan los planes vencidos o terminados', () => {
    const programs = [
      program({ status: 'expired' }),
      program({ status: 'inactive' }),
      program({ status: 'active' }),
      program({ status: 'pending' }),
      program({ status: 'frozen' })
    ];

    expect(summarizePlans(programs, 'history')[0].clientCount).toBe(2);
    expect(summarizePlans(programs, 'ongoing')[0].clientCount).toBe(3);
  });

  it('el historial también se agrupa por sesiones y lista sus clientes', () => {
    const programs = [
      program({ id: 'old', status: 'expired', totalSessions: 12 }),
      program({ id: 'now', status: 'active', totalSessions: 12 })
    ];

    expect(sessionGroups(programs, 'monthly', 'history')).toEqual([{ totalSessions: 12, clientCount: 1 }]);
    expect(clientRows(programs, 'monthly', 12, 'history').map(r => r.programId)).toEqual(['old']);
  });
});
