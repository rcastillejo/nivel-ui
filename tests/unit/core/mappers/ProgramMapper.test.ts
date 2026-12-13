import { describe, it, expect } from 'vitest'
import { ProgramMapper } from '@/core/mappers/ProgramMapper'
import { Program } from '@/core/types'
import { ProgramRow } from '@/core/types/supabase'

const baseRow: ProgramRow = {
  id: 'uuid-program-1',
  name: 'Plan Fuerza 12 semanas',
  description: 'Programa de fuerza progresiva',
  trainer_id: 'uuid-trainer-1',
  client_ids: ['uuid-client-1', 'uuid-client-2'],
  start_date: '2026-05-01',
  end_date: '2026-07-24',
  total_sessions: 24,
  used_sessions: 4,
  status: 'active',
  previous_program_id: null,
  plan_type: 'custom',
  duration_months: null,
  duration_days: 85,
  freeze_days_allowed: 0,
  purchased_at: '2026-04-30',
  auto_dates: false,
  created_at: '2026-04-30T10:00:00Z',
}

const baseDomain: Omit<Program, 'id'> = {
  name: 'Plan Fuerza 12 semanas',
  description: 'Programa de fuerza progresiva',
  trainerId: 'uuid-trainer-1',
  clientIds: ['uuid-client-1', 'uuid-client-2'],
  startDate: new Date('2026-05-01'),
  endDate: new Date('2026-07-24'),
  totalSessions: 24,
  usedSessions: 4,
  status: 'active',
}

describe('ProgramMapper: término anticipado (hito 3)', () => {
  it('lee el día en que se terminó el plan antes de tiempo', () => {
    const program = ProgramMapper.toDomain({ ...baseRow, status: 'expired', ended_early_on: '2026-06-10' })
    expect(program.endedEarlyOn).toEqual(new Date(2026, 5, 10))
  })

  it('un plan no terminado antes de tiempo no tiene ese día', () => {
    expect(ProgramMapper.toDomain({ ...baseRow, ended_early_on: null }).endedEarlyOn).toBeUndefined()
  })

  it('escribe el día en que se terminó', () => {
    const row = ProgramMapper.toInsert({ ...baseDomain, status: 'expired', endedEarlyOn: new Date(2026, 5, 10) })
    expect(row.ended_early_on).toBe('2026-06-10')
  })
})

describe('ProgramMapper: freezing (hito 4)', () => {
  it('lee los periodos congelados', () => {
    const program = ProgramMapper.toDomain({
      ...baseRow,
      status: 'frozen',
      freezes: [{ start: '2026-06-10', end: '2026-06-12' }],
    })
    expect(program.freezes).toEqual([{ start: '2026-06-10', end: '2026-06-12' }])
  })

  it('un plan sin congelamientos no tiene periodos', () => {
    expect(ProgramMapper.toDomain({ ...baseRow, freezes: [] }).freezes).toBeUndefined()
    expect(ProgramMapper.toDomain(baseRow).freezes).toBeUndefined()
  })

  it('escribe los periodos congelados', () => {
    const row = ProgramMapper.toInsert({ ...baseDomain, freezes: [{ start: '2026-06-10', end: '2026-06-12' }] })
    expect(row.freezes).toEqual([{ start: '2026-06-10', end: '2026-06-12' }])
  })
})

describe('ProgramMapper: extensión de freezing (hito 11)', () => {
  it('lee los días de extensión y la nota del periodo', () => {
    const program = ProgramMapper.toDomain({
      ...baseRow,
      freezes: [
        { start: '2026-06-01', end: '2026-06-03' },
        { start: '2026-06-10', end: '2026-06-29', extension_days: 13, note: 'Indicación médica' },
      ],
    })
    expect(program.freezes).toEqual([
      { start: '2026-06-01', end: '2026-06-03' },
      { start: '2026-06-10', end: '2026-06-29', extensionDays: 13, note: 'Indicación médica' },
    ])
  })

  it('escribe los días de extensión y la nota del periodo', () => {
    const row = ProgramMapper.toInsert({
      ...baseDomain,
      freezes: [{ start: '2026-06-10', end: '2026-06-29', extensionDays: 13, note: 'Indicación médica' }],
    })
    expect(row.freezes).toEqual([{ start: '2026-06-10', end: '2026-06-29', extension_days: 13, note: 'Indicación médica' }])
  })
})

describe('ProgramMapper: planes por catálogo', () => {
  const monthlyPending: ProgramRow = {
    ...baseRow,
    start_date: null,
    end_date: null,
    status: 'pending',
    plan_type: 'monthly',
    duration_months: 1,
    duration_days: null,
    freeze_days_allowed: 7,
    purchased_at: '2026-12-12',
    auto_dates: true,
  }

  it('un plan pendiente no tiene fechas de inicio ni de fin', () => {
    const result = ProgramMapper.toDomain(monthlyPending)

    expect(result.status).toBe('pending')
    expect(result.startDate).toBeNull()
    expect(result.endDate).toBeNull()
  })

  it('lee el tipo de plan, la duración, los días de congelamiento, la compra y si las fechas son automáticas', () => {
    const result = ProgramMapper.toDomain(monthlyPending)

    expect(result.planType).toBe('monthly')
    expect(result.durationMonths).toBe(1)
    expect(result.durationDays).toBeNull()
    expect(result.freezeDaysAllowed).toBe(7)
    expect(result.purchasedAt).toEqual(new Date(2026, 11, 12))
    expect(result.autoDates).toBe(true)
  })

  it('acepta el estado congelado', () => {
    expect(ProgramMapper.toDomain({ ...baseRow, status: 'frozen' }).status).toBe('frozen')
  })

  it('escribe un plan pendiente sin fechas y con sus datos de catálogo', () => {
    const insert = ProgramMapper.toInsert({
      ...baseDomain,
      startDate: null,
      endDate: null,
      status: 'pending',
      planType: 'quarterly',
      durationMonths: 3,
      durationDays: null,
      freezeDaysAllowed: 14,
      purchasedAt: new Date(2026, 11, 12),
      autoDates: true,
    })

    expect(insert).toMatchObject({
      start_date: null,
      end_date: null,
      status: 'pending',
      plan_type: 'quarterly',
      duration_months: 3,
      duration_days: null,
      freeze_days_allowed: 14,
      purchased_at: '2026-12-12',
      auto_dates: true,
    })
  })

  it('un programa sin datos de catálogo se escribe como Especial con fechas fijas, igual que antes', () => {
    const insert = ProgramMapper.toInsert(baseDomain)

    expect(insert).toMatchObject({
      start_date: '2026-05-01',
      end_date: '2026-07-24',
      plan_type: 'custom',
      duration_months: null,
      duration_days: null,
      freeze_days_allowed: 0,
      auto_dates: false,
    })
    expect(insert.purchased_at).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })
})

describe('ProgramMapper', () => {
  describe('toDomain', () => {
    it('maps all snake_case fields to camelCase', () => {
      const result = ProgramMapper.toDomain(baseRow)

      expect(result.id).toBe('uuid-program-1')
      expect(result.name).toBe('Plan Fuerza 12 semanas')
      expect(result.description).toBe('Programa de fuerza progresiva')
      expect(result.trainerId).toBe('uuid-trainer-1')
      expect(result.clientIds).toEqual(['uuid-client-1', 'uuid-client-2'])
      expect(result.totalSessions).toBe(24)
      expect(result.usedSessions).toBe(4)
      expect(result.status).toBe('active')
    })

    it('parses start_date and end_date into Date objects', () => {
      const result = ProgramMapper.toDomain(baseRow)

      expect(result.startDate).toBeInstanceOf(Date)
      expect(result.endDate).toBeInstanceOf(Date)
      expect(result.startDate!.getFullYear()).toBe(2026)
      expect(result.startDate!.getMonth()).toBe(4) // May
      expect(result.startDate!.getDate()).toBe(1)
    })

    it('omits previousProgramId when previous_program_id is null', () => {
      const result = ProgramMapper.toDomain({ ...baseRow, previous_program_id: null })

      expect(result.previousProgramId).toBeUndefined()
    })

    it('maps previousProgramId when previous_program_id is set', () => {
      const result = ProgramMapper.toDomain({
        ...baseRow,
        previous_program_id: 'uuid-prev-program',
      })

      expect(result.previousProgramId).toBe('uuid-prev-program')
    })

    it('maps all status values', () => {
      expect(ProgramMapper.toDomain({ ...baseRow, status: 'active' }).status).toBe('active')
      expect(ProgramMapper.toDomain({ ...baseRow, status: 'expired' }).status).toBe('expired')
      expect(ProgramMapper.toDomain({ ...baseRow, status: 'inactive' }).status).toBe('inactive')
    })

    it('does not expose created_at on the domain entity', () => {
      const result = ProgramMapper.toDomain(baseRow) as unknown as Record<string, unknown>

      expect(result['created_at']).toBeUndefined()
    })
  })

  describe('toInsert', () => {
    it('maps all camelCase fields to snake_case', () => {
      const result = ProgramMapper.toInsert(baseDomain)

      expect(result.name).toBe('Plan Fuerza 12 semanas')
      expect(result.description).toBe('Programa de fuerza progresiva')
      expect(result.trainer_id).toBe('uuid-trainer-1')
      expect(result.client_ids).toEqual(['uuid-client-1', 'uuid-client-2'])
      expect(result.total_sessions).toBe(24)
      expect(result.used_sessions).toBe(4)
      expect(result.status).toBe('active')
    })

    it('formats startDate and endDate as YYYY-MM-DD strings', () => {
      const result = ProgramMapper.toInsert(baseDomain)

      expect(result.start_date).toBe('2026-05-01')
      expect(result.end_date).toBe('2026-07-24')
    })

    it('sets previous_program_id to null when previousProgramId is undefined', () => {
      const result = ProgramMapper.toInsert({ ...baseDomain, previousProgramId: undefined })

      expect(result.previous_program_id).toBeNull()
    })

    it('maps previousProgramId to previous_program_id when set', () => {
      const result = ProgramMapper.toInsert({ ...baseDomain, previousProgramId: 'uuid-prev' })

      expect(result.previous_program_id).toBe('uuid-prev')
    })

    it('does not include id in the insert payload', () => {
      const result = ProgramMapper.toInsert(baseDomain) as unknown as Record<string, unknown>

      expect(result['id']).toBeUndefined()
    })

    it('round-trips correctly: toDomain(toInsert(domain)) === domain', () => {
      const insert = ProgramMapper.toInsert(baseDomain)
      const roundTripped = ProgramMapper.toDomain({ ...insert, id: 'new-id', created_at: '' })

      expect(roundTripped.name).toBe(baseDomain.name)
      expect(roundTripped.trainerId).toBe(baseDomain.trainerId)
      expect(roundTripped.clientIds).toEqual(baseDomain.clientIds)
      expect(roundTripped.totalSessions).toBe(baseDomain.totalSessions)
      expect(roundTripped.usedSessions).toBe(baseDomain.usedSessions)
      expect(roundTripped.status).toBe(baseDomain.status)
    })
  })
})

describe('ProgramMapper: plan dúo (hito 5)', () => {
  it('lee el dúo y el nombre del acompañante', () => {
    const program = ProgramMapper.toDomain({ ...baseRow, client_ids: ['uuid-client-1'], is_duo: true, companion_name: 'Ana' })
    expect(program.isDuo).toBe(true)
    expect(program.companionName).toBe('Ana')
  })

  it('un plan personal no es dúo ni tiene acompañante', () => {
    const program = ProgramMapper.toDomain({ ...baseRow, is_duo: false, companion_name: null })
    expect(program.isDuo).toBeUndefined()
    expect(program.companionName).toBeUndefined()
    expect(ProgramMapper.toDomain(baseRow).isDuo).toBeUndefined()
  })

  it('escribe el dúo con su acompañante', () => {
    const row = ProgramMapper.toInsert({ ...baseDomain, clientIds: ['uuid-client-1'], isDuo: true, companionName: 'Ana' })
    expect(row).toMatchObject({ is_duo: true, companion_name: 'Ana' })
  })

  it('un dúo sin acompañante se escribe con el nombre vacío (null)', () => {
    const row = ProgramMapper.toInsert({ ...baseDomain, clientIds: ['uuid-client-1'], isDuo: true })
    expect(row).toMatchObject({ is_duo: true, companion_name: null })
  })

  it('un plan personal no escribe columnas del dúo', () => {
    const row = ProgramMapper.toInsert(baseDomain)
    expect(row).not.toHaveProperty('is_duo')
    expect(row).not.toHaveProperty('companion_name')
  })
})
